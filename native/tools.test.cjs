// Run after the native build. No SDK downloads or real license acceptance.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { setTimeout: delay } = require('node:timers/promises')

const app = path.resolve(__dirname, '..')
const tools = path.join(app, 'build/tools')

function fixture(t, program = tools) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'Studio 工具 '))
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  const data = path.join(home, 'Library/Application Support/bloodroid-studio')
  const session = path.join(home, 'Session')
  const bin = path.join(home, 'Studio.app/Contents/Resources/build')
  for (const d of [session, bin]) fs.mkdirSync(d, {recursive:true, mode:0o700})
  fs.symlinkSync(program, path.join(bin, 'tools'))
  const env = {HOME:home, PATH:path.join(home,'bin'), BS_OS:'mac', BS_ARCH:'arm64',
    BS_DATA:data, BS_SESSION:session, BS_BIN:bin, BS_APP:app, LANG:'C.UTF-8',
    https_proxy:'http://127.0.0.1:1'}
  function write(file, text = '') {
    fs.mkdirSync(path.dirname(file), {recursive:true, mode:0o700})
    fs.writeFileSync(file, text, {mode:0o700})
    return file
  }
  function call(op, args = {}) {
    const r = spawnSync(program, [op], {env, input:JSON.stringify(args), encoding:'utf8', timeout:12000})
    assert.ifError(r.error)
    assert.equal(r.status, 0, r.stderr || r.stdout)
    return JSON.parse(r.stdout)
  }
  async function finish() {
    for (let i = 0; i < 100; i++) {
      const job = call('progress')
      if (!job.active) return job
      await delay(50)
    }
    throw new Error('Setup job did not complete')
  }
  function java() {
    const jdk = path.join(home, 'Library/Java/JavaVirtualMachines/My JDK 17/Contents/Home')
    write(path.join(jdk, 'release'), 'IMPLEMENTOR="Fixture"\nJAVA_VERSION="17.0.21"\n')
    for (const name of ['java','javac','keytool']) write(path.join(jdk,'bin',name))
    return jdk
  }
  function platform(sdk) {
    const platform = path.join(sdk,'platforms/android-35')
    write(path.join(platform,'core-for-system-modules.jar'))
    return write(path.join(platform,'android.jar'))
  }
  function build(sdk) {
    const directory = path.join(sdk,'build-tools/34.0.0')
    for (const name of ['d8','aapt','aapt2','zipalign','apksigner']) write(path.join(directory,name))
    return directory
  }
  return {call, env, session, bin, data, home, write, java, platform, build, finish}
}

test('fresh macOS setup and one-time consent fail closed before writing tools', t => {
  const {call, data} = fixture(t)
  const s = call('tools')
  assert.equal(s.java, false)
  assert.equal(s.kotlin, false)
  assert.doesNotMatch(JSON.stringify(s), /gradle/i)
  assert.match(call('license', {component:'gradle',network:true}).error, /Unknown license/)
  assert.match(call('license', {network:true}).error, /Unknown license/)
  assert.equal(s.javaNeedsSDK, true)
  assert.match(s.javaPlan, /JDK 17, Android API 35, Build Tools 34/)
  assert.doesNotMatch(s.javaPlan, /Gradle|Platform Tools|Kotlin/)
  assert.ok(call('license', {component:'java'}).error)
  for (const component of ['java','kotlin','processors','native','gradle','adb']) {
    for (const extra of [{}, {network:'true'}, {network:true}, {network:true,acceptDownload:true,
      acceptSDK:true, review:'not-a-real-review'}]) {
      assert.ok(call('install',{component,...extra}).error)
    }
  }
  assert.ok(call('install',{network:true, component:'guest'}).error)
  assert.ok(call('install',{network:true, component:'../bad'}).error)
  assert.equal(call('progress').active, false)
  assert.equal(fs.existsSync(data), false)
})

test('standalone ADB, JDK and split Android SDK paths are discovered independently', t => {
  const {call, home, env, data, write, java, platform, build} = fixture(t)
  const adb = write(path.join(data,'platform-tools/adb'))
  const sdk = path.join(home,'Library/Android/sdk')
  const emulator = write(path.join(sdk,'emulator/emulator'))
  const first = call('tools')
  assert.equal(first.adb, true)
  assert.equal(first.java, false)
  const jdk = java()
  const jar = platform(sdk)
  assert.equal(call('tools').javaPlan, 'Build Tools 34')
  env.ANDROID_SDK_ROOT = path.join(home,'other SDK')
  const bt = build(env.ANDROID_SDK_ROOT)
  const s = call('tools')
  assert.equal(s.java, true)
  assert.equal(s.kotlin, false)
  assert.equal(s.kotlinNeedsSDK, false)
  assert.doesNotMatch(JSON.stringify(s), /gradle/i)
  const result = call('env')
  assert.equal(result.BS_ANDROID_JAR, jar)
  assert.equal(result.BS_ADB, adb)
  assert.equal(result.BS_EMULATOR, emulator)
  assert.equal(result.JAVA_HOME, jdk)
  assert.ok(result.PATH.split(':').includes(bt))
  assert.equal(result.BS_GRADLE, undefined)
  fs.chmodSync(adb,0o600)
  assert.equal(call('tools').adb, false)
  fs.unlinkSync(path.join(bt,'d8'))
  assert.equal(call('tools').java, false)
})

test('an upgrade ignores a verified Gradle install and preserves existing files', async t => {
  const {call, home, data, write, java, platform, build, finish} = fixture(t)
  java()
  const sdk = path.join(home, 'Library/Android/sdk')
  platform(sdk)
  build(sdk)
  const digest = 'd725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab'
  const files = [
    'gradle-8.9/.verified-' + digest, 'gradle-8.9/bin/gradle', 'gradle-8.9/lib/gradle-launcher-8.9.jar',
    'gradle-home/.gradle-8.9-ready', 'gradle-home/gradle.properties', 'gradle-home/caches/user-data'
  ].map(file => write(path.join(data, file), 'preserve'))
  const state = call('tools')
  assert.equal(state.java, true)
  assert.doesNotMatch(JSON.stringify(state), /gradle/i)
  const env = call('env')
  assert.equal(env.BS_GRADLE, undefined)
  assert.equal(env.GRADLE_USER_HOME, undefined)
  assert.ok(!env.PATH.split(':').includes(path.join(data, 'gradle-8.9/bin')))
  assert.match(call('install', {component:'gradle',network:true}).error, /supported download/)
  assert.ok(!call('install', {component:'java',network:true}).error)
  const job = await finish()
  assert.equal(job.ok, true, job.log)
  assert.doesNotMatch(job.log, /Gradle|Downloading/)
  for (const file of files) assert.equal(fs.readFileSync(file, 'utf8'), 'preserve')
})

test('Java reuse needs no downloads and leaves an existing SDK and ADB alone', async t => {
  const {call, home, data, write, java, platform, build, finish} = fixture(t)
  java()
  const sdk = path.join(home,'Library/Android/sdk')
  platform(sdk)
  build(sdk)
  const adb = write(path.join(data,'platform-tools/adb'), 'existing')
  const req = {component:'java',network:true}
  assert.ok(!call('install',req).error)
  const job = await finish()
  assert.equal(job.ok,true,job.log)
  assert.doesNotMatch(job.log,/Downloading/)
  assert.equal(fs.readFileSync(adb,'utf8'),'existing')
  assert.equal(fs.existsSync(path.join(data,'android-sdk')),false)
  assert.equal(fs.existsSync(path.join(sdk,'licenses')),false)
  assert.equal(fs.existsSync(path.join(data,'.setup-stage')),false)
})

test('refuse non-private managed paths and symlinked staging on retry', async t => {
  const {call, data, home, java, platform, build, finish} = fixture(t)
  java()
  const sdk = path.join(home,'Library/Android/sdk')
  platform(sdk)
  build(sdk)
  const req = {component:'java',network:true}
  fs.mkdirSync(data,{recursive:true})
  fs.chmodSync(data,0o777)
  assert.ok(call('install',req).error)
  fs.chmodSync(data,0o700)
  fs.symlinkSync(sdk,path.join(data,'.setup-stage'))
  call('install',req)
  assert.equal((await finish()).ok,false)
  assert.ok(fs.existsSync(path.join(sdk,'platforms/android-35/android.jar')))
  fs.unlinkSync(path.join(data,'.setup-stage'))
  call('install',req)
  assert.equal((await finish()).ok,true)
})

test('progress, cancellation and close stop a detached fixture job', async t => {
  const {call, env, bin, write} = fixture(t)
  env.BS_OS = 'linux'
  env.BS_ARCH = 'x64'
  env.PATH = process.env.PATH
  write(path.join(bin,'provision'), '#!'+process.execPath+'\nsetTimeout(()=>{}, 9000)\n')
  const req = {component:'guest',network:true}
  for (const op of ['cancel','close']) {
    const job = call('install',req)
    assert.equal(job.active,true,JSON.stringify(job))
    await delay(100)
    assert.ok(call('install',req).error)
    assert.equal(call('progress').active,true)
    const result = call(op)
    assert.equal(result.active,false,JSON.stringify(result))
    assert.equal(result.ok,false)
    assert.match(result.log,/Cancelled/)
  }
})

test('a starting guest blocks provision before runner status is available', t => {
  const {call, env, session, write} = fixture(t)
  env.BS_OS = 'linux'
  env.BS_ARCH = 'x64'
  write(path.join(session,'guest.pid'),String(process.pid))
  const job = call('install',{component:'guest',network:true})
  assert.match(job.error,/Stop the virtual device/)
  assert.equal(call('progress').active,false)
})

test('Kotlin setup plans a compatible D8 and leaves Java available after a network failure', async t => {
  const {call, data, home, java, platform, build, write, finish} = fixture(t)
  java()
  const sdk = path.join(home,'Library/Android/sdk')
  platform(sdk)
  const bt = build(sdk)
  write(path.join(bt,'lib/d8.jar'))
  const bundled = call('tools')
  assert.equal(bundled.kotlinPlan,'Kotlin 2.1.21 and D8 8.7.18')
  assert.equal(bundled.kotlinMB,84)
  assert.equal(bundled.javaMB,0)
  assert.equal(bundled.kotlinNeedsSDK,false)
  assert.ok(!call('install',{component:'kotlin',network:true}).error)
  const job = await finish()
  assert.equal(job.ok,false)
  assert.match(job.log,/curl failed/)
  assert.equal(call('tools').java,true)
  assert.equal(call('env').BS_KOTLIN_CP,undefined)
  assert.equal(fs.existsSync(path.join(data,'.setup-stage')),false)
})

// Build a disposable worker. Only the download transport, agreement text and
// pins are fixtures. The installed binary has no URL or checksum overrides.
test('offline JDK, API and native tool installs retry after corrupt downloads', {
  skip: process.platform !== 'linux' && 'Linux build fixture'
}, async t => {
  const {execFileSync} = require('node:child_process')
  const {createHash} = require('node:crypto')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'tool-fixture-'))
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}))
  const worker = path.join(dir,'tools')
  const {call, data, home, build, write, finish} = fixture(t,worker)
  fs.mkdirSync(path.join(home,'bin'))
  fs.symlinkSync('/usr/bin/gzip',path.join(home,'bin/gzip'))
  const sdk = path.join(home,'Library/Android/sdk')
  const bt = build(sdk)
  const adb = write(path.join(sdk,'platform-tools/adb'),'existing')
  const jdk = path.join(dir,'temurin/Contents/Home')
  write(path.join(jdk,'release'),'JAVA_VERSION="17.0.21"\n')
  for (const name of ['java','javac','keytool','jdb']) {
    write(path.join(jdk,'bin',name),fs.readFileSync('/bin/true'))
  }
  const jdkFile = path.join(home,'JDK fixture.tar.gz')
  execFileSync('/usr/bin/tar',['-czf',jdkFile,'temurin'],{cwd:dir})
  write(path.join(dir,'android-35/android.jar'),'test platform')
  write(path.join(dir,'android-35/core-for-system-modules.jar'))
  const platformFile = path.join(home,'platform-35_r02.zip')
  execFileSync('jar',['cf',platformFile,'android-35'],{cwd:dir})
  const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
  const source = name => fs.readFileSync(path.join(__dirname,name+'.blood'),'utf8')
  // The SDK host is the build machine. The NDK zip has a single root
  // directory, while the CMake zip starts directly with bin/.
  write(path.join(dir,'ndk/build/cmake/android.toolchain.cmake'),'toolchain')
  write(path.join(dir,'bin/cmake'),'cmake')
  const packages = [['ndk','27.0.12077973'],['cmake','3.22.1']].map(([name, version]) => {
    const file = path.join(home,name+'.zip')
    execFileSync('jar',['cMf',file,name === 'ndk' ? 'ndk' : 'bin'],{cwd:dir})
    const raw = fs.readFileSync(file)
    return '<remotePackage path="'+name+';'+version+'">' +
      '<uses-license ref="android-sdk-license"/><channelRef ref="channel-0"/>' +
      '<archive><host-os>linux</host-os><complete><size>'+raw.length+'</size>' +
      '<checksum type="sha1">'+createHash('sha1').update(raw).digest('hex')+'</checksum>' +
      '<url>'+name+'.zip</url></complete></archive></remotePackage>'
  })
  write(path.join(home,'sdk.xml'),packages.join(''))
  const terms = source('terms').replace(/fn agreements\(.*$/m,
    'fn agreements(component: str) -> str needs { bs.sys.Host } { "Fixture only $component" }')
    .replaceAll('/usr/bin/curl','/bin/false')
    .replace(/pub fn index\(\)[^]*?\n}/,
      'pub fn index() -> str needs { bs.sys.Host } { bs.sys.read(bs.sys.join(bs.sys.env("HOME"), "sdk.xml"), 8192) }')
  const main = source('tools')
    .replace(/"\/usr\/bin\/curl",[^]*?pkg.url.clone\(\),/,
      '"/bin/cp", home(if pkg.url.ends_with(".tar.gz") { "JDK fixture.tar.gz" } else { pkg.name.clone() }), output.clone(),')
    .replace(/"\/usr\/bin\/curl",[^]*?repository\/\$\{a.file\}"/,
      '"/bin/cp", home(a.file), output.clone()')
    .replace(/let pin = if arm \{ "[0-9a-f]{64}"/,'let pin = if arm { "'+hash(jdkFile)+'"')
    .replace(/google\("platform-35_r02.zip", "[0-9a-f]{64}"/,'google("platform-35_r02.zip","'+hash(platformFile)+'"')
  assert.ok(!main.includes('/usr/bin/curl') && main.includes(hash(jdkFile)) && main.includes(hash(platformFile)))
  write(path.join(dir,'tools.blood'),main)
  write(path.join(dir,'terms.blood'),terms)
  require('../tests/blood-fixture.cjs')(dir, 'bs.tools.main', worker)
  const req = {network:true,component:'java'}
  function review() {
    const license = call('license',req)
    assert.equal(license.text,'Fixture only java')
    return {...req,review:license.review,acceptDownload:true,acceptSDK:true}
  }
  const good = fs.readFileSync(platformFile)
  write(platformFile,'damaged')
  const first = review()
  assert.ok(!call('install',first).error)
  const failed = await finish()
  assert.equal(failed.ok,false)
  assert.match(failed.log,/SHA-256 mismatch/)
  assert.ok(call('install',first).error)
  assert.equal(call('tools').javaPlan,'Android API 35')
  write(platformFile,good)
  assert.ok(!call('install',review()).error)
  const result = await finish()
  assert.equal(result.ok,true,result.log)
  assert.doesNotMatch(result.log,/Temurin|Build Tools|Gradle|Kotlin/)
  assert.equal(call('tools').java,true)
  const paths = call('env')
  assert.equal(paths.JAVA_HOME,path.join(data,'jdk-17/Contents/Home'))
  assert.equal(paths.BS_ANDROID_JAR,path.join(data,'android-sdk/platforms/android-35/android.jar'))
  assert.equal(paths.BS_ADB,adb)
  assert.ok(paths.PATH.split(':').includes(bt))
  assert.ok(!fs.existsSync(path.join(data,'android-sdk/licenses')))

  function nativeReview() {
    const request = {network:true,component:'native'}
    const license = call('license',request)
    assert.equal(license.text,'Fixture only native')
    return {...request,review:license.review,acceptDownload:true,acceptSDK:true}
  }
  const zip = path.join(home,'ndk.zip')
  const ndk = fs.readFileSync(zip)
  write(zip,'damaged')
  const bad = nativeReview()
  assert.ok(!call('install',bad).error)
  const rejected = await finish()
  assert.equal(rejected.ok,false)
  assert.match(rejected.log,/Checksum mismatch/)
  assert.ok(!fs.existsSync(path.join(data,'android-sdk/ndk/27.0.12077973')))
  assert.ok(call('install',bad).error)
  write(zip,ndk)
  assert.ok(!call('install',nativeReview()).error)
  const installed = await finish()
  assert.equal(installed.ok,true,installed.log)
  assert.equal(call('tools').native,true)
  assert.equal(fs.readFileSync(path.join(data,'android-sdk/ndk/27.0.12077973/build/cmake/android.toolchain.cmake'),'utf8'),'toolchain')
  assert.equal(fs.readFileSync(path.join(data,'android-sdk/cmake/3.22.1/bin/cmake'),'utf8'),'cmake')
})
