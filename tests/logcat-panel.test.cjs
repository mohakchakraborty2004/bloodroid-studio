// The Logcat panel against a model of the worker protocol: what it draws,
// what it asks for and when it stops asking.
const assert = require('node:assert/strict')
const {browserSuite} = require('./browser.cjs')

// Runs in the page. Entries become rows exactly as the worker numbers them.
function model() {
  const m = window.model = {entries:[], rows:[], hits:0, v:1, e:1, base:0, state:'live', query:'', last:'',
    started:[], stopped:[], commands:[], parked:null, saved:[], frames:[], warnings:[], hidden:false,
    devices:[{serial:'phone', state:'device', model:'Pixel 6'}, {serial:'other', state:'device', model:'Pixel 7'},
      {serial:'locked', state:'unauthorized'}],
    project:{root:'/p', key:'k'.repeat(32), files:['app/src/main/java/com/example/orbit/Main.kt', 'lib/src/com/example/Util.java']}}
  const matches = entry => !m.query || (m.query.startsWith('level:error') ? 'EF'.includes(entry.level)
    : (entry.tag + ' ' + entry.text).toLowerCase().includes(m.query.toLowerCase()))
  function index() {
    m.rows = []
    m.hits = 0
    for (const entry of m.entries) {
      if (!matches(entry)) continue
      m.hits++
      const lines = entry.text.split('\n')
      const start = m.rows.length
      lines.forEach((text, i) => {
        const flags = (entry.crash ? 1 : 0) + (/^\s+at |^Caused by: /.test(text) || entry.crash ? 2 : 0) + (i === lines.length - 1 ? 16 : 0)
        m.rows.push({entry, start, row:i ? [i, flags, entry.level, text]
          : [0, flags, entry.level, entry.time, entry.pid, entry.pid, entry.tag, entry.process || '', text]})
      })
    }
  }
  const status = () => ({v:m.v, e:m.e, state:m.state, base:m.base, end:m.base + m.rows.length, entries:m.entries.length,
    hits:m.hits, dropped:0, crashes:m.entries.filter(e => e.crash).length, ...(m.last ? {last:m.last} : {}),
    ...(m.query.includes('mine') ? {mine:'com.example.orbit'} : {})})
  function answer(c) {
    const count = Math.min(128, Math.max(0, c.count || 0)), end = m.base + m.rows.length
    const from = Math.max(m.base, Math.min(end, c.tail ? end - count : c.from || 0))
    return {...status(), from, rows:m.rows.slice(from - m.base, from - m.base + count).map(r => r.row)}
  }
  function release() {
    if (!m.parked) return
    const {resolve, command} = m.parked
    m.parked = null
    resolve(JSON.stringify(answer(command)))
  }
  m.push = entries => {
    m.entries = m.entries.concat(entries)
    m.last = entries.at(-1).time
    index()
    m.v++
    release()
  }
  m.hide = hidden => { m.hidden = hidden; document.dispatchEvent(new Event('visibilitychange')) }
  Object.defineProperty(document, 'hidden', {get:() => m.hidden})
  window.bloodroid = {
    logcatStart: async args => { m.started.push(args); m.parked = null; return m.started.length },
    logcatStop: async id => { m.stopped.push(id); m.parked?.reject(new Error('Logcat closed')); m.parked = null },
    logcatSend: (id, text) => new Promise((resolve, reject) => {
      if (id !== m.started.length || m.stopped.includes(id)) return reject(new Error('Logcat closed'))
      const c = JSON.parse(text)
      m.commands.push(c)
      release()
      if (c.op === 'poll' && c.wait && c.seen === m.v) return void (m.parked = {resolve, reject, command:c})
      let reply = status()
      if (c.op === 'open') {
        m.query = c.query; m.state = c.paused ? 'paused' : 'live'; m.since = c.since
        index(); reply = status()
      } else if (c.op === 'poll') reply = answer(c)
      else if (c.op === 'filter') {
        if (c.query.includes('(')) reply = {error:'Missing closing parenthesis', at:c.query.indexOf('(')}
        else { m.query = c.query; index(); m.e++; m.v++; reply = status() }
      } else if (c.op === 'pause') { m.state = c.on ? 'paused' : 'live'; m.v++; reply = status() }
      else if (c.op === 'clear') { m.entries = []; index(); m.e++; m.v++; reply = status() }
      else if (c.op === 'crash') {
        const starts = m.rows.map((r, i) => r.entry.crash && r.row[0] === 0 ? m.base + i : -1).filter(i => i >= 0)
        const at = m.base + (m.rows[c.row - m.base]?.start ?? (c.row < m.base ? -1 : m.rows.length))
        reply = {...status(), row:(c.back ? starts.filter(i => i < at).at(-1) : starts.find(i => i > at)) ?? -1}
      } else if (c.op === 'entry') {
        const hit = m.rows[c.row - m.base]
        reply = hit ? {row:m.base + hit.start, lines:hit.entry.text.split('\n').length, flags:hit.entry.crash ? 3 : 0,
          level:hit.entry.level, head:[hit.entry.time, hit.entry.pid, hit.entry.pid, hit.entry.tag, hit.entry.process || ''],
          text:hit.entry.text} : {error:'That entry is no longer stored'}
      }
      resolve(JSON.stringify(reply))
    })
  }
}

async function open(page, height = 300) {
  await page.evaluate(model)
  await page.addStyleTag({content:':root{--border:#333;--muted:#999;--red:#f66;--accent:#9af;--surface:#222}' +
    'body{margin:0;background:#191b20;color:#ddd;font:13px sans-serif}[hidden]{display:none!important}'})
  await page.addStyleTag({url:'http://studio.test/logcat.css'})
  await page.evaluate(async height => {
    const {createLogcat} = await import('http://studio.test/logcat.js')
    const m = window.model
    const node = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), {className:cls, textContent:text})
    const button = (text, fn, cls) => Object.assign(node('button', text, cls), {onclick:fn})
    const output = Object.assign(node('div'), {id:'output'})
    output.style.cssText = 'height:' + height + 'px;width:1100px'
    document.body.replaceChildren(output)
    window.panel = createLogcat({node, button, warn:e => m.warnings.push(e.message), getProject:() => m.project,
      getSerial:() => 'phone', getDevices:() => m.devices,
      api:async (op, args) => { if (args.action === 'save') m.saved = args.filters; return {filters:m.saved} },
      openFrame:(file, type, line) => m.frames.push([file, type, line]),
      canOpen:file => m.project.files.some(p => p.endsWith('/' + file))})
    window.panel.mount(output)
  }, height)
  await page.setViewportSize({width:1120, height:height + 40})
  await page.waitForFunction(() => window.model.commands.some(c => c.op === 'poll'))
}

const entries = (from, to, make = i => ({})) => Array.from({length:to - from}, (_, k) => {
  const i = from + k
  return {level:'I', time:'12-31 10:00:' + String(i % 60).padStart(2, '0') + '.' + String(i % 1000).padStart(3, '0'),
    pid:100, tag:'Tag' + i % 5, process:'com.example.orbit', text:'message ' + i, ...make(i)}
})
const texts = page => page.$$eval('.lc-row:not([hidden])', rows => rows.filter(r => r.dataset.row).map(r => r.querySelector('.lc-text').textContent))
const settled = (page, text) => page.waitForFunction(text =>
  [...document.querySelectorAll('.lc-text')].some(el => el.textContent === text), text)

browserSuite('Logcat panel', test => {
  test('50,000 entries are drawn as one screen of rows, wherever the list is scrolled', async page => {
    await open(page)
    await page.evaluate(entries => window.model.push(entries), entries(0, 50000))
    await settled(page, 'message 49999')
    const count = await page.$$eval('.lc-row', rows => rows.length)
    assert.ok(count >= 14 && count <= 18, String(count))
    assert.equal((await texts(page)).at(-1), 'message 49999')
    // Every request is for one screen, never for the log.
    const polls = await page.evaluate(() => window.model.commands.filter(c => c.op === 'poll'))
    assert.ok(polls.every(c => c.count <= 18), JSON.stringify(polls.at(-1)))
    // The last row rests on the bottom edge while following.
    const edge = await page.evaluate(() => {
      const view = document.querySelector('.lc-view').getBoundingClientRect()
      const last = [...document.querySelectorAll('.lc-row')].filter(r => r.dataset.row).at(-1).getBoundingClientRect()
      return [Math.round(view.bottom - last.bottom), document.querySelector('.lc-view').scrollHeight]
    })
    assert.deepEqual(edge, [0, 50000 * 18])
    await page.$eval('.lc-view', view => { view.scrollTop = 0 })
    await settled(page, 'message 0')
    assert.deepEqual((await texts(page)).slice(0, 3), ['message 0', 'message 1', 'message 2'])
    await page.$eval('.lc-view', view => { view.scrollTop = 30000 * 18 + 5 })
    await settled(page, 'message 30000')
    assert.equal((await texts(page))[0], 'message 30000')
    assert.equal(await page.$$eval('.lc-row', rows => rows.length), count)
    // New entries do not move a list that is not following.
    await page.evaluate(entries => window.model.push(entries), entries(50000, 50010))
    await page.waitForFunction(() => /50010 entries/.test(document.querySelector('.lc-state').textContent))
    assert.equal((await texts(page))[0], 'message 30000')
    await page.getByRole('button', {name:'Follow'}).click()
    await settled(page, 'message 50009')
  })

  test('a list too tall to lay out still reaches both ends', async page => {
    await open(page)
    await page.evaluate(() => window.model.push(Array.from({length:600000}, (_, i) => ({level:'I', time:'12-31 10:00:00.000',
      pid:1, tag:'T', text:'message ' + i}))))
    await settled(page, 'message 599999')
    assert.equal(await page.$eval('.lc-view', view => view.scrollHeight), 8000000)
    await page.$eval('.lc-view', view => { view.scrollTop = 0 })
    await settled(page, 'message 0')
    await page.$eval('.lc-view', view => { view.scrollTop = view.scrollHeight })
    await settled(page, 'message 599999')
    await page.$eval('.lc-view', view => { view.scrollTop = Math.round((view.scrollHeight - view.clientHeight) / 2) })
    await page.waitForFunction(() => /^message 29999\d$|^message 3000\d\d$/.test(document.querySelector('.lc-row .lc-text').textContent))
    assert.ok(await page.$$eval('.lc-row', rows => rows.length) <= 18)
  })

  test('an idle stream asks nothing, and a hidden or closed panel stops it', async page => {
    await open(page)
    await page.evaluate(entries => window.model.push(entries), entries(0, 20))
    await settled(page, 'message 19')
    await page.waitForFunction(() => window.model.parked)
    const before = await page.evaluate(() => window.model.commands.length)
    await page.waitForTimeout(700)
    assert.equal(await page.evaluate(() => window.model.commands.length), before)
    assert.deepEqual(await page.evaluate(() => [window.model.started, window.model.stopped]),
      [[{key:'k'.repeat(32), serial:'phone'}], []])
    await page.evaluate(() => window.model.hide(true))
    assert.deepEqual(await page.evaluate(() => window.model.stopped), [1])
    await page.waitForTimeout(200)
    assert.equal(await page.evaluate(() => window.model.started.length), 1)
    await page.evaluate(() => window.model.hide(false))
    await page.waitForFunction(() => window.model.started.length === 2 && window.model.parked)
    // Another device is another stream. An unauthorized one is not offered.
    assert.deepEqual(await page.$$eval('.lc-bar select:first-child option', o => o.map(x => x.value)), ['phone', 'other'])
    await page.selectOption('.lc-bar select:first-child', 'other')
    await page.waitForFunction(() => window.model.started.at(-1).serial === 'other' && window.model.parked)
    assert.deepEqual(await page.evaluate(() => window.model.stopped), [1, 2])
    // No device: nothing runs.
    await page.evaluate(() => { window.model.devices = []; window.panel.refresh() })
    assert.deepEqual(await page.evaluate(() => [window.model.stopped, window.model.started.length]), [[1, 2, 3], 3])
    assert.match(await page.textContent('.lc-state'), /Connect a phone/)
    await page.evaluate(() => { window.model.devices = [{serial:'phone', state:'device'}]; window.panel.refresh() })
    await page.waitForFunction(() => window.model.started.length === 4 && window.model.parked)
    await page.evaluate(() => window.panel.unmount(document.getElementById('output')))
    assert.deepEqual(await page.evaluate(() => [window.model.stopped.at(-1), document.querySelector('.logcat')]), [4, null])
  })

  test('filters are applied in the worker as they are typed, and can be saved', async page => {
    await open(page)
    await page.evaluate(entries => window.model.push(entries), entries(0, 100, i => i % 10 ? {} : {level:'E', tag:'Net', text:'failed ' + i}))
    await settled(page, 'message 99')
    await page.fill('.lc-bar input[type=search]', 'failed')
    await settled(page, 'failed 0')
    assert.deepEqual(await texts(page), Array.from({length:10}, (_, i) => 'failed ' + i * 10))
    assert.deepEqual(await page.evaluate(() => window.model.commands.filter(c => c.op === 'filter')), [{op:'filter', query:'failed'}])
    assert.match(await page.textContent('.lc-state'), /^10 of 100 entries/)
    assert.equal(await page.$$eval('.lc-row.lc-E', rows => rows.length), 10)
    // A query the worker rejects keeps the rows and says where it is wrong.
    await page.fill('.lc-bar input[type=search]', 'tag:(x')
    await page.waitForSelector('.lc-bar input.invalid')
    assert.match(await page.textContent('.lc-state'), /Missing closing parenthesis at character 5/)
    assert.equal((await texts(page)).length, 10)
    await page.fill('.lc-bar input[type=search]', 'package:mine level:error')
    await page.press('.lc-bar input[type=search]', 'Enter')
    await page.waitForFunction(() => /mine = com\.example\.orbit/.test(document.querySelector('.lc-state').textContent))
    assert.equal(await page.$('.lc-bar input.invalid'), null)
    // Save, pick and remove.
    const saved = '.lc-bar select:nth-of-type(2)'
    await page.selectOption(saved, {label:'Save this filter…'})
    await page.fill('.lc-name', 'My errors')
    await page.press('.lc-name', 'Enter')
    await page.waitForFunction(() => window.model.saved.length === 1)
    assert.deepEqual(await page.evaluate(() => window.model.saved), [{name:'My errors', query:'package:mine level:error'}])
    await page.fill('.lc-bar input[type=search]', '')
    await settled(page, 'message 99')
    await page.selectOption(saved, {label:'My errors'})
    await page.waitForFunction(() => window.model.query === 'package:mine level:error')
    assert.equal(await page.inputValue('.lc-bar input[type=search]'), 'package:mine level:error')
    await page.selectOption(saved, {label:'Remove “My errors”'})
    await page.waitForFunction(() => window.model.saved.length === 0)
  })

  test('a missing crash notice survives new rows, then restores the latest count', async page => {
    await page.clock.install({time:new Date('2026-01-01T00:00:00Z')})
    await open(page)
    await page.clock.pauseAt(new Date('2026-01-01T00:01:00Z'))
    const state = () => page.textContent('.lc-state')
    for (const [i, direction, notice] of [[0, '↑', 'No earlier crash.'], [1, '↓', 'No later crash.']]) {
      await page.getByRole('button', {name:direction + ' Crash'}).evaluate(button => button.click())
      assert.equal(await state(), notice)
      await page.evaluate(rows => window.model.push(rows), entries(i, i + 1))
      await page.clock.fastForward(1999)
      assert.equal((await texts(page)).at(-1), 'message ' + i)
      assert.equal(await state(), notice)
      await page.clock.fastForward(1)
      assert.equal(await state(), (i + 1) + ' entries')
    }
  })

  test('crashes stand out, stack frames open the editor, and an entry opens whole', async page => {
    await open(page)
    const trace = 'FATAL EXCEPTION: main\njava.lang.IllegalStateException: boom\n\tat com.example.orbit.Main.run(Main.kt:42)\n' +
      '\tat android.os.Handler.dispatchMessage(Handler.java:106)\n\tat com.example.Util$Inner.call(Util.java:7)'
    await page.evaluate(([a, crash, b]) => window.model.push([...a, crash, ...b, {...crash, time:'12-31 11:00:00.000'}, ...a]),
      [entries(0, 40), {level:'E', time:'12-31 10:30:00.000', pid:7, tag:'AndroidRuntime', process:'com.example.orbit', text:trace, crash:true},
        entries(40, 80)])
    await settled(page, 'message 39')
    assert.match(await page.textContent('.lc-state'), /2 crashes/)
    await page.getByRole('button', {name:'↑ Crash'}).click()
    await page.waitForSelector('.lc-row.lc-crash.lc-selected')
    assert.equal(await page.$eval('.lc-row.lc-selected .lc-text', el => el.textContent), 'FATAL EXCEPTION: main')
    assert.equal(await page.$eval('.lc-row.lc-selected .lc-time', el => el.textContent), '12-31 11:00:00.000')
    await page.getByRole('button', {name:'↑ Crash'}).click()
    await page.waitForFunction(() => document.querySelector('.lc-row.lc-selected .lc-time')?.textContent === '12-31 10:30:00.000')
    assert.equal(await page.$$eval('.lc-row.lc-crash', rows => rows.length), 5)
    assert.ok(await page.$eval('.lc-row.lc-crash', row => getComputedStyle(row).backgroundColor !== getComputedStyle(row.parentNode).backgroundColor))
    await page.getByRole('button', {name:'↑ Crash'}).click()
    await page.waitForFunction(() => /No earlier crash/.test(document.querySelector('.lc-state').textContent))
    // Only frames of this project are links.
    assert.deepEqual(await page.$$eval('.lc-view .lc-frame', links => links.map(a => a.textContent)), ['Main.kt:42', 'Util.java:7'])
    await page.click('.lc-view .lc-frame')
    assert.deepEqual(await page.evaluate(() => window.model.frames), [['Main.kt', 'com.example.orbit.Main', 42]])
    assert.equal(await page.$('.lc-detail:not([hidden])'), null)
    // A row opens its whole entry beside the list.
    await page.click('.lc-row.lc-crash .lc-time')
    await page.waitForSelector('.lc-detail:not([hidden])')
    assert.equal(await page.textContent('.lc-detail-text'), trace)
    assert.match(await page.textContent('.lc-detail-head'), /Error · AndroidRuntime.*pid 7.*com\.example\.orbit/)
    await page.click('.lc-detail .lc-frame:last-of-type')
    assert.deepEqual(await page.evaluate(() => window.model.frames.at(-1)), ['Util.java', 'com.example.Util$Inner', 7])
    await page.getByRole('button', {name:'Close'}).click()
    assert.equal(await page.$('.lc-detail:not([hidden])'), null)
    // Device text is never markup.
    await page.evaluate(() => window.model.push([{level:'W', time:'12-31 12:00:00.000', pid:1, tag:'<b>x</b>', text:'<img src=x onerror=alert(1)>'}]))
    await page.getByRole('button', {name:'Follow'}).click()
    await settled(page, '<img src=x onerror=alert(1)>')
    assert.equal(await page.$('.lc-view img, .lc-view b'), null)
  })

  test('pause and clear are worker commands, and cleared rows stay cleared', async page => {
    await open(page)
    await page.evaluate(entries => window.model.push(entries), entries(0, 30))
    await settled(page, 'message 29')
    await page.getByRole('button', {name:'Pause'}).click()
    await page.getByRole('button', {name:'Resume'}).waitFor()
    assert.match(await page.textContent('.lc-state'), /Paused/)
    assert.deepEqual(await page.evaluate(() => window.model.commands.filter(c => c.op === 'pause')), [{op:'pause', on:true}])
    await page.getByRole('button', {name:'Resume'}).click()
    await page.getByRole('button', {name:'Pause'}).waitFor()
    const last = await page.evaluate(() => window.model.last)
    await page.getByRole('button', {name:'Clear'}).click()
    await page.waitForFunction(() => /^0 entries/.test(document.querySelector('.lc-state').textContent))
    assert.deepEqual(await texts(page), [])
    // Reopening the panel asks the device only for what came after.
    await page.evaluate(() => { const o = document.getElementById('output'); window.panel.unmount(o); window.panel.mount(o) })
    await page.waitForFunction(() => window.model.started.length === 2 && window.model.parked)
    assert.equal(await page.evaluate(() => window.model.commands.filter(c => c.op === 'open').at(-1).since), last)
  })
})
