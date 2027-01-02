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

test('Windows ZIP retention preserves tested bytes and refuses stale or existing output', async t => {
  const fs = require('node:fs')
  const path = require('node:path')
  const {createHash} = require('node:crypto')
  const {retain, sourceRecord} = require('../packaging/windows/retain.cjs')
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'studio-retain-'))
  t.after(() => fs.rmSync(root, {recursive:true, force:true}))
  const archive = path.join(root, 'experimental.zip')
  const directory = path.join(root, 'candidate with spaces')
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  const bytes = Buffer.from('retention fixture')
  const source = sourceRecord()
  const git = (...args) => require('node:child_process').execFileSync('git', args, {cwd:__dirname})
  assert.equal(source.commit, git('rev-parse', 'HEAD').toString().trim())
  assert.equal(source.tree, git('rev-parse', 'HEAD^{tree}').toString().trim())
  assert.equal(source.lockfile, hash(git('show', 'HEAD:package-lock.json')))
  const compiler = 'A'.repeat(64)
  fs.writeFileSync(archive, bytes)
  fs.writeFileSync(archive + '.sha256', hash(bytes))
  const asset = await retain(archive, directory, source, compiler)
  assert.deepEqual(fs.readFileSync(path.join(directory, asset.file)), bytes)
  assert.equal(asset.bytes, bytes.length)
  assert.equal(asset.sha256, hash(bytes))
  const json = fs.readFileSync(path.join(directory, 'PROVENANCE.json'))
  const record = JSON.parse(json)
  assert.equal(record.commit, source.commit)
  assert.equal(record.tree, source.tree)
  assert.deepEqual(record.parents, source.parents)
  assert.equal(record.compiler.archiveSha256, compiler.toLowerCase())
  assert.deepEqual(record.assets, [asset])
  assert.equal(fs.readFileSync(path.join(directory, 'SHA256SUMS'), 'utf8'),
    hash(bytes) + '  ' + asset.file + '\n' + hash(json) + '  PROVENANCE.json\n')
  fs.appendFileSync(archive, 'changed')
  await assert.rejects(retain(archive, directory, source, compiler), {code:'EEXIST'})
  assert.deepEqual(fs.readFileSync(path.join(directory, asset.file)), bytes)
  const stale = path.join(root, 'stale')
  await assert.rejects(retain(archive, stale, source, compiler), /changed since extraction/)
  assert.ok(!fs.existsSync(stale))
  fs.writeFileSync(archive + '.sha256', 'incomplete')
  await assert.rejects(retain(archive, stale, source, compiler), /Invalid candidate provenance/)
  assert.ok(!fs.existsSync(stale))
})
