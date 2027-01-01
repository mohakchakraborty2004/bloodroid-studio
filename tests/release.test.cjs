// Release APKs and App Bundles of build variants, built without Gradle.
// The first test needs only the compiled workers. The second builds real
// outputs: run it with BS_RELEASE_APK=1, JDK 17, BS_ANDROID_JAR, SDK
// build-tools (aapt, aapt2, apksigner, dexdump) on PATH, BS_R8 and network
// access to Google's Maven repository. It sees no Gradle and no Gradle cache. Compare its outputs with Gradle's using
// perf/forge/release-compare.cjs.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')
const {files} = require('./variant-fixture.cjs')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const real = {skip:process.env.BS_RELEASE_APK !== '1' && 'Set BS_RELEASE_APK=1 with Android tools'}

function project(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-release-'))
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  const root = path.join(home, 'project')
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), {recursive:true})
    fs.writeFileSync(path.join(root, name), text)
  }
  fs.mkdirSync(path.join(home, 'session'), {mode:0o700})
  const env = {...process.env, HOME:home, BS_SESSION:path.join(home, 'session'), BS_APP:app, BS_BIN:bin,
    BS_DATA:path.join(home, 'data'), BS_PROJECT:root, BS_KEY:'release'}
  // As on a computer that never had Gradle: the merger has to be downloaded.
  for (const name of Object.keys(env)) if (/^BS_SIGNING_|GRADLE|^BS_MERGER_DIR$/.test(name)) delete env[name]
  const call = (worker, op, request, extra = {}) => {
    const child = spawnSync(path.join(bin, worker), [op], {input:JSON.stringify(request), env:{...env, ...extra},
      encoding:'utf8', timeout:900000, maxBuffer:32 << 20})
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    return JSON.parse(child.stdout)
  }
  const build = (variant, options = {}, extra) => call('builder', 'build', {trust:true, variant, ...options}, extra)
  const edit = (name, from, to) => {
    const file = path.join(root, name), text = fs.readFileSync(file, 'utf8')
    assert.ok(text.includes(from), from)
    fs.writeFileSync(file, text.replace(from, to))
  }
  return {home, root, env, call, build, edit}
}

test('variants come from build types, flavor dimensions and filters, and Gradle gets the same task', t => {
  const {root, call, build, edit} = project(t)
  const {variants} = call('model', 'read', {})
  assert.equal(variants.module, ':app')
  assert.equal(variants.default, 'freePlayDebug')
  // The filter removes free with direct. AGP names flavors in dimension order.
  assert.deepEqual(variants.list.map(v => v.name).sort(), ['freePlay', 'paidDirect', 'paidPlay']
    .flatMap(name => ['Debug', 'Release', 'Staging'].map(type => name + type)).sort())
  const release = variants.list.find(v => v.name === 'paidPlayRelease')
  assert.deepEqual(release, {name:'paidPlayRelease', buildType:'release', flavors:'paid play', debuggable:false, minified:true})
  const staging = variants.list.find(v => v.name === 'freePlayStaging')
  assert.equal(staging.debuggable, false)
  assert.equal(staging.minified, false)

  for (const name of ['freeDirectRelease', 'nope']) {
    const unknown = build(name)
    assert.equal(unknown.ok, false)
    assert.match(unknown.log, new RegExp(`no variant ${name}`))
  }

  // Options that would change the output are never left out in silence.
  fs.writeFileSync(path.join(root, 'gradlew'), 'echo "wrapper $@" >&2\nexit 7\n')
  for (const [after, line, reason] of [
    ['android {', "splits { abi { enable true; reset(); include 'arm64-v8a' } }", /splits, which make several APKs, need Gradle/],
    ['android {', "dynamicFeatures = [':kit']", /dynamic feature modules need Gradle/],
    ['android {', "assetPacks = [':kit']", /asset packs need Gradle/],
    ['android {', 'androidResources { generateLocaleConfig true }', /generateLocaleConfig needs Gradle/],
    ['release {', 'pseudoLocalesEnabled true', /pseudo locales need Gradle/],
    ['release {', "optimization { keepRules { ignoreFrom('a:b') } }", /optimization block needs Gradle/],
  ]) {
    edit('app/build.gradle', after, after + '\n' + line)
    const refused = build('paidPlayRelease')
    assert.match(refused.log, reason)
    assert.match(refused.log, /wrapper --console=plain :app:assemblePaidPlayRelease/)
    edit('app/build.gradle', after + '\n' + line, after)
  }

  // What the graph cannot build reaches Gradle as the task of that variant.
  edit('kit/build.gradle', "compileSdk 36", "compileSdk 36\n    buildFeatures { dataBinding true }")
  assert.match(build('paidPlayRelease').log, /:kit: Compose, data binding and AIDL need Gradle[^]*wrapper --console=plain :app:assemblePaidPlayRelease/)
  assert.match(build('paidPlayRelease', {bundle:true}).log, /wrapper --console=plain :app:bundlePaidPlayRelease/)
})

test('release variants shrink, sign and bundle as Gradle does', real, t => {
  const {home, root, env, build, edit} = project(t)
  const run = (cmd, ...args) => execFileSync(cmd, args, {env, maxBuffer:64 << 20, stdio:['ignore', 'pipe', 'pipe']}).toString('latin1')
  const secret = 'test-store'
  run('keytool', '-genkeypair', '-storetype', 'PKCS12', '-keystore', path.join(root, 'upload.p12'), '-storepass', secret, '-keypass', secret,
    '-alias', 'upload', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '1000', '-dname', 'CN=Bloodroid Test Only')
  const local = path.join(root, 'local.properties')
  fs.writeFileSync(local, `upload.store=upload.p12\nupload.password=${secret}\nupload.alias=upload\nupload.keyPassword=${secret}\n`)
  const out = (...parts) => path.join(root, 'app/build/outputs', ...parts)
  const signature = apk => run('apksigner', 'verify', '-v', '--min-sdk-version', '23', '--print-certs', apk)

  const paid = build('paidPlayRelease')
  assert.equal(paid.ok, true, paid.log)
  const apk = out('apk/paidPlay/release/app-paid-play-release.apk')
  assert.equal(paid.apk, apk)
  assert.equal(paid.package, 'com.example.variants')
  assert.equal(paid.sha256, createHash('sha256').update(fs.readFileSync(apk)).digest('hex'))
  const badging = run('aapt', 'dump', 'badging', apk)
  // `paid` is in the first dimension, so its version code and field win over `play`.
  assert.match(badging, /versionCode='1007' versionName='1\.2-play'/)
  assert.match(badging, /uses-permission: name='android\.permission\.VIBRATE'/)
  assert.match(badging, /application-label:'Variants Release'/)
  assert.doesNotMatch(badging, /application-debuggable/)
  assert.match(badging, /uses-feature-not-required: name='com\.example\.dense'/)
  // Strings are unescaped once, not again on the way through the proto format.
  assert.ok(run('aapt2', 'dump', 'xmltree', '--file', 'AndroidManifest.xml', apk).includes('"/.*\\..*/.*"'))
  const names = run('unzip', '-Z1', apk).split('\n')
  assert.ok(names.includes('com/example/note.properties'))
  assert.ok(names.includes('assets/dexopt/baseline.prof'))
  const dex = run('unzip', '-p', apk, 'classes.dex')
  for (const text of ['paid paidPlay 100 https://release.example.com ', 'com/example/variants/MainActivity', 'com/example/kit/Reflected']) {
    assert.ok(dex.includes(text), text)
  }
  assert.ok(!dex.includes('dead code'))
  const mapping = fs.readFileSync(out('mapping/paidPlayRelease/mapping.txt'), 'utf8')
  assert.match(mapping, /com\.example\.variants\.Kept -> com\.example\.variants\.Kept:/)
  assert.match(mapping, /com\.example\.variants\.Badge -> com\.example\.variants\.Badge:/)
  const usage = fs.readFileSync(out('mapping/paidPlayRelease/usage.txt'), 'utf8')
  assert.match(usage, /com\.example\.variants\.Dead/)
  assert.match(usage, /void removed\(\)/)
  // Resource shrinking empties what nothing refers to and honours keep.xml.
  const table = run('aapt2', 'dump', 'resources', apk)
  const entry = name => table.slice(table.indexOf('drawable/' + name)).split('\n').slice(0, 2).join('\n')
  assert.match(entry('kept_by_list'), /\(file\)/)
  assert.doesNotMatch(entry('unused_picture'), /\(file\) res\/\S+\.xml[^]*drawable\/unused_picture/)
  // `crunchPngs false` keeps a picture as it is; `abiFilters` keeps one processor's libraries.
  const original = files['app/src/main/res/drawable-nodpi/picture.png'].toString('latin1')
  const shown = (file, text) => run('unzip', '-p', file, text.slice(text.indexOf('drawable/picture')).match(/\(file\) (\S+\.png)/)[1])
  assert.equal(shown(apk, table), original)
  assert.deepEqual(names.filter(name => name.startsWith('lib/')), ['lib/arm64-v8a/libandroidx.graphics.path.so'])
  const signed = signature(apk)
  assert.match(signed, /v1 scheme[^\n]*: true\n[^\n]*v2 scheme[^\n]*: true\n[^\n]*v3 scheme[^\n]*: true/)
  assert.match(signed, /CN=Bloodroid Test Only/)
  assert.match(paid.log, /Not run: lintVital/)

  assert.equal(fs.readdirSync(path.join(home, 'data/manifest-merger/31.7.3')).length, 9)
  assert.ok(!fs.existsSync(path.join(home, '.gradle')))

  const again = build('paidPlayRelease')
  assert.match(again.log, /cache hit/)
  assert.equal(again.sha256, paid.sha256)

  const bundle = build('paidPlayRelease', {bundle:true})
  assert.equal(bundle.ok, true, bundle.log)
  const aab = out('bundle/paidPlayRelease/app-paid-play-release.aab')
  assert.equal(bundle.apk, aab)
  const packed = run('unzip', '-Z1', aab).split('\n')
  for (const name of ['BundleConfig.pb', 'base/manifest/AndroidManifest.xml', 'base/resources.pb', 'base/dex/classes.dex',
    'base/assets/channel.txt', 'base/root/com/example/note.properties', 'BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map']) {
    assert.ok(packed.includes(name), name)
  }
  assert.match(run('jarsigner', '-verify', aab), /jar verified/)
  // Nothing that is published names a folder of this computer.
  for (const file of [apk, aab]) {
    for (const name of run('unzip', '-Z1', file).split('\n').filter(Boolean)) {
      assert.ok(!run('unzip', '-p', file, name).includes(home), `${path.basename(file)}: ${name}`)
    }
  }

  // A release that does not minify keeps every class and falls back to the library's release.
  const staging = build('freePlayStaging')
  assert.equal(staging.ok, true, staging.log)
  assert.equal(staging.package, 'com.example.variants.free.staging')
  const plain = run('unzip', '-p', staging.apk, 'classes.dex')
  assert.ok(plain.includes('dead code'))
  assert.ok(shown(staging.apk, run('aapt2', 'dump', 'resources', staging.apk)).length < original.length)
  assert.ok(plain.includes('freePlay'))
  assert.equal(run('unzip', '-p', staging.apk, 'assets/channel.txt'), 'freePlay\n')
  assert.match(run('aapt', 'dump', 'badging', staging.apk), /versionName='1\.2-free-play'/)
  assert.doesNotMatch(signature(staging.apk), /Bloodroid Test Only/)

  // The environment overrides the key. minSdk 28 needs no v1 signature, and v4 is written on request.
  const ci = {BS_SIGNING_STORE_FILE:path.join(root, 'upload.p12'), BS_SIGNING_STORE_PASSWORD:secret,
    BS_SIGNING_KEY_ALIAS:'upload', BS_SIGNING_KEY_PASSWORD:secret}
  fs.writeFileSync(local, '')
  const missing = build('paidDirectRelease')
  assert.equal(missing.ok, false)
  assert.match(missing.log, /signing configuration needs a store file, a store password and a key alias/)
  const injected = build('paidDirectRelease', {}, ci)
  assert.equal(injected.ok, true, injected.log)
  assert.match(signature(injected.apk), /CN=Bloodroid Test Only/)
  edit('kit/src/dense/java/com/example/kit/Density.java', '"dense"', '"denser"')
  const wrong = build('paidDirectRelease', {}, {...ci, BS_SIGNING_STORE_PASSWORD:'not-the-password'})
  assert.equal(wrong.ok, false)
  assert.doesNotMatch(wrong.log, /not-the-password/)

  fs.writeFileSync(local, `upload.store=upload.p12\nupload.password=${secret}\nupload.alias=upload\nupload.keyPassword=${secret}\n`)
  edit('app/build.gradle', 'enableV3Signing true', 'enableV3Signing true\n            enableV4Signing true')
  const fourth = build('paidDirectRelease')
  assert.equal(fourth.ok, true, fourth.log)
  assert.ok(fs.statSync(fourth.apk + '.idsig').size > 0)

  // Without a signing configuration the output is named as Gradle names it.
  edit('app/build.gradle', 'signingConfig signingConfigs.upload', '')
  const bare = build('paidDirectRelease')
  assert.equal(bare.ok, true, bare.log)
  assert.equal(bare.apk, out('apk/paidDirect/release/app-paid-direct-release-unsigned.apk'))

  // Passwords never reach the disk.
  const leaks = fs.readdirSync(path.join(home, 'data'), {recursive:true, withFileTypes:true}).filter(f => f.isFile())
    .filter(f => fs.readFileSync(path.join(f.parentPath, f.name)).includes(secret))
  assert.deepEqual(leaks.map(f => f.name), [])
})
