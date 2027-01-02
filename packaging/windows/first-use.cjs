// Separate from the uninstrumented packaged launch. Use the extracted app's
// host, preload, workers and web assets with a fresh Electron profile.
const {app, dialog} = require('electron')
const path = require('node:path')
const {once} = require('node:events')
const [root, profile, build, round] = process.argv.slice(2)
app.getAppPath = () => root
app.setPath('userData', profile)
dialog.showErrorBox = (title, message) => console.error(title, message)

// Windows has no tester worker. Feed only the Tests panel a deterministic
// warning and then an empty report. All editor reads go to the real host.
const host = require(path.join(root, 'electron/host.cjs'))
const startHost = host.startHost
let file, runs = 0
host.startHost = (...args) => {
  const studio = startHost(...args)
  return {...studio, async request(op, body) {
    if (op === 'read' && body.path.endsWith('MainActivity.java')) file = body.path
    if (op === 'testList') return {modules:[{path:':app', android:true, test:[], androidTest:[]}]}
    if (op === 'testRun') {
      if (!file || !body.trust || body.set !== 'lint') throw Error('Unexpected lint fixture request')
      runs++
      return {ok:true}
    }
    if (op === 'testState') {
      const issue = {t:'issue', file, line:1, column:1, message:'Fixture warning', severity:'warning', id:'Fixture'}
      return {events:runs === 1 ? [issue] : [], next:1, active:false, more:false}
    }
    if (op === 'save') throw Error('First use must leave the project unchanged')
    return studio.request(op, body)
  }}
}

setTimeout(() => { console.error('Windows first use timed out'); app.exit(1) }, 30000)
app.once('browser-window-created', async (_event, window) => {
  try {
    const web = window.webContents
    await Promise.all([once(window,'show'), once(web,'did-finish-load')])
    await web.executeJavaScript('(' + ready + ')()')
    const readyMs = Math.round(process.uptime() * 1000)
    const timings = await web.executeJavaScript('(' + firstUse + ')()')
    if (build !== 'reference' && runs !== 2) throw Error('Expected both lint fixture results')
    console.log('First use ' + JSON.stringify({build, pair:Number(round), readyMs, ...timings}))
    app.quit()
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
require(path.join(root,'electron/main.cjs'))

async function ready() {
  const end = performance.now() + 15000
  while (document.querySelector('#status').textContent !== 'Ready') {
    if (performance.now() > end) throw Error('Editor never reached Ready')
    await new Promise(requestAnimationFrame)
  }
}

async function firstUse() {
  const $ = selector => document.querySelector(selector)
  const frame = () => new Promise(requestAnimationFrame)
  async function painted(step, condition) {
    const end = performance.now() + 3000
    do {
      await frame()
      if (performance.now() > end) throw Error(step + ' failed: ' + $('#toast').textContent)
    } while (!condition())
    await frame()
  }
  const tab = $('#tabs button[title$="MainActivity.java"]')
  const editor = $('#editor textarea.bs-input')
  const start = performance.now()
  tab.click()
  await painted('Java tab', () => editor.value.includes('24 * 60'))
  const opened = performance.now()
  const original = editor.value
  function input(value) {
    editor.value = value
    const cursor = value.indexOf(' * 60')
    editor.setSelectionRange(cursor, cursor)
    editor.dispatchEvent(new InputEvent('input', {bubbles:true}))
  }
  input(original.replace('24 * 60', '23 * 60'))
  await painted('First edit', () => $('#tabs').textContent.includes('●') &&
    $('#editor .bs-mirror').textContent.includes('23 * 60'))
  const edited = performance.now()
  input(original)
  await painted('Restore edit', () => !$('#tabs').textContent.includes('●'))
  const {key} = await window.bloodroid.request('info')
  const saved = await window.bloodroid.request('read', {key,path:tab.title})
  if (!saved.text.includes('24 * 60')) throw Error('Project changed during first use')
  const result = {tabMs:Math.round(opened-start), editMs:Math.round(edited-opened)}
  const tests = $('[data-tool="Tests"]')
  if (!tests) return result
  const panel = performance.now()
  tests.click()
  const lint = () => [...document.querySelectorAll('.tp-bar button')].find(b => b.textContent === 'Run Android Lint')
  await painted('Tests panel', () => lint() && !lint().disabled && $('.tp-bar select[aria-label=Module]').value)
  result.panelMs = Math.round(performance.now()-panel)
  lint().click()
  await painted('Trust prompt', () => $('#dialog').open && $('#title').textContent.includes('Trust'))
  const submit = performance.now()
  $('#submit').click()
  const warning = () => $('#editor .bs-issue[title*="Fixture warning"]')
  await painted('Lint fixture display', warning)
  result.fixtureMs = Math.round(performance.now()-submit)
  lint().click()
  await painted('Lint fixture removal', () => !warning() && $('.tp-state').textContent.includes('0 lint problems'))
  return result
}
