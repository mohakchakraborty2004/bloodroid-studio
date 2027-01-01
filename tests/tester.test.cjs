// The test worker without an Android SDK: what it finds in the sources, what
// it refuses, and how it reports local, Gradle and device runs. A stub stands
// in for the builder, gradlew and adb. Needs only the workers and a JDK.
const assert = require('node:assert/strict')
const {spawnSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')

const files = {
  'settings.gradle': "include ':app', ':core'\n",
  'app/build.gradle': "plugins { id 'com.android.application' version '8.13.0' }\nandroid {\n  namespace 'fx.app'\n  compileSdk 35\n  defaultConfig { minSdk 24\n testInstrumentationRunner 'androidx.test.runner.AndroidJUnitRunner' }\n}\n",
  'core/build.gradle': "plugins { id 'java-library' }\ntest { useJUnitPlatform() }\n",
  'app/src/test/java/fx/SumTest.java': `package fx;
// @Test void commented() {}
public class SumTest {
  static final String TEXT = "@Test void quoted() {";
  @Test public void adds() { }
  @ParameterizedTest @ValueSource(ints = { 1, 2 }) void each(int n) { }
  void helper() { }
  @Nested class Inner { @Test void inside() { } }
}
`,
  'app/src/testDebug/kotlin/fx/NamesTest.kt': `package fx
class NamesTest {
  @Test fun \`reads a name (twice)\`() = Unit
  @org.junit.Test
  fun plain() { }
}
`,
  'app/src/androidTest/java/fx/ScreenTest.java': 'package fx;\npublic class ScreenTest { @Test public void opens() { } }\n',
  'core/src/main/java/fx/Sum.java': 'package fx;\npublic class Sum { @Test void notATest() { } }\n',
}

function setup(t, stubs = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-tester-')))
  t.after(() => { call('testStop'); fs.rmSync(home, {recursive:true, force:true}) })
  const root = path.join(home, 'project'), workers = path.join(home, 'bin')
  const write = (file, text, mode) => {
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, text, {mode})
  }
  for (const [name, text] of Object.entries(files)) write(path.join(root, name), text)
  fs.mkdirSync(workers)
  for (const name of ['model', 'tester', 'deps']) fs.symlinkSync(path.join(bin, name), path.join(workers, name))
  for (const [name, text] of Object.entries(stubs)) write(path.join(name === 'gradlew' ? root : workers, name), '#!/bin/sh\n' + text, 0o755)
  fs.mkdirSync(path.join(home, 'session'), {mode:0o700})
  const env = {PATH:process.env.PATH, JAVA_HOME:process.env.JAVA_HOME || '', HOME:home, BS_SESSION:path.join(home, 'session'), BS_APP:app,
    BS_BIN:workers, BS_DATA:path.join(home, 'data'), BS_PROJECT:root, BS_KEY:'k', BS_ADB:path.join(workers, 'adb')}
  function call(op, body = {}) {
    const child = spawnSync(path.join(workers, 'tester'), [op], {input:JSON.stringify(body), env, encoding:'utf8', timeout:60000})
    assert.ifError(child.error)
    return JSON.parse(child.stdout)
  }
  async function run(body) {
    const started = call('testRun', {trust:true, module:':app', classes:[], methods:[], ...body})
    if (started.error) return started
    const events = []
    for (let from = 0, end = Date.now() + 60000; ;) {
      const news = call('testState', {from})
      assert.ok(news.next >= from && Date.now() < end, JSON.stringify(events))
      events.push(...news.events)
      from = news.next
      if (!news.active && !news.more) return events
      await new Promise(done => setTimeout(done, 50))
    }
  }
  return {root, home, env, call, run, write}
}
const plan = (home, extra) => JSON.stringify({ok:true, classes:home + '/classes', classpath:[home + '/classes'], cwd:home, platform:'', returnDefaultValues:false, log:'built', ...extra})

test('tests are found in the sources with their class, name and line', t => {
  const {call, root} = setup(t)
  const {modules} = call('testList')
  assert.deepEqual(modules.map(m => [m.path, m.android]), [[':app', true], [':core', false]])
  const [main] = modules
  const all = main.test.flatMap(f => f.classes.map(c => [f.file, c.class, c.line, c.tests.map(x => x.name + ':' + x.line)]))
  assert.deepEqual(all.sort((a, b) => a[1] < b[1] ? -1 : 1), [
    ['app/src/testDebug/kotlin/fx/NamesTest.kt', 'fx.NamesTest', 2, ['reads a name (twice):3', 'plain:5']],
    ['app/src/test/java/fx/SumTest.java', 'fx.SumTest', 3, ['adds:5', 'each:6']],
    ['app/src/test/java/fx/SumTest.java', 'fx.SumTest$Inner', 8, ['inside:8']],
  ])
  assert.deepEqual(main.androidTest.map(f => f.classes[0].class), ['fx.ScreenTest'])
  // Sources outside test folders are not tests.
  assert.deepEqual(modules[1].test, [])
  fs.writeFileSync(path.join(root, 'core/build.gradle'), 'plugins { id "java-library" }\n')
  assert.equal(call('testList').modules.length, 2)
})

test('a run needs trust, a module and, on a device, a serial', t => {
  const {call} = setup(t, {builder:'echo called >> "$BS_SESSION/called"\n'})
  assert.match(call('testRun', {set:'test', module:':app'}).error, /trust/)
  assert.match(call('testRun', {trust:true, set:'other', module:':app'}).error, /kind/)
  assert.match(call('testRun', {trust:true, set:'test', module:''}).error, /module/)
  for (const serial of ['', '-s', 'a b', 'x;id']) {
    assert.match(call('testRun', {trust:true, set:'androidTest', module:':app', serial}).error, /device/)
  }
  // `work` is not an entry point without a request that passed these checks.
  spawnSync(path.join(bin, 'tester'), ['work'], {input:'{}', env:{}, encoding:'utf8'})
  assert.deepEqual(call('testState', {from:0}), {events:[], next:0, active:false, more:false})
})

test('a module Studio cannot compile runs through its own Gradle build without a daemon', async t => {
  const {run, root, home} = setup(t, {
    builder:'echo \'{"ok":false,"reason":"Compose needs Gradle"}\'\n',
    gradlew:`printf '%s\\n' "$@" > "$HOME/args"
mkdir -p app/build/test-results/testDebugUnitTest
cat > app/build/test-results/testDebugUnitTest/TEST-fx.SumTest.xml <<'X'
<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="fx.SumTest" tests="3"><properties/>
  <testcase name="adds" classname="fx.SumTest" time="0.012"/>
  <testcase name="fails &lt;now&gt;" classname="fx.SumTest" time="1.5"><failure message="expected &quot;a&quot;" type="E">E: expected
	at fx.SumTest.fails(SumTest.java:6)</failure></testcase>
  <testcase name="later" classname="fx.SumTest" time="0"><skipped/></testcase>
</testsuite>
X
exit 1
`})
  const events = await run({set:'test', classes:['fx.Other'], methods:['fx.SumTest#adds']})
  assert.match(events.map(e => e.text || '').join('\n'), /Using Gradle for this module: Compose needs Gradle/)
  assert.deepEqual(events.filter(e => e.t === 'end').map(e => [e.class, e.name, e.status, Number(e.ms)]),
    [['fx.SumTest', 'adds', 'passed', 12], ['fx.SumTest', 'fails <now>', 'failed', 1500], ['fx.SumTest', 'later', 'skipped', 0]])
  assert.match(events.find(e => e.status === 'failed').trace, /SumTest\.java:6/)
  const args = fs.readFileSync(path.join(home, 'args'), 'utf8').split('\n')
  assert.ok(args.includes('--no-daemon'))
  assert.ok(args.includes(':app:testDebugUnitTest'))
  assert.deepEqual(args.flatMap((a, i) => a === '--tests' ? [args[i + 1]] : []).sort(), ['fx.Other', 'fx.SumTest.adds'])
  assert.ok(args.includes('--rerun'))
  assert.ok(fs.existsSync(root))

  // Tasks take --rerun since Gradle 7.6.
  fs.mkdirSync(path.join(root, 'gradle/wrapper'), {recursive:true})
  fs.writeFileSync(path.join(root, 'gradle/wrapper/gradle-wrapper.properties'), 'distributionUrl=https\\://services.gradle.org/distributions/gradle-7.5.1-bin.zip\n')
  await run({set:'test', classes:[], methods:['fx.SumTest#adds']})
  const old = fs.readFileSync(path.join(home, 'args'), 'utf8').split('\n')
  assert.ok(!old.includes('--rerun'))
  assert.ok(old.indexOf(':app:cleanTestDebugUnitTest') < old.indexOf(':app:testDebugUnitTest') && old.includes(':app:cleanTestDebugUnitTest'))
})

test('device tests built by Gradle keep the runner and its arguments', async t => {
  const s = setup(t, {builder:'echo \'{"ok":false,"reason":"Compose needs Gradle"}\'\n', gradlew:'exit 0\n',
    adb:device(status('fx.ScreenTest', 'opens', 1) + status('fx.ScreenTest', 'opens', 0) + 'INSTRUMENTATION_CODE: -1')})
  s.write(path.join(s.root, 'app/build.gradle'), files['app/build.gradle'].replace('minSdk 24', "minSdk 24\n testInstrumentationRunnerArguments size: 'small'"))
  for (const [dir, id] of [['debug', 'fx.app'], ['androidTest/debug', 'fx.app.test']]) {
    s.write(path.join(s.root, 'app/build/outputs/apk', dir, 'output-metadata.json'), JSON.stringify({applicationId:id, elements:[{outputFile:'x.apk'}]}))
  }
  const events = await s.run({set:'androidTest', serial:'emulator-5554'})
  assert.deepEqual(events.filter(e => e.t === 'end').map(e => e.status), ['passed'], JSON.stringify(events))
  assert.match(fs.readFileSync(path.join(s.home, 'adb'), 'utf8'), /am instrument -w -r -e 'size' 'small' fx\.app\.test\/androidx\.test\.runner\.AndroidJUnitRunner\n/)
})

test('a test class path without JUnit says so, and the JVM leaves nothing behind', async t => {
  const s = setup(t, {builder:'cat "$HOME/plan"\n'})
  fs.mkdirSync(path.join(s.home, 'classes'))
  fs.writeFileSync(path.join(s.home, 'plan'), plan(s.home))
  const events = await s.run({set:'test'})
  assert.match(events.find(e => e.t === 'error').text, /No JUnit on the test classpath/)
  assert.equal(s.call('testState', {from:0}).active, false)
})

const device = (reply, install = 'echo Success') => `printf '%s\\n' "$*" >> "$HOME/adb"
case "$3" in
  install) ${install} ;;
  uninstall) touch "$HOME/gone"; echo Success ;;
  shell) cat <<'X'
${reply}
X
  ;;
esac
`
const status = (type, name, code, stack) => `INSTRUMENTATION_STATUS: class=${type}\nINSTRUMENTATION_STATUS: test=${name}\n` +
  (stack ? `INSTRUMENTATION_STATUS: stack=${stack}\n` : '') + `INSTRUMENTATION_STATUS_CODE: ${code}\n`

test('device tests install both APKs, pass arguments safely and report each test', async t => {
  const s = setup(t, {builder:'cat "$HOME/plan"\n', adb:device(status('fx.ScreenTest', 'opens', 1) + status('fx.ScreenTest', 'opens', 0) +
    status('fx.ScreenTest', 'breaks', 1) + status('fx.ScreenTest', 'breaks', -2, 'java.lang.AssertionError: no\n\tat fx.ScreenTest.breaks(ScreenTest.java:9)') +
    status('fx.ScreenTest', 'later', -3) + 'INSTRUMENTATION_CODE: -1')})
  fs.writeFileSync(path.join(s.home, 'plan'), plan(s.home, {apk:'/a.apk', testApk:'/t.apk', package:'fx.app', testPackage:'fx.app.test',
    runner:'x.Runner', arguments:[{key:'size', value:'small one'}, {key:'bad', value:"a'; id; '"}]}))
  const events = await s.run({set:'androidTest', serial:'emulator-5554', methods:['fx.ScreenTest#opens[0]'], classes:['fx.Other']})
  assert.deepEqual(events.filter(e => e.t === 'end').map(e => [e.name, e.status]), [['opens', 'passed'], ['breaks', 'failed'], ['later', 'skipped']])
  assert.match(events.find(e => e.status === 'failed').trace, /ScreenTest\.java:9/)
  const calls = fs.readFileSync(path.join(s.home, 'adb'), 'utf8').trim().split('\n')
  assert.deepEqual(calls.slice(0, 2), ['-s emulator-5554 install -r -t -g /a.apk', '-s emulator-5554 install -r -t -g /t.apk'])
  assert.match(calls[2], /am instrument -w -r -e 'size' 'small one' -e class 'fx\.Other,fx\.ScreenTest#opens' fx\.app\.test\/x\.Runner$/)
  assert.doesNotMatch(calls[2], /id;/)
})

test('a crash on the device is an error, and only the test APK is ever uninstalled', async t => {
  const s = setup(t, {builder:'cat "$HOME/plan"\n', adb:device(status('fx.ScreenTest', 'opens', 1) + 'INSTRUMENTATION_RESULT: shortMsg=Process crashed.\nINSTRUMENTATION_CODE: 0',
    'if [ "$7" = "$(cat "$HOME/other")" ] && [ ! -f "$HOME/gone" ]; then echo "Failure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures]"; exit 1; fi; echo Success')})
  fs.writeFileSync(path.join(s.home, 'plan'), plan(s.home, {apk:'/a.apk', testApk:'/t.apk', package:'fx.app', testPackage:'fx.app.test', runner:'x.Runner', arguments:[]}))
  fs.writeFileSync(path.join(s.home, 'other'), '/t.apk')
  const events = await s.run({set:'androidTest', serial:'emulator-5554'})
  assert.match(events.find(e => e.t === 'error').text, /Process crashed/)
  assert.match(fs.readFileSync(path.join(s.home, 'adb'), 'utf8'), /uninstall fx\.app\.test\n/)
  fs.rmSync(path.join(s.home, 'gone'))
  fs.rmSync(path.join(s.home, 'adb'))
  fs.writeFileSync(path.join(s.home, 'other'), '/a.apk')
  const again = await s.run({set:'androidTest', serial:'emulator-5554'})
  assert.match(again.find(e => e.t === 'error').text, /signed with another key/)
  assert.doesNotMatch(fs.readFileSync(path.join(s.home, 'adb'), 'utf8'), /uninstall/)
})

test('stop ends the run with everything it started', async t => {
  const s = setup(t, {builder:'echo $$ > "$HOME/pid"; sleep 300\n'})
  assert.deepEqual(s.call('testRun', {trust:true, set:'test', module:':app', classes:[], methods:[]}), {ok:true})
  const pid = path.join(s.home, 'pid')
  for (let i = 0; i < 100 && !fs.existsSync(pid); i++) await new Promise(done => setTimeout(done, 50))
  const child = Number(fs.readFileSync(pid, 'utf8'))
  assert.match(s.call('testRun', {trust:true, set:'test', module:':app', classes:[], methods:[]}).error, /still going/)
  s.call('testStop')
  for (let i = 0; i < 100; i++) {
    try { process.kill(child, 0) } catch { break }
    await new Promise(done => setTimeout(done, 50))
  }
  assert.throws(() => process.kill(child, 0))
  const end = s.call('testState', {from:0})
  assert.equal(end.active, false)
  assert.ok(end.events.some(e => e.t === 'stopped'))
})

test('stop also ends the tests on the device', async t => {
  const s = setup(t, {builder:'cat "$HOME/plan"\n', adb:`printf '%s\\n' "$*" >> "$HOME/adb"\ncase "$*" in *instrument*) sleep 300 ;; *) echo Success ;; esac\n`})
  fs.writeFileSync(path.join(s.home, 'plan'), plan(s.home, {apk:'/a.apk', testApk:'/t.apk', package:'fx.app', testPackage:'fx.app.test', runner:'x.Runner', arguments:[]}))
  s.call('testRun', {trust:true, set:'androidTest', module:':app', serial:'emulator-5554', classes:[], methods:[]})
  const calls = () => { try { return fs.readFileSync(path.join(s.home, 'adb'), 'utf8') } catch { return '' } }
  for (let i = 0; i < 100 && !calls().includes('instrument'); i++) await new Promise(done => setTimeout(done, 50))
  assert.deepEqual(s.call('testStop'), {ok:true})
  assert.match(calls(), /-s emulator-5554 shell am force-stop 'fx\.app'\n$/)
})
