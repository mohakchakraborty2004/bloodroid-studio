// Release APKs and App Bundles of build variants, built without Gradle.
// The first test needs only the compiled workers. The second builds real
// outputs: run it with BS_RELEASE_APK=1, JDK 17, BS_ANDROID_JAR, SDK
// build-tools (aapt, aapt2, apksigner, dexdump) on PATH, BS_R8 and network
// access to Google's Maven repository. It sees no Gradle and no Gradle cache. Compare its outputs with Gradle's using
// perf/forge/release-compare.cjs.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const {crc32, inflateSync} = require('node:zlib')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')
const {files} = require('./variant-fixture.cjs')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const real = {skip:process.env.BS_RELEASE_APK !== '1' && 'Set BS_RELEASE_APK=1 with Android tools'}

// SDK dependencies belong in the signing block, outside the ZIP entries.
// Walk length-prefixed records so a coincidental string is never enough.
function sdkBlock(apk) {
  const data = fs.readFileSync(apk)
  const end = data.lastIndexOf(Buffer.from('504b0506', 'hex'))
  const directory = data.readUInt32LE(end + 16)
  if (data.toString('ascii', directory - 16, directory) !== 'APK Sig Block 42') return null
  const size = Number(data.readBigUInt64LE(directory - 24))
  let offset = directory - size
  assert.equal(Number(data.readBigUInt64LE(offset - 8)), size)
  while (offset < directory - 24) {
    const length = Number(data.readBigUInt64LE(offset))
    assert.ok(length >= 4 && offset + 8 + length <= directory - 24)
    if (data.readUInt32LE(offset + 8) === 0x504b4453) return data.subarray(offset + 12, offset + 8 + length)
    offset += length + 8
  }
  return null
}

// The profile must describe the DEX in this archive. R8 can produce
// different DEX files for APK and bundle builds of the same variant.
function checkProfile(run, archive, profile, prefix) {
  const read = name => Buffer.from(run('unzip', '-p', archive, name), 'latin1')
  const data = read(profile + 'baseline.prof')
  assert.equal(data.toString('ascii', 0, 8), 'pro\x00010\x00')
  assert.equal(read(profile + 'baseline.profm').toString('ascii', 0, 8), 'prm\x00002\x00')
  assert.ok(data[8] > 0)
  const header = inflateSync(data.subarray(17))
  let offset = 0, classes = 0
  for (let i = 0; i < data[8]; ++i) {
    const size = header.readUInt16LE(offset)
    const name = header.toString('utf8', offset + 16, offset + 16 + size).split('!').at(-1)
    assert.match(name, /^classes[0-9]*\.dex$/)
    const code = read(prefix + name)
    assert.equal(header.readUInt32LE(offset + 8), crc32(code))
    assert.equal(header.readUInt32LE(offset + 12), code.readUInt32LE(88))
    classes += header.readUInt16LE(offset + 2)
    offset += size + 16
  }
  assert.ok(classes > 0)
}

function project(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-release-'))
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  // A project on a second volume exercises the cross-device publish path.
  // Leave the cache and the signing home on the default temporary volume.
  const root = fs.mkdtempSync(path.join(process.env.BS_RELEASE_TEST_ROOT || home, 'project-'))
  t.after(() => fs.rmSync(root, {recursive:true, force:true}))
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

test('variants come from build types, flavor dimensions and filters, and unsupported variants never invoke Gradle', t => {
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

  // No release file may escape through a link, including an unsigned APK
  // selected after the signing configuration is read.
  for (const item of ['mapping', 'apk/paidPlay/release/app-paid-play-release-unsigned.apk']) {
    const link = path.join(root, 'app/build/outputs', item)
    fs.mkdirSync(path.dirname(link), {recursive:true})
    fs.symlinkSync(path.join(root, 'elsewhere'), link)
    assert.match(build('paidPlayRelease').log, /Refusing symlink/)
    fs.unlinkSync(link)
  }

  // Options that would change the output are never left out in silence.
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran-wrapper\nexit 7\n')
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
    assert.equal(refused.ok, false)
    assert.equal(refused.apk, '')
    edit('app/build.gradle', after + '\n' + line, after)
  }

  // Both APK and App Bundle diagnostics name the offending module.
  edit('kit/build.gradle', "compileSdk 36", "compileSdk 36\n    buildFeatures { dataBinding true }")
  for (const bundle of [false, true]) {
    const refused = build('paidPlayRelease', {bundle})
    assert.equal(refused.ok, false)
    assert.match(refused.log, /:kit: data binding, RenderScript and ML model binding need Gradle/)
  }
  assert.equal(fs.existsSync(path.join(root, 'ran-wrapper')), false)
})

test('an Android test extension does not hide the app packaging callback', t => {
  const {root, call} = project(t)
  fs.unlinkSync(path.join(root, 'app/build.gradle'))
  fs.writeFileSync(path.join(root, 'app/build.gradle.kts'), `
plugins { id("com.android.application") }
android { namespace = "com.example"; compileSdk = 36 }
androidComponents {
    onVariants(selector().withBuildType("release")) { variant ->
        variant.packaging.resources.excludes.addAll("META-INF/*.version")
    }
}
fun Project.androidComponents(block: TestAndroidComponentsExtension.() -> Unit) { }
`)
  const app = call('model', 'read', {full:true}).modules.find(m => m.path === ':app')
  assert.deepEqual(app.android.options.filter(o => o.name === 'packaging.resources.excludes'),
    [{scope:'variant:release', name:'packaging.resources.excludes', op:'+', value:'META-INF/*.version'}])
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
  const git = (...args) => run('git', '-C', root, '-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', ...args).trim()
  git('init', '-q')
  git('commit', '-q', '--allow-empty', '-m', 'fixture')
  const revision = git('rev-parse', 'HEAD')
  const generated = path.join(root, 'app/src/paidPlayRelease/generated/baselineProfiles')
  fs.mkdirSync(generated, {recursive:true})
  fs.writeFileSync(path.join(generated, 'startup-prof.txt'), 'Lcom/example/variants/MainActivity;\n')
  fs.writeFileSync(path.join(generated, 'baseline-prof.txt'), 'Lcom/example/variants/MainActivity;\n')
  const signature = apk => run('apksigner', 'verify', '-v', '--min-sdk-version', '23', '--print-certs', apk)

  edit('app/build.gradle', 'androidComponents {', `androidComponents {
    onVariants(selector().withBuildType('release')) { variant ->
        variant.packaging.resources.excludes.addAll('META-INF/*.version')
    }`)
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
  const lib = names.findIndex(n => n.endsWith('.so'))
  assert.ok(names.indexOf('classes.dex') < lib && lib < names.indexOf('resources.arsc'))
  assert.ok(names.includes('com/example/note.properties'))
  assert.ok(!names.some(n => /^META-INF\/[^/]+\.version$/.test(n)))
  assert.ok(names.includes('assets/dexopt/baseline.prof'))
  const properties = 'META-INF/com/android/build/gradle/app-metadata.properties'
  const vcs = 'META-INF/version-control-info.textproto'
  assert.equal(run('unzip', '-p', apk, properties), 'appMetadataVersion=1.1\nandroidGradlePluginVersion=8.7.3\n')
  assert.equal(run('unzip', '-p', apk, vcs), `repositories {\n  system: GIT\n  local_root_path: "$PROJECT_DIR"\n  revision: "${revision}"\n}\n`)
  assert.ok(sdkBlock(apk)?.length > 100)
  assert.ok(!names.some(n => n.endsWith('dependencies.pb')))
  checkProfile(run, apk, 'assets/dexopt/', '')
  run('zipalign', '-c', '-P', '16', '4', apk)
  assert.ok(run('unzip', '-p', apk, 'classes.dex').includes('com/example/variants/MainActivity'))
  const dex = run('unzip', '-p', apk, 'classes*.dex')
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
  git('commit', '-q', '--allow-empty', '-m', 'next revision')
  const moved = build('paidPlayRelease')
  assert.equal(moved.ok, true, moved.log)
  assert.ok(run('unzip', '-p', moved.apk, vcs).includes(git('rev-parse', 'HEAD')))

  const bundle = build('paidPlayRelease', {bundle:true})
  assert.equal(bundle.ok, true, bundle.log)
  const aab = out('bundle/paidPlayRelease/app-paid-play-release.aab')
  assert.equal(bundle.apk, aab)
  const packed = run('unzip', '-Z1', aab).split('\n')
  const metadata = 'BUNDLE-METADATA/com.android.tools'
  const dependencies = run('unzip', '-p', aab, metadata + '.build.libraries/dependencies.pb')
  assert.ok(dependencies.includes('startup-runtime') && dependencies.includes('graphics-path'))
  assert.ok(dependencies.includes('base') && dependencies.includes('https://dl.google.com/dl/android/maven2/'))
  assert.ok(JSON.parse(run('unzip', '-p', aab, metadata + '/r8.json')).version)
  assert.equal(run('unzip', '-p', aab, metadata + '.build.gradle/app-metadata.properties'), run('unzip', '-p', apk, properties))
  assert.equal(run('unzip', '-p', aab, 'base/root/' + vcs), run('unzip', '-p', apk, vcs))
  checkProfile(run, aab, metadata + '.build.profiles/', 'base/dex/')
  for (const name of ['BundleConfig.pb', 'base/manifest/AndroidManifest.xml', 'base/resources.pb', 'base/dex/classes.dex',
    'base/assets/channel.txt', 'base/root/com/example/note.properties', 'BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map']) {
    assert.ok(packed.includes(name), name)
  }
  assert.ok(!packed.some(n => /^base\/root\/META-INF\/[^/]+\.version$/.test(n)))
  assert.match(run('jarsigner', '-verify', aab), /jar verified/)
  // Nothing that is published names a folder of this computer.
  for (const file of [apk, aab]) {
    for (const name of run('unzip', '-Z1', file).split('\n').filter(Boolean)) {
      const data = run('unzip', '-p', file, name)
      assert.ok(!data.includes(home) && !data.includes(root), `${path.basename(file)}: ${name}`)
    }
  }

  // A release that does not minify keeps every class and falls back to the library's release.
  edit('app/build.gradle', 'android {', 'android {\n    vcsInfo { include = false }\n    dependenciesInfo { includeInBundle = false }')
  edit('app/build.gradle', 'androidComponents {', `androidComponents {
    beforeVariants(selector().withBuildType('staging')) { variant ->
        variant.dependenciesInfo.includedInApk = false
    }`)

  const staging = build('freePlayStaging')
  assert.equal(staging.ok, true, staging.log)
  assert.equal(staging.package, 'com.example.variants.free.staging')
  assert.equal(sdkBlock(staging.apk), null)
  assert.ok(!run('unzip', '-Z1', staging.apk).includes(vcs))
  const optedOut = build('freePlayStaging', {bundle:true})
  assert.equal(optedOut.ok, true, optedOut.log)
  const excluded = run('unzip', '-Z1', optedOut.apk)
  assert.ok(!excluded.includes('dependencies.pb') && !excluded.includes(vcs))
  assert.match(run('unzip', '-Z1', staging.apk), /^META-INF\/androidx.startup_startup-runtime\.version$/m)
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
  assert.match(run('apksigner', 'verify', '-v', '--print-certs', injected.apk), /CN=Bloodroid Test Only/)
  // apksigner reports the schemes it verified. Check the archive too,
  // since v1 entries can be present even when verification only used v2.
  assert.doesNotMatch(run('unzip', '-Z1', injected.apk), /^META-INF\/[^/\n]+\.SF$/mi)
  edit('kit/src/dense/java/com/example/kit/Density.java', '"dense"', '"denser"')
  const wrong = build('paidDirectRelease', {}, {...ci, BS_SIGNING_STORE_PASSWORD:'not-the-password'})
  assert.equal(wrong.ok, false)
  assert.doesNotMatch(wrong.log, /not-the-password/)

  fs.writeFileSync(local, `upload.store=upload.p12\nupload.password=${secret}\nupload.alias=upload\nupload.keyPassword=${secret}\n`)
  edit('app/build.gradle', 'enableV3Signing true', 'enableV3Signing true\n            enableV4Signing true')
  const fourth = build('paidDirectRelease')
  assert.equal(fourth.ok, true, fourth.log)
  assert.ok(fs.statSync(fourth.apk + '.idsig').size > 0)
  assert.ok(sdkBlock(fourth.apk)?.length > 100)
  assert.match(run('unzip', '-Z1', fourth.apk), /^META-INF\/[^/\n]+\.SF$/mi)

  const map = out('mapping/paidDirectRelease/mapping.txt')
  fs.unlinkSync(map)
  fs.unlinkSync(fourth.apk + '.idsig')
  const restored = build('paidDirectRelease')
  assert.equal(restored.ok, true, restored.log)
  assert.ok(fs.statSync(map).size > 0)
  assert.ok(fs.statSync(restored.apk + '.idsig').size > 0)

  // Without a signing configuration the output is named as Gradle names it.
  edit('app/build.gradle', 'signingConfig signingConfigs.upload', '')
  const bare = build('paidDirectRelease')
  assert.equal(bare.ok, true, bare.log)
  assert.equal(bare.apk, out('apk/paidDirect/release/app-paid-direct-release-unsigned.apk'))
  assert.equal(sdkBlock(bare.apk), null)

  // Passwords never reach the disk.
  const leaks = fs.readdirSync(path.join(home, 'data'), {recursive:true, withFileTypes:true}).filter(f => f.isFile())
    .filter(f => fs.readFileSync(path.join(f.parentPath, f.name)).includes(secret))
  assert.deepEqual(leaks.map(f => f.name), [])
})

test('a release uses L8 for Java time and packages licences of its runtime libraries', real, t => {
  const {env, edit, build} = project(t)
  edit('app/build.gradle', "id 'com.android.application'", "id 'com.android.application'\n    id 'com.google.android.gms.oss-licenses-plugin'")
  edit('app/build.gradle', 'compileOptions {', 'compileOptions {\n        coreLibraryDesugaringEnabled true')
  edit('app/src/main/java/com/example/variants/MainActivity.java', 'Edition.name()', 'java.time.LocalDate.now().toString() + Edition.name()')
  const variant = 'freePlayStaging'
  const incomplete = build(variant)
  assert.equal(incomplete.ok, false)
  assert.match(incomplete.log, /no coreLibraryDesugaring dependency/)
  edit('app/build.gradle', 'dependencies {', "dependencies {\n    coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs:2.1.5'")
  const result = build(variant)
  assert.equal(result.ok, true, result.log)
  const read = pattern => execFileSync('unzip', ['-p', result.apk, pattern], {env, maxBuffer:64 << 20})
  const dex = read('classes*.dex').toString('latin1')
  assert.ok(dex.includes('Lj$/time/LocalDate;'))
  // Chronology lookup can retain other calendars, including HijrahDate.
  // Flow is part of the same desugared library and unrelated to LocalDate.
  assert.ok(!dex.includes('Lj$/util/concurrent/Flow;'))
  const table = execFileSync('aapt2', ['dump', 'resources', result.apk], {env, encoding:'utf8'})
  const resource = name => read(new RegExp('raw/' + name + '[^]*?\\(file\\) (\\S+)').exec(table)[1])
  const text = resource('third_party_licenses')
  const lines = resource('third_party_license_metadata').toString().trimEnd().split('\n')
  assert.ok(lines.some(line => /startup/i.test(line)), lines.join('\n'))
  for (const line of lines) {
    const [, offset, length] = /^(\d+):(\d+) .+$/.exec(line)
    assert.ok(+length > 0 && +offset + +length <= text.length, line)
  }
  assert.ok(text.includes('apache.org/licenses/'))
  const cached = build(variant)
  assert.equal(cached.ok, true, cached.log)
  assert.equal(cached.sha256, result.sha256)
})

test('Firebase Performance wraps OkHttp once only for enabled app variants', real, t => {
  const {root, env, build, edit} = project(t)
  // A local SDK stand-in has the same descriptors and delegates straight
  // back to Call. Rewriting that delegation would cause infinite recursion.
  const write = (name, text) => {
    const file = path.join(root, 'app/src/main/java', name + '.java')
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, text)
  }
  write('okhttp3/Response', 'package okhttp3; public class Response {}')
  write('okhttp3/Callback', 'package okhttp3; public interface Callback {}')
  write('okhttp3/Call', `package okhttp3; public interface Call {
    Response execute(); void enqueue(Callback cb); void enqueue(String unrelated);
  }`)
  write('com/google/firebase/perf/network/FirebasePerfOkHttpClient', `package com.google.firebase.perf.network;
    import okhttp3.*;
    public class FirebasePerfOkHttpClient {
      public static Response execute(Call c) { return c.execute(); }
      public static void enqueue(Call c, Callback cb) { c.enqueue(cb); }
    }`)
  write('example/Client', `package example; import okhttp3.*;
    public class Client {
      public Response run(Call c, Callback cb) {
        c.enqueue(cb);
        c.enqueue("other");
        return c.execute();
      }
    }`)
  const dex = enabled => {
    const release = build('paidPlayStaging')
    assert.ok(release.ok, release.log)
    // Keep the disassembly of unrelated AndroidX classes out of memory.
    const filter = 'dexdump -d "$1" | grep -E "invoke-.*(FirebasePerfOkHttpClient|Lokhttp3/Call;)"'
    const calls = execFileSync('sh', ['-c', filter, 'sh', release.apk], {env, encoding:'utf8'}).split('\n')
    for (const method of ['execute', 'enqueue']) {
      assert.equal(calls.filter(line => line.includes('FirebasePerfOkHttpClient;.' + method + ':')).length, enabled ? 1 : 0)
      assert.equal(calls.filter(line => line.includes('Lokhttp3/Call;.' + method + ':') && !line.includes('Ljava/lang/String;')).length, enabled ? 1 : 2)
    }
    assert.equal(calls.filter(line => line.includes('Lokhttp3/Call;.enqueue:(Ljava/lang/String;)V')).length, 1)
  }
  dex(false) // SDK present without the plugin.
  edit('app/build.gradle', "id 'com.android.application'", "id 'com.android.application'\n    id 'com.google.firebase.firebase-perf' version '2.0.2'")
  dex(true)
  edit('app/build.gradle', 'staging {', 'staging {\n            FirebasePerformance { instrumentationEnabled false }')
  dex(false)
  fs.appendFileSync(path.join(root, 'gradle.properties'), 'firebasePerformanceInstrumentationEnabled=true\n')
  dex(true)
  edit('gradle.properties', 'InstrumentationEnabled=true', 'InstrumentationEnabled=false')
  dex(false)
})

test('unused resource constants stay out of R8 and the app is the same', real, t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-constants-'))
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  const run = (cmd, ...args) => execFileSync(cmd, args, {stdio:['ignore', 'pipe', 'pipe'], maxBuffer:16 << 20})
  const write = (name, text) => {
    const file = path.join(home, name)
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, text)
    return file
  }
  const longName = 'resource_' + 'x'.repeat(128)
  const field = (name, value) => `public static final int ${name} = ${value};`
  // The field of `used` is read from a class compiled against another value,
  // so the reference stays, as with the constants of modules.
  const sources = [
    write('src/a/R.java', `package a; public final class R { public static final class string {
      ${field('used', '2130000001')} ${field('unused', '2130000002')} ${field('reflected', '2130000003')} ${field(longName, '2130000009')} ${field('asked', '2130000004')}
      ${field('declared', '2130000005')} ${field('byName', '2130000006')} ${field('define_lib', '2130000007')} ${field('library_lib', '2130000008')} }
      public static final class styleable { public static final int[] Row = {1, 2}; ${field('Row_gone', '0')} } }`),
    write('src/b/R.java', `package b; public final class R { public static final class id { ${field('keptOne', '7')} ${field('other', '8')} } }`),
    write('src/a/Main.java', `package a; public class Main { public static void main(String[] args) throws Exception {
      System.out.println(R.string.used + R.styleable.Row.length + R.string.class.getField("reflected").getInt(null));
      System.out.println(R.string.class.getField("${longName}").getInt(null));
      System.out.println(R.string.class.getDeclaredField("declared").getInt(null));
      System.out.println(Class.forName("a.R$string").getField("byName").getInt(null));
      for (java.lang.reflect.Field f : R.string.class.getFields()) System.out.println(f.getName()); } }
      class Extra { int extra() { return 42; } }`),
  ]
  const classes = path.join(home, 'classes'), stub = path.join(home, 'stub')
  const changed = write('stub/a/R.java', fs.readFileSync(sources[0], 'utf8').replaceAll('final int ', 'int '))
  for (const dir of [classes, stub]) fs.mkdirSync(dir, {recursive:true})
  run('javac', '--release', '11', '-d', classes, sources[0], sources[1])
  run('javac', '--release', '11', '-d', stub, changed)
  run('javac', '--release', '11', '-cp', stub, '-d', classes, sources[2])
  run('javac', '-nowarn', '-d', path.join(home, 'forge'), '-cp', process.env.BS_R8, path.join(app, 'forge/ForgeShrink.java'))
  write('none.txt', '')
  const shrink = (name, rules) => {
    const work = path.join(home, name), report = path.join(work, 'report')
    const file = write(name + '.rules', `-keep class a.Main { public static void main(java.lang.String[]); }
      -keep class !b.R$string, b.R$* { int kept*; } # not "other"
      -keepclasseswithmembers class **.R$* { public static final int define_*; }
      -keepclassmembers class **.R$string { !static *; int library_*; }
      -keep,allowshrinking class * { public *; }
      -if class a.R$string { int asked; } -keep class a.Extra { *; }
      -keepattributes InnerClasses,EnclosingMethod\n${rules}`)
    fs.mkdirSync(work)
    const args = write(name + '.args', ['mode=r8', 'work=' + work, 'report=' + report, 'min=23', 'threads=2',
      'lib=' + process.env.BS_ANDROID_JAR, 'program=' + classes, 'rules=' + file].join('\n') + '\n')
    run('java', '-cp', path.join(home, 'forge') + path.delimiter + process.env.BS_R8, 'ForgeShrink', args)
    const read = file => fs.readFileSync(path.join(report, file), 'utf8')
    return {dex:fs.readFileSync(path.join(work, 'dex/classes.dex')), usage:read('usage.txt'), mapping:read('mapping.txt')}
  }
  const less = shrink('less', '')
  // Rules from another file are not read, so everything goes to R8.
  const all = shrink('all', '-include ' + path.join(home, 'none.txt'))
  assert.match(all.usage, /int unused/)
  assert.match(all.usage, /int Row_gone/)
  assert.doesNotMatch(less.usage, /int (unused|Row_gone)/)
  assert.doesNotMatch(less.usage, new RegExp('int ' + longName))
  const text = less.dex.toString('latin1')
  for (const name of [longName, 'reflected', 'declared', 'byName', 'define_lib', 'library_lib', 'keptOne']) assert.ok(text.includes(name), name)
  assert.ok(!text.includes('other'))
  assert.ok(less.dex.equals(all.dex))
  assert.equal(less.mapping, all.mapping)
  // A rule for every constant, as some libraries have, keeps every one.
  const every = shrink('every', '-keepclassmembers class **.R$* { public static <fields>; }')
  for (const name of ['unused', 'Row_gone', 'asked']) assert.ok(every.dex.toString('latin1').includes(name), name)
})

test('optimized shrinking keeps the app resource IDs used by live code in APK and bundle', real, t => {
  const {home, root, env, build, edit} = project(t)
  // Plugin 9 enables optimized shrinking. The only use of greeting is a
  // getString call in the app itself, with no library or XML reference.
  edit('build.gradle', files['build.gradle'], files['build.gradle'].replaceAll('8.7.3', '9.5.3'))
  edit('app/build.gradle', 'signingConfig signingConfigs.upload', '')
  const run = (cmd, ...args) => execFileSync(cmd, args, {env, cwd:home, maxBuffer:16 << 20})
  for (const bundle of [false, true]) {
    const result = build('paidPlayRelease', {bundle})
    assert.equal(result.ok, true, result.log)
    let archive = result.apk
    if (bundle) {
      // aapt2 expects the proto table and manifest at the archive root.
      fs.writeFileSync(path.join(home, 'resources.pb'), run('unzip', '-p', archive, 'base/resources.pb'))
      fs.writeFileSync(path.join(home, 'AndroidManifest.xml'), run('unzip', '-p', archive, 'base/manifest/AndroidManifest.xml'))
      run('jar', 'cf', 'base.apk', 'resources.pb', 'AndroidManifest.xml')
      archive = 'base.apk'
    }
    const table = run('aapt2', 'dump', 'resources', archive).toString()
    // An empty entry in the proto table is not a usable string.
    const live = table.match(/resource (0x7f[0-9a-f]+) string\/greeting[^\n]*\n\s+\(\) "play"/)
    assert.ok(live, 'missing greeting value in ' + result.apk)
    assert.doesNotMatch(table, /string\/unused_text[^\n]*\n\s+\(\) "never shown"/)
    fs.writeFileSync(path.join(home, 'classes.dex'), run('unzip', '-p', result.apk, bundle ? 'base/dex/classes.dex' : 'classes.dex'))
    const code = run('dexdump', '-d', 'classes.dex').toString()
    const reference = new RegExp('const v[0-9]+, [^\\n]*#' + live[1].slice(2) + '\\b')
    assert.ok(reference.test(code), 'missing DEX constant for ' + live[1] + ' in ' + result.apk)
  }
})
