// Run after building model and builder. BS_GRAPH_APK=1 also exercises Android tools.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')
const {files} = require('./graph-fixture.cjs')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const config = `[app]
namespace = "org.example.forge"
compileSdk = 35
minSdk = 23
targetSdk = 35
versionCode = 7
versionName = "1.0"
`
const generated = `
[app.buildConfig]
CHANNEL = "stable"
FEATURE_ENABLED = true
COUNT = 42
[app.debug.buildConfig]
CHANNEL = "debug"
[app.buildConfigFrom]
BACKEND_URL = "local.properties#backend.url" # keep '#' inside quotes
[app.strings]
app_name = "Native & generated"
[app.stringsFrom]
message = "local.properties#label"
`

function project(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodforge native '))
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  const root = path.join(home, 'project')
  const session = path.join(home, 'session')
  fs.mkdirSync(session, {mode:0o700})
  const write = (rel, text) => {
    const name = path.join(root, rel)
    fs.mkdirSync(path.dirname(name), {recursive:true})
    fs.writeFileSync(name, text)
    return name
  }
  const wrapper = write('gradlew', '#!/bin/sh\ntouch WRAPPER_RAN\nexit 9\n')
  fs.chmodSync(wrapper, 0o755)
  const env = {...process.env, HOME:home, BS_BIN:bin, BS_APP:app, BS_PROJECT:root,
    BS_SESSION:session, BS_DATA:path.join(home, 'data'), BS_KEY:'native', BS_GRADLE:wrapper}
  const request = (worker, op, req) => {
    const run = spawnSync(path.join(bin, worker), [op], {input:JSON.stringify(req), encoding:'utf8', timeout:120000, env})
    assert.ifError(run.error)
    assert.equal(run.status, 0, run.stderr)
    assert.ok(!fs.existsSync(path.join(root, 'WRAPPER_RAN')), 'ran the Gradle wrapper')
    return JSON.parse(run.stdout)
  }
  return {write, root, read:() => request('model', 'read', {full:true}),
    build:(opts = {}) => request('builder', 'build', {trust:true, ...opts})}
}

test('native modules, scoped generation, typed constants and explicit inputs share the Android model', t => {
  const {write, read} = project(t)
  write('bloodforge.toml', (config + `implementation = [":network", "com.example:client:1.0.0"]
applicationId = "org.example.product"
` + generated + `
[library.network]
namespace = "org.example.network"
compileSdk = 35
minSdk = 23
kotlin = true
api = ["org.example:types:2.1"]
[library.network.release.strings]
label = "Release"
`).replaceAll('\n', '\r\n'))
  write('local.properties', 'backend.url=https://example.org/a#b\nlabel=First\n')
  const first = read()
  assert.equal(first.state, 'native', first.summary)
  assert.deepEqual(first.modules.map(m => m.path), [':app', ':network'])
  const [app, lib] = first.modules
  assert.deepEqual(app.plugins, ['com.android.application'])
  assert.equal(app.buildFile, 'bloodforge.toml')
  assert.equal(app.android.applicationId, 'org.example.product')
  assert.equal(app.android.versionCode, 7)
  assert.equal(app.android.buildFeatures.buildConfig, true)
  assert.equal(first.variants.default, 'debug')
  assert.ok(app.dependencies.some(d => d.kind === 'project' && d.path === ':network'))
  assert.ok(app.dependencies.some(d => d.name === 'client' && d.version === '1.0.0'))
  assert.ok(lib.plugins.includes('org.jetbrains.kotlin.android'))
  assert.equal(lib.dependencies[0].configuration, 'api')
  assert.equal(lib.android.resValues[0].scope, 'buildType:release')
  const fields = app.android.buildConfigFields
  assert.deepEqual(fields.find(f => f.name === 'BACKEND_URL'), {
    name:'BACKEND_URL', type:'String', value:'"https://example.org/a#b"', scope:'defaultConfig'})
  assert.equal(fields.find(f => f.name === 'COUNT').type, 'int')
  assert.equal(fields.find(f => f.name === 'FEATURE_ENABLED').type, 'boolean')
  assert.equal(fields.find(f => f.scope === 'buildType:debug').value, '"debug"')
  write('local.properties', 'backend.url=https://example.org/a#b\nlabel=Other\n')
  const edited = read()
  assert.notEqual(edited.hash, first.hash)
  assert.equal(edited.modules[0].android.resValues.find(v => v.name === 'message').value, '"Other"')
})

test('adding, changing and removing native configuration never masks Android build logic', t => {
  const {write, read, build} = project(t)
  write('settings.gradle', "include ':app'")
  write('app/build.gradle', "plugins { id 'com.android.application' }\nandroid { namespace 'org.example.old' }")
  const before = read()
  assert.equal(before.state, 'native', before.summary)
  assert.equal(read().cached, true)
  const toml = write('bloodforge.toml', config)
  assert.match(read().reason, /bloodforge\.toml.*settings\.gradle/)
  assert.match(build().log, /bloodforge\.toml.*settings\.gradle/)
  fs.unlinkSync(toml)
  assert.deepEqual(read().modules, before.modules)
})

test('unsupported native behavior fails with the location and never invokes a wrapper', t => {
  const {write, read, build} = project(t)
  for (const [extra, problem] of [
    ['plugins = ["org.example.generate"]', /unsupported setting 'plugins'/],
    ['[app.tasks.exec]\ncommand = "touch WRAPPER_RAN"', /unsupported generation table \[app.tasks.exec\]/],
    ['targetSdk = 35', /duplicate app.targetSdk/],
    ['[app]', /duplicate table \[app\]/],
    ['[app.buildConfig]\nDEBUG = true', /reserved BuildConfig field 'DEBUG'/],
    ['[app.rawJson]\nBad = "file.json"', /lowercase raw resource/],
    ['[app.buildConfig]\nBAD = 2147483648', /decimal 32-bit integer/],
    ['[app.buildConfig]\nBAD = 1.5', /decimal 32-bit integer/],
    ['[app.buildConfig]\nBAD = "unterminated', /unterminated quoted string/],
    ['[app.strings]\nx = "a"\n[app.stringsFrom]\nx = "x.properties#k"', /duplicate resValue/],
    ['[app.stringsFrom]\nx = "../outside.properties#k"', /project-relative/],
    ['[app.stringsFrom]\nx = "C:/config/app.properties#k"', /project-relative/],
    ['[app.rawJson]\nflags = "config/catalog:flags.json"', /project-relative/],
    ['implementation = [":missing"]', /undeclared library ':missing'/],
    ['[app.stringsFrom]\nx = "missing.properties#k"', /missing.properties.*missing/],
  ]) {
    write('bloodforge.toml', config + extra)
    const model = read()
    assert.equal(model.state, 'unread', extra)
    assert.match(model.reason, /bloodforge\.toml line \d+/)
    assert.match(model.reason, problem)
  }
  write('bloodforge.toml', config + '[app.tasks]\nrun = "touch WRAPPER_RAN"')
  for (const req of [{}, {variant:'release'}, {module:':other'}, {bundle:true}]) {
    const refused = build(req)
    assert.equal(refused.ok, false)
    assert.match(refused.log, /bloodforge\.toml line 8: unsupported generation table \[app.tasks\]/)
  }
  assert.match(build({trust:false}).log, /trust/)
})

test('cross-module diagnostics identify the originating declaration', t => {
  const {write, read} = project(t)
  write('bloodforge.toml', config + 'implementation = [":missing"]\n[library.other]\ncompileSdk = 35\n')
  assert.match(read().reason, /bloodforge\.toml line 8: :app depends on undeclared library ':missing'/)
  write('bloodforge.toml', config + '[library.other]\ncompileSdk = 35\nminSdk = 21\n')
  assert.match(read().reason, /bloodforge\.toml line 8: :other requires namespace/)
})

test('raw resources preserve valid UTF-8, track edits and reject malformed input', t => {
  const {write, read} = project(t)
  write('bloodforge.toml', config + '[app.rawJson]\nflags = "catalog.json"')
  const original = '{"name":"✓ �"}\n'
  write('catalog.json', original)
  const first = read()
  assert.equal(first.modules[0].android.rawJson[0].value, original)
  write('catalog.json', '{"name":"✓ x"}\n')
  assert.notEqual(read().hash, first.hash)
  write('catalog.json', Buffer.from([34, 255, 34]))
  assert.match(read().reason, /catalog.json.*UTF-8/)
  write('catalog.json', 'null'.padEnd(65537))
  assert.match(read().reason, /catalog.json.*65536/)
  write('catalog.json', 'broken')
  assert.match(read().reason, /catalog.json.*invalid JSON/)
})

test('inputs cannot be missing, duplicated, ambiguous or reached through links', t => {
  const {write, read, root} = project(t)
  const toml = write('bloodforge.toml', config + '[app.stringsFrom]\nx = "config/app.properties#k"')
  write('config/app.properties', 'k=one\nk=two')
  assert.match(read().reason, /app.properties line 2: duplicate property 'k'/)
  write('config/app.properties', 'other=value')
  assert.match(read().reason, /no property 'k'/)
  write('config/app.properties', 'k=one')
  assert.equal(read().state, 'native')
  fs.renameSync(path.join(root, 'config'), path.join(root, 'old'))
  fs.symlinkSync('old', path.join(root, 'config'))
  assert.match(read().reason, /symlink/)
  fs.unlinkSync(toml)
  fs.symlinkSync('absent', toml)
  assert.match(read().reason, /symlink/)
})

test('native APK contains generated values and invalidates on a property-only edit', {
  skip:process.env.BS_GRAPH_APK !== '1' && 'Set BS_GRAPH_APK=1 with Android tools',
}, t => {
  const {write, build} = project(t)
  const withCatalog = config + 'implementation = [":core"]\n' + generated + `
[app.rawJson]
feature_flags = "config/feature-flags.catalog.json"

[library.core]
namespace = "org.example.core"
compileSdk = 35
minSdk = 23
[library.core.buildConfig]
MESSAGE = "Core"
`
  write('bloodforge.toml', withCatalog)
  const catalog = '{"flags":[{"key":"example","default":true}]}\n'
  write('config/feature-flags.catalog.json', catalog)
  write('app/src/main/AndroidManifest.xml', files['app/src/main/AndroidManifest.xml'])
  write('core/src/main/AndroidManifest.xml', files['core/src/main/AndroidManifest.xml'])
  write('app/src/main/java/org/example/forge/MainActivity.java', `package org.example.forge;
public class MainActivity extends android.app.Activity {
    public void onCreate(android.os.Bundle state) {
        super.onCreate(state);
        android.widget.TextView view = new android.widget.TextView(this);
        view.setText(org.example.core.BuildConfig.MESSAGE + " " + BuildConfig.CHANNEL + " " +
            BuildConfig.BACKEND_URL + " " + getString(R.string.message));
        setContentView(view);
    }
}`)
  write('local.properties', 'backend.url=before\nlabel=Original\n')
  const first = build()
  assert.equal(first.ok, true, first.log)
  assert.equal(first.package, 'org.example.forge')
  assert.match(build().log, /APK cache hit/)
  write('local.properties', 'backend.url=native\nlabel=Verified\n')
  const second = build()
  assert.equal(second.ok, true, second.log)
  assert.notEqual(second.sha256, first.sha256)
  const dex = execFileSync('unzip', ['-p', second.apk, 'classes*.dex']).toString('latin1')
  assert.match(dex, /Core debug native/)
  assert.doesNotMatch(dex, /Core debug before/)
  assert.match(execFileSync('aapt', ['dump', '--values', 'resources', second.apk], {encoding:'utf8'}), /Verified/)
  execFileSync('apksigner', ['verify', second.apk])
  const raw = 'res/raw/feature_flags.json'
  assert.equal(execFileSync('unzip', ['-p', second.apk, raw], {encoding:'utf8'}), catalog)
  write('config/feature-flags.catalog.json', 'broken')
  assert.match(build().log, /feature-flags.catalog.json.*invalid JSON/)
  write('bloodforge.toml', withCatalog.replace(/\[app\.rawJson\]\nfeature_flags = .*\n/, ''))
  const third = build()
  assert.equal(third.ok, true, third.log)
  assert.ok(!execFileSync('unzip', ['-Z1', third.apk], {encoding:'utf8'}).includes(raw))
})
