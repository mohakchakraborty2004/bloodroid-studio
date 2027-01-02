const { app, BrowserWindow, dialog, ipcMain, Menu, protocol } = require('electron')
const { existsSync } = require('node:fs')
const { readFile, realpath } = require('node:fs/promises')
const path = require('node:path')
const { projectPath, startHost } = require('./host.cjs')

// A virtual Linux display can have a card but no GPU render node. Avoid
// loading a software GL driver just to composite the editor on these hosts.
if (process.platform === 'linux' && !app.commandLine.hasSwitch('enable-gpu') &&
    !existsSync('/dev/dri/renderD128') && !existsSync('/dev/nvidia0')) {
  app.disableHardwareAcceleration()
}

let host
let quitting = false
let exitCode = 0

function fail(error) {
  if (quitting || exitCode) return
  exitCode = 1
  dialog.showErrorBox('Bloodroid Studio', error.message)
  if (host) app.quit()
  else app.exit(exitCode)
}

app.on('window-all-closed', () => app.quit())
app.on('will-quit', event => {
  if (!host) return
  event.preventDefault()
  if (quitting) return
  quitting = true
  host.stop().catch(error => console.error(error.message)).finally(() => app.exit(exitCode))
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.quit())

async function chooseDirectory(parent, title = 'Open Android project') {
  const options = { title, properties: ['openDirectory'] }
  const result = await dialog.showOpenDialog(parent, options)
  return result.canceled ? null : result.filePaths[0] ?? null
}

const page = 'app://studio/index.html'
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }
])

const mime = { html:'text/html', js:'text/javascript', css:'text/css', svg:'image/svg+xml' }
const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"

async function asset({ url, method }) {
  const file = /^app:\/\/studio\/([a-z0-9_-]+\.(html|css|js|svg))$/.exec(url)
  if (file && method === 'GET') {
    try {
      const body = await readFile(path.join(app.getAppPath(), 'web', file[1]))
      return new Response(body, { headers: {
        'Content-Type': mime[file[2]] + '; charset=UTF-8',
        'Content-Security-Policy': policy,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer'
      } })
    } catch { /* missing resource */ }
  }
  return new Response(null, { status: 404 })
}

function restrictWindow(win) {
  const web = win.webContents
  const session = web.session
  const deny = event => event.preventDefault()
  web.setWindowOpenHandler(() => ({ action: 'deny' }))
  web.on('will-frame-navigate', deny)
  web.on('will-redirect', deny)
  session.on('will-download', deny)
  session.setPermissionRequestHandler((_web, _permission, respond) => respond(false))
  session.setPermissionCheckHandler(() => false)
  session.setDevicePermissionHandler(() => false)
  session.protocol.handle('app', asset)
  session.webRequest.onBeforeRequest(({ url, resourceType }, respond) => {
    const allowed = resourceType === 'mainFrame' ? url === page :
      resourceType !== 'subFrame' && url.startsWith('app://studio/')
    respond({ cancel: !allowed })
  })
  function trusted(event) {
    const frame = event.senderFrame
    return !win.isDestroyed() && event.sender === web && frame &&
      frame === web.mainFrame && frame.url === page
  }
  function bind(name, handler) {
    ipcMain.handle('bloodroid:' + name, async (event, ...args) => {
      if (!trusted(event)) return { error: 'Untrusted Studio window' }
      try {
        return await handler(...args)
      } catch (error) {
        return { error: error.message }
      }
    })
  }
  const visible = () => !win.isDestroyed() && win.isVisible() && !win.isMinimized()
  const stopMirror = () => host.mirrorStop()
  // Logcat reads the device only while its panel can be seen.
  const stopLogcat = () => host.logcatStop()
  function disconnect() {
    stopMirror()
    stopLogcat()
    host.terminalStop()
  }
  win.on('hide', stopMirror)
  win.on('minimize', stopMirror)
  win.on('hide', stopLogcat)
  win.on('minimize', stopLogcat)
  web.on('did-start-navigation', disconnect)
  web.on('render-process-gone', disconnect)
  web.on('destroyed', disconnect)
  bind('request', async (op, args) => {
    if (process.platform !== 'win32' || op !== 'install' || !['java','adb'].includes(args?.component)) {
      return host.request(op, args)
    }
    // Executable selection must come from the native dialogs. A renderer
    // cannot provide its own executable directory in a setup request.
    if (selecting || !visible()) throw new Error('Finish choosing a folder first')
    selecting = true
    try {
      if (args.component === 'adb') {
        const folder = await chooseDirectory(win, 'Choose a trusted Android Platform Tools folder containing adb.exe')
        if (!folder) return {active:false}
        return host.request('install', {component:'adb', folder:await realpath(folder)})
      }
      const jdk = await chooseDirectory(win, 'Choose a trusted JDK 17 installation')
      if (!jdk) return {active:false}
      const sdk = await chooseDirectory(win, 'Choose a trusted Android SDK with platform 35')
      if (!sdk) return {active:false}
      return host.request('install', {component:'java', jdk:await realpath(jdk), sdk:await realpath(sdk)})
    } finally {
      selecting = false
    }
  })
  bind('mirror-start', args => {
    if (!visible()) throw new Error('Mirror unavailable')
    return host.mirrorStart(args)
  })
  bind('mirror-read', host.mirrorRead)
  bind('mirror-stop', id => {
    if (Number.isSafeInteger(id)) return host.mirrorStop(id)
  })
  bind('logcat-start', args => {
    if (!visible()) throw new Error('Logcat unavailable')
    return host.logcatStart(args)
  })
  bind('logcat-send', host.logcatSend)
  bind('logcat-stop', id => {
    if (Number.isSafeInteger(id)) return host.logcatStop(id)
  })
  bind('terminal-start', args => {
    if (!visible()) throw new Error('Terminal unavailable')
    return host.terminalStart(args, async root => {
      if (!visible()) return false
      const {response} = await dialog.showMessageBox(win, {
        type: 'warning', title: 'Bloodroid Studio',
        message: 'Open a local terminal in this project?',
        detail: 'Commands run with your account permissions. Only continue if you trust this project.\n\n' + root,
        buttons: ['Cancel', 'Open Terminal'], defaultId: 0, cancelId: 0
      })
      return response === 1 && visible()
    })
  })
  bind('terminal-read', host.terminalRead)
  bind('terminal-write', host.terminalWrite)
  bind('terminal-resize', host.terminalResize)
  bind('terminal-stop', id => {
    if (Number.isSafeInteger(id)) return host.terminalStop(id)
  })
  let selecting = false
  ipcMain.handle('bloodroid:choose-directory', async event => {
    if (selecting || !trusted(event)) return null
    selecting = true
    try {
      return await chooseDirectory(win)
    } finally {
      selecting = false
    }
  })
}

function confirmUnsavedClose(win) {
  let prompting = false
  win.on('close', event => {
    if (prompting) return event.preventDefault()
    // The editor owns dirty state. Only prompt if it actually vetoes a close.
    win.webContents.once('will-prevent-unload', async () => {
      if (prompting) return
      prompting = true
      try {
        const { response } = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Bloodroid Studio',
          message: 'Discard unsaved changes?',
          detail: 'Closing will discard edits in all unsaved files.',
          buttons: ['Keep Editing', 'Discard Changes'],
          defaultId: 0, cancelId: 0
        })
        if (response === 1 && !win.isDestroyed()) win.destroy()
      } finally {
        prompting = false
      }
    })
  })
}

async function launch() {
  const project = projectPath(process.argv.slice(1), process.defaultApp)
  await app.whenReady()
  host = startHost(app.getAppPath(), project)
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([
    {role: 'appMenu'}, {role: 'editMenu'}, {role: 'windowMenu'}
  ]) : null)
  const win = new BrowserWindow({
    title: 'Bloodroid Studio',
    icon: path.join(__dirname, 'icon.png'),
    width: 1360, height: 880, minWidth: 800, minHeight: 540,
    show: false,
    backgroundColor: '#191b20',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      partition: 'bloodroid',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      devTools: !app.isPackaged,
      spellcheck: false
    }
  })
  restrictWindow(win)
  confirmUnsavedClose(win)
  win.once('ready-to-show', () => win.show())
  win.webContents.on('render-process-gone', () => fail(new Error('The editor stopped unexpectedly.')))
  try {
    await win.loadURL(page)
  } catch {
    fail(new Error('Could not load the local editor.'))
  }
}

launch().catch(fail)
