// Start the real welcome page, preload and native workers in a clean profile.
const { app, dialog } = require('electron')
const { once } = require('node:events')
const path = require('node:path')
const fs = require('node:fs')
const root = process.env.STUDIO_SMOKE_ROOT
const installed = path.resolve(process.env.STUDIO_SMOKE_APP)
const project = path.join(root, 'Orbit Project')
const apk = path.join(project, 'app/build/outputs/apk/debug/app-debug.apk')
// Start without the runner's JDK or SDK hints. Stand in for the human
// directory choices, then exercise the real validation and persistence.
const jdk = process.env.JAVA_HOME
const sdk = process.env.ANDROID_HOME
for (const key of ['JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'BS_WIN_BUILD_TOOLS', 'BS_ANDROID_JAR']) delete process.env[key]
process.env.LOCALAPPDATA = path.join(root, 'profile')
dialog.showOpenDialog = async (_win, {title}) => {
  console.log('Native dialog', title)
  if (title.includes('trusted Android Platform Tools')) return {filePaths:[path.join(sdk, 'platform-tools')]}
  if (title.includes('trusted JDK')) return {filePaths:[jdk]}
  if (title.includes('trusted Android SDK')) return {filePaths:[sdk]}
  throw new Error('Unexpected dialog ' + title)
}
fs.unlinkSync(apk)
fs.symlinkSync(path.join(root, 'profile'), path.join(project, 'linked'), 'junction')
app.setPath('userData', path.join(root, 'profile'))
app.getAppPath = () => installed
dialog.showErrorBox = (title, message) => console.error(title, message)
dialog.showMessageBox = async (_window, options) => ({
  response: options.message === 'Open a local terminal in this project?' && options.detail.endsWith(project) ? 1 : 0
})
setTimeout(() => { console.error('Windows startup timed out'); app.exit(1) }, 120000)
app.once('browser-window-created', async (_event, window) => {
  try {
    const web = window.webContents
    await Promise.all([once(window, 'show'), once(web, 'did-finish-load')])
    await web.executeJavaScript(`new Promise(resolve => {
      const ready = () => {
        if (!document.querySelector('#home').hidden && document.querySelector('#homeList .option')) resolve(true)
        else requestAnimationFrame(ready)
      }
      ready()
    })`)
    console.log('Studio welcome with native router and tools', {
      startupMs: Math.round(process.uptime() * 1000),
      workingSetKiB: app.getAppMetrics().reduce((sum, proc) => sum + proc.memory.workingSetSize, 0)
    })
    const timings = await web.executeJavaScript(`(${editAndBuild})(${JSON.stringify(project)})`)
    console.log('Windows IDE open, edit, save, stale and unsafe path rejection, trusted build', timings, {
      apkBytes: fs.statSync(apk).size,
      workingSetKiB: app.getAppMetrics().reduce((sum, proc) => sum + proc.memory.workingSetSize, 0)
    })
    await web.executeJavaScript(`(${terminalSmoke})()`)
    console.log('ConPTY trusted shell, resize, project working directory, arithmetic and stop passed')
    app.quit()
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
console.log('Starting extracted application', installed)
require(installed)

// Use production controls and the isolated preload. Delete the first APK
// before starting Electron so a stale direct build cannot satisfy this test.
async function editAndBuild(project) {
  const $ = selector => document.querySelector(selector)
  async function until(step, test, timeout = 12000) {
    const deadline = performance.now() + timeout
    while (!test()) {
      if (performance.now() > deadline) {
        throw new Error([step, ...['#setupError','#jobLog','#components','#status','#error','#toast','#tabs'].map(s => $(s)?.textContent)].join(' | '))
      }
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  if ((await window.bloodroid.request('tools')).java) throw new Error('Expected missing JDK')
  if ((await window.bloodroid.request('tools')).adb) throw new Error('Expected missing ADB')
  $('#homeList [data-setup=adb]').click()
  await until('choose ADB', () => $('#review .primary')?.textContent === 'Choose folder')
  $('#review .primary').click()
  await until('ADB ready', () => $('#components .adb')?.parentElement.querySelector('.ready'))
  const standalone = await window.bloodroid.request('devices')
  if (!standalone.adbPath || standalone.adbError) throw new Error(standalone.adbError || 'Missing standalone ADB')
  $('#components [data-setup=java]').click()
  await until('choose folders', () => $('#review .primary')?.textContent === 'Choose folders')
  $('#review .primary').click()
  await until('Java ready', () => $('#components .java')?.parentElement.querySelector('.ready'))
  if (!(await window.bloodroid.request('tools')).java) throw new Error('Missing JDK after selection')
  const withSDK = await window.bloodroid.request('devices')
  if (withSDK.adbPath !== standalone.adbPath || withSDK.adbError) throw new Error('ADB selection changed')
  $('#closeSetup').click()
  const start = performance.now()
  $('#welcomeOpen').click()
  $('#form [name=root]').value = project
  $('#submit').click()
  await until('open', () => !$('#dialog').open && $('#tabs button[title$="MainActivity.java"]'))
  const path = $('#tabs button[title$="MainActivity.java"]').title
  const info = await window.bloodroid.request('info')
  const key = info.key
  const before = await window.bloodroid.request('read', {key, path})
  $('#tabs button[title$="MainActivity.java"]').click()
  const editor = $('#editor textarea.bs-input')
  await until('editor', () => editor.value.includes('25 * 60'))
  const opened = performance.now()
  editor.value = editor.value.replace('25 * 60', '24 * 60')
  editor.dispatchEvent(new InputEvent('input', {bubbles:true}))
  $('#save').click()
  await until('save', () => !$('#tabs').textContent.includes('●'))
  const after = await window.bloodroid.request('read', {key, path})
  if (after.revision === before.revision || !after.text.includes('24 * 60')) throw new Error('Edit not persisted')
  async function denied(op, args, pattern) {
    try { await window.bloodroid.request(op, {key,...args}) }
    catch (e) { if (pattern.test(e.message)) return; throw e }
    throw new Error('Unexpected workspace access to ' + args.path)
  }
  await denied('save', {path, ...before}, /changed on disk/)
  for (const name of ['../escape.txt','..\\escape.txt','a:b.txt','NUL.txt','build./bad.txt','BUILD/bad.txt','linked/out.txt']) {
    await denied('save', {path:name, text:'unsafe'}, /supported source|writable folder/)
  }
  const created = await window.bloodroid.request('save', {key, path:'notes/é.txt', text:'hello'})
  if (!created.revision) throw new Error('New file failed')
  await denied('save', {path:'notes/é.txt', text:'replace'}, /already exists/)
  await denied('execute', {action:'build'}, /trust/)
  $('[data-action="build"]').click()
  await until('trust', () => $('#dialog').open && $('#title').textContent.includes('Trust'))
  const build = performance.now()
  $('#submit').click()
  await until('build', () => $('#status').textContent === 'build completed', 60000)
  return {openMs:Math.round(opened-start), buildMs:Math.round(performance.now()-build)}
}

async function terminalSmoke() {
  const api = window.bloodroid
  const {key} = await api.request('info')
  const id = await api.terminalStart({key})
  try {
    await api.terminalResize(id, 160, 32)
    async function readUntil(marker) {
      let output = ''
      while (!output.includes(marker)) {
        output += await Promise.race([
          api.terminalRead(id),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Waiting for ' + marker + ': ' + output.slice(-200))), 8000))
        ])
        if (output.length > 65536) throw new Error('Unexpected output from ConPTY')
      }
    }
    await readUntil('Orbit Project>')
    await api.terminalWrite(id, 'set /a 481*7')
    await api.terminalWrite(id, '\r')
    await readUntil('3367')
  } finally {
    await api.terminalStop(id)
  }
}
