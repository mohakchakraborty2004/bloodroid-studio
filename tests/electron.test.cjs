const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { routerFixture } = require('./router-fixture.cjs')
const test = require('node:test')
const { projectPath, startHost } = require('../electron/host.cjs')

test('project paths support npm start and packaged launches', () => {
  assert.equal(projectPath([]), null)
  assert.equal(projectPath(['--enable-logging', '.'], true), null)
  assert.equal(projectPath(['.', 'My App'], true), path.resolve('My App'))
  assert.equal(projectPath(['--enable-logging']), null)
  assert.equal(projectPath(['My Project']), path.resolve('My Project'))
  assert.equal(projectPath(['--project', '/tmp/A B']), path.resolve('/tmp/A B'))
  assert.throws(() => projectPath(['--project']), /requires/)
})

test('Finder defaults include Homebrew and keep existing absolute PATH entries', () => {
  const { hostPath } = require('../electron/host.cjs')
  const paths = hostPath('/Users/test/SDK tools::.:/usr/bin', 'darwin').split(':')
  assert.equal(paths[0], '/Users/test/SDK tools')
  assert.ok(paths.includes('/opt/homebrew/bin') && paths.includes('/usr/local/bin'))
  assert.equal(paths.filter(p => p==='/usr/bin').length, 1)
  assert.ok(paths.every(p => path.posix.isAbsolute(p)))
})

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid host-'))
  fs.mkdirSync(path.join(root, 'build'))
  routerFixture(root, `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
const data = JSON.parse(fs.readFileSync(0, 'utf8'))
const {BS_SESSION,BS_APP,BS_BIN,BS_DATA,BS_OS,BS_ARCH} = process.env
if (args[0] === 'shutdown') fs.writeFileSync('shutdown.txt', BS_SESSION)
if (data.mode === 'invalid') console.log('invalid')
else if (data.mode === 'fail') process.exit(2)
else if (data.mode === 'error') console.log('{"error":"Native failure"}')
else if (data.mode === 'wait') {
  fs.writeFileSync('pid-' + process.pid, '')
  setTimeout(() => {}, 60000)
} else console.log(JSON.stringify({args,data,BS_SESSION,BS_APP,BS_BIN,BS_DATA,BS_OS,BS_ARCH}))
`, ['info', 'read', 'tools', 'index', 'execute', 'shutdown'])
  const host = startHost(root, '/tmp/My Project; $HOME')
  t.after(async () => {
    await host.stop()
    // Windows may retain an executable mapping briefly after the close event.
    fs.rmSync(root, { recursive: true, maxRetries: 5, retryDelay: 100 })
  })
  return { root, host }
}

test('router receives literal argv, UTF-8 stdin, isolated session and platform settings', async t => {
  const { host, root } = fixture(t)
  const data = { text: 'x\n\t"🧋'.repeat(12000), root: 'not a startup arg' }
  const [first, next] = await Promise.all([host.request('info', data), host.request('info')])
  assert.deepEqual(first.args, ['info', '/tmp/My Project; $HOME'])
  assert.deepEqual(first.data, data)
  assert.deepEqual(next.args, ['info'])
  assert.equal(next.BS_SESSION, first.BS_SESSION)
  if (process.platform !== 'win32') assert.equal(fs.statSync(first.BS_SESSION).mode & 0o777, 0o700)
  assert.equal(first.BS_BIN, path.join(root, 'build'))
  assert.equal(first.BS_APP, root)
  assert.equal(first.BS_OS, process.platform === 'darwin' ? 'mac' : process.platform === 'win32' ? 'windows' : 'linux')
  assert.equal(first.BS_ARCH, process.arch)
  assert.equal(path.basename(first.BS_DATA), 'bloodroid-studio')
  assert.ok(path.isAbsolute(first.BS_DATA))
  await host.stop()
  assert.equal(fs.readFileSync(path.join(root, 'shutdown.txt'), 'utf8'), first.BS_SESSION)
  assert.ok(!fs.existsSync(first.BS_SESSION))
  await assert.rejects(host.request('info'), /closing/)
})

test('reject private operations, invalid payloads and native failures', async t => {
  const { host } = fixture(t)
  for (const op of ['shutdown', 'env', '../builder', 'execute --debug', '__proto__']) {
    await assert.rejects(host.request(op), /Invalid Studio request/)
  }
  await assert.rejects(host.request('open', []), /Invalid Studio request/)
  await assert.rejects(host.request('save', { text: 'x'.repeat(9 * 1024 ** 2) }), /limit/)
  await assert.rejects(host.request('read', { mode: 'invalid' }), /Invalid Studio response/)
  await assert.rejects(host.request('tools', { mode: 'error' }), /Native failure/)
  await assert.rejects(host.request('index', { mode: 'fail' }), /failed \(2\)/)
})

test('close reaps active router calls and rejects queued requests', { timeout: 15000 }, async t => {
  const { root, host } = fixture(t)
  const requests = Array.from({length: 14}, () =>
    assert.rejects(host.request('execute', { mode: 'wait' }), /closing/))
  // Concurrent children can be killed between truncating and writing a shared
  // marker. Put each PID in its own filename so shutdown cannot erase it.
  const markers = () => fs.readdirSync(root).filter(file => /^pid-[1-9][0-9]*$/.test(file))
  while (!markers().length) await new Promise(resolve => setTimeout(resolve, 10))
  await Promise.all([host.stop(), host.stop(), ...requests])
  for (const marker of markers()) {
    const pid = Number(marker.slice(4))
    assert.throws(() => process.kill(pid, 0), {code:'ESRCH'})
  }
})

test('missing router fails before opening an empty editor', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-empty-'))
  t.after(() => fs.rmSync(root, {recursive:true}))
  assert.throws(() => startHost(root), process.platform === 'win32' ? /router\.exe/ : /npm run build:native/)
})

test('router disappearing after launch rejects without blocking further requests', async t => {
  const {root, host} = fixture(t)
  const router = path.join(root, 'build', process.platform === 'win32' ? 'router.exe' : 'router')
  fs.renameSync(router, router + '.moved')
  try {
    await assert.rejects(host.request('analyze', {text:'x'.repeat(200000)}), /ENOENT/)
  } finally {
    fs.renameSync(router + '.moved', router)
  }
  assert.deepEqual((await host.request('info')).args, ['info','/tmp/My Project; $HOME'])
})
