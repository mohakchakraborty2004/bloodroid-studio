const assert = require('node:assert/strict')
const test = require('node:test')
const { workerEnv, hostPath, killWorker, workerOptions } = require('../electron/platform.cjs')
const { stageApp } = require('../electron/package-app.cjs')

test('Windows workers get roaming data, one PATH and no inherited project', () => {
  const env = workerEnv({
    APPDATA: 'D:\\Roaming Data', LOCALAPPDATA: 'D:\\Local', SystemRoot: 'C:\\Windows',
    Path: 'C:\\My Tools;;.;C:relative;\\rooted;/bin;c:/my tools/;\\\\server\\share\\bin',
    JAVA_HOME: 'C:\\Program Files\\jdk', XDG_DATA_HOME: '/unix',
    BS_PROJECT: 'old', bs_key: 'old', Bs_OS: 'linux'
  }, 'C:\\Users\\test', 'win32')
  assert.equal(env.BS_OS, 'windows')
  assert.equal(env.BS_DATA, 'D:\\Roaming Data\\bloodroid-studio')
  assert.deepEqual(env.PATH.split(';'), [
    'C:\\My Tools', '\\\\server\\share\\bin', 'C:\\Windows\\System32', 'C:\\Windows',
    'D:\\Local\\Android\\Sdk\\platform-tools', 'D:\\Local\\Android\\Sdk\\emulator', 'C:\\Program Files\\jdk\\bin'
  ])
  for (const key of ['Path', 'BS_PROJECT', 'bs_key', 'Bs_OS']) assert.ok(!(key in env))
})

test('Windows respects explicit SDK roots and falls back to the home profile', () => {
  const env = workerEnv({ APPDATA: 'relative', ANDROID_HOME: 'D:\\SDK', LOCALAPPDATA: 'C:\\Local' },
    'C:\\Users\\Test User', 'win32')
  assert.equal(env.BS_DATA, 'C:\\Users\\Test User\\AppData\\Roaming\\bloodroid-studio')
  assert.equal(env.PATH, 'D:\\SDK\\platform-tools;D:\\SDK\\emulator')
  assert.equal(hostPath('', 'win32', { ANDROID_SDK_ROOT: 'E:/SDK' }), 'E:\\SDK\\platform-tools;E:\\SDK\\emulator')
})

test('Windows staging never falls back to Unix workers', t => {
  const fs = require('node:fs')
  const path = require('node:path')
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'bs-win-'))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  fs.writeFileSync(path.join(dir, 'router'), 'unix')
  assert.throws(() => stageApp(path.resolve(__dirname, '..'), path.join(dir, 'app'), dir, 'win32'), /router\.exe/)
  assert.ok(!fs.existsSync(path.join(dir, 'app')))
})

test('cancelling a Windows worker also stops its subprocess', {
  skip: process.platform !== 'win32', timeout: 15000
}, async t => {
  const { spawn } = require('node:child_process')
  const { once } = require('node:events')
  const worker = spawn(process.execPath, ['-e', `
    const child = require('node:child_process').spawn(process.execPath,
      ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' })
    process.send(child.pid)
  `], { ...workerOptions, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] })
  t.after(() => worker.kill())
  const [pid] = await once(worker, 'message')
  const done = once(worker, 'exit')
  killWorker(worker)
  await done
  for (let i = 0; i < 50; i++) {
    try { process.kill(pid, 0) } catch (error) {
      assert.equal(error.code, 'ESRCH')
      return
    }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  process.kill(pid)
  assert.fail('Worker subprocess survived cancellation')
})
