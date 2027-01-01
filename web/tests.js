// Tests and Android Lint of the open project. The native tester reads the test
// sources, builds and runs them in its own process and keeps every result.
// This panel draws them, asks for news only while a run is going, and holds
// no timer otherwise.
const marks = {passed:'✓',failed:'✕',skipped:'–',running:'…'}
const frame = /^(\s*at (?:[\w.@/ -]+\/)?)([\w.$]+)\.([\w$<>-]+)\(([\w$]+\.(?:java|kt)):(\d+)\)/
// "each[1]" is one run of the method `each`.
const method = name => name.replace(/(?!^)\[.*$/s,'')

export function createTests({api,node,button,icon,warn,status,getProject,getSerial,trust,save,openFile,openFrame,canOpen = () => true,onIssues}) {
  const view = node('div','','tests')
  const bar = node('div','','tp-bar'), state = node('span','','tp-state')
  const list = node('div','','tp-list'), detail = node('pre','','tp-detail')
  const body = node('div','','tp-body')
  state.setAttribute('role','status')
  list.tabIndex = 0
  list.setAttribute('role','tree')
  list.setAttribute('aria-label','Tests')
  const kind = select('Kind of tests',[['test','Unit tests'],['androidTest','Device tests']])
  const module = select('Module',[])
  const filter = node('input')
  filter.type = 'search'
  filter.placeholder = 'Filter'
  filter.setAttribute('aria-label','Filter tests')
  const run = button('Run all',() => start({}),'primary')
  const again = button('Rerun failed',() => start({failed:true}))
  const stop = button('Stop',() => api('testStop').catch(warn))
  const lint = button('Run Android Lint',() => start({lint:true}))
  lint.title = 'Check this module with the Android Lint version of its plugin'
  bar.append(kind,module,run,again,stop,lint,filter,state)
  body.append(list,detail)
  view.append(bar,body)
  let modules = [], results = new Map(), log = '', selected = '', shut = new Set()
  let active, timer, token = 0, offset = 0, known, frames = 0, issues = []

  function select(label,options) {
    const el = node('select')
    el.setAttribute('aria-label',label)
    el.replaceChildren(...options.map(([value,text]) => new Option(text,value)))
    return el
  }
  kind.onchange = () => { results = new Map(); log = selected = ''; fillModules(); tell(); draw() }
  module.onchange = () => { results = new Map(); log = selected = ''; tell(); draw() }
  filter.oninput = draw

  const files = () => modules.find(m => m.path === module.value)?.[kind.value] || []
  const id = (type,name) => name === undefined ? type : type+'#'+name

  function fillModules() {
    const before = module.value
    const fits = modules.filter(m => kind.value === 'test' || m.android)
    const count = m => m[kind.value].length
    module.replaceChildren(...fits.map(m => new Option(m.path+(count(m) ? '' : ' (no tests)'),m.path)))
    if (fits.some(m => m.path === before)) module.value = before
    else module.value = fits.find(count)?.path ?? fits[0]?.path ?? ''
  }

  async function load() {
    const project = getProject(), mine = ++token
    if (!project?.root) return
    known = project.key
    if (!modules.length) state.textContent = 'Reading tests…'
    const found = await api('testList')
    if (mine !== token || known !== getProject()?.key) return
    modules = found.modules
    fillModules()
    if (!active) tell()
    draw()
  }

  // Result of a class: its worst test. Runs of a parameterized test are
  // rows of their own below the method the source names.
  function verdict(states) {
    for (const s of ['running','failed','passed','skipped']) if (states.includes(s)) return s
    return ''
  }

  function rows() {
    const q = filter.value.trim().toLowerCase(), out = []
    const seen = new Set()
    for (const file of files()) {
      const inner = []
      for (const c of file.classes) {
        const tests = []
        const ran = results.get(c.class) || new Map()
        for (const t of c.tests) {
          tests.push({type:c.class,name:t.name,line:t.line,file:file.file,result:ran.get(t.name)})
        }
        for (const [name,result] of ran) {
          if (c.tests.some(t => t.name === name)) continue
          const parent = tests.findIndex(t => t.name === method(name))
          const row = {type:c.class,name,line:tests[parent]?.line || c.line,file:file.file,result,run:parent >= 0}
          if (parent < 0) tests.push(row)
          else {
            let at = parent+1
            while (tests[at]?.run) at++
            tests.splice(at,0,row)
            tests[parent].group = true
          }
        }
        seen.add(c.class)
        const shown = !q || c.class.toLowerCase().includes(q) ? tests : tests.filter(t => t.name.toLowerCase().includes(q))
        if (shown.length) inner.push({type:c.class,line:c.line,file:file.file,tests:shown})
      }
      if (!inner.length) continue
      out.push({head:file.file,classes:inner.map(c => c.type)})
      for (const c of inner) addClass(out,c)
    }
    // Classes that inherit their tests are not in the sources' list.
    for (const [type,ran] of results) {
      if (seen.has(type) || (q && !type.toLowerCase().includes(q))) continue
      addClass(out,{type,tests:[...ran].map(([name,result]) => ({type,name,result}))})
    }
    return out
  }
  function addClass(out,c) {
    const states = c.tests.map(t => t.result?.status || '').filter(Boolean)
    out.push({...c,state:verdict(states),ms:c.tests.reduce((n,t) => n+(Number(t.result?.ms) || 0),0)})
    if (!shut.has(c.type)) out.push(...c.tests)
  }

  function draw() {
    cancelAnimationFrame(frames)
    frames = requestAnimationFrame(() => {
      if (!view.isConnected) return
      const all = rows(), top = list.scrollTop
      // A module with thousands of tests shows the first ones. The filter finds the rest.
      const shown = all.slice(0,1500)
      list.replaceChildren(...shown.map(row))
      if (shown.length < all.length) list.append(node('div','More tests match. Use the filter.','hint'))
      if (!all.length) list.append(node('div',modules.length ? 'This module has no '+(kind.value === 'test' ? 'unit' : 'device')+' tests.' : '','hint'))
      list.scrollTop = top
      buttons()
      show()
    })
  }

  function row(item) {
    const el = node('div','','tp-row')
    el.setAttribute('role','treeitem')
    const test = item.name !== undefined
    const key = item.head || id(item.type,item.name)
    const s = item.head ? '' : test ? item.result?.status || (item.group ? 'passed' : '') : item.state
    el.classList.add(item.head ? 'tp-file' : test ? 'tp-test' : 'tp-class')
    if (s) el.classList.add('tp-'+s)
    if (key === selected) { el.classList.add('tp-selected'); el.setAttribute('aria-selected','true') }
    if (!item.head) {
      const mark = node('span',item.group ? '' : marks[s] || '○','tp-mark')
      if (s) mark.title = s
      el.append(mark)
    }
    const label = item.head || (test ? item.name : item.type.split('.').at(-1).replaceAll('$','.'))
    const name = node('span',(item.run ? '↳ ' : '')+label,'tp-name')
    name.title = key
    el.append(name)
    const ms = test ? item.result?.ms : item.ms
    if (ms !== undefined && s && s !== 'running' && !item.group) el.append(node('small',seconds(Number(ms))))
    const play = button('',e => {
      e.stopPropagation()
      start(item.head ? {classes:item.classes} : test ? plan([[item.type,item.name]]) : {classes:[item.type]})
    })
    play.append(icon('play'))
    play.title = 'Run '+(item.head ? 'this file' : label)
    play.setAttribute('aria-label',play.title)
    play.disabled = !!active
    if (item.head) el.append(node('small',''))
    el.append(play)
    el.onclick = () => { selected = key; draw() }
    el.ondblclick = () => {
      if (!test && !item.head) { shut.has(item.type) ? shut.delete(item.type) : shut.add(item.type); return draw() }
      if (item.head || item.file) openFile(item.head || item.file,item.line || 1).catch(warn)
    }
    return el
  }
  list.onkeydown = e => {
    const all = rows(), at = all.findIndex(r => (r.head || id(r.type,r.name)) === selected)
    const step = {ArrowDown:1,ArrowUp:-1}[e.key]
    if (step) {
      const next = all[Math.max(0,Math.min(all.length-1,at+step))]
      if (next) selected = next.head || id(next.type,next.name)
      draw()
    } else if (e.key === 'Enter' && all[at]?.file) openFile(all[at].file,all[at].line).catch(warn)
    else return
    e.preventDefault()
  }

  const seconds = ms => ms < 1000 ? ms+' ms' : (ms/1000).toFixed(1)+' s'

  function show() {
    const at = selected.indexOf('#')
    const result = at > 0 && results.get(selected.slice(0,at))?.get(selected.slice(at+1))
    const text = result ? result.trace || result.message || (result.status === 'passed' ? 'Passed' : result.status) : log
    if (detail.textContent === text) return
    const follow = !result && detail.scrollTop+detail.clientHeight >= detail.scrollHeight-24
    detail.replaceChildren()
    for (const line of text.split('\n')) {
      const hit = frame.exec(line)
      if (!hit || !canOpen(hit[4],hit[2])) { detail.append(line+'\n'); continue }
      const link = node('span',hit[4]+':'+hit[5],'tp-frame')
      link.onclick = () => openFrame(hit[4],hit[2],Number(hit[5]))
      const open = hit[0].length-hit[4].length-hit[5].length-2
      detail.append(line.slice(0,open),link,line.slice(hit[0].length-1)+'\n')
    }
    if (follow) detail.scrollTop = detail.scrollHeight
    else if (result) detail.scrollTop = 0
  }

  function failed() {
    const out = []
    for (const [type,ran] of results) for (const [name,r] of ran) if (r.status === 'failed') out.push([type,name])
    return out
  }
  // What to ask for to run these tests. A result whose method the sources do
  // not show, such as a display name or a failed @BeforeAll, runs its class.
  function plan(tests) {
    const names = new Map(files().flatMap(f => f.classes.map(c => [c.class,new Set(c.tests.map(t => t.name))])))
    const classes = new Set(), methods = new Set()
    for (const [type,name] of tests) {
      const real = [name,method(name)].find(n => names.get(type)?.has(n))
      real ? methods.add(id(type,real)) : classes.add(type)
    }
    return {classes:[...classes],methods:[...methods].filter(m => !classes.has(m.slice(0,m.indexOf('#'))))}
  }
  function counts() {
    const n = {passed:0,failed:0,skipped:0}
    for (const ran of results.values()) for (const r of ran.values()) if (r.status in n) n[r.status]++
    return n
  }
  function tell(extra) {
    const n = counts(), ran = n.passed+n.failed+n.skipped
    const text = ran ? [n.failed && n.failed+' failed',n.passed+' passed',n.skipped && n.skipped+' skipped'].filter(Boolean).join(' · ') : ''
    state.textContent = [text,extra].filter(Boolean).join(' · ')
    state.classList.toggle('red',n.failed > 0)
    state.classList.toggle('green',!active && ran > 0 && !n.failed)
  }
  function buttons() {
    const none = !module.value
    run.disabled = lint.disabled = !!active || none
    kind.disabled = module.disabled = !!active
    lint.hidden = modules.find(m => m.path === module.value)?.android === false
    again.disabled = !!active || !failed().length
    stop.disabled = !active
  }

  async function start(what) {
    if (active || !module.value) return
    const set = what.lint ? 'lint' : kind.value
    const serial = getSerial()
    if (set === 'androidTest' && !serial) return warn('Select a connected device first.')
    const {classes = [],methods = []} = what.failed ? plan(failed()) : what
    const all = !classes.length && !methods.length
    if (what.failed && all) return
    trust(async () => {
      if (active) return
      const key = getProject().key
      active = {set,key}
      buttons()
      try {
        await save()
        // A partial run replaces only what it runs again.
        if (!what.lint) {
          for (const name of methods) {
            const at = name.indexOf('#'), ran = results.get(name.slice(0,at)) || new Map()
            for (const n of [...ran.keys()]) if (n === name.slice(at+1) || method(n) === name.slice(at+1)) ran.delete(n)
          }
          for (const type of all ? [...results.keys()] : classes) results.delete(type)
        }
        log = selected = ''
        offset = 0
        issues = []
        await api('testRun',{set,module:module.value,serial,trust:true,classes,methods})
        if (key !== getProject()?.key) return
        status(what.lint ? 'Android Lint is running' : 'Tests are running')
        tell(what.lint ? 'Android Lint…' : 'Building…')
        draw()
        poll()
      } catch (error) {
        active = null
        buttons()
        warn(error)
      }
    })
  }

  async function poll() {
    clearTimeout(timer)
    const job = active
    if (!job) return
    try {
      const news = await api('testState',{from:offset})
      if (job !== active || job.key !== getProject()?.key) return
      offset = news.next
      for (const e of news.events) take(e,job)
      if (news.events.length) draw()
      if (!news.active && !news.more) return finish(job)
      timer = setTimeout(poll,news.more ? 0 : 300)
    } catch (error) {
      if (job !== active) return
      finish(job)
      warn(error)
    }
  }

  function take(e,job) {
    if (e.t === 'log' || e.t === 'error' || e.t === 'out') {
      log += (log && !log.endsWith('\n') ? '\n' : '')+e.text
      // The end of a long output matters most.
      if (log.length > 400000) log = '…\n'+log.slice(-300000)
      if (e.t === 'error') { job.broken = true; selected = '' }
      if (e.t === 'log') tell(e.text.split('\n',1)[0].slice(0,120))
    } else if (e.t === 'start' || e.t === 'end') {
      if (!results.has(e.class)) results.set(e.class,new Map())
      const ran = results.get(e.class)
      ran.set(e.name,e.t === 'start' ? {status:'running'} : e)
      if (e.t === 'end' && e.status === 'failed' && !selected) selected = id(e.class,e.name)
      tell('running')
    } else if (e.t === 'issue') issues.push(e)
    else if (e.t === 'time') job.ms = e.ms
    else if (e.t === 'stopped') job.stopped = true
  }

  function finish(job) {
    active = null
    for (const ran of results.values()) for (const [name,r] of ran) if (r.status === 'running') {
      if (job.stopped) ran.delete(name)
      else ran.set(name,{...r,status:'failed',message:'The run ended before this test did.'})
    }
    const n = counts()
    if (job.set === 'lint') {
      if (!job.broken && !job.stopped) {
        onIssues(module.value,issues)
        log += '\n'+(issues.length ? issues.map(i => (i.file ? i.file+(i.line ? ':'+i.line : '')+' · ' : '')+i.severity+' · '+i.message+' ['+i.id+']').join('\n') : 'No problems found.')
      }
      tell(job.stopped ? 'Lint stopped' : job.broken ? 'Lint could not run' : issues.length+' lint problem'+(issues.length === 1 ? '' : 's'))
      status(job.broken ? 'Android Lint could not run' : 'Android Lint finished')
    } else {
      tell(job.stopped ? 'stopped' : job.broken ? 'the run broke off' : job.ms ? seconds(job.ms) : '')
      status(job.stopped ? 'Tests stopped' : job.broken || n.failed ? 'Tests failed' : 'Tests passed')
    }
    draw()
  }

  return {
    mount(output) {
      output.classList.add('tp-host')
      output.append(view)
      if (known !== getProject()?.key) { modules = []; results = new Map(); log = selected = ''; shut = new Set() }
      draw()
      load().catch(warn)
    },
    unmount(output) { output.classList.remove('tp-host') },
    reset() {
      token++
      clearTimeout(timer)
      active = known = null
      modules = []
      results = new Map()
      log = selected = ''
      tell()
      view.remove()
    },
    busy:() => !!active
  }
}
