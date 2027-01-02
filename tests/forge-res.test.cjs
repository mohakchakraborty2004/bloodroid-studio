// aapt2 resources, manifest merging, native packaging and the helper JVM.
// Run with BS_FORGE_APK=1, BS_ANDROID_JAR, JDK 17 and SDK 34 build-tools
// (aapt, aapt2, apksigner, zipalign) on PATH. The manifest merger test also
// needs its jars: set BS_MERGER_DIR, GRADLE_USER_HOME or GRADLE_RO_DEP_CACHE
// to a place that holds manifest-merger 31.7.3 and its dependencies.
const assert = require('node:assert/strict')
const {execFileSync, spawn, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const {test} = require('node:test')
const {fixture} = require('./session.cjs')

const sdk = {skip:process.env.BS_FORGE_APK !== '1' && 'Set BS_FORGE_APK=1 with local Android tools'}
const merger = ['BS_MERGER_DIR', 'GRADLE_USER_HOME', 'GRADLE_RO_DEP_CACHE'].some(name => process.env[name])
const merging = {skip:sdk.skip || (!merger && 'Set BS_MERGER_DIR to the manifest merger jars')}
const sha = data => createHash('sha256').update(data).digest('hex')
const sleep = ms => new Promise(done => setTimeout(done, ms))

function setup(t) {
  const f = fixture(t)
  const {env, dir, tools} = f
  Object.assign(env, {BS_PROJECT:f.project, BS_KEY:'forge', BS_BIN:process.env.BS_BIN || env.BS_BIN,
    PATH:tools + path.delimiter + process.env.PATH})
  for (const name of ['JAVA_HOME', 'BS_ANDROID_JAR', 'BS_MERGER_DIR', 'GRADLE_USER_HOME', 'GRADLE_RO_DEP_CACHE']) {
    if (process.env[name]) env[name] = process.env[name]
  }
  const worker = path.join(env.BS_BIN, 'builder')
  function call(op, request, extra = {}) {
    const child = spawnSync(worker, [op], {cwd:dir, env:{...env, ...extra}, timeout:180000,
      input:JSON.stringify(request), encoding:'utf8', maxBuffer:32 << 20})
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.signal || child.stderr)
    return JSON.parse(child.stdout)
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, {cwd:dir, env, timeout:120000, stdio:'pipe', maxBuffer:64 << 20}).toString()
  return {...f, call, run}
}

const values = body => `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${body}\n</resources>\n`
const string = (name, text) => `    <string name="${name}">${text}</string>`

// One library, one module and an app with a debug overlay. The library
// compiles as one archive, so five files count as compiled one by one.
function sets(f, manifests) {
  const {write, project, dir} = f
  const lib = path.join(dir, 'aar/lib-one')
  write('res/values/values.xml', values([string('shared', 'from library'), string('lib_only', 'library')].join('\n')), lib)
  write('res/layout/lib_view.xml', '<View xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/lib_root" android:layout_width="1dp" android:layout_height="1dp"/>\n', lib)
  write('R.txt', 'int id lib_root 0x0\nint layout lib_view 0x0\nint string lib_only 0x0\nint string shared 0x0\n', lib)
  write('core/src/main/res/values/strings.xml', values([string('shared', 'from module'), string('core_only', 'core'), string('emoji', '\\uD83D\\uDDC4 \\\\uD83D'),
    '    <declare-styleable name="Badge"><attr name="tone" format="string"/><attr name="android:text"/></declare-styleable>'].join('\n')))
  write('app/src/main/res/values/strings.xml', values([string('app_name', 'App'), string('shared', 'from app')].join('\n')))
  write('app/src/main/res/layout/main.xml', '<TextView xmlns:android="http://schemas.android.com/apk/res/android" android:id="@+id/ok" android:text="@string/lib_only" android:layout_width="wrap_content" android:layout_height="wrap_content"/>\n')
  write('app/src/debug/res/values/strings.xml', values(string('app_name', 'App Debug')))
  const main = manifests
    ? `<manifest xmlns:android="http://schemas.android.com/apk/res/android" xmlns:tools="http://schemas.android.com/tools">
    <uses-permission android:name="android.permission.INTERNET" tools:node="remove" />
    <application android:label="@string/app_name">
        <activity android:name=".MainActivity" android:exported="true" />
        <activity android:name="com.lib.one.LibActivity" android:exported="true" tools:replace="android:exported" />
        <meta-data android:name="channel" android:value="\${channel}" />
    </application>
</manifest>\n`
    : '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <application android:label="@string/app_name" />\n</manifest>\n'
  write('app/src/main/AndroidManifest.xml', main)
  const library = {name:'com.lib:one:1.0', kind:'aar', namespace:'com.lib.one', key:'com.lib:one:1.0',
    res:[path.join(lib, 'res')], symbols:path.join(lib, 'R.txt')}
  const core = {name:'project :core', kind:'module', namespace:'com.example.core',
    res:[path.join(project, 'core/src/main/res')],
    resValues:[{type:'string', name:'generated_name', value:'Made <here> & now'}, {type:'bool', name:'generated_flag', value:'true'}],
    buildConfig:{buildType:'debug', flavor:'', fields:[]}}
  if (manifests) {
    library.manifest = write('AndroidManifest.xml', `<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.lib.one">
    <uses-sdk android:minSdkVersion="21" />
    <uses-permission android:name="android.permission.INTERNET" />
    <application>
        <activity android:name=".LibActivity" android:exported="false" android:label="\${libLabel}" />
        <provider android:name=".Files" android:authorities="\${applicationId}.files" android:exported="false" />
    </application>
</manifest>\n`, lib)
    core.manifest = write('core/src/main/AndroidManifest.xml',
      '<manifest xmlns:android="http://schemas.android.com/apk/res/android">\n    <uses-permission android:name="android.permission.VIBRATE" />\n</manifest>\n')
  }
  return {
    namespace:'com.example.app', applicationId:'com.example.app.debug', minSdk:23, targetSdk:35,
    versionCode:7, versionName:'1.2-debug', debuggable:true,
    placeholders:manifests ? {libLabel:'Library screen', channel:'internal'} : {},
    sets:[library, core, {
      name:'project :app', kind:'app', namespace:'com.example.app',
      res:[path.join(project, 'app/src/main/res'), path.join(project, 'app/src/debug/res')],
      manifest:path.join(project, 'app/src/main/AndroidManifest.xml'),
      buildConfig:{buildType:'debug', flavor:'demo', fields:[{type:'String', name:'API', value:'"https://example.test"'},
        {type:'long', name:'BUILT', value:'42L'}]},
    }],
  }
}

function fields(out, namespace) {
  const text = fs.readFileSync(path.join(out, 'gen', ...namespace.split('.'), 'R.java'), 'utf8')
  const found = new Map()
  let kind = ''
  for (const line of text.split('\n')) {
    const cls = /public static final class (\S+) \{/.exec(line)
    if (cls) kind = cls[1]
    const field = /public static final (int\[\]|int) (\S+) = (.*);/.exec(line)
    if (field) found.set(kind + ' ' + field[2], field[3])
  }
  return found
}

test('sets link in overlay order and each namespace gets its own R class', sdk, t => {
  const f = setup(t)
  const {call, run, dir, write, read} = f
  const model = sets(f, false)
  const out = path.join(dir, 'out')
  const first = call('resources', {trust:true, model, out})
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /Resources compiled\. 5 of 5 files changed\./)
  assert.match(first.log, /Manifest staged without merging|Manifest merged|Manifest cache hit/)

  // The app wins over the module, the module over the library, and the
  // debug directory over main.
  const dump = run('aapt2', 'dump', 'resources', path.join(out, 'resources.ap_'))
  const value = name => new RegExp('string/' + name + '\\n\\s+\\(\\) "([^"]*)"').exec(dump)?.[1]
  assert.equal(value('shared'), 'from app')
  assert.equal(value('app_name'), 'App Debug')
  assert.equal(value('core_only'), 'core')
  assert.equal(value('lib_only'), 'library')
  // aapt2 alone drops an emoji written as a pair of escapes.
  assert.equal(value('emoji'), '\u{1F5C4} \\uD83D')
  assert.equal(value('generated_name'), 'Made <here> & now')
  assert.match(dump, /bool\/generated_flag/)

  const table = new Map(fs.readFileSync(path.join(out, 'R.txt'), 'utf8').split('\n').filter(Boolean).map(line => {
    const [, kind, name, ...rest] = line.split(' ')
    return [kind + ' ' + name, rest.join(' ')]
  }))
  const app = fields(out, 'com.example.app'), core = fields(out, 'com.example.core'), lib = fields(out, 'com.lib.one')
  assert.deepEqual([...app.keys()].sort(), ['id ok', 'layout main', 'string app_name', 'string shared'])
  assert.deepEqual([...core.keys()].sort(), ['attr tone', 'bool generated_flag', 'string core_only', 'string emoji', 'string generated_name',
    'string shared', 'styleable Badge', 'styleable Badge_android_text', 'styleable Badge_tone'])
  assert.deepEqual([...lib.keys()].sort(), ['id lib_root', 'layout lib_view', 'string lib_only', 'string shared'])
  // One table: every class carries the final IDs.
  for (const owned of [app, core, lib]) for (const [name, id] of owned) assert.equal(id, table.get(name), name)
  assert.match(app.get('string shared'), /^0x7f[0-9a-f]{6}$/)

  const config = name => fs.readFileSync(path.join(out, 'gen', ...name.split('.'), 'BuildConfig.java'), 'utf8')
  assert.match(config('com.example.app'), /String APPLICATION_ID = "com\.example\.app\.debug";/)
  assert.match(config('com.example.app'), /int VERSION_CODE = 7;[\s\S]*String API = "https:\/\/example\.test";[\s\S]*long BUILT = 42L;/)
  assert.match(config('com.example.app'), /String FLAVOR = "demo";/)
  assert.match(config('com.example.core'), /String LIBRARY_PACKAGE_NAME = "com\.example\.core";/)
  // The generated sources are a complete compilation unit.
  const sources = fs.readdirSync(path.join(out, 'gen'), {recursive:true}).filter(name => name.endsWith('.java')).map(name => path.join(out, 'gen', name))
  assert.equal(sources.length, 5)
  run('javac', '-proc:none', '-d', path.join(dir, 'classes'), ...sources)

  // Nothing changed: nothing recompiles. One edit: one file.
  const again = call('resources', {trust:true, model, out})
  assert.match(again.log, /Resources compiled\. 0 of 5 files changed\./)
  const strings = 'app/src/main/res/values/strings.xml'
  write(strings, read(strings).replace('from app', 'edited'))
  const edited = call('resources', {trust:true, model, out})
  assert.match(edited.log, /Resources compiled\. 1 of 5 files changed\./)
  assert.match(run('aapt2', 'dump', 'resources', path.join(out, 'resources.ap_')), /string\/shared\n\s+\(\) "edited"/)
  // Adding a resource moves IDs. The classes follow the new table.
  write(strings, read(strings).replace('</resources>', string('aaa_first', 'first') + '\n</resources>'))
  assert.equal(call('resources', {trust:true, model, out}).ok, true)
  assert.ok(fields(out, 'com.example.app').has('string aaa_first'))
  assert.notEqual(fields(out, 'com.example.core').get('string core_only'), core.get('string core_only'))

  // Transitive classes: the app and the module see every symbol.
  const wide = call('resources', {trust:true, model:{...model, transitiveR:true}, out})
  assert.equal(wide.ok, true, wide.log)
  assert.ok(fields(out, 'com.example.app').has('string lib_only'))
  assert.ok(fields(out, 'com.example.core').has('layout main'))
  assert.ok(!fields(out, 'com.lib.one').has('string core_only'))

  // A module that names what it uses sees that and its own, nothing else.
  const named = {...model, transitiveR:true, sets:model.sets.map(s => s.kind === 'module' ? {...s, uses:[]} : s)}
  assert.equal(call('resources', {trust:true, model:named, out}).ok, true)
  assert.ok(fields(out, 'com.example.core').has('string core_only'))
  assert.ok(!fields(out, 'com.example.core').has('layout main'))
  assert.ok(!fields(out, 'com.example.core').has('string lib_only'))
  const library = model.sets.find(s => s.kind === 'aar' && s.namespace === 'com.lib.one').name
  named.sets = named.sets.map(s => s.uses ? {...s, uses:[library]} : s)
  assert.equal(call('resources', {trust:true, model:named, out}).ok, true)
  assert.ok(fields(out, 'com.example.core').has('string lib_only'))
  assert.ok(!fields(out, 'com.example.core').has('layout main'))
  assert.ok(fields(out, 'com.example.app').has('layout main'))

  // Invalid input is reported with the file, and trust is required.
  write(strings, read(strings).replace('<resources>', '<resources><string name="broken">'))
  const broken = call('resources', {trust:true, model, out})
  assert.equal(broken.ok, false)
  assert.match(broken.log, /strings\.xml/)
  write(strings, read(strings).replace('<resources><string name="broken">', '<resources>'))
  assert.equal(call('resources', {trust:false, model, out}).ok, false)
  assert.match(call('resources', {trust:true, model:{...model, linkOptions:['--stable-ids', '/etc/passwd']}, out}).log, /Unsupported aapt2 link option/)
})

test('manifests merge with tools rules and placeholders and stay cached until an input changes', merging, t => {
  const f = setup(t)
  const {call, run, dir, write, read} = f
  const model = sets(f, true)
  const out = path.join(dir, 'out')
  const first = call('resources', {trust:true, model, out})
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /Manifest merged\./)
  const xml = fs.readFileSync(path.join(out, 'AndroidManifest.xml'), 'utf8')
  assert.match(xml, /package="com\.example\.app\.debug"/)
  assert.match(xml, /android:versionCode="7"/)
  assert.match(xml, /android:minSdkVersion="23"/)
  // tools:node="remove" drops the library permission. The module's stays.
  assert.doesNotMatch(xml, /android\.permission\.INTERNET/)
  assert.match(xml, /android\.permission\.VIBRATE/)
  // tools:replace takes the app's value for the library activity.
  assert.match(xml, /android:name="com\.lib\.one\.LibActivity"\s+android:exported="true"\s+android:label="Library screen"/)
  assert.match(xml, /android:authorities="com\.example\.app\.debug\.files"/)
  assert.match(xml, /android:name="channel"\s+android:value="internal"/)
  assert.doesNotMatch(xml, /tools:|\$\{/)
  const tree = run('aapt2', 'dump', 'xmltree', '--file', 'AndroidManifest.xml', path.join(out, 'resources.ap_'))
  assert.match(tree, /com\.lib\.one\.Files/)
  assert.match(tree, /debuggable.*=true/)

  assert.match(call('resources', {trust:true, model, out}).log, /Manifest cache hit\./)
  const changed = call('resources', {trust:true, model:{...model, placeholders:{...model.placeholders, channel:'beta'}}, out})
  assert.match(changed.log, /Manifest merged\./)
  assert.match(fs.readFileSync(path.join(out, 'AndroidManifest.xml'), 'utf8'), /android:value="beta"/)
  const core = 'core/src/main/AndroidManifest.xml'
  write(core, read(core).replace('VIBRATE', 'NFC'))
  const edited = call('resources', {trust:true, model, out})
  assert.match(edited.log, /Manifest merged\./)
  assert.match(fs.readFileSync(path.join(out, 'AndroidManifest.xml'), 'utf8'), /android\.permission\.NFC/)

  // A conflict without a rule is the merger's error, not a silent pick.
  const app = 'app/src/main/AndroidManifest.xml'
  write(app, read(app).replace(' tools:replace="android:exported"', ''))
  const conflict = call('resources', {trust:true, model, out})
  assert.equal(conflict.ok, false)
  assert.match(conflict.log, /tools:replace="android:exported"/)
})

test('an XML edit recompiles one file and the helper signs the same bytes as apksigner', sdk, async t => {
  const a = setup(t), b = setup(t)
  // Both projects compile with the command-line tools, so only signing differs.
  const build = (f, extra) => f.call('build', {trust:true}, {BS_FORGE_CODE:'0', ...extra})
  const apk = f => path.join(f.project, 'app/build/outputs/apk/debug/app-debug.apk')
  for (const f of [a, b]) assert.deepEqual(f.call('create', {root:f.project, name:'Orbit', package:'com.example.orbit', language:'java'}), {ok:true})
  const one = build(a)
  assert.equal(one.ok, true, one.log)
  assert.match(one.log, /Resources compiled\. 4 of 4 files changed\./)
  // The same key signs both projects.
  fs.mkdirSync(path.join(b.env.HOME, '.android'), {recursive:true})
  fs.copyFileSync(path.join(a.env.HOME, '.android/debug.keystore'), path.join(b.env.HOME, '.android/debug.keystore'))
  const plain = build(b, {BS_FORGE_HELPER:'0'})
  assert.equal(plain.ok, true, plain.log)
  assert.match(plain.log, /\nSign · /)
  assert.doesNotMatch(plain.log, /Sign and verify/)

  const strings = 'app/src/main/res/values/strings.xml'
  for (const f of [a, b]) f.write(strings, f.read(strings).replace('Focus timer', 'Focus clock'))
  // The helper classes compile after the first build. Until then apksigner signs.
  let edited
  for (let i = 0; i < 40; i++) {
    edited = build(a)
    assert.equal(edited.ok, true, edited.log)
    if (/Sign and verify/.test(edited.log)) break
    await sleep(250)
    a.write(strings, a.read(strings).replace(/Focus clock\d*/, 'Focus clock' + i))
  }
  assert.match(edited.log, /Resources compiled\. 1 of 4 files changed\./)
  assert.match(edited.log, /DEX cache hit/)
  assert.match(edited.log, /Sign and verify/)
  a.write(strings, a.read(strings).replace(/Focus clock\d*/, 'Focus clock'))
  // Back to the text the other project has. Both now hold the same inputs.
  assert.equal(build(a).ok, true)
  assert.match(build(b, {BS_FORGE_HELPER:'0'}).log, /DEX cache hit/)
  assert.equal(sha(fs.readFileSync(apk(a))), sha(fs.readFileSync(apk(b))))
  a.run('apksigner', 'verify', apk(a))
  a.run('zipalign', '-c', '4', apk(a))
  assert.match(a.run('aapt', 'dump', '--values', 'resources', apk(a)), /Focus clock/)
  assert.match(build(a).log, /APK cache hit/)

  // Without aapt2 the original aapt step still builds.
  b.write(strings, b.read(strings).replace('Focus clock', 'Focus again'))
  const legacy = build(b, {BS_FORGE_AAPT:'1', BS_FORGE_HELPER:'0'})
  assert.equal(legacy.ok, true, legacy.log)
  assert.doesNotMatch(legacy.log, /Resources compiled/)
  assert.match(b.run('aapt', 'dump', '--values', 'resources', apk(b)), /Focus again/)
})

test('the helper JVM leaves with the build, when idle and when its session ends', sdk, async t => {
  const f = setup(t)
  const socket = path.join(f.env.BS_SESSION, 'forge.sock')
  const alive = () => spawnSync('pgrep', ['-f', 'ForgeHelper ' + socket]).status === 0
  const compiled = () => spawnSync('find', [f.dir, '-name', 'ForgeHelper.class']).stdout.length > 0
  const until = async (check, ms) => {
    for (let waited = 0; waited < ms; waited += 100) { if (check()) return true; await sleep(100) }
    return check()
  }
  assert.deepEqual(f.call('create', {root:f.project, name:'Orbit', package:'com.example.orbit', language:'java'}), {ok:true})
  // The first build signs with apksigner. The helper classes compile after it.
  const first = f.call('build', {trust:true})
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /\nSign · /)
  const staging = () => spawnSync('pgrep', ['-f', 'builder forge-helper classes']).status === 0
  assert.ok(await until(() => compiled() && !staging(), 30000), 'helper classes were not compiled')
  assert.ok(!alive())

  // The next build signs in the helper, which is gone when the build returns.
  const strings = 'app/src/main/res/values/strings.xml'
  f.write(strings, f.read(strings).replace('Focus timer', 'Focus clock'))
  const second = f.call('build', {trust:true})
  assert.match(second.log, /Sign and verify/)
  assert.ok(await until(() => !alive() && !fs.existsSync(socket), 10000), 'helper outlived its build')

  // Started alone, it stops when idle.
  const launch = idle => spawn(path.join(f.env.BS_BIN, 'builder'), ['forge-helper'],
    {cwd:f.dir, env:{...f.env, BS_FORGE_IDLE_MS:idle}, stdio:'ignore', detached:true}).unref()
  launch('1500')
  assert.ok(await until(() => fs.existsSync(socket) && alive(), 15000), 'helper did not start')
  assert.equal(fs.statSync(socket).mode & 0o077, 0)
  assert.ok(await until(() => !alive(), 8000), 'helper did not stop when idle')
  assert.ok(!fs.existsSync(socket))

  // A long timeout, then the window closes and removes its session.
  launch('600000')
  assert.ok(await until(alive, 15000), 'helper did not restart')
  fs.rmSync(f.env.BS_SESSION, {recursive:true, force:true})
  assert.ok(await until(() => !alive(), 8000), 'helper outlived its session')
})

test('archives join without recompression, aligned, and refuse duplicates', sdk, t => {
  const f = setup(t)
  const {dir, call, run, write} = f
  write('a/resources.arsc', 'x'.repeat(1001), dir)
  write('a/res/layout/main.xml', '<View/>'.repeat(300), dir)
  write('b/classes.dex', 'dex\n'.repeat(4000), dir)
  write('b/assets/raw.bin', 'y'.repeat(77), dir)
  run('jar', '--create', '--no-manifest', '--file', path.join(dir, 'a.zip'), '-C', path.join(dir, 'a'), 'res')
  run('jar', '--update', '--no-manifest', '--no-compress', '--file', path.join(dir, 'a.zip'), '-C', path.join(dir, 'a'), 'resources.arsc')
  run('jar', '--create', '--no-manifest', '--file', path.join(dir, 'b.zip'), '-C', path.join(dir, 'b'), 'classes.dex')
  run('jar', '--update', '--no-manifest', '--no-compress', '--file', path.join(dir, 'b.zip'), '-C', path.join(dir, 'b'), 'assets')
  const output = path.join(dir, 'joined.zip')
  assert.deepEqual(call('join', {inputs:[path.join(dir, 'a.zip'), path.join(dir, 'b.zip')], output}), {ok:true})
  run('zipalign', '-c', '4', output)
  run('unzip', '-tq', output)
  for (const [name, from] of [['resources.arsc', 'a'], ['res/layout/main.xml', 'a'], ['classes.dex', 'b'], ['assets/raw.bin', 'b']]) {
    assert.equal(run('unzip', '-p', output, name), fs.readFileSync(path.join(dir, from, name), 'utf8'), name)
  }
  // Compressed entries are copied, not deflated again.
  const sizes = file => run('unzip', '-v', file).split('\n').filter(line => /classes\.dex|main\.xml/.test(line)).map(line => line.trim().split(/\s+/).slice(0, 3).join(' '))
  assert.deepEqual(sizes(output).sort(), [...sizes(path.join(dir, 'a.zip')), ...sizes(path.join(dir, 'b.zip'))].sort())
  const twice = call('join', {inputs:[path.join(dir, 'a.zip'), path.join(dir, 'a.zip')], output:path.join(dir, 'twice.zip')})
  assert.equal(twice.ok, false)
  assert.match(twice.log, /duplicate ZIP entry/)
  assert.ok(!fs.existsSync(path.join(dir, 'twice.zip')))
  assert.equal(call('join', {inputs:[path.join(dir, 'b/classes.dex')], output:path.join(dir, 'bad.zip')}).ok, false)
  // An existing output is never replaced.
  assert.equal(call('join', {inputs:[path.join(dir, 'b.zip')], output}).ok, false)
})
