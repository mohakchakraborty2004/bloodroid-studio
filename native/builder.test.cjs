// Integration checks for the compiled worker. Run with node --test native/builder.test.cjs.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync, execFileSync } = require('node:child_process')
const { test } = require('node:test')
const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'Bloodroid user '))
  t.after(() => fs.rmSync(home, {recursive: true, force: true}))
  const root = path.join(home, 'Library', 'Application Support', 'Clock; echo text')
  const env = {...process.env, HOME: home, BS_SESSION: home, BS_APP: app, BS_BIN: bin,
    BS_DATA: path.join(home, 'Library', 'Application Support', 'bloodroid-studio'),
    BS_PROJECT: root}
  const call = (op, req) => {
    const child = spawnSync(path.join(bin, 'builder'), [op], {
      input: JSON.stringify(req), env, encoding: 'utf8', timeout: 180000
    })
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    return JSON.parse(child.stdout)
  }
  function create(language = 'java') {
    const result = call('create', {name: '@Bob\'s <Hello> & "friends" 日本🐱', root,
      package: 'com.demo.timer', language})
    assert.deepEqual(result, {ok: true})
  }
  return {root, env, call, create, build: () => call('build', {trust: true})}
}

test('scaffold validates before writing and preserves UTF-8', t => {
  const {call, create, root} = fixture(t)
  for (const id of ['a', '../project', 'org..bad', 'org.class', 'org.when']) {
    assert.ok(call('create', {root, name: 'Test', package: id, language: 'kotlin'}).error)
  }
  assert.ok(!fs.existsSync(root))
  create('kotlin')
  const main = path.join(root, 'app/src/main')
  assert.match(fs.readFileSync(path.join(main, 'java/com/demo/timer/MainActivity.kt'), 'utf8'), /^package com.demo.timer/)
  assert.match(fs.readFileSync(path.join(main, 'res/values/strings.xml'), 'utf8'), /&lt;Hello&gt; &amp; .*日本🐱/)
  assert.ok(call('create', {root, name: 'Another', package: 'com.example.other'}).error)
})

test('trust is explicit and a wrapper cannot override a native build failure', t => {
  const {create, root, call, build, env} = fixture(t)
  create('kotlin')
  delete env.BS_KOTLIN_CP
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran\nexit 0\n')
  for (const trust of [undefined, false, 'true']) assert.equal(call('build', {trust}).ok, false)
  const output = path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')
  fs.mkdirSync(path.dirname(output), {recursive:true})
  fs.writeFileSync(output, 'old')
  const result = build()
  assert.equal(result.ok, false)
  assert.equal(result.apk, '')
  assert.match(result.log, /Install Kotlin tools/)
  assert.equal(fs.readFileSync(output, 'utf8'), 'old')
  fs.renameSync(path.join(root, 'app/build'), path.join(root, 'app/previous'))
  fs.symlinkSync(path.join(root, 'app/src'), path.join(root, 'app/build'))
  assert.match(build().log, /symlink/)
  assert.equal(fs.existsSync(path.join(root, 'ran')), false)
})

const sdk = '/usr/lib/android-sdk/build-tools/debian'
const hasSdk = fs.existsSync(process.env.BS_ANDROID_JAR || '/usr/lib/android-sdk/platforms/android-23/android.jar')
function tool(name) {
  return fs.existsSync(path.join(sdk, name)) ? path.join(sdk, name) : name
}
function verify(result) {
  assert.equal(result.ok, true, result.log)
  assert.equal(result.package, 'com.demo.timer')
  assert.equal(result.activity, 'com.demo.timer.MainActivity')
  assert.ok(path.isAbsolute(result.apk))
  execFileSync(tool('apksigner'), ['verify', result.apk])
  execFileSync(tool('zipalign'), ['-c', '4', result.apk])
  const dex = execFileSync('unzip', ['-p', result.apk, 'classes.dex'], {maxBuffer: 16 << 20})
  assert.equal(dex.subarray(0, 4).toString(), 'dex\n')
  return dex
}

test('signed Java build stages inputs, includes assets and preserves good output on error',
  {skip: !hasSdk}, t => {
    const {create, root, env, build} = fixture(t)
    create()
    const main = path.join(root, 'app/src/main')
    const manifest = path.join(main, 'AndroidManifest.xml')
    const original = fs.readFileSync(manifest)
    fs.mkdirSync(path.join(main, 'assets'))
    fs.writeFileSync(path.join(main, 'assets/test.txt'), 'asset data')
    env.BS_GRADLE = '/usr/bin/false'
    const result = build()
    verify(result)
    assert.equal(execFileSync('unzip', ['-p', result.apk, 'assets/test.txt']).toString(), 'asset data')
    assert.deepEqual(fs.readFileSync(manifest), original)
    assert.equal(fs.statSync(path.join(env.HOME, '.android/debug.keystore')).mode & 0o777, 0o600)
    const signed = fs.readFileSync(result.apk)
    fs.writeFileSync(path.join(main, 'java/com/demo/timer/MainActivity.java'), 'bad java')
    const failure = build()
    assert.equal(failure.ok, false)
    assert.match(failure.log, /MainActivity.java/)
    assert.equal(failure.apk, '')
    assert.deepEqual(fs.readFileSync(result.apk), signed)
    assert.deepEqual(fs.readdirSync(path.dirname(result.apk)), ['app-debug.apk'])
  })

test('signed mixed Kotlin and Java APK includes Kotlin runtime',
  {skip: !hasSdk || !process.env.BS_KOTLIN_CP}, t => {
    const {create, root, build} = fixture(t)
    create('kotlin')
    const main = path.join(root, 'app/src/main')
    fs.writeFileSync(path.join(main, 'java/com/demo/timer/Helper.java'),
      'package com.demo.timer; public class Helper { MainActivity activity; }')
    fs.mkdirSync(path.join(main, 'kotlin'))
    fs.writeFileSync(path.join(main, 'kotlin/Extra.kt'), 'package com.demo.timer\nclass Extra(val helper: Helper)')
    const dex = verify(build())
    for (const name of ['com/demo/timer/Helper', 'com/demo/timer/Extra', 'kotlin/jvm/internal/Intrinsics']) {
      assert.ok(dex.includes('L' + name + ';'), name)
    }
  })

test('APK and DEX reuse require matching content, inputs and generated resource IDs',
  {skip: !hasSdk}, t => {
    const {create, build, root} = fixture(t)
    create()
    const first = build()
    assert.ok(first.ok, first.log)
    const noChange = build()
    assert.match(noChange.log, /APK cache hit/)
    assert.equal(noChange.activity, first.activity)
    fs.appendFileSync(first.apk, 'corrupt')
    const repaired = build()
    assert.match(repaired.log, /DEX cache hit/)
    verify(repaired)
    const strings = path.join(root, 'app/src/main/res/values/strings.xml')
    const original = fs.readFileSync(strings, 'utf8')
    const stamp = fs.statSync(strings).mtime
    fs.writeFileSync(strings, original.replace('Focus timer', 'Focus clock'))
    fs.utimesSync(strings, stamp, stamp)
    const edit = build()
    assert.match(edit.log, /DEX cache hit/)
    assert.equal(edit.ok, true)
    fs.appendFileSync(path.join(root, 'app/build/bloodroid.dex'), 'corrupt')
    fs.writeFileSync(strings, original)
    const retry = build()
    assert.ok(retry.ok, retry.log)
    assert.doesNotMatch(retry.log, /cache hit/)
    fs.writeFileSync(strings, original.replace('</resources>', '<string name="extra">New</string></resources>'))
    const symbol = build()
    assert.ok(symbol.ok, symbol.log)
    assert.doesNotMatch(symbol.log, /cache hit/)
  })

test('only the declared local class JARs are compiled, dexed and cached', {
  skip: !hasSdk || !fs.existsSync(path.join(bin, 'deps'))
}, t => {
  const {create, build, root, env} = fixture(t)
  create()
  const libs = path.join(root, 'app/libs')
  const source = path.join(env.HOME, 'Dependency.java')
  const classes = path.join(env.HOME, 'classes')
  fs.mkdirSync(libs)
  fs.mkdirSync(classes)
  function makeJar(type) {
    fs.writeFileSync(source, 'package lib; public class Dependency { public static class ' + type + ' {} }')
    fs.rmSync(path.join(classes, 'lib'), {recursive:true, force:true})
    execFileSync('javac', ['-source', '8', '-target', '8', '-Xlint:-options', '-proc:none', '-d', classes, source])
    execFileSync('jar', ['cf', path.join(libs, 'local demo.jar'), '-C', classes, '.'])
  }
  makeJar('First')
  fs.writeFileSync(path.join(root, 'app/src/main/java/com/demo/timer/Extra.java'),
    'package com.demo.timer; public class Extra { lib.Dependency dependency; }')
  fs.appendFileSync(path.join(root, 'app/build.gradle'),
    "\ndependencies { implementation fileTree(dir: 'libs', include: ['*.jar']) }\n")
  assert.ok(verify(build()).includes('Llib/Dependency$First;'))
  assert.match(build().log, /APK cache hit/)
  makeJar('Second')
  const edited = build()
  assert.doesNotMatch(edited.log, /(?:APK|DEX) cache hit/)
  assert.ok(verify(edited).includes('Llib/Dependency$Second;'))
})

test('both template and flavored builds report missing Kotlin tools without downloading them', t => {
  const {create, root, env, build} = fixture(t)
  create('kotlin')
  delete env.BS_KOTLIN_CP
  // Reach the Kotlin preflight even on hosts without an Android SDK.
  env.BS_KOTLIN_STDLIB = path.join(env.HOME, 'kotlin-stdlib-2.1.21.jar')
  env.BS_ANDROID_JAR = env.BS_R8 = process.execPath
  for (const tool of ['aapt','aapt2']) fs.symlinkSync(process.execPath, path.join(env.HOME, tool))
  env.PATH = env.HOME + path.delimiter + env.PATH
  assert.match(build().log, /Install Kotlin tools/)
  fs.appendFileSync(path.join(root, 'app/build.gradle'), "\nandroid { flavorDimensions 'tier'\n productFlavors { demo { dimension 'tier' } } }\n")
  assert.match(build().log, /Install Kotlin tools/)
})

test('an edit during compilation cannot publish a stale artifact', {skip: !hasSdk}, t => {
  const {create, build, root, env} = fixture(t)
  create()
  const javac = env.PATH.split(path.delimiter).map(p => path.join(p, 'javac')).find(p => fs.existsSync(p))
  const strings = path.join(root, 'app/src/main/res/values/strings.xml')
  fs.writeFileSync(path.join(env.HOME, 'javac'), '#!' + process.execPath + '\n' +
    'require("node:fs").appendFileSync(' + JSON.stringify(strings) + ', "\\n")\n' +
    'require("node:child_process").execFileSync(' + JSON.stringify(javac) +
    ', process.argv.slice(2), {stdio:"inherit"})\n', {mode: 0o700})
  env.PATH = env.HOME + path.delimiter + env.PATH
  const result = build()
  assert.equal(result.ok, false)
  assert.match(result.log, /inputs changed/)
  assert.equal(result.apk, '')
  assert.equal(fs.existsSync(path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')), false)
})
