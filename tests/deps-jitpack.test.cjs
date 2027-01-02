// Exercise the real native resolver with a disposable transport, just like
// the other Blood fixtures. The production worker accepts no URL override.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const app = path.resolve(__dirname, '..')

const supported = ['linux-x64', 'linux-arm64', 'darwin-arm64'].includes(`${process.platform}-${process.arch}`)

test('JitPack missing builds can recover without deleting the cache',
  { skip: !supported && 'No pinned Anomaly Blood release for this host' }, t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'JitPack fixture '))
    t.after(() => fs.rmSync(home, { recursive: true, force: true }))
    const source = path.join(home, 'native')
    const project = path.join(home, 'Project')
    const data = path.join(home, 'Studio data')
    const calls = path.join(home, 'calls')
    fs.mkdirSync(source)
    fs.mkdirSync(project)
    // Keep the exact production repository URLs and cache/checksum logic.
    // Only the subprocess providing HTTP responses changes in this copy.
    const transport = path.join(__dirname, 'fixtures', 'jitpack-curl.cjs')
    const fetch = fs.readFileSync(path.join(app, 'native/deps_fetch.blood'), 'utf8')
      .replace('"/usr/bin/curl",', `${JSON.stringify(process.execPath)}, ${JSON.stringify(transport)},`)
    assert.ok(!fetch.includes('"/usr/bin/curl"'))
    fs.writeFileSync(path.join(source, 'deps_fetch.blood'), fetch)
    const deps = path.join(home, 'deps')
    require('./blood-fixture.cjs')(source, 'bs.deps.main', deps)

    const env = { ...process.env, HOME: home, BS_PROJECT: project, BS_DATA: data,
      BS_SESSION: home, BS_DEPS_OFFLINE: '0', JITPACK_FIXTURE_LOG: calls }
    const group = 'com.github.fixture'
    const request = (version, jitpack = true, phase = 'ready', offline = false) => {
      const req = { schema: 1, root: ':app', jitpack, unpack: false, offline,
        modules: { ':app': { dependencies: [{ configuration: 'implementation',
          module: `${group}:demo:${version}` }] } } }
      return JSON.parse(execFileSync(deps, ['graph'], { encoding: 'utf8',
        input: JSON.stringify(req), timeout: 15000,
        env: { ...env, JITPACK_FIXTURE_PHASE: phase } }))
    }
    const entry = (version, ext) => path.join(data, 'maven-v2', 'com/github/fixture/demo',
      version, `demo-${version}${ext}`)
    const log = () => fs.readFileSync(calls, 'utf8')

    // A build may fail before generating either its POM or its artifacts.
    assert.equal(request('1.0', true, 'missing').ok, false)
    assert.equal(fs.existsSync(entry('1.0', '.pom') + '.absent-1'), false)
    assert.equal(fs.existsSync(entry('1.0', '.module') + '.absent-1'), false)
    // Also cover markers left on disk by an earlier Studio release.
    for (const ext of ['.pom', '.module']) {
      const stale = entry('1.0', ext) + '.absent-1'
      fs.mkdirSync(path.dirname(stale), { recursive: true })
      fs.writeFileSync(stale, '')
    }
    const online = request('1.0')
    assert.equal(online.ok, true, online.error)
    assert.equal(online.components[0].repository, 'jitpack')
    assert.equal(online.stats.downloaded, 2)
    assert.match(online.log, /JitPack/)
    assert.ok(fs.existsSync(entry('1.0', '.pom') + '.sha256'))
    assert.ok(fs.existsSync(entry('1.0', '.jar') + '.sha256'))
    assert.ok(fs.existsSync(entry('1.0', '.module') + '.absent-1'))

    // A successful warm build must not re-request missing optional metadata.
    let before = log()
    const warm = request('1.0', true, 'missing')
    assert.equal(warm.ok, true, warm.error)
    assert.deepEqual(warm.components, online.components)
    assert.equal(warm.stats.downloaded, 0)
    assert.equal(log(), before)
    const offline = request('1.0', true, 'missing', true)
    assert.ok(offline.ok, offline.error)
    assert.deepEqual(offline.components, online.components)
    assert.equal(log(), before)

    // A POM can be available before the requested JAR, too.
    assert.equal(request('2.0', true, 'pom-only').ok, false)
    assert.ok(fs.existsSync(entry('2.0', '.pom')))
    assert.equal(fs.existsSync(entry('2.0', '.jar') + '.absent-1'), false)
    const afterJar = request('2.0')
    assert.ok(afterJar.ok, afterJar.error)
    assert.equal(afterJar.stats.downloaded, 1)

    // Existing Central/Google miss caching remains unchanged, and enabling
    // JitPack later is still a distinct repository set.
    assert.equal(request('3.0', false).ok, false)
    assert.ok(fs.existsSync(entry('3.0', '.pom') + '.absent'))
    before = log()
    assert.equal(request('3.0', false).ok, false)
    assert.equal(log(), before)
    assert.ok(request('3.0').ok)

    // A stale optional module miss without a pinned POM must not block a
    // later module-only publication.
    assert.equal(request('4.0', true, 'missing').ok, false)
    const oldModule = entry('4.0', '.module') + '.absent-1'
    fs.mkdirSync(path.dirname(oldModule), { recursive: true })
    fs.writeFileSync(oldModule, '')
    const moduleOnly = request('4.0', true, 'module-only')
    assert.ok(moduleOnly.ok, moduleOnly.error)
    assert.equal(moduleOnly.components[0].metadata, 'module')
    before = log()
    const warmModule = request('4.0', true, 'missing')
    assert.ok(warmModule.ok, warmModule.error)
    assert.deepEqual(warmModule.components, moduleOnly.components)
    assert.equal(log(), before)

    // An unavailable origin isn't evidence the artifact will never exist.
    assert.equal(request('5.0', true, 'forbidden').ok, false)
    assert.equal(fs.existsSync(entry('5.0', '.pom') + '.absent-1'), false)
    assert.ok(request('5.0').ok)
  })
