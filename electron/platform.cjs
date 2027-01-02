const { execFile } = require('node:child_process')
const path = require('node:path')

const windows = process.platform === 'win32'
const workerOptions = { detached: !windows, windowsHide: true }

// A single leading slash on Windows depends on the current drive.
function windowsPath(value) {
  return typeof value === 'string' && /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/][^\\/]+)/i.test(value)
}

function hostPath(inherited, platform = process.platform, env = process.env) {
  if (platform === 'win32') {
    const paths = new Map()
    function add(dir) {
      if (!windowsPath(dir)) return
      const key = path.win32.normalize(dir).replace(/\\$/, '').toLowerCase()
      if (!paths.has(key)) paths.set(key, dir)
    }
    for (const dir of (inherited || '').split(';')) add(dir)
    if (windowsPath(env.SystemRoot)) {
      add(path.win32.join(env.SystemRoot, 'System32'))
      add(env.SystemRoot)
    }
    const sdk = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].find(windowsPath) ||
      (windowsPath(env.LOCALAPPDATA) && path.win32.join(env.LOCALAPPDATA, 'Android', 'Sdk'))
    if (sdk) {
      add(path.win32.join(sdk, 'platform-tools'))
      add(path.win32.join(sdk, 'emulator'))
    }
    if (windowsPath(env.JAVA_HOME)) add(path.win32.join(env.JAVA_HOME, 'bin'))
    return [...paths.values()].join(';')
  }
  const defaults = platform === 'darwin'
    ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
    : ['/usr/lib/android-sdk/build-tools/debian', '/usr/lib/android-sdk/platform-tools', '/usr/sbin', '/usr/bin']
  const paths = (inherited || '').split(':').filter(p => path.posix.isAbsolute(p))
  return [...new Set([...paths, ...defaults])].join(':')
}

function workerEnv(env, home, platform = process.platform) {
  const win = platform === 'win32'
  const mac = platform === 'darwin'
  const data = win ? (windowsPath(env.APPDATA) ? env.APPDATA : path.win32.join(home, 'AppData', 'Roaming')) :
    mac ? path.posix.join(home, 'Library', 'Application Support') :
    path.posix.isAbsolute(env.XDG_DATA_HOME || '') ? env.XDG_DATA_HOME : path.posix.join(home, '.local/share')
  // Windows treats environment keys case-insensitively, even when Node
  // receives a plain object containing both Path and PATH.
  const result = { ...env }
  if (win) {
    for (const key of Object.keys(result)) {
      if (/^(path|bs_(project|key|session|app|bin|data|os|arch))$/i.test(key)) delete result[key]
    }
  }
  delete result.BS_PROJECT
  delete result.BS_KEY
  result.PATH = hostPath(env.PATH ?? (win ? env.Path : undefined), platform, env)
  result.BS_DATA = (win ? path.win32 : path.posix).join(data, 'bloodroid-studio')
  result.BS_OS = win ? 'windows' : mac ? 'mac' : 'linux'
  return result
}

function killWorker(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return
  if (!windows) {
    try { process.kill(-child.pid, 'SIGKILL') } catch { /* already exited */ }
    return
  }
  // Never resolve taskkill through a project directory or the SDK PATH.
  const fallback = () => {
    if (child.exitCode === null && !child.signalCode) child.kill()
  }
  if (!windowsPath(process.env.SystemRoot)) return fallback()
  execFile(path.win32.join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
    ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 },
    error => { if (error) fallback() })
}

module.exports = { hostPath, workerEnv, workerOptions, killWorker }
