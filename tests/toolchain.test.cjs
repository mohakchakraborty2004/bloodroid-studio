// The build accepts one compiler: the official Anomaly Blood release pinned in
// packaging/toolchain.sh. Every substitution below must be refused.
const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawnSync} = require('node:child_process')

const root = path.join(__dirname, '..')
const script = path.join(root, 'packaging/toolchain.sh')
const supported = ['linux-x64', 'linux-arm64', 'darwin-arm64'].includes(`${process.platform}-${process.arch}`)
const options = {skip: !supported && 'No Anomaly Blood release for this host'}

function run(file, args = [], env = {}) {
  const clean = {...process.env}
  delete clean.BLOOD_ROOT
  const r = spawnSync(file, args, {cwd: root, env: {...clean, ...env}, encoding: 'utf8', timeout: 300000})
  return {code: r.status, out: r.stdout, err: r.stderr}
}

function refused(result, reason) {
  assert.notEqual(result.code, 0)
  assert.match(result.err, reason)
  assert.match(result.err, /only Anomaly Blood 0\.0\.30 from https:\/\/github\.com\/anomalyco\/blood builds this project/)
  assert.equal(result.out, '')
}

// A copy of the verified release that shares its files until one is replaced.
function copy(t) {
  const good = run(script)
  assert.equal(good.code, 0, good.err)
  fs.mkdirSync(path.join(root, '.tools'), {recursive: true})
  const dir = fs.mkdtempSync(path.join(root, '.tools/check-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  const release = path.join(dir, 'release')
  const source = good.out.trim()
  for (const entry of fs.readdirSync(source, {recursive: true, withFileTypes: true})) {
    const from = path.join(entry.parentPath, entry.name)
    const to = path.join(release, path.relative(source, from))
    if (entry.isDirectory()) { fs.mkdirSync(to, {recursive: true}); continue }
    fs.mkdirSync(path.dirname(to), {recursive: true})
    try { fs.linkSync(from, to) } catch { fs.copyFileSync(from, to) }
  }
  return {dir, release, replace(name, data, mode = 0o755) {
    fs.rmSync(path.join(release, name), {force: true})
    fs.writeFileSync(path.join(release, name), data, {mode})
  }}
}

const stub = '#!/bin/sh\necho "blood 0.0.30 (#b47e811c, store vintage #0a10e4f8)"\n'

test('the verified release is accepted', options, () => {
  const good = run(script)
  assert.equal(good.code, 0, good.err)
  assert.equal(run(script, ['verify', good.out.trim()]).code, 0)
  assert.match(run(script, ['stamp']).out, /^anomaly-blood 0\.0\.30 [a-z0-9_-]+ [0-9a-f]{64} [0-9a-f]{64}\n$/)
})

test('a relative release directory remains usable from the native package', options, () => {
  const release = run(script).out.trim()
  const relative = path.relative(root, release)
  const result = run(script, [], {ANOMALY_BLOOD_ROOT: relative})
  assert.equal(result.code, 0, result.err)
  assert.equal(result.out.trim(), fs.realpathSync(release))
})

test('worker arguments must be literal manifest entries', options, () => {
  for (const worker of ['.*', 'missing']) {
    const result = run('sh', ['build.sh', worker])
    assert.equal(result.code, 2)
    assert.match(result.err, /build.sh: (invalid|unknown) worker/)
  }
})

test('guest integration entry points are discoverable by blood build', () => {
  // The compiler excludes *_tests.blood, *_spec.blood and tests.blood
  // outside blood test. The guest drivers must run as standalone programs.
  const native = path.join(root, 'native')
  const files = fs.readdirSync(native, {recursive: true})
    .filter(name => name.endsWith('.blood') && !/(?:^|\/|_)tests\.blood$|_spec\.blood$/.test(name))
    .map(name => fs.readFileSync(path.join(native, name), 'utf8'))
  for (const driver of ['guest_test', 'disk_test']) {
    const entries = files.filter(source => source.includes('namespace bs.' + driver + '\n') &&
      /^pub fn main\(\)/m.test(source))
    assert.equal(entries.length, 1, 'expected one build entry for bs.' + driver + '.main')
  }
})

test('another compiler is refused, even if it reports the pinned version', options, t => {
  const c = copy(t)
  c.replace('blood', stub)
  refused(run(script, ['verify', c.release]), /is not the 0\.0\.30 compiler/)
  refused(run('sh', ['build.sh'], {ANOMALY_BLOOD_ROOT: c.release}), /is not the 0\.0\.30 compiler/)
})

test('a compiler with one changed byte is refused', options, t => {
  const c = copy(t)
  const data = fs.readFileSync(path.join(c.release, 'blood'))
  data[data.length >> 1] ^= 1
  c.replace('blood', data)
  refused(run(script, ['verify', c.release]), /is not the 0\.0\.30 compiler/)
})

test('changed, added, missing and linked release files are refused', options, t => {
  const c = copy(t)
  const extra = path.join(c.release, 'std-store/extra')
  fs.writeFileSync(extra, '')
  refused(run(script, ['verify', c.release]), /differs from the official 0\.0\.30 release/)
  fs.rmSync(extra)
  assert.equal(run(script, ['verify', c.release]).code, 0)
  const notice = fs.readFileSync(path.join(c.release, 'LICENSE'))
  c.replace('LICENSE', Buffer.concat([notice, Buffer.from('\n')]), 0o644)
  refused(run(script, ['verify', c.release]), /differs from the official 0\.0\.30 release/)
  fs.rmSync(path.join(c.release, 'LICENSE'))
  refused(run(script, ['verify', c.release]), /differs from the official 0\.0\.30 release/)
  fs.symlinkSync('README.md', path.join(c.release, 'LICENSE'))
  refused(run(script, ['verify', c.release]), /contains links/)
})

test('directories without the release and the previous variable are refused', options, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-toolchain-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  refused(run(script, [], {ANOMALY_BLOOD_ROOT: dir}), /holds no Anomaly Blood compiler/)
  refused(run(script, [], {ANOMALY_BLOOD_ROOT: path.join(dir, 'none')}), /is not a directory/)
  refused(run('sh', ['build.sh'], {BLOOD_ROOT: dir}), /BLOOD_ROOT is set/)
})

test('a fresh install verifies the archive and reuses the installed release', {
  skip: options.skip || (!process.env.ANOMALY_BLOOD_ARCHIVE && 'Set ANOMALY_BLOOD_ARCHIVE to exercise offline installation')
}, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-install-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  const installer = path.join(dir, 'packaging/toolchain.sh')
  fs.mkdirSync(path.dirname(installer))
  fs.copyFileSync(script, installer)
  const env = {ANOMALY_BLOOD_ROOT: ''}
  const install = run(installer, [], env)
  assert.equal(install.code, 0, install.err)
  assert.equal(install.out.trim(), path.join(fs.realpathSync(dir), '.tools/anomaly-blood-0.0.30'))
  assert.deepEqual(fs.readdirSync(path.join(dir, '.tools')), ['anomaly-blood-0.0.30'])
  assert.deepEqual(run(installer, [], {...env, ANOMALY_BLOOD_ARCHIVE: '/missing'}), install)
})

test('an archive other than the official one is refused and leaves nothing behind', options, t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bs-toolchain-'))
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}))
  // The script fetches next to itself, so run a copy in an empty project.
  fs.mkdirSync(path.join(dir, 'packaging'))
  fs.copyFileSync(script, path.join(dir, 'packaging/toolchain.sh'))
  const archive = path.join(dir, 'blood.tar.gz')
  fs.writeFileSync(archive, 'not the release')
  const env = {ANOMALY_BLOOD_ARCHIVE: archive, ANOMALY_BLOOD_ROOT: ''}
  refused(run(path.join(dir, 'packaging/toolchain.sh'), [], env), /is not the official release file/)
  assert.deepEqual(fs.readdirSync(path.join(dir, '.tools')), [])
})

test('every built worker comes from the pinned compiler', options, t => {
  const record = path.join(root, 'build/toolchain.txt')
  if (!fs.existsSync(record) && !process.env.CI) return t.skip('Run npm run build:native first')
  const [stamp, ...lines] = fs.readFileSync(record, 'utf8').trim().split('\n')
  assert.equal(stamp + '\n', run(script, ['stamp']).out)
  const sums = new Map(lines.map(line => line.split(' ')))
  let bytes = 0
  for (const worker of fs.readFileSync(path.join(root, 'packaging/native.list'), 'utf8').trim().split('\n')) {
    if (process.platform === 'darwin' && ['image', 'provision', 'runner'].includes(worker)) continue
    const data = fs.readFileSync(path.join(root, 'build', worker))
    bytes += data.length
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'), sums.get(worker), `build/${worker} was not built by build.sh`)
  }
  t.diagnostic(`Native workers on ${process.platform}-${process.arch} total ${bytes} bytes`)
})

test('macOS IR combines timed and untimed waits even with different declaration attributes',
  {skip:process.platform === 'win32'}, () => {
    const lines = [
      'attributes #0 = { nounwind }',
      '@__blood_steps_left = hidden thread_local(initialexec) global i64 -1, align 8',
      'declare i32 @os_sync_wait_on_address(ptr, i64, i64, i32) nounwind',
      'declare i32 @os_sync_wait_on_address_with_timeout(i64, i64, i64, i32, i32, i64)',
      'declare i32 @os_sync_wake_by_address_all(ptr, i64, i32) nounwind',
      'declare i32 @os_sync_wake_by_address_any(ptr, i64, i32)',
      '  %r_66 = call i32 (i64, i64, i64, i32, i32, i64) @os_sync_wait_on_address_with_timeout(i64 %r_64, i64 %r_60, i64 4, i32 0, i32 32, i64 %r_65)'
    ]
    for (const arch of ['x64', 'arm64']) {
      const input = lines.reverse().join('\n')
      const r = spawnSync('bash', ['packaging/macos/ir.sh', arch], {cwd:root, input:input + '\n', encoding:'utf8'})
      assert.equal(r.status, 0, r.stderr)
      assert.doesNotMatch(r.stdout, /@os_sync_/)
      assert.ok(r.stdout.includes('minsize'))
      assert.ok(r.stdout.includes('i64 -1, align ' + (arch === 'x64' ? 16 : 8)))
      assert.equal(r.stdout.match(/declare i32 @__ulock_wait2/g)?.length, 1)
      assert.equal(r.stdout.match(/declare i32 @__ulock_wake/g)?.length, 1)
      assert.ok(r.stdout.includes('%r_66_addr = inttoptr i64 %r_64 to ptr'))
      assert.ok(r.stdout.includes('%r_66 = call i32 @__ulock_wait2(i32 1, ptr %r_66_addr, i64 %r_60, i64 %r_65, i64 0)'))
    }
  })

test('Intel Mach-O thread offsets preserve vector alignment', {skip:process.platform === 'win32'}, () => {
  function check(base, bss) {
    const input = `sectname __thread_data\naddr ${base}\nsectname __thread_bss\naddr ${bss}\n`
    return spawnSync('awk', ['-f', 'packaging/macos/tls.awk'], {cwd:root, input}).status
  }
  assert.equal(check('0x10002a938', '0x10002a950'), 1)
  assert.equal(check('0x10002a940', '0x10002a958'), 1)
  assert.equal(check('0x10002a940', '0x10002a950'), 0)
})
