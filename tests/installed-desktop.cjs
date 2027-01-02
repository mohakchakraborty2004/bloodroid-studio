// Run as an ordinary desktop user, under xvfb-run on a headless Linux host.
// Usage: node tests/installed-desktop.cjs EXECUTABLE APP_RESOURCES [--edit-only | --upgrade SEEDED_HOME]
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { setTimeout: sleep } = require('node:timers/promises')
const { version } = require('../package.json')
const [binary, resources, flag, home] = process.argv.slice(2)
const upgrade = flag === '--upgrade' ? require('./upgrade-fixture.cjs') : null
const app = path.resolve(resources, 'app')
const tmp = upgrade ? fs.realpathSync(home) : fs.mkdtempSync(path.join(os.tmpdir(), 'installed-studio-'))
const project = path.join(tmp, 'Smoke Project')
const profile = path.join(tmp, 'profile')
const env = {
  ...process.env, HOME: tmp, XDG_CONFIG_HOME: path.join(tmp, 'config'), XDG_DATA_HOME: path.join(tmp, 'data'),
  BS_OS: process.platform === 'darwin' ? 'mac' : 'linux', BS_ARCH:process.arch,
  BS_APP:app, BS_BIN:path.join(app, 'build'), BS_SESSION:tmp, BS_DATA:path.join(tmp, 'data')
}

async function waitFor(check, seconds = 30) {
  const end = Date.now() + seconds * 1000
  do {
    const value = await check()
    if (value) return value
    await sleep(200)
  } while (Date.now() < end)
  throw new Error('Timed out waiting for ' + check)
}

async function inspect(child, launched) {
  const portFile = path.join(profile, 'DevToolsActivePort')
  const port = await waitFor(() => {
    assert.equal(child.exitCode, null, 'Studio exited during launch')
    assert.equal(child.signalCode, null, 'Studio crashed during launch')
    return fs.existsSync(portFile) && Number(fs.readFileSync(portFile, 'utf8').split('\n')[0])
  })
  const endpoint = 'http://127.0.0.1:' + port
  const page = await waitFor(async () => (await (await fetch(endpoint + '/json')).json())
    .find(tab => tab.url === 'app://studio/index.html'))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject })
  let id = 0
  function send(method, params) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('No reply to ' + method)), 10000)
      ws.onmessage = ({data}) => {
        const response = JSON.parse(data)
        if (response.id !== id) return
        clearTimeout(timer)
        if (response.error || response.result.exceptionDetails) reject(new Error(data))
        else resolve(response.result)
      }
      ws.send(JSON.stringify({id:++id, method, params}))
    })
  }
  const evaluate = async expression => (await send('Runtime.evaluate', {expression, returnByValue:true})).result.value
  try {
    const ua = await evaluate('navigator.userAgent')
    console.log(process.platform, process.arch, ua)
    assert.ok(ua.includes('BloodroidStudio/' + version))
    // Startup opens the Java and layout tabs in sequence. Wait until both
    // are ready so a pending tab switch cannot reset the editor selection.
    await waitFor(() => evaluate(`document.querySelector('#status')?.textContent === 'Ready'`))
    await evaluate(`document.querySelector('#tabs button[title$="/MainActivity.java"]').click()`)
    await waitFor(() => evaluate(`document.querySelector('.bs-input')?.value.includes('"Resume"')`))
    console.log('Launch to editable Java source (ms)', Math.round(performance.now() - launched))
    if (upgrade) {
      const {result, exceptionDetails} = await send('Runtime.evaluate', {awaitPromise:true, returnByValue:true,
        expression:`window.bloodroid.request('info').then(({key}) =>
          window.bloodroid.request('logcatFilters', {key, action:'list'}))`})
      assert.equal(exceptionDetails, undefined)
      assert.deepEqual(result.value.filters, upgrade.filters)
      upgrade.verify(tmp)
      console.log('Reopened 0.3.2 project and read saved Logcat filter through Studio')
    }
    const file = path.join(project, 'app/src/main/java/demo/editor/MainActivity.java')
    const source = fs.readFileSync(file, 'utf8')
    const changed = source.replace('"Resume"', '"Studio edit verified"')
    assert.notEqual(changed, source)
    const selected = await evaluate(`(() => {
      const input = document.querySelector('.bs-input')
      input.focus()
      const start = input.value.indexOf('"Resume"') + 1
      input.setSelectionRange(start, start + 6)
      input.dispatchEvent(new Event('selectionchange'))
      return input.value.slice(input.selectionStart, input.selectionEnd)
    })()`)
    assert.equal(selected, 'Resume')
    await send('Input.insertText', {text:'Studio edit verified'})
    const edited = await evaluate('document.querySelector(".bs-input").value')
    // The editor virtualizes the textarea. Revealing the caret may mount
    // different surrounding lines. Check the full file on disk after save.
    assert.ok(edited.includes('start.setText("Studio edit verified");'))
    assert.ok(changed.includes(edited))
    assert.equal(fs.readFileSync(file, 'utf8'), source)
    if (process.platform === 'darwin') {
      await require('./mac-render.cjs').verifyRender(endpoint, evaluate, send, waitFor)
    }
    let buildStarted
    if (flag === '--edit-only') {
      await evaluate('document.querySelector("#save").click()')
    } else {
      await evaluate('document.querySelector("[data-action=build]").click()')
      await waitFor(() => evaluate('document.querySelector("#submit")?.offsetWidth'))
      buildStarted = performance.now()
      await evaluate('document.querySelector("#submit").click()')
    }
    await waitFor(() => fs.readFileSync(file, 'utf8') === changed)
    console.log('Verified editor save')
    if (flag === '--edit-only') return
    await waitFor(() => evaluate('!document.body.classList.contains("busy")'), 300)
    console.log('Trusted build to idle (ms)', Math.round(performance.now() - buildStarted))
    console.log((await evaluate('document.querySelector("#output").innerText')).slice(-1600))
    const apk = path.join(project, 'app/build/outputs/apk/debug/app-debug.apk')
    execFileSync('apksigner', ['verify', apk], {env})
    execFileSync('zipalign', ['-c', '4', apk], {env})
    const dex = execFileSync('unzip', ['-p', apk, 'classes.dex'], {maxBuffer:32*1024*1024})
    assert.ok(dex.includes('Studio edit verified'))
    console.log('Verified signed, aligned APK with edited DEX', fs.statSync(apk).size, 'bytes')
  } catch (error) {
    console.error(await evaluate('document.body.innerText.slice(-1800)').catch(() => 'Studio unavailable'))
    throw error
  } finally { ws.close() }
}

async function main() {
  assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'package.json'))).version, version)
  if (upgrade) upgrade.verify(tmp)
  else {
    const created = JSON.parse(execFileSync(path.join(env.BS_BIN, 'builder'), ['create'], {
      env, cwd:app, input:JSON.stringify({root:project,name:'Smoke',package:'demo.editor',language:'java'})
    }))
    assert.equal(created.ok, true, JSON.stringify(created))
  }
  const diagnostics = path.join(tmp, 'studio.stderr')
  const stderr = process.platform === 'darwin' ? fs.openSync(diagnostics, 'w') : 'inherit'
  const launched = performance.now()
  const child = spawn(binary, ['--user-data-dir=' + profile, '--remote-debugging-port=0', '--project', project],
    {env, stdio:['inherit', 'inherit', stderr]})
  if (typeof stderr === 'number') fs.closeSync(stderr)
  const closed = new Promise(resolve => child.once('close', resolve))
  let quitting, errors
  try { await inspect(child, launched) } finally {
    quitting = performance.now()
    // Electron handles SIGTERM by calling app.quit() and awaiting host.stop().
    child.kill('SIGTERM')
    const timeout = setTimeout(() => child.kill('SIGKILL'), 30000)
    await closed
    clearTimeout(timeout)
    if (process.platform === 'darwin') {
      errors = fs.readFileSync(diagnostics, 'utf8')
      process.stderr.write(errors)
    }
  }
  if (upgrade) {
    upgrade.verify(tmp, true)
    console.log('Verified 0.3.2 project files and settings after save, build and exit')
  }
  // Preserve any earlier edit/build error if a dirty editor vetoes shutdown.
  if (process.platform === 'darwin') {
    assert.equal(child.signalCode, null, 'Studio terminated by signal')
    assert.equal(child.exitCode, 0, 'Studio did not exit cleanly')
    assert.doesNotMatch(errors, /blood crash:|Studio shutdown failed/i)
    console.log('Verified clean shutdown (ms)', Math.round(performance.now() - quitting))
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
  .finally(async () => {
    // Never recursively delete a caller-supplied directory.
    if (upgrade) return
    // Background helpers may finish writing just after the browser exits.
    // Re-enumerate new directory entries on each cleanup attempt.
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.promises.rm(tmp, {recursive:true, force:true})
        return
      } catch (error) {
        if (error.code !== 'ENOTEMPTY' || attempt >= 10) throw error
        await sleep(200)
      }
    }
  })
