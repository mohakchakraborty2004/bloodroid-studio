// Start the real welcome page, preload and native workers in a clean profile.
const { app, dialog } = require('electron')
const { once } = require('node:events')
const path = require('node:path')
const root = process.env.STUDIO_SMOKE_ROOT
app.setPath('userData', path.join(root, 'profile'))
app.getAppPath = () => root
dialog.showErrorBox = (title, message) => console.error(title, message)
setTimeout(() => { console.error('Windows startup timed out'); app.exit(1) }, 30000)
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
    app.quit()
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
require('../../electron/main.cjs')
