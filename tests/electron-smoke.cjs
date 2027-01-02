// Run in Electron. Substitute only the dialog responses and the router executable.
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { routerFixture } = require('./router-fixture.cjs')

// On Windows Chromium keeps the profile locked through the quit event.
// Have the parent own and remove it after Electron has exited.
if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-profile-'))
  try {
    const result = require('node:child_process').spawnSync(require('electron'), [__filename], {
      stdio: 'inherit', timeout: 60000,
      env: { ...process.env, TEST_NODE_EXE: process.execPath, TEST_ELECTRON_PROFILE: profile }
    })
    if (result.error) throw result.error
    process.exitCode = result.status ?? 1
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 })
  }
  return
}

const { app, BrowserWindow, dialog } = require('electron')
const profile = process.env.TEST_ELECTRON_PROFILE
const root = fs.mkdtempSync(path.join(profile || os.tmpdir(), 'bloodroid-desktop-'))
app.setPath('userData', profile || root)
app.getAppPath = () => root
fs.mkdirSync(path.join(root, 'web'))
fs.writeFileSync(path.join(root, 'web/index.html'),
  '<title>Studio</title><script type="module" src="/test.js"></script><body>Loading</body>')
fs.writeFileSync(path.join(root, 'web/test.js'), "document.body.innerText = 'Ready'")
fs.mkdirSync(path.join(root, 'build'))
routerFixture(root, `#!/usr/bin/env node
const fs = require('node:fs')
const request = JSON.parse(fs.readFileSync(0, 'utf8'))
if (process.argv[2] === 'info' && !request.greeting) {
  const identity = JSON.stringify({root:process.cwd(),key:'a'.repeat(32)})
  fs.writeFileSync(process.env.BS_SESSION + '/project.json', identity)
  return console.log(identity)
}
if (process.argv[2] === 'mirror') {
  process.stdout.write(Buffer.from([0,0,0,4,1,0,144,1,0,0,128,255,2]))
  setTimeout(() => {}, 60000)
  return
}
if (process.argv[2] === 'shutdown') fs.writeFileSync('shutdown.txt', process.env.BS_SESSION)
console.log(JSON.stringify({argv:process.argv.slice(2),request}))
`, ['info', 'mirror', 'shutdown'])
const terminal = path.resolve(__dirname, '../build/terminal')
if (fs.existsSync(terminal)) fs.copyFileSync(terminal, path.join(root,'build/terminal'))
const selections = ['/tmp/Second project', null]
dialog.showOpenDialog = async (...args) => {
  assert.deepEqual(args.at(-1).properties, ['openDirectory'])
  const file = selections.shift()
  return { canceled: !file, filePaths: file ? [file] : [] }
}
let prompts = 0, confirmations = 0
dialog.showMessageBox = async (win, options) => {
  assert.ok(win.isVisible())
  if (options.buttons[1] === 'Open Terminal') {
    assert.ok(options.detail.endsWith(fs.realpathSync(root)))
    assert.equal(options.cancelId, 0)
    assert.equal(options.defaultId, 0)
    return { response: confirmations++ }
  }
  assert.deepEqual(options.buttons, ['Keep Editing', 'Discard Changes'])
  assert.equal(options.defaultId, 0)
  assert.equal(options.cancelId, 0)
  return { response: prompts++ }
}
dialog.showErrorBox = (title, message) => console.error(title, message)
process.on('unhandledRejection', error => {
  console.error(error)
  for (const window of BrowserWindow.getAllWindows()) window.destroy()
  app.quit()
})

let passed = false
setTimeout(() => { console.error('Desktop test timed out'); app.quit() }, 15000)
app.once('browser-window-created', async (_event, win) => {
  const web = win.webContents
  await Promise.all([once(win, 'show'), once(web, 'did-finish-load')])
  console.log('Electron fixture ready', {
    startupMs: Math.round(process.uptime() * 1000),
    workingSetKiB: app.getAppMetrics().reduce((sum, proc) => sum + proc.memory.workingSetSize, 0)
  })
  const prefs = web.getLastWebPreferences()
  assert.equal(prefs.nodeIntegration, false)
  assert.equal(prefs.contextIsolation, true)
  assert.equal(prefs.sandbox, true)
  const result = await web.executeJavaScript(`(async () => {
    const selected = await window.bloodroid.chooseDirectory()
    const canceled = await window.bloodroid.chooseDirectory()
    const info = await window.bloodroid.request('info', { greeting: 'Hello 🧋' })
    const denied = await window.bloodroid.request('shutdown').then(() => false, () => true)
    const blocked = await fetch('https://example.invalid/').then(() => false, () => true)
    const popup = window.open('/popup') === null
    location.href = '/navigate'
    return [location.href, typeof require, typeof process, Object.keys(window.bloodroid).sort(),
            info, denied, selected, canceled, blocked, popup]
  })()`)
  assert.deepEqual(result, ['app://studio/index.html', 'undefined', 'undefined',
    ['chooseDirectory', 'logcatSend', 'logcatStart', 'logcatStop', 'mirrorRead', 'mirrorStart', 'mirrorStop', 'platform', 'request',
      'terminalRead', 'terminalResize', 'terminalStart', 'terminalStop', 'terminalWrite'], {argv:['info'],request:{greeting:'Hello 🧋'}},
    true, '/tmp/Second project', null, true, true])
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.equal(web.getURL(), 'app://studio/index.html')
  assert.equal(BrowserWindow.getAllWindows().length, 1)
  const start = "bloodroid.mirrorStart({key:'a'.repeat(32),serial:'emulator-5554'})"
  const id = await web.executeJavaScript(start)
  const packet = await web.executeJavaScript(`bloodroid.mirrorRead(${id}).then(({data,key,width,height}) =>
    [data instanceof Uint8Array,...data,key,width,height])`)
  assert.deepEqual(packet, [true,0,128,255,2,true,144,256])
  win.hide()
  await assert.rejects(web.executeJavaScript(`bloodroid.mirrorRead(${id})`), /closed/)
  await assert.rejects(web.executeJavaScript(start), /unavailable/)
  win.show()
  const shell = "bloodroid.terminalStart({key:'a'.repeat(32)})"
  if (process.platform === 'win32') {
    await assert.rejects(web.executeJavaScript(shell), /unavailable on Windows/)
    assert.equal(confirmations, 0)
  } else {
    await assert.rejects(web.executeJavaScript(shell), /cancelled/)
    assert.equal(confirmations, 1)
  }
  if (fs.existsSync(terminal)) {
    const output = await web.executeJavaScript(`(async () => {
      const id = await ${shell}
      try {
        let prompt = ''
        while (!prompt.includes('$ ')) prompt += await bloodroid.terminalRead(id)
        await bloodroid.terminalResize(id, 90, 27)
        await bloodroid.terminalWrite(id, 'stty size; pwd\\n')
        let output = ''
        while (!output.includes('27 90') || !output.includes('bloodroid-desktop-')) {
          output += await bloodroid.terminalRead(id)
        }
        return output
      } finally { await bloodroid.terminalStop(id) }
    })()`)
    assert.ok(output.includes(fs.realpathSync(root)))
    console.log('Blood PTY smoke test passed')
  }
  // A different window with the same preload cannot invoke this window's IPC.
  const other = new BrowserWindow({show:false, webPreferences: {
    sandbox:true, contextIsolation:true, preload:path.resolve(__dirname, '../electron/preload.cjs')
  }})
  await other.loadURL('about:blank')
  try {
    await assert.rejects(other.webContents.executeJavaScript(start), /Untrusted/)
    await assert.rejects(other.webContents.executeJavaScript(shell), /Untrusted/)
    await assert.rejects(other.webContents.executeJavaScript('bloodroid.mirrorRead(1)'), /Untrusted/)
    assert.equal(await other.webContents.executeJavaScript('bloodroid.chooseDirectory()'), null)
    await assert.rejects(other.webContents.executeJavaScript("bloodroid.request('info')"), /Untrusted/)
  } finally {
    other.destroy()
  }
  await web.executeJavaScript(`window.addEventListener('beforeunload', event => {
    event.preventDefault()
    event.returnValue = true
  })`, true)
  const prevented = once(web, 'will-prevent-unload')
  win.close()
  await prevented
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(prompts, 1)
  assert.ok(win.isVisible())
  assert.equal(await web.executeJavaScript('document.body.innerText'), 'Ready')
  passed = true
  win.close()
})
app.on('quit', () => {
  try {
    assert.ok(passed)
    assert.equal(prompts, 2)
    const session = fs.readFileSync(path.join(root, 'shutdown.txt'), 'utf8')
    assert.ok(session && !fs.existsSync(session))
    console.log('Desktop smoke test passed')
  } catch (error) {
    console.error(error)
    process.exit(1)
  } finally {
    if (!profile) fs.rmSync(root, { recursive: true, force: true })
  }
})

require('../electron/main.cjs')
