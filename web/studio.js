import {createSetup} from './setup.js'
import {createEditor} from './editor.js'
import {icon} from './icons.js'
import {renderPreview,renderComposePreview} from './preview.js'
import {createIntelligence} from './intelligence.js'
import {createProfiler} from './profiler.js'
import {createWireless} from './wireless.js'
import {createTerminal} from './terminal.js'
import {createVcs} from './vcs.js'
import {openMirror} from './mirror.js'

const $ = id => document.getElementById(id)
const all = selector => document.querySelectorAll(selector)
const mac = window.bloodroid?.platform==='darwin'
const windows = window.bloodroid?.platform==='win32'
const basename = path => path.split('/').at(-1)
const ext = path => path.split('.').at(-1)
// Resource folder below res/: [, kind, qualifier], such as values-night → values, -night.
const resDir = path => /(?:^|\/)res\/(drawable|layout|values)([^/]*)\//.exec(path)
const resRank = path => resDir(path)?.[2].length ?? Infinity
// Locale folders repeat the base keys, so the default preview does not load them.
const localized = path => /^-(?!car(-|$))([a-z]{2,3}(-r[A-Za-z0-9]{2,3})?|b\+[^-]+)(-|$)/.test(resDir(path)?.[2] ?? '')
const tabs = new Map(), folded = new Set(), resources = new Map(), parsedValues = new Map(), resourceStamps = new Map()
let qualifiedReady = false, refreshing = null
let project, current, layout, panel = 'Project', tool, trusted, compilerTrusted, running, building
let index = {symbols:[],diagnostics:[]}, inventory = {devices:[],avds:[],errors:[]}
let toastTimer, searchTimer, analysisTimer, generation = 0, lookup = 0, scan = 0
// A project beyond the listing limit is browsed one folder at a time.
let folders = new Map(), listed = new Set(), paths = new Set()
let logs = {}
let applyOnSave, applyQueued, model

function node(tag, text = '', cls = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = text
  return el
}
function button(text, fn, cls = '') {
  const el = node('button', text, cls)
  el.type = 'button'
  el.onclick = fn
  return el
}
function hint(text) { return node('div', text, 'hint') }
function badge(path) {
  const type = ext(path)
  return node('span', ({xml:'<>',java:'J',kt:'K',gradle:'G',kts:'K',blood:'B'})[type] || '≡', 'filetype '+type)
}
function status(text) { $('status').textContent = text }
function warn(error) {
  $('toast').textContent = error.message || String(error)
  $('toast').hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => $('toast').hidden = true, 5500)
}
window.onunhandledrejection = e => warn(e.reason)
async function api(op, args = {}) {
  const start = op === 'index' ? performance.now() : null
  const result = await window.bloodroid.request(op, {key:project?.key,...args})
  if (start !== null) {
    performance.clearMeasures('bloodroid-index')
    performance.measure('bloodroid-index', {start})
  }
  return result
}

const setup = createSetup({$,api,node,button,onChange:()=> { if (project?.root) refreshDevices() }})
const editor = createEditor($('editor'), {
  onChange(text) {
    const wasDirty = dirty(current)
    current.text = text
    if (dirty(current) !== wasDirty) drawTabs()
    scheduleAnalysis(current)
    intelligence.changed(current)
    status(modified().length?'Unsaved changes':'Saved')
    if (current.path.endsWith('.xml')) preview()
  },
  onCursor(line,column) {
    $('position').textContent = line+' : '+column
    if (current) Object.assign(current,{line,column})
  },
  onSave() { save([current]) },
  onBreakpoint(line,menu,rect) { debugSession.toggle(line,menu,rect) },
  onLines(start,removed,added) { debugSession.shifted(start,removed,added) }
})
function requestTrust(callback) {
  if (trusted || compilerTrusted) return callback()
  const key = project.key
  ask('Allow compiler checks?', 'Trust and check', [], () => {
    if (project.key !== key) return
    compilerTrusted = true
    return callback()
  }, 'Check the active Java or Kotlin file with local compilers while editing '+project.root+'? Project builds require separate approval. Trust expires when you switch projects or quit.')
}
const intelligence = createIntelligence({
  editor,api,tabs,getCurrent:()=>current,getProject:()=>project,openFile,drawTabs,
  problems,preview,analyze,status,warn,isTrusted:()=>!!(trusted || compilerTrusted),requestTrust,
  isBuilding:()=>building,lint:path=>lintProblems(path)
})
$('codeActions').onclick = () => intelligence.action('actions')
const terminal = createTerminal({node,button,warn,getProject:()=>project})
const vcs = createVcs({api,node,button,project:()=>project})
$('git').onclick = () => vcs.open()
function dirty(file) { return file.text !== file.saved }
function modified() { return [...tabs.values()].filter(dirty) }
function scheduleAnalysis(file) {
  clearTimeout(analysisTimer)
  analysisTimer = setTimeout(() => analyze(file), file.text.length < 64000 ? 20 : 90)
}
async function analyze(file) {
  const {text,path} = file
  if (tabs.get(path) !== file) return
  const info = await api('analyze',{path,text})
  if (tabs.get(path) !== file || file.text !== text) return
  file.info = info
  if (file === current) {
    editor.setAnalysis(info)
    if (path.endsWith('.kt')) preview()
  }
  problems()
  if (panel === 'Symbols') drawList()
}
function problems() {
  const errors = [...index.diagnostics,...lintProblems()]
  for (const file of tabs.values()) {
    for (const d of intelligence.diagnostics(file.path) || []) errors.push({...d,path:file.path})
  }
  for (const file of tabs.values()) for (const d of file.info?.diagnostics || []) {
    errors.push({...d,path:file.path})
  }
  // A huge project reports its first problems and the total count.
  const more = index.truncated && index.total.diagnostics > index.diagnostics.length
  $('count').textContent = more ? errors.length-index.diagnostics.length+index.total.diagnostics : errors.length
  $('count').classList.toggle('red', !!errors.length)
  if (tool === 'Problems') {
    $('output').replaceChildren(...errors.map(hit))
    if (!errors.length) $('output').append(hint('No issues in open files or the resource index.'))
  }
}
// Indexing runs in bounded steps so editing never waits for it. Earlier
// results stay visible until the pass completes.
async function reindex() {
  const id = ++scan, key = project.key
  let progress = false
  try {
    for (;;) {
      const next = await api('index',progress ? {progress} : {})
      if (id !== scan || key !== project.key) return
      if (next.symbols) {
        index = next
        problems()
        if (panel === 'Symbols') drawList()
      }
      indexing(next.pending)
      if (!next.pending) return
      progress = true
      if (next.pending.busy) await new Promise(done => setTimeout(done,500))
    }
  } catch (error) {
    if (id !== scan || key !== project.key) return
    indexing()
    throw error
  }
}
function indexing(pending) {
  const el = $('indexing')
  el.hidden = !pending
  if (!pending) return
  const files = pending.files.toLocaleString('en-US')
  const total = pending.total > pending.files ? ' / '+pending.total.toLocaleString('en-US') : ''
  el.textContent = pending.phase === 'link' ? 'Indexing · linking resources' : 'Indexing · '+files+total+' files'
}
// How Studio knows this project's modules: it reads the build files itself.
// A project whose build logic it cannot follow is listed with the reason.
const buildFile = path => path === 'bloodforge.toml' ||
  (paths.has('bloodforge.toml') && /\.(properties|json)$/.test(path)) ||
  /(^|\/)(settings\.gradle|build\.gradle|gradle\.properties)(\.kts)?$|\.versions\.toml$|(^|\/)(buildSrc|build-logic)\//.test(path)
function modelDetails() {
  const lines = [model.summary,'',model.native+' read natively'+(model.unread ? ' · '+model.unread+' cannot be built' : ''),'']
  for (const p of model.projects) {
    const how = p.status === 'native' ? 'Read natively' : 'Cannot be built: '+p.reason
    lines.push((p.path === ':' ? ': (root)' : p.path)+' — '+how)
  }
  return lines.join('\n')
}
// The build variant. Without a choice Studio builds the project's default one.
const variantKey = () => 'bloodroid.variant:'+project?.root
const variants = () => model?.variants?.list || []
function chosenVariant() {
  const name = $('variant').value
  return variants().find(v => v.name === name)
}
function drawVariants() {
  const list = variants(), el = $('variant')
  $('variantBox').hidden = list.length < 2
  let saved
  try { saved = localStorage.getItem(variantKey()) } catch { /* private mode */ }
  el.replaceChildren(...list.map(v => {
    const option = node('option',v.name)
    option.value = v.name
    return option
  }))
  el.value = list.some(v => v.name === saved) ? saved : model?.variants?.default || ''
}
$('variant').onchange = () => {
  const name = $('variant').value
  try {
    if (name === model?.variants?.default) localStorage.removeItem(variantKey())
    else localStorage.setItem(variantKey(),name)
  } catch { /* private mode */ }
  status('Build variant: '+name)
  if (tool === 'Build') showTool('Build')
}
function drawModel() {
  drawVariants()
  const el = $('model')
  el.hidden = !model
  if (!model) return
  el.textContent = model.summary
  el.title = model.summary+'\n'+model.native+' read natively'+(model.unread ? ', '+model.unread+' cannot be built' : '')+'\nClick for details.'
  el.classList.toggle('pending',model.state !== 'native')
}
async function refreshModel() {
  const key = project.key
  const next = await api('model').catch(() => null)
  if (key !== project.key) return
  model = next?.ok ? next : null
  drawModel()
}
$('model').onclick = () => {
  if (!model) return
  logs.Build = modelDetails()
  showTool('Build')
}
async function openFile(path, line, column, length) {
  const id = ++generation
  $('editor').inert = false
  let file = tabs.get(path)
  if (!file) {
    $('editor').inert = true
    let data
    try { data = await api('read',{path}) }
    finally { if (id === generation) $('editor').inert = false }
    if (id !== generation) return
    const text = data.text.replace(/\r\n?/g,'\n')
    file = {path,text,saved:text,revision:data.revision,eol:data.text.includes('\r\n')?'\r\n':'\n'}
    tabs.set(path,file)
  }
  $('empty').hidden = true
  $('editor').hidden = false
  if (file !== current) {
    if (current) current.view = editor.getViewState()
    current = file
    editor.setText(file.text,path,file.view)
    debugSession.opened()
    intelligence.changed(file)
    if (file.info) editor.setAnalysis(file.info)
    analyze(file)
    preview()
  }
  if (line) editor.goTo(line,column || 1,(column || 1)+(length || 0))
  if (layouts().includes(path)) {
    layout = path
    $('layout').value = path
    preview()
  }
  $('crumbs').textContent = [project.name,...path.split('/')].join('   ›   ')
  $('language').textContent = ({kt:'Kotlin',java:'Java',xml:'XML',gradle:'Gradle'})[ext(path)] || ext(path)
  drawTabs()
  if (panel !== 'Search') drawList()
  editor.focus()
}
function drawTabs() {
  $('tabs').replaceChildren()
  for (const file of tabs.values()) {
    const tab = node('div','',file === current?'tab active':'tab')
    const name = button(basename(file.path),() => openFile(file.path))
    name.title = file.path
    name.prepend(badge(file.path))
    const close = button('',() => closeTab(file))
    close.title = 'Close '+basename(file.path)
    close.append(dirty(file)?'●':icon('x'))
    tab.append(name,close)
    $('tabs').append(tab)
  }
  $('tabs').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'})
}
function closeTab(file) {
  const close = () => {
    tabs.delete(file.path)
    if (current === file) {
      current = null
      if (tabs.size) openFile([...tabs.keys()].at(-1))
      else blank()
    }
    drawTabs()
    drawList()
    problems()
    preview()
  }
  if (dirty(file)) ask('Discard changes?', 'Discard', [],close,'Unsaved changes to '+file.path+' will be lost.')
  else close()
}
function blank() {
  current = null
  intelligence.changed(null)
  $('editor').hidden = true
  $('empty').hidden = false
  $('crumbs').textContent = $('language').textContent = ''
}
// Queue overlapping save requests so the next snapshot uses the revision
// returned by the previous write. Keep rejections visible to each caller.
let saves = Promise.resolve()
async function saveAll(files = modified()) {
  const key = project.key
  const task = saves.then(() => saveBatch(key,files))
  saves = task.catch(() => {})
  return task
}
async function saveBatch(key,files) {
  if (key !== project.key) return
  const batch = files.filter(f=>f && tabs.get(f.path)===f && dirty(f))
    .map(file=>({file,path:file.path,text:file.text,revision:file.revision}))
  let count = 0, target
  try {
    // Check the entire batch before writing. Workspace.save checks revisions
    // again under its writer lock to catch races after this read.
    if (batch.length > 1) for (const {path,revision} of batch) {
      target = path
      if (project.key !== key) return
      if ((await api('read',{path})).revision !== revision) {
        throw new Error('Changed on disk. Review your edits before saving again.')
      }
    }
    for (const {file,path,text,revision} of batch) {
      target = path
      if (project.key !== key) return
      if (tabs.get(path) !== file || file.text !== text) throw new Error('Tab changed during save. Retry.')
      const saved = await api('save',{path,revision,text:text.replaceAll('\n',file.eol)})
      if (project.key !== key) return
      file.revision = saved.revision
      file.saved = text
      if (path.endsWith('.xml')) { resources.set(path,text); parsedValues.delete(path); resourceStamps.delete(path) }
      count++
    }
  } catch (err) {
    if (project.key !== key) return
    drawTabs()
    if (count) reindex()
    const message = 'Saved '+count+' of '+batch.length+' files. '+target+' — '+err.message
    status(message)
    throw new Error(message)
  }
  drawTabs()
  status(modified().length?'Unsaved changes':'Saved')
  reindex()
  return count
}
async function save(files) {
  const edited = (files || modified()).some(file => file && dirty(file) && buildFile(file.path))
  if (await saveAll(files)) {
    if (edited) refreshModel()
    applySaved()
  }
}
window.addEventListener('beforeunload',event => {
  if (modified().length) { event.preventDefault(); event.returnValue = true }
})

function hit(item) {
  const el = button('',() => openFile(item.path,item.line,item.column,item.length),'hit')
  el.title = item.path+':'+item.line
  const span = node('span')
  span.append(node('b',item.message || item.name || item.text),node('small',basename(item.path)+' · '+item.line))
  el.append(badge(item.path),span)
  return el
}
async function loadFolder(dir) {
  const key = project.key
  const entry = folders.get(dir) || {dirs:[],files:[],next:0}
  if (entry.loading || entry.next === null) return
  entry.loading = true
  folders.set(dir,entry)
  try {
    const page = await api('list',{dir,offset:entry.next})
    if (key !== project.key || folders.get(dir) !== entry) return
    entry.dirs.push(...page.dirs)
    entry.files.push(...page.files)
    entry.next = page.next
  } finally { entry.loading = false }
  if (panel === 'Project') drawList()
}
function lazyTree() {
  const row = (depth,folder,title,run) => {
    const el = button('',run)
    el.style.paddingLeft = (5+depth*11+(folder?0:18))+'px'
    el.title = title
    return el
  }
  const draw = (name,dir,depth) => {
    const open = !depth || !folded.has(dir)
    const el = row(depth,true,dir || project.name,() => {
      if (!depth) return
      if (folded.has(dir)) { folded.delete(dir); if (!folders.has(dir)) loadFolder(dir).catch(warn) }
      else folded.add(dir)
      drawList()
    })
    const arrow = icon(open?'down':'right')
    arrow.className = 'chevron'
    el.append(arrow,icon('folder'),node('span',name,'truncate'))
    $('list').append(el)
    const entry = folders.get(dir)
    if (!open || !entry) return
    const prefix = dir ? dir+'/' : ''
    for (const child of entry.dirs) {
      // Folders start closed. Opening one loads its first page.
      if (!listed.has(prefix+child)) { listed.add(prefix+child); folded.add(prefix+child) }
      draw(child,prefix+child,depth+1)
    }
    for (const file of entry.files) {
      const path = prefix+file
      const item = row(depth+1,false,path,() => openFile(path))
      item.append(badge(path),node('span',file,'truncate'))
      item.classList.toggle('active',path === current?.path)
      $('list').append(item)
    }
    if (entry.next !== null || entry.loading) {
      const more = row(depth+1,false,'Load more of '+(dir || project.name),() => loadFolder(dir).catch(warn))
      more.append(node('span',entry.loading?'Loading…':'Show more…','truncate'))
      $('list').append(more)
    }
  }
  draw(project.name,'',0)
}
function tree() {
  if (project.partial) return lazyTree()
  const root = new Map()
  for (const path of project.files) {
    const parts = path.split('/')
    let parent = root
    for (const part of parts.slice(0,-1)) {
      if (!parent.has(part)) parent.set(part,new Map())
      parent = parent.get(part)
    }
    parent.set(parts.at(-1),path)
  }
  function draw(name,entry,depth,key) {
    const folder = entry instanceof Map
    while (folder && depth && entry.size === 1 && [...entry.values()][0] instanceof Map) {
      const [child,nested] = [...entry][0]
      name += '/'+child
      entry = nested
    }
    const el = button('',() => {
      if (!folder) return openFile(entry)
      if (folded.has(key)) folded.delete(key)
      else folded.add(key)
      drawList()
    })
    el.style.paddingLeft = (5+depth*11+(folder?0:18))+'px'
    if (folder) {
      const arrow = icon(folded.has(key)?'right':'down')
      arrow.className = 'chevron'
      el.append(arrow,icon('folder'))
    } else {
      el.append(badge(entry))
      el.classList.toggle('active',entry === current?.path)
    }
    el.title = folder?key:entry
    el.append(node('span',name,'truncate'))
    $('list').append(el)
    if (folder && !folded.has(key)) for (const [child,sub] of [...entry].sort((a,b) =>
        Number(b[1] instanceof Map)-Number(a[1] instanceof Map) || a[0].localeCompare(b[0]))) {
      draw(child,sub,depth+1,key+'/'+child)
    }
  }
  draw(project.name,root,0,project.name)
}
function drawList() {
  const list = $('list'), q = $('query').value
  const id = ++lookup
  clearTimeout(searchTimer)
  list.replaceChildren()
  if (panel === 'Project') tree()
  if (panel === 'Symbols') {
    const symbols = (current?.info?.symbols || []).map(s => ({...s,path:current.path}))
    const results = [...symbols,...index.symbols.filter(s => known(s.path))]
      .filter(s => s.name.toLowerCase().includes(q.toLowerCase()))
    list.append(hint('Current file & Android resources'),...results.slice(0,300).map(hit))
    if ($('side').hidden || results.length >= 300) return
    const key = project.key
    searchTimer = setTimeout(async () => {
      const edits = Object.fromEntries(modified().filter(f=>/\.(java|kt)$/.test(f.path)).map(f=>[f.path,f.text]))
      try {
        // Only the first resource symbols of a huge project are held here.
        if (index.truncated && q) {
          const more = await api('index',{query:q})
          if (id !== lookup || key !== project.key) return
          const seen = new Set(results.map(s => s.path+':'+s.line+':'+s.name))
          const extra = more.symbols.filter(s => !seen.has(s.path+':'+s.line+':'+s.name)).slice(0,300-results.length)
          results.push(...extra)
          list.append(...extra.map(hit))
          if (results.length >= 300) return
        }
        const {symbols} = await api('code',{action:'symbols',edits,query:q})
        if (id !== lookup || key !== project.key) return
        const matches = symbols.filter(s => s.path !== current?.path && s.name.toLowerCase().includes(q.toLowerCase()))
        if (matches.length) list.append(hint('Project declarations'),...matches.slice(0,300-results.length).map(hit))
      } catch (error) {
        if (id === lookup && key === project.key) list.append(hint(error.message))
      }
    },120)
  }
  if (panel === 'Search') {
    if (!q) return list.append(hint('Search project files, including unsaved tabs.'))
    searchTimer = setTimeout(async () => {
      const edits = Object.fromEntries(modified().map(f=>[f.path,f.text]))
      const hits = [], key = project.key
      let skipped = 0, cursor
      // A large project is searched in steps. Matches appear as they are found.
      do {
        const step = await api('search',{query:q,edits,...(cursor ? {cursor,found:hits.length} : {})})
        if (id !== lookup || key !== project.key) return
        hits.push(...step.hits)
        skipped += step.skipped
        cursor = step.next
        list.replaceChildren(hint(hits.length+(hits.length===200?'+':'')+' matches'+(skipped?' · '+skipped+' skipped':'')+
          (cursor?' · searching…':'')),...hits.map(hit))
      } while (cursor && hits.length < 200)
    },project.files.length < 100 && !project.partial ? 60 : 150)
  }
}
function showSide(name, toggle = false) {
  $('side').hidden = toggle && panel === name && !$('side').hidden
  panel = name
  $('sideTitle').textContent = name
  $('query').hidden = name === 'Project'
  $('query').value = ''
  $('query').placeholder = name === 'Search'?'Search in project':'Filter symbols'
  if (!$('query').hidden) $('query').focus()
  for (const b of all('[data-side]')) b.classList.toggle('active',b.dataset.side === name && !$('side').hidden)
  drawList()
}
$('query').oninput = drawList
for (const b of all('[data-side]')) b.onclick = () => showSide(b.dataset.side,true)

function layouts() { return project.files.filter(p => /res\/layout[^/]*\/.*\.xml$/.test(p)) }
function showPreview(show) {
  if (show) endScreen()
  $('design').hidden = !show
  $('togglePreview').classList.toggle('active',show)
  if (show) { preview(); if (!qualifiedReady && project?.root && !refreshing) refresh().catch(warn) }
}
$('togglePreview').onclick = $('hidePreview').onclick = () => showPreview($('design').hidden)
$('layout').onchange = () => openFile($('layout').value)
function preview() {
  if ($('design').hidden) return
  const compose = current?.info?.compose
  $('designTitle').textContent = compose?'Compose preview':'Layout preview'
  $('layout').hidden = !!compose || !layout
  if (!compose && !layout) return $('preview').replaceChildren(hint('Open a Compose source file or an Android XML layout.'))
  const values = Object.create(null)
  const entries = [...resources].sort((a,b)=>(resRank(a[0])-resRank(b[0])) || 0)
  for (const [path,saved] of entries) {
    const xml = tabs.get(path)?.text ?? saved
    const kind = resDir(path)?.[1]
    if (kind === 'drawable') values['@drawable/'+basename(path).slice(0,-4)] ??= xml
    if (kind === 'layout') values['@layout/'+basename(path).slice(0,-4)] ??= xml
    if (kind !== 'values') continue
    const stamp = tabs.has(path) ? null : resourceStamps.get(path)
    let parsed = stamp ? parsedValues.get(path) : null
    if (!parsed || parsed.stamp !== stamp) {
      parsed = {stamp, entries: []}
      const doc = new DOMParser().parseFromString(xml,'application/xml')
      for (const child of doc.documentElement.children) {
        const key = '@'+child.tagName+'/'+child.getAttribute('name')
        if (child.tagName === 'style') {
          const style = Object.fromEntries([...child.children].map(i=>[i.getAttribute('name'),i.textContent]))
          style.parent = child.getAttribute('parent')
          parsed.entries.push([key,style])
        } else parsed.entries.push([key,child.textContent])
      }
      if (stamp) {
        parsedValues.delete(path); parsedValues.set(path,parsed)
        let total = [...parsedValues.values()].reduce((n,v)=>n+v.entries.length,0)
        while (parsedValues.size > 100 || total > 10000) {
          const [oldest,value] = parsedValues.entries().next().value
          total -= value.entries.length; parsedValues.delete(oldest)
        }
      }
    }
    for (const [key,value] of parsed.entries) if (!(key in values)) values[key] = value
  }
  if (compose) renderComposePreview($('preview'),compose,values)
  else renderPreview($('preview'),tabs.get(layout)?.text ?? resources.get(layout) ?? '',values)
}
function known(path) { return project.partial || paths.has(path) }
function adopt(info) {
  project = info
  paths = new Set(info.files)
  folders = new Map()
  listed = new Set()
  if (info.partial) loadFolder('').catch(warn)
}
async function loadResources(paths, key) {
  let stamps = {}
  try { stamps = (await api('stamps',{paths})).stamps || {} } catch { /* older host: re-read */ }
  if (key !== project.key) return false
  const changed = paths.filter(p => !resources.has(p) || !stamps[p] || resourceStamps.get(p) !== stamps[p])
  const reads = await Promise.allSettled(changed.map(async p=>[p,(await api('read',{path:p})).text]))
  if (key !== project.key) return false
  for (const r of reads) if (r.status === 'fulfilled') {
    resources.set(...r.value)
    if (stamps[r.value[0]]) resourceStamps.set(r.value[0],stamps[r.value[0]])
    else resourceStamps.delete(r.value[0])
    parsedValues.delete(r.value[0])
  }
  return true
}
function refresh() {
  refreshing ??= refreshInner().finally(() => refreshing = null)
  return refreshing
}
async function refreshInner() {
  const key = project.key
  const info = await api('refresh')
  if (key !== project.key) return
  adopt(info)
  drawList()
  reindex()
  const wanted = project.files.filter(p=>p.endsWith('.xml') && resDir(p) && !localized(p)).sort((a,b)=>resRank(a)-resRank(b)).slice(0,100)
  const options = layouts()
  layout = options.includes(layout)?layout:options[0]
  $('layout').replaceChildren(...options.map(p => new Option(basename(p),p)))
  $('layout').value = layout || ''
  if (layout && !wanted.includes(layout)) wanted.push(layout)
  for (const p of [...resources.keys()]) if (!wanted.includes(p)) { resources.delete(p); resourceStamps.delete(p); parsedValues.delete(p) }
  const base = wanted.filter(p=>resRank(p) === 0 || p === layout)
  const qualified = wanted.filter(p=>!base.includes(p))
  if (!await loadResources(base,key)) return
  preview()
  // Qualified folders load lazily after the base preview, and only while it shows.
  if ($('design').hidden) { qualifiedReady = false; return }
  const loadQualified = async () => {
    if (await loadResources(qualified,key)) { qualifiedReady = true; preview() }
  }
  if (qualifiedReady) await loadQualified()
  else loadQualified().catch(warn)
}
$('refresh').onclick = refresh

function ask(title, submit, fields, action, message) {
  $('title').textContent = title
  $('submit').textContent = submit
  $('error').textContent = ''
  $('fields').replaceChildren()
  if (message) $('fields').append(node('p',message))
  for (const [name,label,value] of fields) {
    const field = node('label',label), row = node('div','','actions')
    const input = node(name==='language'?'select':'input')
    if (name==='language') input.append(new Option('Java · XML','java'),new Option('Kotlin · XML','kotlin'))
    Object.assign(input,{name,value,required:true,spellcheck:false})
    row.append(input)
    if (name === 'root' && window.bloodroid) row.append(button('Browse',async e => {
      e.preventDefault()
      const dir = await window.bloodroid.chooseDirectory()
      if (dir) input.value = dir
    }))
    field.append(row)
    $('fields').append(field)
  }
  $('form').onsubmit = async e => {
    e.preventDefault()
    $('submit').disabled = true
    try {
      await action(Object.fromEntries(new FormData($('form'))))
      $('dialog').close()
    } catch (err) { $('error').textContent = err.message }
    finally { $('submit').disabled = false }
  }
  $('dialog').showModal()
}
$('cancel').onclick = () => $('dialog').close()
$('project').onclick = () => $('menu').hidden = !$('menu').hidden
document.addEventListener('click',e => { if (!e.target.closest('#project')) $('menu').hidden = true })
function changeProject(create) {
  if (running) return warn('Wait for the current task to finish.')
  const fields = create ? [['name','App name','Orbit'],['package','Application ID','com.example.orbit'],['language','Language','java']]:[]
  fields.push(['root',create?'New or empty directory':'Project directory',create?project.projects+'/Orbit':project.root || project.projects])
  ask(create?'New Android project':'Open project',create?'Create project':'Open',fields,
    async args => loadProject(await api(create?'create':'open',args)),
    modified().length?'Switching projects will discard unsaved edits.':create?'Focus timer · Install missing build tools in Studio setup.':null)
  if (create) {
    const inputs = $('form').elements
    let folder = inputs.root.value, appId = inputs.package.value
    inputs.namedItem('name').oninput = e => {
      const name = e.target.value.trim().replace(/[^a-zA-Z0-9_-]/g,'') || 'Orbit'
      if (inputs.root.value===folder) inputs.root.value = folder = project.projects+'/'+name
      if (inputs.package.value===appId) inputs.package.value = appId = 'com.example.'+name.toLowerCase().replace(/-/g,'_').replace(/^[^a-z]/,'app$&')
    }
  }
}
$('newProject').onclick = $('startNew').onclick = $('welcomeNew').onclick = () => changeProject(true)
$('openProject').onclick = $('startOpen').onclick = $('welcomeOpen').onclick = () => changeProject(false)
$('addFile').onclick = $('newFile').onclick = () => ask('New file','Create',[['path','Project-relative path','']],async ({path})=>{
  await api('save',{path,text:''})
  await refresh()
  await openFile(path)
})
$('save').onclick = () => save([current])
$('saveAll').onclick = () => save()
$('position').onclick = () => ask('Go to line','Go',[['line','Line number','1']],({line})=>editor.goTo(Number(line)||1))
async function loadProject(info) {
  intelligence.reset()
  terminal.reset()
  vcs.reset()
  ++generation
  ++scan
  indexing()
  clearTimeout(analysisTimer)
  wireless.close()
  profiler.reset()
  endScreen()
  project = info
  paths = new Set(info.files || [])
  debugSession.reset()
  folders = new Map()
  listed = new Set()
  $('home').hidden = !!info.root
  document.body.classList.toggle('starting',!info.root)
  if (!info.root) return setup.welcome()
  refreshDevices()
  trusted = compilerTrusted = false
  model = null
  drawModel()
  setApplyOnSave(false)
  tabs.clear()
  resources.clear(); parsedValues.clear(); resourceStamps.clear(); qualifiedReady = false
  folded.clear()
  layout = null
  logs = {}
  lintFound = new Map()
  tests?.reset()
  index = {symbols:[],diagnostics:[]}
  blank()
  drawTabs()
  showTool(null)
  $('projectName').textContent = project.name
  $('project').title = project.root
  document.title = project.name+' — Bloodroid Studio'
  showSide('Project')
  showPreview((!!layouts().length || info.files.some(p=>p.endsWith('.kt'))) && innerWidth > 950)
  await refresh()
  if (project.key !== info.key) return
  const main = project.files.find(p=>/MainActivity\.(java|kt)$/.test(p))
  const first = layout || main || project.files.find(p=>/\.(java|kt|xml)$/.test(p)) || project.files[0]
  if (main && main !== first) await openFile(main)
  if (project.key !== info.key) return
  if (first) await openFile(first)
  status('Ready')
  refreshModel()
}
let screenSession, bootTimer, deviceQuery = 0
const profiler = createProfiler({api,node,button,warn,getSerial:()=>$('device').value})
const wireless = createWireless({api,refreshDevices})
// The debugger is loaded the first time it is used. A project with saved
// breakpoints uses it at once, so the gutter shows them.
let debugCore = null, debugLoad = null
const debugSaved = () => {
  try { return JSON.parse(localStorage.getItem('bloodroid.debug:' + project?.root) || '{}').items?.length > 0 }
  catch { return false }
}
const debugReady = () => debugLoad ||= import('./debugger.js').then(m => {
  debugCore = m.createDebugger({
    api,node,button,icon,warn,status,editor,openFile,tabs,execute,
    getProject:()=>project,getCurrent:()=>current,getPaths:()=>paths,
    reveal:()=>{ if (tool !== 'Debug') showTool('Debug') },onEnd:applyHeld
  })
  debugCore.reset()
  return debugCore
})
const debugSession = {
  active:() => !!debugCore?.active(),
  key:e => !!debugCore?.key(e),
  end:result => debugCore?.end(result),
  begin:async () => (await debugReady()).begin(),
  shifted:(...a) => debugCore?.shifted(...a),
  toggle:(...a) => debugReady().then(d => d.toggle(...a)),
  mount(output) {
    if (debugCore) return debugCore.mount(output)
    debugReady().then(d => { if (tool === 'Debug' && output.isConnected) d.mount(output) })
  },
  reset() {
    if (debugCore) debugCore.reset()
    else if (debugSaved()) debugReady()
  },
  opened() {
    if (debugCore) return debugCore.opened()
    editor.setBreakpoints(new Map(), /\.(kt|java)$/.test(current?.path || ''))
    if (debugSaved()) debugReady().then(d => d.opened())
  }
}
function endScreen() {
  screenSession?.close()
  screenSession = null
}
function viewScreen() {
  const serial = $('device').value
  if (!serial) return warn('Select a connected device first.')
  endScreen()
  showPreview(false)
  $('source').textContent = $('device').selectedOptions[0].text
  screenSession = openMirror({$,api,warn,serial,key:project.key})
}
$('closeScreen').onclick = () => { endScreen(); showPreview(!!layout) }
$('device').onchange = () => {
  delete $('device').dataset.unselected
  endScreen()
  if (['Devices','Build','Profiler'].includes(tool)) showTool(tool)
}

async function virtual(action) {
  if (running) return warn('Wait for the current task to finish.')
  if (action==='start') {
    const tools = await api('tools')
    if (!tools.guest || !tools.runnerAvailable) return setup.open('guest')
  }
  if (action==='stop' && screenSession?.serial==='@studio') endScreen()
  await api('virtual',{action})
  await refreshDevices()
}
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && tool==='Devices') refreshDevices()
})
// Files changed by other programs are picked up when the window returns.
// Unchanged files are verified by their stamps and never read again.
window.addEventListener('focus',() => {
  if (!project?.root) return
  if ($('indexing').hidden) reindex().catch(warn)
  refreshModel()
})
async function refreshDevices() {
  const id = ++deviceQuery
  clearTimeout(bootTimer)
  const next = await api('devices')
  if (id!==deviceQuery) return
  const selected = $('device').value
  const starting = inventory.virtual?.state==='starting'
  const state = next.virtual?.state
  if (state==='starting' || tool==='Devices') {
    bootTimer = setTimeout(()=>{
      if (state==='starting' || (tool==='Devices' && !document.hidden)) refreshDevices()
    },3500)
  }
  // Do not replace an unchanged selector or panel under the user's pointer.
  if (JSON.stringify(inventory)===JSON.stringify(next)) return
  inventory = next
  if (starting && state==='ready') status('Virtual device ready')
  if (starting && state==='stopped') status('Virtual device stopped')
  const selector = $('device')
  const ready = next.devices.filter(d=>d.state==='device')
  const labels = new Map()
  for (const d of ready) labels.set(d.model,(labels.get(d.model)||0)+1)
  selector.replaceChildren(...ready.map(d=>{
    const name = d.model && labels.get(d.model)>1 ? d.model+' · '+d.serial : d.model || d.serial
    return new Option(name,d.serial)
  }))
  if (!ready.length) {
    selector.append(new Option(next.adbError?'ADB unavailable':next.devices.length?'Device not ready':'No devices',''))
  }
  if (selected && ready.some(d=>d.serial===selected)) selector.value = selected
  else if (selected || selector.dataset.unselected || ready.length>1) {
    if (ready.length) selector.prepend(new Option('Select device',''))
    selector.value = ''
    selector.dataset.unselected = 'true'
  }
  if (screenSession && screenSession.serial!==$('device').value) endScreen()
  if (tool==='Profiler' && selected!==selector.value) showTool(tool)
  if (tool === 'Devices') showTool(tool)
  if (tool === 'Logcat') logcat?.refresh()
}
// Logcat is loaded when its panel is first opened. Until then it costs
// nothing, and its stream runs only while the panel is on screen.
let logcat, logcatLoading
// The same goes for the tests of the project. Lint problems stay listed until
// the next check of their module or an edit of the file.
let tests, testsLoading, lintFound = new Map()
let stackNames, stackListed
const canOpenFrame = (file,type) => !!project && (project.partial || stackFiles(file,type).length>0)
function stackFiles(file, type) {
  // Source files by name, rebuilt when the project listing changes.
  if (stackListed !== project.files) {
    stackListed = project.files
    stackNames = new Map()
    for (const p of project.files) {
      if (!/\.(kt|kts|java)$/.test(p)) continue
      const name = basename(p)
      if (!stackNames.has(name)) stackNames.set(name,[])
      stackNames.get(name).push(p)
    }
  }
  const dir = type.split('.').slice(0,-1).filter(p=>/^[a-z_]/.test(p)).join('/')
  const hits = stackNames.get(file) || []
  return hits.filter(p=>p.endsWith('/'+dir+'/'+file)).concat(hits)
}
async function openStackFrame(file, type, line) {
  if (!project?.root) return
  const dir = type.split('.').slice(0,-1).filter(p=>/^[a-z_]/.test(p)).join('/')
  const guesses = project.partial ? ['java','kotlin'].map(kind=>'app/src/main/'+kind+'/'+dir+'/'+file) : []
  for (const path of [...stackFiles(file,type),...guesses]) {
    try { return await openFile(path,line) } catch { /* try the next place */ }
  }
  warn(file+' is not part of this project')
}
async function mountLogcat(output) {
  if (!logcat) {
    logcatLoading ??= (async()=>{
      const style = node('link')
      style.rel = 'stylesheet'
      style.href = '/logcat.css'
      document.head.append(style)
      const {createLogcat} = await import('./logcat.js')
      logcat = createLogcat({api,node,button,warn,getProject:()=>project,getSerial:()=>$('device').value,
        getDevices:()=>inventory.devices,openFrame:openStackFrame,canOpen:canOpenFrame})
    })()
    await logcatLoading
  }
  if (tool === 'Logcat' && !output.querySelector('.logcat')) logcat.mount(output)
}
async function mountTests(output) {
  if (!tests) {
    testsLoading ??= (async()=>{
      const style = node('link')
      style.rel = 'stylesheet'
      style.href = '/tests.css'
      document.head.append(style)
      const {createTests} = await import('./tests.js')
      tests = createTests({api,node,button,icon,warn,status,getProject:()=>project,getSerial:()=>$('device').value,
        trust:go=>trusted ? go() : trustBuild('Trust & run',go),save:()=>saveAll(),openFile,openFrame:openStackFrame,
        canOpen:canOpenFrame,onIssues:lintReport})
    })()
    await testsLoading
  }
  if (tool === 'Tests' && !output.querySelector('.tests')) tests.mount(output)
}
function lintReport(module,issues) {
  lintFound.set(module,issues.filter(i=>i.file).map(i=>({path:i.file,line:i.line || 1,column:i.column || 1,
    severity:/error|fatal/i.test(i.severity) ? 'error' : 'warning',message:i.message+' ['+i.id+']',text:tabs.get(i.file)?.saved})))
  problems()
  intelligence.refresh()
}
function lintProblems(path) {
  const found = [...lintFound.values()].flat().filter(i=>!path || i.path === path)
  // Lines move when a checked file is edited.
  return found.filter(i=>{
    const file = tabs.get(i.path)
    if (!file) return true
    i.text ??= file.saved
    return file.text === i.text
  })
}
function showTool(name) {
  if (tool === 'Profiler') profiler.reset()
  if (tool === 'Logcat') logcat?.unmount($('output'))
  if (tool === 'Tests') tests?.unmount($('output'))
  tool = name
  const output = $('output')
  output.hidden = !tool
  output.replaceChildren()
  $('collapse').replaceChildren(icon(tool?'down':'up'))
  for (const b of all('[data-tool]')) b.classList.toggle('active',b.dataset.tool === tool)
  if (!tool) return
  if (tool === 'Terminal') return terminal.mount(output)
  if (tool === 'Problems') return problems()
  if (tool === 'Profiler') return profiler.mount(output)
  if (tool === 'Logcat') return mountLogcat(output).catch(warn)
  if (tool === 'Tests') return mountTests(output).catch(warn)
  if (tool === 'Debug') return debugSession.mount(output)
  const actions = node('div','','actions')
  output.append(actions)
  if (tool === 'Devices') {
    actions.append(button('Refresh devices',refreshDevices,inventory.adbError?'secondary':'primary'))
    actions.append(button('Wireless debugging',()=>wireless.open($('device').value),'secondary'))
    const vm = inventory.virtual, state = vm?.state
    if (mac || windows) {
      actions.append(button('Studio setup',()=>setup.open(),'secondary'))
    } else if (state==='starting' || state==='ready') {
      actions.append(button('Stop virtual device',()=>virtual('stop'),'secondary'))
      output.append(hint(state==='starting'?'Starting Android 9… Software emulation can take several minutes.':'Android 9 · Disposable test device. Stopping discards all changes.'))
    } else {
      actions.append(button('Start virtual device',()=>virtual('start'),'secondary'))
      if (vm?.ok===false) output.append(node('pre',vm.log,'red'))
    }
    if ($('device').value) actions.append(button('View screen',viewScreen,'secondary'))
    const runningAvds = inventory.devices.filter(d=>d.avd && d.state==='device')
    for (const name of inventory.avds) {
      if (!runningAvds.some(d=>d.avd===name)) actions.append(button('Start '+name,()=>execute('emulator',name)))
    }
    for (const {avd,serial} of runningAvds) {
      const label = avd+' · '+serial
      const row = node('div','','actions')
      row.append(node('span',label),button('Connect',()=>execute('emulator-connect',avd,serial)),
        button('Stop emulator',()=>ask('Stop '+avd+'?', 'Stop emulator', [],
          ()=>execute('emulator-stop',avd,serial),
          'This closes '+label+' and all apps running on it. Unsaved changes may be lost.'),'secondary'))
      output.append(row)
    }
    if (inventory.avdHint) output.append(hint(inventory.avdHint))
    if (inventory.emulatorPath) output.append(node('div','Emulator · '+inventory.emulatorPath,'adb-path'))
    if (inventory.adbError) {
      actions.append(button(windows?'Choose Platform Tools':inventory.adbPath?'Repair Platform Tools':'Install Platform Tools',()=>setup.open('adb'),'primary'))
      output.append(hint(inventory.adbError))
    } else if (!inventory.devices.length && inventory.virtual?.state!=='starting') {
      output.append(hint('No phone detected. Unlock your phone, enable USB debugging in Developer options and reconnect with a USB data cable.'))
    }
    if (!$('device').value && inventory.devices.some(d=>d.state==='device')) {
      output.append(hint('Select a device in the toolbar before continuing. Check its serial number.'))
    }
    const guidance = {
      unauthorized:'Unlock the phone and allow USB debugging if you trust this computer. Check its RSA fingerprint.',
      offline:'Reconnect the USB cable, toggle USB debugging and refresh.',
      'no permissions':'Check USB access permissions and your system’s Android udev rules.'
    }
    for (const d of inventory.devices) {
      const serial = d.serial==='@studio'?'127.0.0.1:15555':d.serial
      const label = [d.model,serial,d.state==='device'?'Connected':d.state].filter(Boolean).join(' · ')
      output.append(hint([label,guidance[d.state]].filter(Boolean).join(' — ')))
    }
    if (inventory.adbPath) output.append(node('div','ADB · '+inventory.adbPath,'adb-path'))
    for (const msg of inventory.errors) if (msg!==inventory.adbError) output.append(hint(msg))
  }
  if (tool === 'Build') {
    actions.append(button('Build APK',()=>execute('build')))
    if (variants().length) actions.append(button('Build App Bundle',()=>execute('bundle'),'secondary'))
    if ($('device').value) actions.append(button('Apply changes',()=>execute('apply'),'secondary'))
    if ($('device').value) actions.append(button('View screen',viewScreen,'secondary'))
  }
  output.append(node('pre',logs[tool] || '','log'))
}
function requestDevice() {
  showTool('Devices')
  refreshDevices()
  warn('Select a connected device first.')
}
function trustBuild(label,callback) {
  const key = project.key
  ask('Trust this project?', label, [],() => {
    if (project.key !== key) return
    trusted = true
    callback()
  }, 'Building may access the network and execute scripts in '+project.root+'. Trust also allows compiler checks while editing. This choice lasts until you switch projects or close Studio.')
}
function setApplyOnSave(on) {
  applyOnSave = on
  applyQueued = false
  $('applyOnSave').setAttribute('aria-pressed',on)
  $('applyOnSave').title = on ? 'Stop applying on save' : 'Apply on save (may reinstall and restart the app)'
}
$('applyOnSave').onclick = () => {
  if (applyOnSave) return setApplyOnSave(false)
  if (!$('device').value) return requestDevice()
  if (trusted) return setApplyOnSave(true)
  trustBuild('Trust & apply on save',() => setApplyOnSave(true))
}
// Saves made during a task or a debug session share one Apply when it ends.
function applySaved() {
  if (!applyOnSave) return
  if (running || debugSession.active()) {
    applyQueued = true
    if (!running) status('Saved. Studio applies it when debugging ends.')
  } else if (!$('device').value) warn('Saved. Select a connected device to apply changes.')
  else execute('apply',undefined,undefined,true)
}
function applyHeld() {
  if (!applyQueued) return
  applyQueued = false
  applySaved()
}
async function missingTools() {
  const tools = await api('tools')
  const kotlin = project.partial || project.files.some(p => p.endsWith('.kt'))
  if (!tools.java || (kotlin && !tools.kotlin)) return kotlin ? 'kotlin' : 'java'
}
async function execute(action,avd,emulatorSerial,auto) {
  if (running) return
  const bundle = action === 'bundle'
  const variant = chosenVariant()
  if (action === 'debug' && variant && !variant.debuggable) return warn(variant.name+' cannot be debugged. Select a debuggable build variant.')
  const build = ['run','debug','build','bundle','apply'].includes(action)
  const serial = emulatorSerial || $('device').value
  if (!serial && !['build','bundle','emulator'].includes(action)) return requestDevice()
  if (mac && build && !auto) {
    const key = project.key
    const missing = await missingTools()
    if (key !== project.key || running) return
    if (missing) return setup.open(missing)
  }
  const buildKey = project.key
  if (build && !trusted) return trustBuild('Trust & '+(bundle ? 'build' : action),() => execute(action,avd))
  const emulator = ['emulator','emulator-connect','emulator-stop'].includes(action)
  const destination = emulator ? 'Devices' : ({logcat:'Logcat',debug:'Debug',attach:'Debug'})[action] || 'Build'
  const debugs = destination === 'Debug'
  // Stop leaves the app closed. The others install the held saves themselves.
  if (['run','stop','debug','apply'].includes(action)) applyQueued = false
  let ok = false
  // An open project dialog can switch projects during an automatic Apply.
  const relevant = () => !build || project.key === buildKey
  // An automatic Apply leaves the open panel alone until there is a failure.
  const visible = () => !auto || tool === destination
  document.body.classList.add('busy')
  running = true
  building = build
  for (const b of all('[data-action]')) b.disabled = true
  try {
    // An automatic Apply builds what was saved and leaves other edited tabs alone.
    if (build && !auto) await saveAll()
    if (!relevant()) return
    status(build && serial==='@studio' && !['build','bundle'].includes(action)?'Building and deploying… First install may take several minutes.':action+' in progress…')
    logs[destination] = build?'Building '+(variant?.name || 'debug')+(bundle?' App Bundle…':' APK…'):'Contacting Android tools…'
    // Breakpoints reach the session before the app runs its first line.
    if (debugs) await debugSession.begin()
    if (!relevant()) return
    if (visible()) showTool(destination)
    intelligence.pause()
    const result = await api('execute',{action:bundle?'build':action,serial,trust:trusted,avd,confirm:action==='emulator-stop',
      ...(build && variant && (bundle || variant.name !== model.variants.default) && {variant:variant.name}),...(bundle && {bundle})})
    if (!relevant()) return
    ok = result.ok
    status(ok ? action+' completed' : action+' failed')
    logs[destination] = result.log
    if (debugs) debugSession.end(result)
    if (emulator && result.ok) {
      if (action==='emulator-stop' && screenSession?.serial===serial) endScreen()
      await refreshDevices()
      if (action==='emulator-connect' && inventory.devices.some(d=>d.serial===serial && d.avd===avd && d.state==='device')) {
        $('device').value = serial
        $('device').dispatchEvent(new Event('change'))
      }
    }
    if (!result.ok && result.log.includes('Kotlin tools missing or damaged')) setup.open('kotlin')
    else if (!result.ok && mac && auto) {
      // Only a failed automatic Apply pays for the check a manual build makes first.
      const missing = await missingTools().catch(() => {})
      if (missing && relevant()) setup.open(missing)
    }
  } catch (error) {
    if (!relevant()) return
    status(action+' failed')
    logs[destination] = error.message
    if (debugs) debugSession.end({ok:false,log:error.message})
  } finally {
    running = building = false
    document.body.classList.remove('busy')
    for (const b of all('[data-action]')) b.disabled = false
    if (relevant() && (visible() || !ok)) {
      showTool(destination)
      $('output').scrollTop = $('output').scrollHeight
    }
    applyHeld()
    intelligence.resume()
  }
}
for (const b of all('[data-action]')) b.onclick = () => execute(b.dataset.action)
for (const b of all('[data-tool]')) b.onclick = () => {
  showTool(tool === b.dataset.tool?null:b.dataset.tool)
  if (tool === 'Devices') refreshDevices()
}
$('collapse').onclick = () => showTool(tool?null:'Problems')
$('showDevices').onclick = () => { showTool('Devices'); refreshDevices() }
document.addEventListener('keydown',e=>{
  if (e.defaultPrevented || document.querySelector('dialog[open]') || !project?.root) return
  const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase()
  if (mod && key === 's') save(e.shiftKey?modified():[current])
  else if (mod && key === 'f' && e.shiftKey) showSide('Search')
  else if (mod && key === 't') showSide('Symbols')
  else if (mod && key === 'g') $('position').click()
  else if (mod && key === 'b') execute('build')
  else if (mod && key === 'w' && current) closeTab(current)
  else if (key === 'f5') execute(e.shiftKey?'debug':'run')
  else if (debugSession.key(e)) {}
  else if (e.altKey && key === '1') showSide('Project',true)
  else if (key === 'escape') { $('menu').hidden = true; showTool(null) }
  else return
  e.preventDefault()
})
loadProject(await api('info'))
