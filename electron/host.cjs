const { spawn } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { hostPath, workerEnv, workerOptions, killWorker } = require('./platform.cjs')
const { createMirror } = require('./mirror.cjs')
const { createTerminal } = require('./terminal.cjs')

function projectPath(args, defaultApp = false) {
  // In development Electron switches can precede the app entry point.
  if (defaultApp) args = args.slice(args.findIndex(arg => !arg.startsWith('-')) + 1)
  const flag = args.indexOf('--project')
  const value = flag === -1 ? args.find(arg => !arg.startsWith('-')) : args[flag + 1]
  if (flag !== -1 && !value) throw new Error('--project requires a directory')
  return value ? path.resolve(value) : null
}

const operations = new Set([
  'info', 'open', 'create', 'refresh', 'stamps', 'list', 'read', 'save', 'analyze', 'index', 'search',
  'tools', 'install', 'license', 'progress', 'cancel', 'virtual', 'execute', 'screen',
  'devices', 'debug', 'code', 'vcs', 'diagnostics', 'cancelDiagnostics', 'profileSample', 'wireless',
  'model', 'logcatFilters', 'testList', 'testRun', 'testState', 'testStop'
])
const long = new Set(['execute'])
const MiB = 1024 * 1024

function startHost(root, project) {
  const router = path.join(root, 'build', process.platform === 'win32' ? 'router.exe' : 'router')
  try {
    fs.accessSync(router, fs.constants.X_OK)
  } catch {
    if (process.platform === 'win32') throw new Error('Windows support is experimental. No native router.exe is installed.')
    throw new Error('Cannot start the native router. Repair the installation or run npm run build:native in a source checkout.')
  }
  const env = {
    ...workerEnv(process.env, os.homedir()),
    BS_APP: root, BS_BIN: path.join(root, 'build'),
    BS_SESSION: fs.mkdtempSync(path.resolve(os.tmpdir(), 'bloodroid-')),
    BS_ARCH: process.arch
  }

  const mirror = createMirror(router, root, env)
  const terminal = createTerminal(root, env)
  // Logcat is loaded when its panel first asks for a stream.
  let logcat
  const logcatStop = id => logcat?.stop(id)
  const logcatSend = (id, command) => logcat ? logcat.send(id, command) : Promise.reject(new Error('Logcat closed'))
  let switches = 0
  const queue = []
  const active = new Set()
  let stopping, queuedBytes = 0

  function invoke(op, body, timeout) {
    const args = [op]
    if (op === 'info' && project) {
      args.push(project)
      project = null
    }
    return new Promise((resolve, reject) => {
      const child = spawn(router, args, {
        cwd: root, env, ...workerOptions, stdio: ['pipe', 'pipe', 'inherit']
      })
      let output = '', length = 0, error
      function cancel(message) {
        if (error) return
        error = new Error(message)
        killWorker(child)
        child.stdin.destroy()
        child.stdout.destroy()
      }
      const job = { op, cancel, done: new Promise(done => child.once('close', done)) }
      active.add(job)
      const timer = setTimeout(() => cancel('Studio request timed out'), timeout)
      child.stdout.setEncoding('utf8').on('data', chunk => {
        length += Buffer.byteLength(chunk)
        if (length > 32 * MiB) cancel('Studio response too large')
        else output += chunk
      })
      child.on('error', err => { error ??= err })
      child.stdout.on('error', err => cancel(err.message))
      child.stdin.on('error', err => { if (err.code !== 'EPIPE') cancel(err.message) })
      child.on('close', (code, signal) => {
        clearTimeout(timer)
        active.delete(job)
        pump()
        if (error) return reject(error)
        let result
        try { result = JSON.parse(output) } catch { /* report below without leaking project text */ }
        if (typeof result?.error === 'string' && result.error) return reject(new Error(result.error))
        if (code !== 0) return reject(new Error('Studio ' + op + ' failed (' + (signal || code) + ')'))
        if (!result || typeof result !== 'object') return reject(new Error('Invalid Studio response'))
        resolve(result)
      })
      child.stdin.end(body)
    })
  }

  // Opening a resource directory can enqueue 100 reads in the same frame.
  function pump() {
    while (queue.length && active.size < 8) {
      const { op, body, bytes, resolve, reject } = queue.shift()
      queuedBytes -= bytes
      invoke(op, body, long.has(op) ? 4_200_000 : 120_000).then(resolve, reject)
    }
  }

  function cancelDiagnostics() {
    const message = 'Diagnostics cancelled'
    for (const job of active) if (job.op === 'diagnostics') job.cancel(message)
    for (let i = queue.length - 1; i >= 0; --i) {
      if (queue[i].op !== 'diagnostics') continue
      const [job] = queue.splice(i, 1)
      queuedBytes -= job.bytes
      job.reject(new Error(message))
    }
  }

  async function request(op, args = {}) {
    if (stopping) throw new Error('Studio is closing')
    if (!operations.has(op) || !args || Object.getPrototypeOf(args) !== Object.prototype) {
      throw new Error('Invalid Studio request')
    }
    if (op === 'cancelDiagnostics') {
      cancelDiagnostics()
      return { ok: true }
    }
    const body = JSON.stringify(args)
    const bytes = Buffer.byteLength(body)
    if (bytes > (op === 'wireless' ? 512 : 8 * MiB) || queue.length >= 256 || queuedBytes + bytes > 32 * MiB) {
      throw new Error('Studio request limit exceeded')
    }
    const switching = op === 'open' || op === 'create'
    if (switching || op === 'execute' || op === 'diagnostics') cancelDiagnostics()
    if (switching) {
      switches++
      mirror.stop()
      terminal.stop()
      logcatStop()
    }
    return new Promise((resolve, reject) => {
      queuedBytes += bytes
      queue.push({ op, body, bytes, resolve, reject })
      pump()
    }).finally(() => { if (switching) switches-- })
  }

  async function shutdown() {
    for (const job of queue.splice(0)) job.reject(new Error('Studio is closing'))
    for (const job of active) job.cancel('Studio is closing')
    await Promise.all([mirror.stop(), terminal.stop(), logcatStop(), ...Array.from(active, job => job.done)])
    try {
      await invoke('shutdown', '{}', 20_000)
    } finally {
      await fs.promises.rm(env.BS_SESSION, { recursive: true, force: true })
    }
  }
  function mirrorStart(args) {
    if (stopping || switches) throw new Error('Studio project unavailable')
    return mirror.start(args)
  }
  function logcatStart(args) {
    if (stopping || switches) throw new Error('Studio project unavailable')
    logcat ??= require('./logcat.cjs').createLogcat(router, root, env)
    return logcat.start(args)
  }
  function terminalStart(args, confirm) {
    if (stopping || switches) throw new Error('Studio project unavailable')
    return terminal.start(args, async key => {
      const info = await request('info')
      if (stopping || switches || key !== info.key || !info.root) return false
      return confirm(info.root)
    })
  }
  return { request, terminalStart, terminalRead: terminal.read, terminalWrite: terminal.write,
    terminalResize: terminal.resize, terminalStop: terminal.stop,
    mirrorStart, mirrorRead: mirror.read, mirrorStop: mirror.stop,
    logcatStart, logcatSend, logcatStop,
    stop: () => stopping ??= shutdown() }
}

module.exports = { hostPath, projectPath, startHost }
