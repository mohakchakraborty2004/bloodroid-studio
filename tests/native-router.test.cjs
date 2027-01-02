const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {session} = require('./session.cjs')

test('welcome, Java and Kotlin templates, project changes and import', t => {
  const {call, denied, info, create, project, dir, read} = session(t)
  assert.equal(info.root, null)
  assert.deepEqual(info.files, [])
  denied('read', {path:'secret.txt'})
  denied('open', {root:'relative'})
  const java = create({name:`@Bob's <test> & "friends" 日本`})
  assert.notEqual(info.key, java.key)
  assert.ok(java.files.includes('app/src/main/java/com/example/orbit/MainActivity.java'))
  assert.match(read('app/src/main/java/com/example/orbit/MainActivity.java'), /package com\.example\.orbit;/)
  assert.match(read('app/src/main/res/values/strings.xml'), /&lt;test&gt; &amp;.*日本/)
  assert.doesNotMatch(read('app/src/main/AndroidManifest.xml'), /<manifest[^>]*\spackage=/)
  for (const name of ['button','panel']) assert.ok(java.files.includes('app/src/main/res/drawable/' + name + '.xml'))
  denied('create', {root:project, name:'Other', package:'org.other', language:'java'})
  const kotlin = create({root:path.join(dir, 'Kotlin Timer'), language:'kotlin'})
  assert.notEqual(java.key, kotlin.key)
  assert.ok(kotlin.files.includes('app/src/main/java/com/example/orbit/MainActivity.kt'))
  assert.ok(!kotlin.files.some(file => file.endsWith('.java')))
  assert.ok(kotlin.files.includes('app/src/main/res/layout/activity_main.xml'))
  assert.equal(call('open', {root:project}).name, 'Orbit')
  denied('save', {key:java.key, path:'wrong.md', text:'old tab'})
  assert.ok(!fs.existsSync(path.join(project, 'wrong.md')))
})

test('invalid template fields never create a partial project', t => {
  const {denied, project} = session(t)
  const valid = {root:project, name:'Orbit', package:'com.example.orbit', language:'java'}
  for (const pkg of ['', 'app', '.x', '../x', 'x..y', 'a.class', 'x.0', "a.b';println(1)"]) {
    denied('create', {...valid, package:pkg})
  }
  for (const name of ['', ' ', 'x\0']) denied('create', {...valid, name})
  denied('create', {...valid, language:'other'})
  denied('create', {...valid, language:'kotlin', package:'org.when'})
  assert.ok(!fs.existsSync(project))
})

test('launch path, scope, edits, revision conflicts and stale tabs', t => {
  const {info, project, dir, write, read, call, denied} = session(t, true)
  assert.equal(info.root, project)
  fs.symlinkSync(dir, path.join(project, 'out'))
  for (const file of ['../a.java','out/a.java',path.join(dir, 'b.java'),'bad.exe','build/temp.java']) {
    denied('save', {path:file, text:'unsafe'})
  }
  const file = 'sub dir/Notes.md'
  const text = '😀\r\n"quotes" \\ end\n'
  const saved = call('save', {path:file, text})
  assert.ok(saved.revision)
  assert.deepEqual(call('read', {path:file}), {text, revision:saved.revision})
  assert.ok(call('refresh').files.includes(file))
  const edited = call('save', {path:file, text:'new', revision:saved.revision})
  assert.notEqual(saved.revision, edited.revision)
  assert.equal(read(file), 'new')
  write(file, 'external')
  denied('save', {path:file, text:'overwrite', revision:edited.revision})
  denied('save', {path:file, text:'overwrite'})
  assert.equal(read(file), 'external')
  call('open', {root:project})
  denied('save', {key:info.key, path:'wrong.md', text:'old tab'})
})

test('UTF-16 tokens, symbols, comment exclusion and XML diagnostics', t => {
  const {call} = session(t, true)
  const analyze = (path, text) => call('analyze', {path, text})
  const info = analyze('Main.kt', '/* 🌻 */ fun roll() { println("}") }')
  assert.deepEqual(info.tokens[1], {kind:'keyword', start:9, end:12})
  assert.equal(info.symbols[0].name, 'roll')
  assert.deepEqual(info.diagnostics, [])
  const broken = analyze('A.java', 'class A {\n String x = "unfinished\n')
  assert.deepEqual(broken.diagnostics.map(d => d.line), [2, 1])
  assert.deepEqual(analyze('A.java', '// ]\n /* ( */').diagnostics, [])
  for (const xml of ['<?xml version="1.0" encoding="missing"?><x/>', '<View></Other>']) {
    assert.ok(analyze('x.xml', xml).diagnostics.length)
  }
  assert.deepEqual(analyze('x.xml', '<View text="hello"/>').diagnostics, [])
})

test('search uses unsaved edits, UTF-16 columns and bounded hits', t => {
  const {write, call} = session(t, true)
  write('a.txt', 'unsaved elsewhere')
  write('b.txt', 'BaBa')
  write('c.txt', 'AB')
  call('refresh')
  const search = (query, edits = {'a.txt':'🟢 bAbA\nbody'}) => call('search', {query, edits}).hits
  assert.deepEqual(search('BABA').map(h => [h.path, h.column]), [['a.txt', 4], ['b.txt', 1]])
  assert.deepEqual(search('yB'), [])
  assert.deepEqual(search('elsewhere'), [])
  assert.equal(search('a', {'a.txt':'a'.repeat(10000)}).length, 200)
})

test('build, run and debug require explicit trust before project scripts', t => {
  const {denied, write, project} = session(t, true)
  write('gradlew', 'touch ran-wrapper\n')
  for (const action of ['run', 'debug', 'build']) {
    for (const trust of [undefined, false, 'true', 1]) denied('execute', {action, serial:'fixture', trust})
  }
  assert.ok(!fs.existsSync(path.join(project, 'ran-wrapper')))
  denied('execute', {action:'stop', serial:'fixture'})
  denied('debug', {command:'threads'})
  denied('debug', {command:'eval arbitrary'})
  denied('screen', {serial:'@studio', action:'capture'})
})

test('offline setup status, no implicit download or ambiguous consent', t => {
  const {call, denied} = session(t)
  const state = call('tools')
  for (const key of ['java','kotlin']) assert.equal(typeof state[key], 'boolean', key)
  assert.equal(call('progress').active, false)
  assert.equal(state.gradle, undefined)
  denied('license', {})
  denied('license', {component:'gradle', network:true})
  denied('install', {component:'kotlin'})
  denied('install', {component:'shell', network:true})
  for (const component of ['gradle','adb']) {
    denied('install', {component, network:true, review:'unknown', acceptDownload:'true'})
  }
  assert.equal(call('progress').active, false)
})

test('a build and a test run never compile at the same time', t => {
  const {create, denied, env} = session(t)
  create()
  // A job that is still going: a live process that has not written its last line.
  const job = spawn('sleep', ['60'])
  t.after(() => job.kill())
  fs.writeFileSync(path.join(env.BS_SESSION, 'tests.pid'), String(job.pid))
  fs.writeFileSync(path.join(env.BS_SESSION, 'tests.events'), '{"t":"log","text":"Running tests"}\n')
  assert.match(denied('execute', {action:'build', trust:true}), /Wait for the tests to finish or stop them/)
  const lock = spawn('flock', [path.join(env.BS_SESSION, 'busy.lock'), 'sleep', '60'], {detached:true})
  t.after(() => process.kill(-lock.pid))
  for (const end = Date.now() + 5000; spawnSync('flock', ['-n', path.join(env.BS_SESSION, 'busy.lock'), 'true']).status === 0 && Date.now() < end;) ;
  assert.match(denied('testRun', {set:'test', module:':app', trust:true}), /Wait for the current task to finish/)
})

test('Setup offers the NDK and CMake of the open project', t => {
  const {create, call, write} = session(t)
  const plan = () => call('tools').nativePlan
  assert.match(plan(), /^NDK 27\.0\.12077973, CMake 3\.22\.1/)
  create()
  write('app/build.gradle', `plugins { id 'com.android.application' version '8.7.3' }
android { namespace 'a.b'; compileSdk 35; ndkVersion '29.0.14206865'
  externalNativeBuild { cmake { path 'CMakeLists.txt'; version '4.1.0' } } }
`)
  assert.match(plan(), /^NDK 29\.0\.14206865, CMake 4\.1\.0/)
  // Shaders need the NDK alone, and ndkPath brings its own.
  const plain = more => `plugins { id 'com.android.application' version '8.7.3' }\nandroid { namespace 'a.b'; compileSdk 35; ndkVersion '29.0.14206865'; ${more} }\n`
  write('app/build.gradle', plain(''))
  write('app/src/main/shaders/a.frag', '')
  assert.match(plan(), /^NDK 29\.0\.14206865(?!, CMake)/)
  write('app/build.gradle', plain("ndkPath '/opt/ndk'; externalNativeBuild { cmake { path 'CMakeLists.txt'; version '4.1.0' } }"))
  assert.match(plan(), /^CMake 4\.1\.0/)
})
