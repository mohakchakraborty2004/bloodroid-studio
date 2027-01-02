// Run with BS_FORGE_APK=1, BS_ANDROID_JAR, JDK 17 and SDK 34 build-tools
// (including dexdump) on PATH. BS_BIN can point at a released worker directory.
// Mixed builds also need BS_KOTLIN_CP, BS_KOTLIN_STDLIB and BS_R8.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync, spawn} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {test} = require('node:test')
const {fixture} = require('./session.cjs')

// Only the released 0.2.0 builder predates digest receipts and stage logs.
const release = process.env.BS_FORGE_RELEASE === '1'
const sdk = {skip:process.env.BS_FORGE_APK !== '1' && 'Set BS_FORGE_APK=1 with local Android tools'}
const pkg = 'com.example.orbit'
const src = 'app/src/main/'
const java = src + 'java/com/example/orbit/'
const values = src + 'res/values/strings.xml'
const sha = data => createHash('sha256').update(data).digest('hex')

function project(t, language = 'java') {
  const {env, dir, tools} = fixture(t)
  const root = path.join(dir, "Orbit's $HOME; demo")
  const file = name => path.join(root, name)
  const apk = file('app/build/outputs/apk/debug/app-debug.apk')
  const read = name => fs.readFileSync(file(name), 'utf8')
  function write(name, data) {
    fs.mkdirSync(path.dirname(file(name)), {recursive:true})
    fs.writeFileSync(file(name), data)
  }
  Object.assign(env, {BS_PROJECT:root, BS_KEY:'forge', BS_BIN:process.env.BS_BIN || env.BS_BIN,
    PATH:tools + path.delimiter + process.env.PATH})
  for (const name of ['JAVA_HOME','BS_ANDROID_JAR','BS_KOTLIN_CP','BS_KOTLIN_STDLIB','BS_R8']) {
    if (process.env[name]) env[name] = process.env[name]
  }
  if (language === 'java') delete env.BS_R8
  const worker = path.join(env.BS_BIN, 'builder')
  function call(op, request) {
    const child = spawnSync(worker, [op], {cwd:dir, env, timeout:180000,
      input:JSON.stringify(request), encoding:'utf8'})
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.signal || child.stderr)
    return JSON.parse(child.stdout)
  }
  assert.deepEqual(call('create', {root, name:'Orbit', package:pkg, language}), {ok:true})
  const build = (trust = true) => call('build', {trust})
  function rejected(pattern, trust) {
    const before = fs.existsSync(apk) && sha(fs.readFileSync(apk))
    const result = build(trust)
    assert.equal(result.ok, false, result.log)
    for (const key of ['apk','package','activity']) assert.equal(result[key], '')
    assert.match(result.log, pattern)
    assert.equal(fs.existsSync(apk) && sha(fs.readFileSync(apk)), before)
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, {cwd:dir, env, timeout:60000, stdio:'pipe', maxBuffer:32 << 20})
  let certificate
  function verified() {
    const result = build()
    assert.equal(result.ok, true, result.log)
    assert.equal(result.apk, apk)
    assert.equal(result.package, pkg)
    assert.equal(result.activity, pkg + '.MainActivity')
    if (!release) assert.equal(result.sha256, sha(fs.readFileSync(apk)))
    const key = path.join(env.HOME, '.android/debug.keystore')
    if (!certificate) {
      assert.equal(fs.statSync(key).mode & 0o777, 0o600)
      certificate = sha(run('keytool', '-exportcert', '-keystore', key, '-storepass', 'android',
        '-alias', 'androiddebugkey'))
    }
    const signer = run('apksigner', 'verify', '--print-certs', apk).toString()
    assert.equal(signer.match(/Signer #1 certificate SHA-256 digest: (\w+)/)?.[1], certificate)
    run('zipalign', '-c', '4', apk)
    const info = run('aapt', 'dump', 'badging', apk).toString()
    for (const field of ["package: name='com.example.orbit' versionCode='1' versionName='1.0'",
      "sdkVersion:'23'", "targetSdkVersion:'35'", "application-label:'Orbit'", 'application-debuggable',
      "launchable-activity: name='com.example.orbit.MainActivity'"]) assert.ok(info.includes(field), field)
    return result.log
  }
  // Match definitions and executable instructions, not just references in the DEX string pool.
  function inspect() {
    const dump = run('dexdump', '-d', apk).toString('latin1')
    const classes = [...dump.matchAll(/Class descriptor\s+: 'L([^']+);'/g)].map(m => m[1])
    assert.equal(classes.length, new Set(classes).size, 'duplicate class definitions')
    assert.ok(classes.includes('com/example/orbit/MainActivity'))
    function method(name) {
      const marker = '] ' + pkg + '.' + name + ':'
      const start = dump.indexOf(marker)
      assert.ok(start >= 0, marker)
      const end = dump.indexOf('\n      catches', start)
      assert.ok(end > start, marker)
      return dump.slice(start, end)
    }
    return {classes, method}
  }
  return {env, dir, tools, file, read, write, apk, run, build, verified, rejected, inspect}
}

test('trust and unsupported plugins prevent wrapper execution and stale output reuse', t => {
  const {write, file, rejected, read, env} = project(t)
  write('app/build/outputs/apk/debug/app-debug.apk', 'old')
  write('gradlew', 'printf "%s\\n" "$PWD" "$@" > called\nexit 27\n')
  for (const trust of [false, 'true', 1]) rejected(/trust/, trust)
  assert.ok(!fs.existsSync(file('called')))
  write('app/build.gradle', read('app/build.gradle').replace('plugins {', "plugins {\n    id 'com.example.unhandled'"))
  rejected(/com\.example\.unhandled/)
  assert.ok(!fs.existsSync(file('called')))
  fs.renameSync(file('gradlew'), file('launcher'))
  fs.chmodSync(file('launcher'), 0o700)
  env.BS_GRADLE = file('launcher')
  rejected(/com\.example\.unhandled/)
  assert.ok(!fs.existsSync(file('called')))
})

test('a generated app with an Android library builds through the graph', {
  skip:process.env.BS_GRAPH_APK !== '1' && 'Set BS_GRAPH_APK=1 with Android tools',
}, t => {
  const {env, file, write, read, build, run} = project(t)
  for (const key of ['BS_MERGER_DIR', 'GRADLE_USER_HOME', 'GRADLE_RO_DEP_CACHE', 'BS_R8']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  write('gradlew', 'touch ran-wrapper\nexit 7\n')
  write('app/build.gradle', read('app/build.gradle') +
    '\ndependencies { implementation "androidx.annotation:annotation-experimental:1.4.1" }\n')
  const result = build()
  assert.equal(result.ok, true, result.log)
  assert.match(result.log, /Module graph of 1 module from the project model/)
  assert.ok(run('unzip', '-p', result.apk, 'classes*.dex').includes('Landroidx/annotation/experimental/Experimental;'))
  assert.ok(!fs.existsSync(file('ran-wrapper')))
})

test('Java edits, generated resource IDs, assets and deleted classes reach the signed APK', sdk, t => {
  const {write, read, file, build, verified, inspect, apk, run, rejected} = project(t)
  const activity = java + 'MainActivity.java'
  const original = read(activity)
  const xml = read(values)
  const asset = src + 'assets/note.txt'
  write(asset, 'before')
  write(java + 'Old.java', 'package com.example.orbit; class Old { class Nested {} }')
  verified()
  assert.ok(inspect().classes.includes('com/example/orbit/Old$Nested'))
  const first = sha(fs.readFileSync(apk))
  rejected(/trust/, false)
  const noop = build()
  assert.ok(noop.ok, noop.log)
  if (!release) {
    assert.equal(noop.sha256, first)
    assert.match(noop.log, /BloodForge total.*[0-9]+ ms/)
  }
  assert.match(noop.log, /APK cache hit/)
  assert.equal(sha(fs.readFileSync(apk)), first)
  assert.equal(run('unzip', '-p', apk, 'assets/note.txt').toString(), 'before')

  const stamp = new Date('2024-01-01T00:00:00Z')
  for (const label of ['Next01','Next02']) {
    write(activity, original.replace('"Resume"', '"' + label + '"'))
    fs.utimesSync(file(activity), stamp, stamp)
    const log = verified()
    if (!release) assert.match(log, /Resource cache hit/)
    assert.ok(inspect().method('MainActivity.pause').includes('"' + label + '"'), label)
  }

  const dex = () => sha(run('unzip', '-p', apk, 'classes.dex'))
  const previous = dex()
  write(values, xml.replace('Focus timer', 'Focus clock'))
  write(asset, 'after')
  assert.match(verified(), /DEX cache hit/)
  assert.equal(dex(), previous)
  assert.equal(run('unzip', '-p', apk, 'assets/note.txt').toString(), 'after')
  const resources = () => run('aapt', 'dump', '--values', 'resources', apk).toString()
  assert.match(resources(), /Focus clock/)
  assert.doesNotMatch(resources(), /Focus timer/)
  const startId = () => resources().match(/resource 0x(\w+) com.example.orbit:string\/start:/)[1]
  const oldId = startId()
  write(values, read(values).replace('<resources>', '<resources><string name="other">new</string>'))
  verified()
  const newId = startId()
  assert.notEqual(newId, oldId)
  assert.ok(inspect().method('MainActivity.reset').includes('#' + newId), newId)
  fs.unlinkSync(file(java + 'Old.java'))
  fs.unlinkSync(file(asset))
  verified()
  assert.ok(!inspect().classes.some(name => name.startsWith('com/example/orbit/Old')))
  assert.doesNotMatch(run('unzip', '-Z1', apk).toString(), /assets\/note.txt/)
  write(activity, 'package com.example.orbit; class MainActivity { invalid }')
  rejected(/MainActivity\.java:1:/)
  fs.unlinkSync(file(src + 'AndroidManifest.xml'))
  rejected(/AndroidManifest\.xml/)
})

test('mixed Kotlin and Java edits keep stdlib definitions and both method bodies current', {
  skip:sdk.skip || !process.env.BS_KOTLIN_CP && 'Provide the local Kotlin compiler classpath',
}, t => {
  const {env, file, write, read, verified, inspect, rejected} = project(t, 'kotlin')
  const activity = java + 'MainActivity.kt'
  const helper = java + 'Helper.java'
  const original = read(activity)
  function edit(kt, javaLabel) {
    write(activity, original.replace('"Resume"', 'listOf("' + kt + '", Helper.label(this)).joinToString()'))
    write(helper, 'package com.example.orbit; public class Helper { ' +
      'public static String label(MainActivity screen) { return "' + javaLabel + '"; } }')
    const log = verified()
    if (!release && kt !== 'Kotlin01') {
      assert.match(log, /Resource cache hit/)
      assert.match(log, /D8 libraries reused|DEX, \d+ of \d+ classes/)
    }
    const {classes, method} = inspect()
    for (const type of ['com/example/orbit/Helper', 'kotlin/jvm/internal/Intrinsics',
      'kotlin/collections/CollectionsKt___CollectionsKt']) assert.ok(classes.includes(type), type)
    const pause = method('MainActivity.pause')
    assert.ok(pause.includes('"' + kt + '"'), pause)
    assert.match(pause, /Helper;\.label:/)
    assert.match(pause, /CollectionsKt.*\.joinToString/)
    assert.ok(method('Helper.label').includes('"' + javaLabel + '"'))
  }
  edit('Kotlin01', 'Java01')
  edit('Kotlin02', 'Java01')
  edit('Kotlin03', 'Java02')
  const stdlib = env.BS_KOTLIN_STDLIB
  env.BS_KOTLIN_STDLIB = file('missing stdlib.jar')
  rejected(/Kotlin tools/)
  env.BS_KOTLIN_STDLIB = stdlib
  fs.unlinkSync(file(helper))
  rejected(/MainActivity\.kt.*error/i)
  write(activity, 'package com.example.orbit\nclass MainActivity { fun broken( }')
  rejected(/MainActivity\.kt:2:/)
})

test('replacing and removing a local JAR invalidates both javac constants and DEX classes', sdk, t => {
  const {dir, file, write, read, verified, inspect, run, rejected} = project(t)
  const source = path.join(dir, 'Token.java')
  const library = file('app/libs/my token.jar')
  fs.mkdirSync(path.dirname(library))
  write('app/build.gradle', read('app/build.gradle') +
    "\ndependencies { implementation fileTree(dir: 'libs', include: ['*.jar']) }\n")
  write(java + 'TokenUser.java', 'package com.example.orbit; class TokenUser { ' +
    'String read() { return demo.Token.VALUE; } }')
  for (const version of ['First','Other']) {
    const classes = path.join(dir, version)
    fs.mkdirSync(classes)
    fs.writeFileSync(source, 'package demo; public class Token { public static final String VALUE = "' +
      version + '"; public static class ' + version + ' {} }')
    run('javac', '--release', '8', '-proc:none', '-d', classes, source)
    run('jar', 'cf', library, '-C', classes, '.')
    verified()
    const dex = inspect()
    assert.ok(dex.method('TokenUser.read').includes('"' + version + '"'))
    assert.deepEqual(dex.classes.filter(c => c.startsWith('demo/Token$')), ['demo/Token$' + version])
  }
  fs.unlinkSync(library)
  rejected(/TokenUser\.java:1:/)
})

test('tampered APK, missing output, corrupt DEX and malformed private record fail closed', sdk, t => {
  const {env, file, apk, write, verified, inspect, rejected} = project(t)
  verified()
  fs.appendFileSync(apk, 'damage')
  assert.match(verified(), /DEX cache hit/)
  fs.unlinkSync(apk)
  fs.writeFileSync(file('app/build/bloodroid.dex'), 'bad dex', {flag:'r+'})
  assert.doesNotMatch(verified(), /(?:APK|DEX) cache hit/)
  assert.match(inspect().method('MainActivity.pause'), /"Resume"/)
  const record = path.join(env.BS_DATA, 'build-cache', sha(env.BS_PROJECT) + '.json')
  fs.truncateSync(record, 8)
  assert.doesNotMatch(verified(), /APK cache hit/)
  const good = fs.readFileSync(apk)
  // Adding a wrapper never authorizes a script to publish an APK.
  write('gradlew', 'touch ran-wrapper\nexit 14\n')
  assert.match(verified(), /APK cache hit/)
  fs.copyFileSync(apk, file('fixture.apk'))
  fs.unlinkSync(apk)
  assert.doesNotMatch(verified(), /Gradle :app:assembleDebug/)
  assert.ok(!fs.existsSync(file('ran-wrapper')))
  fs.unlinkSync(file('gradlew'))
  fs.unlinkSync(apk)
  fs.symlinkSync(file('fixture.apk'), apk)
  rejected(/symlink/)
  assert.deepEqual(fs.readFileSync(file('fixture.apk')), good)
})

test('edits and cancellation during final APK inspection cannot replace the previous build', sdk, async t => {
  const {env, dir, tools, file, write, read, apk, verified, rejected, inspect} = project(t)
  // Interpose only at the last badging call. The real SDK still builds and verifies the APK.
  env.REAL_AAPT = process.env.PATH.split(path.delimiter).map(p => path.join(p,'aapt')).find(fs.existsSync)
  assert.ok(env.REAL_AAPT)
  fs.writeFileSync(path.join(tools,'aapt'), `#!/bin/sh
set -e
"$REAL_AAPT" "$@"
if [ "$1" = dump ] && [ "$2" = badging ]; then
  case "$HOOK" in
    edit) echo >> "$BS_PROJECT/app/src/main/res/values/strings.xml" ;;
    jar) touch "$BS_PROJECT/app/libs/added.jar" ;;
    damage) echo >> "$3" ;;
    pause) touch "$BS_SESSION/ready"; exec sleep 30 ;;
  esac
fi
`, {mode:0o700})
  fs.mkdirSync(file('app/libs'))
  write('app/build.gradle', read('app/build.gradle') +
    "\ndependencies { implementation fileTree(dir: 'libs', include: ['*.jar']) }\n")
  verified()
  const before = sha(fs.readFileSync(apk))
  const activity = java + 'MainActivity.java'
  write(activity, read(activity).replace('"Resume"', '"Pending"'))
  env.HOOK = 'edit'
  rejected(/inputs changed during compilation/i)
  if (!release) {
    env.HOOK = 'jar'
    rejected(/inputs changed during compilation/i)
    fs.unlinkSync(file('app/libs/added.jar'))
    env.HOOK = 'damage'
    rejected(/APK changed during verification/)
  }

  // Like Electron, cancel the whole isolated process group once verification is in progress.
  const child = spawn(path.join(env.BS_BIN,'builder'), ['build'], {
    cwd:dir, env:{...env, HOOK:'pause'}, detached:true, timeout:120000,
  })
  const signal = await new Promise((resolve, reject) => {
    const watcher = fs.watch(env.BS_SESSION, () => {
      if (!fs.existsSync(path.join(env.BS_SESSION, 'ready'))) return
      watcher.close()
      process.kill(-child.pid, 'SIGKILL')
    })
    child.on('error', reject)
    child.once('close', (code, signal) => { watcher.close(); resolve(signal) })
    child.stdin.end('{"trust":true}')
  })
  assert.equal(signal, 'SIGKILL')
  assert.equal(sha(fs.readFileSync(apk)), before)
  delete env.HOOK
  write(activity, read(activity).replace('"Pending"', '"Current"'))
  verified()
  assert.match(inspect().method('MainActivity.pause'), /"Current"/)
})

test('resource package and generated source must both match the private receipt',
  {skip:sdk.skip || release}, t => {
    const {file, write, read, verified, inspect, apk, run} = project(t)
    const activity = java + 'MainActivity.java'
    const original = read(activity)
    verified()
    for (const [name, label] of [['res.apk', 'FreshA'], ['R.java', 'FreshB']]) {
      fs.appendFileSync(file('app/build/bloodroid.' + name), 'damage')
      write(activity, original.replace('"Resume"', '"' + label + '"'))
      assert.match(verified(), /Resource cache incomplete or changed/)
      assert.ok(inspect().method('MainActivity.pause').includes('"' + label + '"'))
    }
    // A source-looking asset is still an input to aapt.
    write(src + 'assets/sample.kt', 'sample')
    assert.doesNotMatch(verified(), /Resource cache hit/)
    assert.equal(run('unzip', '-p', apk, 'assets/sample.kt').toString(), 'sample')
  })

test('multidex XML edits restore all shards and rebuild after a corrupt secondary shard',
  {skip:sdk.skip || release}, t => {
    const {file, write, read, verified, apk, run} = project(t)
    // Cross the DEX field limit with compact, real class files.
    const fields = Array.from({length:11000}, (_, i) => 'f' + i).join(',')
    for (let i = 0; i < 6; i++) {
      write(java + 'Fields' + i + '.java', 'package com.example.orbit; class Fields' + i +
        ' { public int ' + fields + '; }')
    }
    verified()
    const shards = () => ['classes.dex', 'classes2.dex'].map(name => sha(run('unzip', '-p', apk, name)))
    const before = shards()
    write(values, read(values).replace('Focus timer', 'Focus multi'))
    assert.match(verified(), /DEX cache hit/)
    assert.deepEqual(shards(), before)
    fs.appendFileSync(file('app/build/bloodroid2.dex'), 'corrupt')
    write(values, read(values).replace('Focus multi', 'Focus restored'))
    assert.match(verified(), /Cached DEX missing or changed/)
    assert.deepEqual(shards(), before)
  })
