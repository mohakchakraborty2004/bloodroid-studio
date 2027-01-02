// Compile a
// disposable entry point with fixture pins and a local metadata reader only.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { execFileSync, execFile } = require('node:child_process')
const { createHash } = require('node:crypto')

const sdk = '<sdk:sdk-repository xmlns:sdk="fixture">' +
  '<license id="android-sdk-license" type="text">Package terms\n</license>' +
  ['platforms;android-35', 'build-tools;34.0.0'].map((path, i) =>
    `<remotePackage path="${path}"><uses-license ref="android-sdk-license"/><channelRef ref="channel-0"/>` +
    (i ? '<url>build-tools_r34-linux.zip</url><url>build-tools_r34-macosx.zip</url>' : '<url>platform-35_r02.zip</url>') +
    '</remotePackage>').join('') + '</sdk:sdk-repository>'
const download = '<div class="sdk-terms">\nDownload <em>fixture</em>\n</div>'
const adb = ['linux', 'mac'].map(host =>
  `<div id="dac-download-${host}-dialog-id"><div class="dialog-content-stretch sdk-terms">Phone terms</div>` +
  `<a href="platform-tools-latest-${host === 'mac' ? 'darwin' : 'linux'}.zip"></a></div>`).join('')
const hash = text => createHash('sha256').update(text).digest('hex')

function build(dir) {
  const source = name => join(__dirname, '..', 'native', name + '.blood')
  const fixture = fs.readFileSync(source('terms'), 'utf8')
    .replace('"/usr/bin/curl",', `${JSON.stringify(process.execPath)}, "fetch.cjs",`)
    .replace('f9cfb05d7f81b0de94e757d21ecba55f011a16acec83afda2744649f01aab54a', hash('Download fixture'))
    .replace('1f8729233617b193fd619213792ae16a41b95d2bbbf525dfe66998252ba68b16', hash('Package terms\n'))
    .replace('3e871d81666405886a98eed9c2c6bc5f51b69f4bfd43876f8806428f018fb60e', hash('Phone terms'))
  assert.ok(!fixture.includes("/usr/bin/curl"))
  fs.writeFileSync(join(dir, 'terms.blood'), fixture)
  fs.writeFileSync(join(dir, 'fetch.cjs'), `
    const fs = require('node:fs')
    const url = process.argv.at(-1)
    const file = {
      'https://developer.android.com/studio/terms?hl=en': 'download',
      'https://developer.android.com/tools/releases/platform-tools?hl=en': 'adb',
      'https://dl.google.com/android/repository/repository2-3.xml': 'sdk'
    }[url]
    fs.appendFileSync('calls', file + '\\n')
    process.stdout.write(fs.readFileSync(file))
  `)
  fs.writeFileSync(join(dir, 'main.blood'), `
    namespace bs.fixture
    pub fn main() -> u8 {
        provide { bs.sys.Host } {
            let req = bs.json.read()
            let args = bs.sys.args()
            let result = if args[0] == "review" { bs.terms.review(bs.json.get(req, "component")) }
                else if bs.terms.consume(req) { "true" } else { "false" }
            if bs.sys.write_fd(1, result) { 0 } else { 1 }
        }
    }
  `)
  require('./blood-fixture.cjs')(dir, 'bs.fixture.main', join(dir, 'driver'))
}

test('Android agreement review and one-time consent in Blood', {
  skip: process.platform !== 'linux' && 'Linux build fixture'
}, async t => {
  const dir = fs.mkdtempSync(join(tmpdir(), 'terms fixture '))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  build(dir)
  const save = (name, value) => fs.writeFileSync(join(dir, name), value)
  const read = name => fs.readFileSync(join(dir, name), 'utf8')
  const session = join(dir, 'session')
  fs.mkdirSync(session, { mode: 0o700 })
  save('download', download)
  save('adb', adb)
  save('sdk', sdk)
  const call = (op, req, path = session) => new Promise((resolve, reject) => {
    const child = execFile(join(dir, 'driver'), [op], {
      cwd: dir, env: { ...process.env, BS_SESSION: path }, timeout: 10000
    }, (err, result) => {
      if (err) return reject(err)
      try { resolve(JSON.parse(result)) } catch (e) { reject(e) }
    })
    child.stdin.end(typeof req === 'string' ? req : JSON.stringify(req))
  })
  const review = component => call('review', { component })
  const consume = req => call('consume', req)
  const accept = (component, { review }) => ({ network: true, component, review, acceptDownload: true, acceptSDK: true })

  await t.test('reject unknown component or missing session before fetching', async () => {
    assert.ok((await review('guest')).error)
    assert.ok((await review('gradle')).error)
    assert.ok((await call('review', { component: 'java' }, '')).error)
    assert.ok(!fs.existsSync(join(dir, 'calls')))
  })

  await t.test('each SDK component requires its own review and literal booleans', async () => {
    for (const component of ['java', 'kotlin', 'processors', 'native']) {
      const result = await review(component)
      assert.match(result.text, /Download fixture[\s\S]*Package terms\n$/)
      assert.match(result.review, /^[a-f0-9]{64}$/)
      const req = accept(component, result)
      const calls = read('calls')
      for (const key of ['network', 'acceptDownload', 'acceptSDK']) {
        for (const bad of [undefined, false, 1, 'true', null]) assert.equal(await consume({ ...req, [key]: bad }), false)
      }
      assert.equal(await consume({ ...req, component: component === 'java' ? 'kotlin' : 'java' }), false)
      assert.equal(await consume({ ...req, review: '../terms.current' }), false)
      assert.equal(await consume(JSON.stringify(req).slice(0, -1) + ',"accept\\u0053DK":false}'), false)
      assert.equal(await call('consume', req, dir), false)
      assert.equal(read('calls'), calls)
      assert.equal(await consume(req), true)
      assert.equal(await consume(req), false)
      assert.equal(read('calls'), calls + 'download\nsdk\n')
    }
  })

  await t.test('adb needs only download consent, concurrent consumes produce one winner', async () => {
    save('calls', '')
    const result = await review('adb')
    assert.match(result.text, /Phone terms$/)
    const req = accept('adb', result)
    delete req.acceptSDK
    assert.equal(await consume({ ...req, acceptDownload: 'true' }), false)
    assert.deepEqual((await Promise.all([consume(req), consume(req)])).sort(), [false, true])
    assert.equal(read('calls'), 'adb\nadb\n')
  })

  await t.test('superseded, expired and modified records cannot be consumed', async () => {
    const old = accept('java', await review('java'))
    const req = accept('java', await review('java'))
    assert.notEqual(req.review, old.review)
    assert.equal(await consume(old), false)
    const record = 'session/terms.' + req.review
    save(record, read(record).replace(/\n(\d+)\n/, (_, seconds) => '\n' + (Number(seconds) - 900) + '\n'))
    assert.equal(await consume(req), false)
    const modified = accept('java', await review('java'))
    const changed = 'session/terms.' + modified.review
    save(changed, read(changed).replace('Package terms', 'Other terms'))
    assert.equal(await consume(modified), false)
  })

  await t.test('changed agreements and license metadata fail closed before and after review', async () => {
    for (const [name, source, changed] of [
      ['download', download, download.replace('fixture', 'new')],
      ['adb', adb, adb.replaceAll('Phone', 'Updated')],
      ['sdk', sdk, sdk.replace('Package', 'New')],
      ['sdk', sdk, sdk.replace('ref="android-sdk-license"', 'ref="different"')],
      ['sdk', sdk, sdk.replace('channel-0', 'channel-1')],
      ['sdk', sdk, sdk.replace('platform-35_r02', 'platform-35_r03')],
      ['sdk', sdk, sdk.replace('build-tools;34.0.0', 'build-tools;35.0.0')],
      ['sdk', sdk, sdk.replace('<channelRef', '<uses-license ref="other"/><channelRef')]
    ]) {
      const component = name === 'adb' ? 'adb' : 'java'
      const req = accept(component, await review(component))
      assert.ok(req.review)
      save(name, changed)
      assert.equal(await consume(req), false)
      assert.ok((await review(component)).error)
      save(name, source)
      assert.equal(await consume(req), false)
    }
  })
})

// Optional integration check. Only public agreement pages and repository
// metadata are requested. No consent flags or install commands are sent.
test('live tools license reviews both SDK and Platform Tools agreements', {
  skip: process.env.BS_LIVE_TERMS !== '1' && 'set BS_LIVE_TERMS=1 to check public metadata'
}, t => {
  const { env } = require('./session.cjs').fixture(t)
  const license = (component, network) => JSON.parse(execFileSync(join(env.BS_BIN, 'tools'), ['license'], {
    env: { ...process.env, ...env }, input: JSON.stringify({ component, network }), timeout: 75000
  }))
  assert.ok(license('java', 'true').error)
  const sdkReview = license('java', true)
  assert.ifError(sdkReview.error)
  assert.match(sdkReview.review, /^[a-f0-9]{64}$/)
  assert.ok(sdkReview.text.includes('https://developer.android.com/studio/terms?hl=en'))
  assert.ok(sdkReview.text.includes('https://dl.google.com/android/repository/repository2-3.xml'))
  assert.ok(sdkReview.text.length > 33000)
  const phoneReview = license('adb', true)
  assert.ifError(phoneReview.error)
  assert.match(phoneReview.review, /^[a-f0-9]{64}$/)
  assert.notEqual(phoneReview.review, sdkReview.review)
  assert.ok(phoneReview.text.includes('https://developer.android.com/tools/releases/platform-tools?hl=en'))
  assert.ok(phoneReview.text.length > 16000)
  assert.deepEqual(fs.readdirSync(env.BS_DATA), [])
})
