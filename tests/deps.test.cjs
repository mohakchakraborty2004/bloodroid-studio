// Run with node --test tests/deps.test.cjs. Network and APK checks are opt-in.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const sha = data => createHash('sha256').update(data).digest('hex')
const gav = (a, v = '1') => `<groupId>test</groupId><artifactId>${a}</artifactId><version>${v}</version>`
const dep = (a, extra = '', v = '1') => `<dependency>${gav(a, v)}${extra}</dependency>`
const block = content => `<dependencies>${content}</dependencies>`
const pom = (a, body = '', v = '1') => `<project><modelVersion>4.0.0</modelVersion>${gav(a, v)}${body}</project>`

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'Maven Test '))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const root = path.join(home, 'Test Project')
  const data = path.join(home, 'Studio データ')
  const env = { ...process.env, HOME: home, BS_BIN: bin, BS_APP: app, BS_PROJECT: root,
    BS_DATA: data, BS_SESSION: home, BS_DEPS_OFFLINE: '1' }
  const cache = path.join(data, 'maven-v2')
  const script = path.join(root, 'app', 'build.gradle')
  function call(exe = 'deps', op = 'resolve', req = {}) {
    const stdout = execFileSync(path.join(bin, exe), [op], {
      env, encoding: 'utf8', timeout: 180000, input: JSON.stringify(req)
    })
    return JSON.parse(stdout)
  }
  function declare(body, kotlin = false) {
    fs.mkdirSync(path.dirname(script), { recursive: true })
    fs.writeFileSync(script + (kotlin ? '.kts' : ''), `dependencies { ${body} }\n`)
    return call()
  }
  function put(name, content) {
    // 'a~1.pom' is test:a:1 in the repository layout of the cache.
    const [artifact, rest] = name.split('~')
    const version = rest.slice(0, rest.lastIndexOf('.'))
    const file = path.join(cache, 'test', artifact, version, `${artifact}-${rest}`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    fs.writeFileSync(file + '.sha256', sha(content))
    return file
  }
  function archive(entry = 'Example.class', classPath = false) {
    const source = path.join(home, 'src')
    fs.mkdirSync(path.dirname(path.join(source, entry)), { recursive: true })
    fs.writeFileSync(path.join(source, entry), 'fixture')
    const file = path.join(home, 'example.jar')
    const manifest = path.join(home, 'manifest')
    fs.writeFileSync(manifest, classPath ? 'Class-Path: file:/tmp/other.jar\n' : 'Manifest-Version: 1.0\n')
    fs.writeFileSync(path.join(source, 'Example.class'), 'fixture')
    const files = ['-C', source, 'Example.class']
    if (entry !== 'Example.class') files.push('-C', source, entry)
    execFileSync('jar', ['cfm', file, manifest, ...files])
    return fs.readFileSync(file)
  }
  return { call, root, script, env, home, cache, declare, put, archive }
}

function fallback(result, reason) {
  assert.equal(result.ok, false)
  assert.deepEqual(result.jars, [])
  assert.match(result.log, /^Dependencies:/)
  if (reason) assert.match(result.log, reason)
}

test('rejects unsupported Gradle constructs before looking up any artifacts', t => {
  const { declare, cache, home, call, script } = fixture(t)
  for (const bad of ['x:y:latest.release', 'x:y:1.+', 'x:y:[1,2)', 'x:y:1-SnApShOt',
    'x:y:1@aar', 'x:y:1:debug', 'x:y:$v', '../x:y:1', 'x:..:1', 'x:y:1/evil',
    'x:y:1?foo', 'https://example.org:jar:1', 'x:y:1\0', 'x:y:1%2f..', 'x:y:1{1,2}']) {
    fallback(declare(`implementation "${bad}"`), /literal/)
  }
  for (const bad of ['implementation files("local.jar")', 'implementation fileTree(dir: "libs")',
    'compileOnly("x:y:1")', 'debugImplementation("x:y:1")', 'implementation(libs.foo)',
    'implementation("x:y:1") { transitive = false }', 'implementation enforcedPlatform("x:y:1")',
    'implementation platform(libs.bom)', 'implementation platform("x:y")', 'kapt("x:y:1")',
    'implementation("x:y:1") }\ntasks {', 'implementation("x:y:1") }\ndependencies {',
    `implementation("x:y:1"); "touch ${home}/ran".execute()`]) {
    fallback(declare(bad), /literal/)
  }
  for (const prefix of ['// ', 'repositories { mavenLocal() }\n', 'buildscript { ', 'tasks { }\n']) {
    fs.writeFileSync(script, prefix + 'dependencies { implementation("x:y:1") }')
    fallback(call(), /literal/)
  }
  fallback(call('deps', 'resolve', []), /JSON/)
  assert.equal(fs.existsSync(cache), false)
  assert.equal(fs.existsSync(path.join(home, 'ran')), false)
})

test('rebuilds a deterministic graph on each call and verifies every cached file', t => {
  const { put, declare, archive, call, script } = fixture(t)
  const contents = archive()
  const deps = dep('b') + dep('ignore', '<scope>test</scope>') +
    dep('provided', '<scope>provided</scope>') + dep('optional', '<optional>true</optional>')
  const a = put('a~1.jar', contents)
  const b = put('b~1.jar', contents)
  const c = put('a~2.jar', contents)
  put('a~1.pom', pom('a', `<!-- ${block(dep('comment'))} -->${block(deps)}<build>${block(dep('plugin'))}</build>`))
  put('a~2.pom', pom('a', '', '2'))
  const parent = put('parent~1.pom', pom('parent', '<packaging>pom</packaging>'))
  put('b~1.pom', pom('b', '<parent>' + gav('parent') + '</parent>'))
  const result = declare(`implementation 'test:a:1' // exact\nimplementation("test:b:1"); implementation("test:a:1")`)
  assert.equal(result.ok, true, result.log)
  assert.deepEqual(result.jars, [a, b])
  assert.match(result.log, /Google Maven and Maven Central: 2 libraries, 0 files downloaded, 3 cached files read/)
  assert.deepEqual(call().jars, result.jars)
  assert.deepEqual(declare('implementation "test:a:2"').jars, [c])
  fs.unlinkSync(script)
  assert.deepEqual(declare('implementation("test:a:1")', true).jars, [a, b])
  // Two requests for one library: the higher version wins, as in Gradle.
  assert.deepEqual(declare('implementation("test:a:1")\napi("test:a:2")\nruntimeOnly("test:b:1")', true).jars, [c, b])
  // A platform supplies the version of a declaration that has none.
  put('bom~1.pom', pom('bom', '<packaging>pom</packaging><dependencyManagement>' + block(dep('a', '', '2')) + '</dependencyManagement>'))
  assert.deepEqual(declare('implementation(platform("test:bom:1"))\nimplementation("test:a")', true).jars, [c])
  fallback(declare('implementation("test:a")', true), /no version for test:a/)
  declare('implementation("test:a:1")', true)
  fs.appendFileSync(parent, '<!-- changed -->')
  fallback(call(), /integrity/)
  put('parent~1.pom', pom('parent', '<packaging>pom</packaging>'))
  fs.appendFileSync(b, 'changed')
  fallback(call(), /integrity/)
  fs.unlinkSync(b)
  fallback(call(), /offline/)
  fs.symlinkSync(a, b)
  fallback(call(), /unsafe/)
})

test('POM features resolve natively; Android libraries, invalid XML and mismatched identities stop the direct build', t => {
  const { declare, put, archive } = fixture(t)
  const contents = archive()
  const a = put('a~1.jar', contents)
  const b = put('b~1.jar', contents)
  const b2 = put('b~2.jar', contents)
  put('b~1.pom', pom('b'))
  put('b~2.pom', pom('b', '', '2'))
  const managed = '<dependencyManagement>' + block(dep('b', '', '2')) + '</dependencyManagement>'
  for (const [body, jars] of [['<!-- do_not_remove: published-with-gradle-metadata -->', [a]], ['<repositories/>', [a]],
    ['<profiles><profile>' + block(dep('b')) + '</profile></profiles>', [a]], [managed, [a]],
    [managed + block('<dependency><groupId>test</groupId><artifactId>b</artifactId></dependency>'), [a, b2]],
    ['<properties><v>2</v></properties>' + block(dep('b', '', '${v}')), [a, b2]],
    [block(dep('b', '<scope>runtime</scope>')), [a, b]], [block(dep('b', '<exclusions/>')), [a, b]],
    [block(dep('b', '<exclusions><exclusion><groupId>*</groupId><artifactId>*</artifactId></exclusion></exclusions>')), [a, b]],
    [block(dep('b') + dep('b', '', '2')), [a, b]], ['<artifactId>duplicate</artifactId>', [a]]]) {
    put('a~1.pom', pom('a', body))
    const result = declare('implementation "test:a:1"')
    assert.equal(result.ok, true, body + result.log)
    assert.deepEqual(result.jars, jars, body)
  }
  for (const [body, reason] of [['<packaging>aar</packaging>', /Android library \(AAR\)/],
    ['<distributionManagement><relocation/></distributionManagement>', /relocates the library to itself/],
    [block(dep('b', '', '${v}')), /unsupported coordinate/], [block(dep('b', '', '../2')), /unsupported coordinate/],
    [block(dep('missing')), /offline cache miss for test\/missing\/1\/missing-1.pom/],
    ['<parent>' + gav('nowhere') + '</parent>', /offline cache miss/],
    ['<dependencies>', /invalid POM/], ['<!DOCTYPE project>', /invalid POM/]]) {
    put('a~1.pom', pom('a', body))
    fallback(declare('implementation "test:a:1"'), reason)
  }
  put('a~1.pom', pom('wrong'))
  fallback(declare('implementation "test:a:1"'), /mismatch/)
  put('a~1.pom', pom('a', '', '2'))
  fallback(declare('implementation "test:a:1"'), /mismatch/)
  // Module metadata wins over the POM beside it. Android variants need the module graph.
  put('a~1.pom', pom('a'))
  put('a~1.module', JSON.stringify({ formatVersion: '1.1', component: { group: 'test', module: 'a', version: '1' }, variants: [
    { name: 'releaseRuntimeElements', attributes: { 'org.gradle.category': 'library', 'org.gradle.usage': 'java-runtime' },
      dependencies: [{ group: 'test', module: 'b', version: { requires: '2' } }],
      files: [{ name: 'a-1.aar', url: 'a-1.aar', sha256: sha('x') }] }] }))
  const aar = declare('implementation "test:a:1"')
  fallback(aar, /test:a:1 is an Android library \(AAR\)/)
  assert.equal(aar.needsGraph, true)
})

test('a graph larger than the old 32-JAR limit resolves in one call', t => {
  const { declare, put, archive } = fixture(t)
  const contents = archive()
  const jars = []
  for (let i = 0; i < 120; i++) {
    jars.push(put(`n${i}~1.jar`, contents))
    put(`n${i}~1.pom`, pom(`n${i}`, i < 119 ? block(dep(`n${i + 1}`)) : ''))
  }
  const result = declare('implementation "test:n0:1"')
  assert.equal(result.ok, true, result.log)
  assert.deepEqual(result.jars, jars)
})

test('resource-bearing and manifest classpath JARs cannot silently lose features', t => {
  const { declare, put, archive } = fixture(t)
  put('a~1.pom', pom('a'))
  for (const jar of [archive('service.json'), archive('Example.class', true),
    archive('META-INF/versions/11/Example.class')]) {
    put('a~1.jar', jar)
    fallback(declare('implementation "test:a:1"'), /JAR contents/)
  }
})

test('refuses a symlinked cache or project script', t => {
  const { home, cache, script, declare, call } = fixture(t)
  fs.mkdirSync(path.dirname(cache), { recursive: true })
  fs.symlinkSync(home, cache)
  fallback(declare('implementation "test:a:1"'), /unsafe/)
  fs.renameSync(script, script + '.saved')
  fs.symlinkSync(script + '.saved', script)
  fallback(call(), /script/)
})

const hamcrest = 'implementation("org.hamcrest:hamcrest-library:1.3")'
test('local app/libs JARs are validated, nonrecursive, sorted and isolated from Central', t => {
  const { archive, root, call, cache, home } = fixture(t)
  const dir = path.join(root, 'app/libs')
  const local = () => call('deps', 'local', { dir: home, jars: ['/tmp/not-used.jar'] })
  fs.mkdirSync(path.dirname(dir), { recursive: true })
  assert.deepEqual(local().jars, [])
  fs.mkdirSync(dir)
  assert.equal(local().ok, true)
  const a = path.join(dir, 'A space.jar')
  const b = path.join(dir, 'b.jar')
  const jar = archive()
  fs.writeFileSync(b, jar)
  fs.writeFileSync(a, jar)
  assert.deepEqual(local().jars, [a, b])
  const unsafe = path.join(dir, 'unsafe.jar')
  fs.symlinkSync(b, unsafe)
  fallback(local(), /regular/)
  fs.unlinkSync(unsafe)
  fs.mkdirSync(unsafe)
  fallback(local(), /regular/)
  fs.rmdirSync(unsafe)
  fs.writeFileSync(unsafe, archive('resource.json'))
  fallback(local(), /JAR contents/)
  fs.renameSync(unsafe, path.join(dir, 'unsafe:name.jar'))
  fallback(local(), /regular/)
  fs.renameSync(dir, dir + '.saved')
  fs.symlinkSync(dir + '.saved', dir)
  fallback(local(), /unsafe/)
  assert.equal(fs.existsSync(cache), false)
})

test('real Maven Central compile, run and offline integrity check', { skip: process.env.BS_DEPS_NETWORK !== '1' }, t => {
  const { declare, call, env, home } = fixture(t)
  env.BS_DEPS_OFFLINE = '0'
  const result = declare(hamcrest)
  assert.equal(result.ok, true, result.log)
  assert.equal(result.jars.length, 2)
  assert.match(result.log, /2 libraries, [4-9] files downloaded/)
  env.BS_DEPS_OFFLINE = '1'
  const cached = call()
  assert.deepEqual(cached.jars, result.jars)
  assert.match(cached.log, / 0 files downloaded/)
  const source = path.join(home, 'Check.java')
  fs.writeFileSync(source, `public class Check {
    public static void main(String[] args) {
      org.hamcrest.Matcher<String> match = org.hamcrest.Matchers.containsString("yes");
      if (!match.matches("yes")) throw new AssertionError();
    }
  }`)
  const cp = [home, ...cached.jars].join(path.delimiter)
  execFileSync('javac', ['-proc:none', '-classpath', cp, source])
  execFileSync('java', ['-classpath', cp, 'Check'])
  fs.appendFileSync(result.jars[0], 'damaged')
  fallback(call(), /integrity/)
  fs.unlinkSync(result.jars[0])
  fs.writeFileSync(result.jars[0] + '.sha256', '0'.repeat(64))
  env.BS_DEPS_OFFLINE = '0'
  fallback(call(), /pinned SHA-256 mismatch/)
  assert.equal(fs.existsSync(result.jars[0]), false)
  // Published with Gradle module metadata: it now resolves, and only the
  // multi-release JAR itself is beyond the direct builder.
  fallback(declare('implementation "org.jspecify:jspecify:1.0.0"'), /org.jspecify:jspecify:1.0.0 has unsupported JAR contents/)
  // An Android library from Google Maven is identified for the module graph.
  fallback(declare('implementation "androidx.annotation:annotation-experimental:1.4.1"'), /Android library \(AAR\)/)
})

test('trusted generated Android app builds online then offline with both dependencies in dex',
  { skip: process.env.BS_DEPS_APK !== '1' }, t => {
    const { call, script, root, env } = fixture(t)
    env.BS_DEPS_OFFLINE = '0'
    env.BS_GRADLE = '/usr/bin/false'
    const created = call('builder', 'create', { root, name: 'Example', package: 'com.example.app', language: 'java' })
    assert.equal(created.ok, true, JSON.stringify(created))
    const generated = fs.readFileSync(script, 'utf8')
    fs.writeFileSync(script, generated + `\ndependencies { ${hamcrest} }\n`)
    const untrusted = call('builder', 'build', { trust: false })
    assert.equal(untrusted.ok, false)
    assert.match(untrusted.log, /trust/i)
    assert.equal(fs.existsSync(path.join(env.BS_DATA, 'maven-v2')), false)
    const src = path.join(root, 'app/src/main/java/com/example/app/Check.java')
    fs.writeFileSync(src, `package com.example.app;
      public class Check { org.hamcrest.Matcher<String> match = org.hamcrest.Matchers.containsString("yes"); }`)
    for (const offline of ['0', '1']) {
      env.BS_DEPS_OFFLINE = offline
      fs.appendFileSync(src, '\n// force rebuild\n')
      const result = call('builder', 'build', { trust: true })
      assert.equal(result.ok, true, result.log)
      assert.match(result.log, /Direct Android build/)
      env.BS_DEPS_OFFLINE = '1'
      const hit = call()
      assert.equal(hit.ok, true, hit.log)
      assert.match(hit.log, / 0 files downloaded/)
      const dex = execFileSync('unzip', ['-p', result.apk, 'classes.dex'], { maxBuffer: 64 << 20 })
      // Use classes the app never references to verify actual inclusion.
      assert.ok(dex.includes('Lorg/hamcrest/collection/IsMapContaining;'))
      assert.ok(dex.includes('Lorg/hamcrest/MatcherAssert;'))
    }
    // Change only the declaration. Core lacks Matchers, so a successful
    // compile here would mean the previous classpath or APK was reused.
    fs.writeFileSync(script, generated + '\ndependencies { implementation("org.hamcrest:hamcrest-core:1.3") }\n')
    const broken = call('builder', 'build', { trust: true })
    assert.equal(broken.ok, false)
    assert.match(broken.log, /Matchers/)
    fs.writeFileSync(script, generated + '\ndependencies { implementation("org.hamcrest:hamcrest-core:1.+") }\n')
    const unsupported = call('builder', 'build', { trust: true })
    assert.equal(unsupported.ok, false)
    assert.match(unsupported.log, /pinned|version/)
  })
