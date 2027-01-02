// Presentation and buffer coordination only. Symbol resolution, imports,
// proposed replacements and compiler output come from the Blood workers.
const supported = path => /\.(java|kt)$/i.test(path)
const normalize = text => text.replace(/\r\n?/g,'\n')
const basename = path => path.split('/').at(-1)
const conflict = path => Error('Review again. '+path+' changed since the preview.')
const limit = 512 * 1024
const size = (text,eol) => new TextEncoder().encode(eol === '\r\n' ? text.replaceAll('\n',eol) : text).length

// Edits always refer to one immutable LF snapshot. Reject the entire plan on
// an overlap, broken surrogate, invalid offset or unexpected original text.
export function prepareChanges(file, changes, originalCaret = file.view?.head ?? 0) {
    const before = file.text
    const edits = [...changes].sort((a,b) => a.start-b.start || a.end-b.end)
    const boundary = i => Number.isSafeInteger(i) && i >= 0 && i <= before.length &&
        !(i > 0 && /[\uDC00-\uDFFF]/.test(before[i]))
    let offset = 0, after = '', caret = originalCaret
    for (const change of edits) {
        const {path,start,end,text} = change
        if (file.path !== path || !boundary(start) || !boundary(end) || start < offset || end < start ||
            before.slice(start,end) !== change.before || typeof text !== 'string' || /[\r\0]/.test(text) ||
            !text.isWellFormed()) throw conflict(file.path)
        after += before.slice(offset,start) + text
        if (originalCaret >= start) caret += text.length - (Math.min(originalCaret,end)-start)
        offset = end
    }
    after += before.slice(offset)
    if (size(after,file.eol) > limit) throw Error(file.path+' would exceed the 512 KiB file limit.')
    return {file,edits,before,after,caret:Math.min(caret,after.length)}
}

export function createIntelligence({editor,api,tabs,getCurrent,getProject,openFile,drawTabs,
    problems,preview,analyze,status,warn,isTrusted,requestTrust,isBuilding,lint = () => []}) {
    const reports = new WeakMap()
    let version = 0, operation = 0, idle, compileTimer, compiling, missed
    const dialog = document.createElement('dialog')
    dialog.className = 'bs-code'
    dialog.setAttribute('aria-labelledby','bs-code-title')
    document.body.append(dialog)
    const styles = document.createElement('style')
    styles.textContent = style
    document.head.append(styles)

    function diagnostics(path) {
        const file = tabs.get(path)
        const report = reports.get(file)
        if (!file || !report || file.text !== report.text) return []
        return report.items
    }

    function invalidate() {
        version = (version+1) & 0x7fffffff
        clearTimeout(idle)
        clearTimeout(compileTimer)
        missed = false
        if (compiling) {
            compiling = null
            api('cancelDiagnostics').catch(() => {})
        }
        operation++
        if (dialog.open) dialog.close()
    }

    function reset() {
        invalidate()
        editor.dismiss()
        editor.setDiagnostics([])
    }

    function snapshot() {
        const file = getCurrent()
        const key = getProject()?.key
        const source = editor.context()
        const id = version
        return {...source,file,key,version:id,valid:() => id === version && getProject()?.key === key &&
            file === getCurrent() && tabs.get(source.path) === file && file?.text === source.text}
    }

    function code(action, s, fields = {}) {
        const edits = Object.create(null)
        for (const file of tabs.values()) {
            if (supported(file.path) && (file === s.file || file.text !== file.saved))
                edits[file.path] = file.text
        }
        return api('code',{action,path:s.path,offset:s.offset,edits,...fields})
    }

    function updateReport(s, kind, list) {
        if (!s.valid()) return
        const record = reports.get(s.file)
        record[kind] = list.filter(d => !d.path || d.path === s.path)
        const unique = new Map()
        for (const d of [...record.project,...record.compiler]) {
            const key = [d.line,d.column,d.message].join('|')
            if (!unique.has(key) || d.fixes?.length) unique.set(key,{...d,path:s.path})
        }
        record.items = [...unique.values()]
        refresh()
        problems()
    }

    // Compiler findings of the open file and what Android Lint said about it.
    function refresh() {
        const path = getCurrent()?.path
        if (path) editor.setDiagnostics([...diagnostics(path),...lint(path)])
    }

    async function compiler(s, explicit = false) {
        if (!s.valid() || !isTrusted() || compiling) return
        // A second compiler beside the build slows both and raises peak memory.
        if (!explicit && isBuilding()) { missed = true; return }
        compiling = s
        try {
            if (explicit) status('Checking '+basename(s.path)+'…')
            const result = await api('diagnostics',{path:s.path,text:s.text,revision:s.version,trust:true})
            if (!s.valid() || !isTrusted() || result.path !== s.path || result.revision !== s.version) return
            if (result.error) throw Error(result.error)
            updateReport(s,'compiler',result.diagnostics || [])
            if (explicit) {
                const count = diagnostics(s.path).length
                status((result.compiler || 'Compiler')+' · '+count+(count === 1 ? ' issue' : ' issues'))
            }
        } catch (error) {
            if (explicit && s.valid()) { status('Compiler check unavailable'); warn(error) }
        } finally {
            if (compiling === s) compiling = null
        }
    }

    // The host cancels a running check when a task starts. Remember to repeat it.
    function pause() {
        if (!compiling) return
        compiling = null
        missed = true
    }

    // Run the check that a task postponed or cancelled once no build is active.
    function resume() {
        if (!missed || isBuilding()) return
        missed = false
        compiler(snapshot())
    }

    function changed(file, textReset = true) {
        invalidate()
        if (!file || file !== getCurrent()) return
        reports.set(file,{text:file.text,project:[],compiler:[],items:[]})
        // Opening or editing a buffer already clears its diagnostics. A change
        // staged in another tab leaves the active editor untouched.
        const initial = lint(file.path)
        if (initial.length || !textReset) editor.setDiagnostics(initial)
        if (!supported(file.path)) return
        const s = snapshot()
        idle = setTimeout(async () => {
            if (!s.valid()) return
            try {
                const result = await code('diagnostics',s)
                updateReport(s,'project',result.diagnostics || [])
            } catch { /* keep syntax diagnostics when project analysis is unavailable */ }
        },320)
        if (isTrusted()) compileTimer = setTimeout(() => compiler(s),1050)
    }

    async function complete() {
        const s = snapshot()
        const result = await code('complete',s)
        if (!s.valid()) return []
        return (result.items || []).map(item => ({...item,source:s}))
    }

    function accept(item) {
        const {source:s,start,end,insertText,importEdit} = item
        if (!s.valid() || editor.context().offset !== s.offset) return
        try {
            const edit = {path:s.path,start,end,text:insertText ?? item.name,before:s.text.slice(start,end)}
            const plan = prepareChanges(s.file,importEdit ? [importEdit,edit] : [edit])
            const caret = start+edit.text.length+(importEdit && importEdit.end <= start
                ? importEdit.text.length-importEdit.before.length : 0)
            editor.replaceText(plan.after,caret)
            if (importEdit) status('Imported '+item.qualified)
        } catch (error) { warn(error) }
    }

    function el(parent, tag, cls, text = '') {
        const node = document.createElement(tag)
        node.className = cls
        node.textContent = text
        parent.append(node)
        return node
    }
    function button(parent,label,fn,cls = '') {
        const b = el(parent,'button',cls,label)
        b.type = 'button'
        b.onclick = fn
        return b
    }
    function close() {
        operation++
        dialog.close()
        editor.focus()
    }
    dialog.oncancel = event => { event.preventDefault(); close() }
    dialog.onkeydown = event => {
        event.stopPropagation()
        if (event.key === 'Escape') { event.preventDefault(); close(); return }
        if (!['ArrowUp','ArrowDown'].includes(event.key) || event.target.matches('input')) return
        const rows = [...dialog.querySelectorAll('.ci-row')]
        if (!rows.length) return
        event.preventDefault()
        const index = rows.indexOf(document.activeElement)
        rows[(index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus()
    }
    function panel(title,caption,wide = false) {
        dialog.classList.toggle('ci-wide',wide)
        dialog.replaceChildren()
        const heading = el(dialog,'div','ci-head')
        const name = el(heading,'div','')
        el(name,'h2','',title).id = 'bs-code-title'
        if (caption) el(name,'p','ci-sub',caption)
        button(heading,'×',close,'ci-close').setAttribute('aria-label','Close')
        const body = el(dialog,'div','ci-body')
        if (!dialog.open) dialog.showModal()
        return body
    }
    function row(body,name,detail,fn,hotkey) {
        const b = button(body,'',fn,'ci-row')
        const label = el(b,'span','')
        el(label,'strong','',name)
        if (detail) el(label,'small','',detail)
        if (hotkey) el(b,'kbd','',hotkey)
        return b
    }
    function first(body) { body.querySelector('.ci-row')?.focus() }
    function message(body,text) {
        const p = el(body,'p','ci-message',text)
        p.setAttribute('role','status')
    }

    function menu(s) {
        const body = panel('Code actions',basename(s.path)+' · Line '+s.line)
        const bindings = [
            ['complete','Complete code','Ctrl Space'],
            ['fix','Show quick fixes','Alt Enter'],
            ['definition','Go to definition','F12'],
            ['references','Find references','Shift F12'],
            ['rename','Rename symbol','Shift F6'],
            ['diagnostics','Check with compiler','']
        ]
        for (const [id,title,key] of bindings) {
            if (supported(s.path) || id === 'complete' || id === 'fix')
                row(body,title,'',() => action(id),key)
        }
        first(body)
    }

    function navigate(hit) {
        close()
        openFile(hit.path,hit.line,hit.column,hit.length)
    }

    function locations(s,id,items) {
        if (id === 'definition' && items.length === 1) return navigate(items[0])
        const title = id === 'definition' ? 'Definitions' : 'References'
        const body = panel(title,items.length+' results in project')
        if (!items.length) message(body,'No matching symbol at this position.')
        for (const item of items) {
            const where = item.path+'  ·  '+item.line+':'+item.column
            row(body,item.name,where,() => navigate(item),item.kind)
        }
        first(body)
    }

    function fixes(s) {
        const body = panel('Quick fixes',basename(s.path)+' · Line '+s.line)
        const issues = editor.context().issues
        if (!issues.length) message(body,'No issues on this line.')
        for (const d of issues) {
            const notice = el(body,'div','ci-notice '+(d.severity === 'warning' ? 'ci-warn' : ''),d.message)
            notice.title = 'Column '+d.column
            if (!d.fixes?.length) message(body,'No automatic fix available.')
            for (const fix of d.fixes || []) {
                row(body,fix.title,'Review changes',() => review(s,fix.title,{
                    changes:fix.changes, sources:{[s.path]:s.text}
                }))
            }
        }
        first(body)
    }

    function rename(s, symbol) {
        if (!symbol) return message(panel('Rename symbol',basename(s.path)),'No declaration found at this position.')
        const body = panel('Rename '+symbol.name,symbol.path+' · Line '+symbol.line)
        const form = el(body,'form','ci-form')
        const label = el(form,'label','','New name')
        const input = el(label,'input','')
        input.autocomplete = 'off'
        input.spellcheck = false
        input.value = symbol.name
        const foot = el(form,'div','ci-foot')
        button(foot,'Cancel',close)
        const submit = el(foot,'button','ci-main','Preview changes')
        submit.type = 'submit'
        input.oninput = () => { submit.disabled = !input.value.trim() || input.value === symbol.name }
        input.oninput()
        input.select()
        input.focus()
        form.onsubmit = event => {
            event.preventDefault()
            if (submit.disabled) return
            const newName = input.value.trim()
            review(s,'Rename '+symbol.name+' → '+newName,code('rename',s,{newName}))
        }
    }

    async function action(id) {
        const file = getCurrent()
        if (!file) return warn('Open a source file first.')
        editor.dismiss()
        const s = snapshot()
        const serial = ++operation
        const live = () => serial === operation && s.valid()
        if (id === 'actions') return menu(s)
        if (id === 'complete') { close(); return editor.complete() }
        if (id === 'fix' && (s.issues.length || !supported(file.path))) return fixes(s)
        if (!supported(file.path)) return warn('Open a Java or Kotlin file to use this action.')
        if (id === 'diagnostics') {
            close()
            clearTimeout(compileTimer)
            const check = () => compiler(s,true)
            if (isTrusted()) check()
            else if (requestTrust) requestTrust(check)
            else warn('Trust this project before running compiler checks.')
            return
        }
        const body = panel('Looking up symbol',basename(file.path)+' · Line '+s.line)
        message(body,'Checking project sources…')
        try {
            const result = await code(id === 'rename' ? 'definition' : id === 'fix' ? 'diagnostics' : id,s)
            if (!live()) return
            if (result.error) throw Error(result.error)
            if (id === 'fix') {
                updateReport(s,'project',result.diagnostics || [])
                return fixes(s)
            }
            if (id === 'rename') return rename(s,result.locations?.[0])
            locations(s,id,result.locations || [])
        } catch (error) {
            if (live()) message(panel('Code actions',basename(s.path)),error.message)
        }
    }

    async function prepare(s,result,live) {
        if (result.error) throw Error(result.error)
        if (result.truncated) throw Error('The result is incomplete. Narrow the change and try again.')
        // A large project is not listed in full. Saving validates each path.
        const project = getProject()
        const files = new Set(project.files)
        const groups = new Map()
        for (const change of result.changes || []) {
            if ((!project.partial && !files.has(change.path)) || !supported(change.path))
                throw Error('The proposed file is outside this project.')
            if (!groups.has(change.path)) groups.set(change.path,[])
            groups.get(change.path).push(change)
        }
        if (!groups.size) throw Error('No changes to apply.')
        const plans = []
        for (const [path,changes] of groups) {
            if (!live()) return []
            const original = result.sources?.[path]
            const existing = tabs.get(path)
            let file = existing
            if (!file) {
                const data = await api('read',{path})
                const text = normalize(data.text)
                file = {path,text,saved:text,revision:data.revision,eol:data.text.includes('\r\n') ? '\r\n' : '\n'}
            }
            if (file.text !== original) throw conflict(path)
            const head = file === s.file ? s.offset : file.view?.head ?? 0
            const plan = prepareChanges(file,changes,head)
            plans.push({...plan,existing,revision:file.revision})
        }
        return plans
    }

    async function verify(plans,live) {
        for (const {file,revision} of plans) {
            if (!live()) return
            const data = await api('read',{path:file.path})
            if (!revision || data.revision !== revision || normalize(data.text) !== file.saved)
                throw conflict(file.path)
        }
        // Recheck all open tabs after the final await, including files that
        // were closed when the preview opened. Stage synchronously afterwards.
        for (const {file,existing,before,revision} of plans) {
            if (tabs.get(file.path) !== existing || file.text !== before || file.revision !== revision)
                throw conflict(file.path)
        }
    }

    function updated(files,verb) {
        const active = getCurrent()
        for (const file of files) reports.delete(file)
        changed(active,files.includes(active))
        drawTabs()
        problems()
        preview()
        if (active) analyze(active)
        status(verb+' changes in '+files.length+(files.length === 1 ? ' file' : ' files')+' · Review before saving')
    }

    function diff(body,plan) {
        const {file,before,edits} = plan
        const group = el(body,'details','ci-file')
        const title = el(group,'summary','',file.path)
        el(title,'small','',(before !== file.saved ? 'Unsaved · ' : '')+
            edits.length+(edits.length === 1 ? ' edit' : ' edits'))
        let line = 1, pos = 0, index = 0
        function render() {
            const until = Math.min(index+50,edits.length)
            while (index < until) {
                const {start,end,text} = edits[index++]
                while (pos < start) if (before.charCodeAt(pos++) === 10) line++
                const prefix = before.slice(Math.max(start-100,before.lastIndexOf('\n',start-1)+1),start)
                const suffix = before.slice(end,end+100).split('\n')[0]
                for (const [cls,sign,part] of [['old','−',before.slice(start,end)],['new','+',text]]) {
                    const row = el(group,'div','ci-line ci-'+cls)
                    el(row,'span','',line+'  '+sign)
                    const code = el(row,'code','',prefix)
                    el(code,'mark','',part)
                    code.append(suffix)
                }
            }
            if (index < edits.length) {
                const more = button(group,'Show more edits',() => { more.remove(); render() },'ci-more')
            }
        }
        group.ontoggle = () => { if (group.open && !index) render() }
        if (body.children.length <= 4) { group.open = true; render() }
    }

    async function review(s,title,response) {
        const serial = ++operation
        const live = () => serial === operation && s.valid()
        message(panel('Review changes',title),'Preparing preview…')
        try {
            const result = await response
            if (!live()) return
            const plans = await prepare(s,result,live)
            if (!live()) return
            const body = panel('Review changes',title,true)
            const summary = el(body,'div','ci-summary')
            const count = result.changes.length
            el(summary,'b','',count+' '+(count === 1 ? 'edit' : 'edits')+' in '+plans.length+
                (plans.length === 1 ? ' file' : ' files'))
            el(summary,'span','','Changes stay in open tabs until you save.')
            const entries = el(body,'div','ci-diffs')
            for (const plan of plans) diff(entries,plan)
            const foot = el(body,'div','ci-foot')
            const cancel = button(foot,'Cancel',close)
            const apply = button(foot,'Apply to tabs',async () => {
                apply.disabled = true
                apply.textContent = 'Checking files…'
                try {
                    await verify(plans,live)
                    if (!live()) return
                    close()
                    editor.stage(plans,{tabs,getCurrent,updated,warn})
                } catch (error) {
                    if (live()) message(panel('No changes applied',title),error.message)
                    else if (s.valid()) warn(error)
                }
            },'ci-main')
            cancel.focus()
        } catch (error) {
            if (live()) message(panel('No changes applied',title),error.message)
        }
    }

    editor.setAssistant({action,complete,accept,warn})
    return {reset,changed,pause,resume,diagnostics,action,refresh}
}

const style = `
dialog.bs-code { color-scheme:dark; background:#252830; border:1px solid #474e5c; border-radius:12px;
    padding:0; width:min(445px,94vw); max-height:86vh; box-shadow:0 18px 55px #0008;
    color:#e5e9f2; font:13px/1.5 Inter,"Segoe UI",system-ui,sans-serif; }
.bs-code::backdrop { background:#090d156b; }
.bs-code.ci-wide { width:min(760px,93vw); }
.bs-code :is(h2,p) { margin:0; }
.bs-code .ci-head,.bs-code .ci-foot,.bs-code .ci-row,.bs-code .ci-summary { display:flex; align-items:center; gap:10px; }
.bs-code .ci-head { padding:16px 18px; border-bottom:1px solid #393f4c; justify-content:space-between; }
.bs-code h2 { font:600 16px/1.5 system-ui; overflow-wrap:anywhere; }
.bs-code .ci-sub,.bs-code small { font-size:12px; color:#a8b1c4; overflow-wrap:anywhere; }
.bs-code .ci-body { padding:7px; }
.bs-code button { color:inherit; background:none; padding:7px 13px; border:0; border-radius:6px;
    font:inherit; cursor:pointer; justify-content:flex-start; }
.bs-code button:hover { background:#353944; }
.bs-code :is(button,summary):focus-visible { outline:1px solid #8499db; outline-offset:-1px; background:#303b57; }
.bs-code button.ci-main { background:#86dfbc; color:#0f2c24; font-weight:600; }
.bs-code button.ci-main:hover { background:#acedd0; }
.bs-code button:disabled { opacity:.5; cursor:default; }
.bs-code .ci-close { padding:0 7px; font-size:21px; color:#a4adbf; }
.bs-code .ci-row { justify-content:space-between; width:100%; min-height:38px; text-align:left; }
.bs-code .ci-row span { min-width:0; }
.bs-code .ci-row :is(strong,small) { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.bs-code .ci-row strong { font-weight:500; }
.bs-code kbd { flex:none; font:12px system-ui; color:#a6b2c9; }
.bs-code .ci-message,.bs-code .ci-notice { padding:10px 13px; color:#b4bece; overflow-wrap:anywhere; }
.bs-code .ci-notice { color:#ff98a7; user-select:text; }
.bs-code .ci-notice.ci-warn { color:#f2c377; }
.bs-code .ci-form label { display:block; padding:10px 12px; }
.bs-code .ci-form input { box-sizing:border-box; display:block; width:100%; margin-top:5px;
    padding:8px 10px; border-radius:5px; background:#1c1f26; border:1px solid #4c5362; font:14px monospace; color:inherit; }
.bs-code .ci-form input:focus { outline:1px solid #91a8ff; }
.bs-code .ci-foot { justify-content:flex-end; padding:10px 9px 6px; }
.bs-code .ci-summary { padding:8px 10px 14px; justify-content:space-between; flex-wrap:wrap; }
.bs-code .ci-summary span { font-size:12px; color:#adb8ce; }
.bs-code .ci-diffs { max-height:50vh; overflow:auto; scrollbar-width:thin; }
.bs-code .ci-file { margin:0 7px 7px; border:1px solid #3a404d; border-radius:6px; background:#1c2027; }
.bs-code summary { cursor:pointer; padding:8px 12px; background:#2c313c; overflow-wrap:anywhere; }
.bs-code summary small { float:right; padding-left:10px; }
.bs-code .ci-line { display:flex; align-items:baseline; padding:3px 0; font:13px/21px monospace;
    color:#c9d1df; user-select:text; white-space:pre-wrap; overflow-wrap:anywhere; }
.bs-code .ci-line span { width:66px; padding-right:14px; color:#9ba7b7; text-align:right; flex:none; }
.bs-code .ci-line code { padding-right:10px; min-width:0; }
.bs-code .ci-old { background:#401f2b77; }
.bs-code .ci-new { background:#153b3377; }
.bs-code mark { color:#ffc3c8; border-radius:2px; background:#823346b0; }
.bs-code .ci-new mark { background:#216550be; color:#aff5d3; }
.bs-code .ci-more { color:#b1c3f6; width:100%; }
`
