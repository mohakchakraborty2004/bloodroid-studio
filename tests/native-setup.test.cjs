const {test} = require('node:test')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {setTimeout:delay} = require('node:timers/promises')
const {session, fixture} = require('./session.cjs')

test('setup reports the last 32 KiB, including the reason for failure', t => {
  const {call, write, env} = session(t)
  const log = 'x'.repeat(40000) + 'download failed\n'
  write('tools.component', 'kotlin', env.BS_SESSION)
  write('tools.log', log, env.BS_SESSION)
  write('tools.done', 'false', env.BS_SESSION)
  const state = call('progress')
  assert.equal(state.active, false)
  assert.equal(state.ok, false)
  assert.equal(state.component, 'kotlin')
  assert.equal(state.log, log.slice(-32768))
})

test('offline status ignores system Gradle and partial managed distributions', t => {
  const {call, write, tools, env} = session(t)
  const marker = path.join(env.BS_DATA, 'ran-gradle')
  const stub = '#!/bin/sh\ntouch "$BS_DATA/ran-gradle"\n'
  fs.chmodSync(write('gradle', stub, tools), 0o700)
  fs.chmodSync(write('gradle-8.9/bin/gradle', stub, env.BS_DATA), 0o700)
  write('gradle-8.9/lib/gradle-launcher-8.9.jar', 'incomplete', env.BS_DATA)
  write('gradle-home/.gradle-8.9-ready', '8.9', env.BS_DATA)
  const state = call('tools')
  assert.equal(state.gradle, undefined)
  assert.equal(state.kotlin, false)
  assert.equal(fs.existsSync(marker), false)
  assert.equal(fs.existsSync(path.join(env.BS_DATA, '.setup-stage')), false)
  assert.equal(call('progress').active, false)
})

test('router ignores legacy setup overrides and preserves the user cache', t => {
  const {call, env, tools, write} = session(t)
  env.GRADLE_USER_HOME = path.join(env.HOME, 'my cache')
  env.BS_BIN = tools
  function worker(name, script) {
    fs.chmodSync(write(name, '#!' + process.execPath + '\n' + script, tools), 0o700)
  }
  worker('tools', 'console.log(JSON.stringify({BS_GRADLE:"old", GRADLE_USER_HOME:"old", JAVA_HOME:"jdk"}))')
  worker('guest', 'console.log("{}")')
  worker('device', `console.log(JSON.stringify({devices:[], java:process.env.JAVA_HOME,
    cache:process.env.GRADLE_USER_HOME, launcher:process.env.BS_GRADLE}))`)
  const result = call('devices')
  assert.equal(result.java, 'jdk')
  assert.equal(result.cache, env.GRADLE_USER_HOME)
  assert.equal(result.launcher, undefined)
})

const cache = process.env.BS_KOTLIN_CACHE
test('verified Kotlin cache, damaged JAR, offline rollback and retry', {
  skip: !cache && 'Set BS_KOTLIN_CACHE to the managed kotlin directory with a local SDK and JDK',
}, async t => {
  const {call, env, create, write} = session(t)
  env.https_proxy = env.HTTPS_PROXY = 'http://127.0.0.1:1'
  const root = path.join(env.BS_DATA, 'kotlin')
  const version = '2.1.21'
  const source = path.join(cache, version)
  const local = path.join(root, version)
  fs.mkdirSync(local, {recursive:true, mode:0o700})
  for (const file of fs.readdirSync(source).filter(name => name.endsWith('.jar'))) {
    fs.copyFileSync(path.join(source, file), path.join(local, file), fs.constants.COPYFILE_FICLONE)
  }
  const ready = call('tools')
  assert.equal(ready.java, true, ready.details)
  assert.equal(ready.kotlinNeedsSDK, false)
  assert.equal(ready.kotlin, true, ready.details)
  async function install(expected) {
    let state = call('install', {component:'kotlin', network:true})
    // A successful install ends by writing the compiler class archives,
    // which takes several seconds per tool on a slow machine.
    for (let i = 0; i < 900 && state.active; i++) {
      await delay(100)
      state = call('progress')
    }
    assert.equal(state.active, false, state.log)
    assert.equal(state.ok, expected, state.log)
    assert.equal(fs.existsSync(path.join(env.BS_DATA, '.setup-stage')), false)
    return state.log
  }
  assert.match(await install(true), /Reusing verified/)
  const file = path.join(local, 'annotations-13.0.jar')
  const original = fs.readFileSync(file)
  const bad = Buffer.from(original)
  bad[0] ^= 1
  fs.writeFileSync(file, bad)
  assert.equal(call('tools').kotlin, false)
  assert.match(await install(false), /Downloading annotations/)
  assert.deepEqual(fs.readFileSync(file), bad)
  fs.writeFileSync(file, original)
  assert.match(await install(true), /Reusing verified/)
  assert.equal(call('tools').kotlin, true)

  if (process.env.BS_APK !== '1') return
  create({language:'kotlin'})
  write('app/src/main/java/com/example/orbit/Helper.java',
    'package com.example.orbit; public class Helper { MainActivity owner; }')
  write('app/src/main/kotlin/Extra.kt', 'package com.example.orbit\nclass Extra(val helper: Helper)')
  const result = call('execute', {action:'build', trust:true})
  assert.equal(result.ok, true, result.log)
  execFileSync('apksigner', ['verify', result.apk], {env})
  const dex = execFileSync('unzip', ['-p', result.apk, 'classes.dex'], {env, maxBuffer:16 << 20})
  for (const name of ['MainActivity', 'Helper', 'Extra']) {
    assert.ok(dex.includes('Lcom/example/orbit/' + name + ';'), name)
  }
  assert.ok(dex.includes('Lkotlin/jvm/internal/Intrinsics;'))
  t.diagnostic('Verified signed Kotlin/Java APK and runtime in classes.dex')
})

test('ADB discovery skips empty and relative PATH entries', t => {
  const {tools, write, env, dir} = fixture(t)
  env.BS_OS = 'mac'
  env.PATH = '.::subfolder:' + tools
  for (const file of ['adb', 'subfolder/adb', path.relative(dir, path.join(tools, 'adb'))]) {
    fs.chmodSync(write(file, '#!/bin/sh\nexit 3\n', dir), 0o700)
  }
  const resolved = JSON.parse(execFileSync(path.join(env.BS_BIN, 'tools'), ['env'],
    {cwd:dir, input:'{}', env, encoding:'utf8', timeout:10000}))
  // A system SDK can take precedence on a Mac. No candidate may be relative.
  assert.ok(path.isAbsolute(resolved.BS_ADB))
  if (resolved.BS_ADB.startsWith(dir + path.sep)) {
    assert.equal(resolved.BS_ADB, path.join(tools, 'adb'))
  }
})
