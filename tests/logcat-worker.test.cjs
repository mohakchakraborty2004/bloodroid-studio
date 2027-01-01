// The native Logcat stream against a scripted adb. No phone or SDK needed.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {spawnSync} = require('node:child_process')
const {setTimeout: delay} = require('node:timers/promises')
const {bin, fixture, long, stamp, usage} = require('./logcat-fixture.cjs')

const texts = reply => reply.lines.map(l => l.text)
const alive = pid => { try { process.kill(pid, 0); return true } catch { return false } }

async function opened(t, options = {}, serial = 'phone', env = {}) {
  const f = fixture(t, env)
  const s = f.start(serial)
  const reply = await s.send({op:'open', query:'', ...options})
  assert.equal(reply.error, undefined, reply.error)
  return {f, s, reply, feed:options.paused ? null : await f.feed()}
}

test('long entries keep multi-line messages, blank lines and their log buffer', async t => {
  const {s, feed} = await opened(t)
  const transcript = Buffer.concat([
    Buffer.from('--------- beginning of main\n'),
    long({time:1, pid:10, tid:11, level:'D', tag:'Net', text:'first'}),
    long({time:2, pid:10, level:'W', tag:'Tag with spaces', text:'one\n\n\nfour'}),
    Buffer.from('--------- beginning of crash\n'),
    long({time:3, pid:12, level:'E', tag:'AndroidRuntime', text:'FATAL EXCEPTION: main\nProcess: com.example.orbit, PID: 12\n' +
      'java.lang.IllegalStateException: boom\n\tat com.example.orbit.MainActivity.onCreate(MainActivity.java:21)\n' +
      'Caused by: java.io.IOException: disk\n\tat com.example.orbit.Store.load(Store.kt:7)'}),
    // Older devices never print "switch to": what follows is not a crash.
    long({time:4, pid:10, level:'V', tag:'', text:''}),
    long({time:5, pid:10, level:'F', tag:'libc', text:'Fatal signal 11 (SIGSEGV)'}),
    long({time:6, pid:10, level:'I', tag:'Bracket', text:'[ not a header ]\n[ 12-31 00:00:00.001 nor: this ]'}),
    // Trailing newlines written by the app are not extra rows.
    long({time:7, pid:10, level:'I', tag:'Trail', text:'ends with newlines\n\n'}),
    long({time:8, pid:10, level:'I', tag:'Last', text:'last'})
  ])
  feed.write(transcript)
  const r = await s.until(r => r.entries === 8)
  assert.deepEqual(r.lines.filter(l => l.line === 0).map(l => [l.time, l.pid, l.tid, l.level, l.tag, l.text]), [
    [stamp(1), 10, 11, 'D', 'Net', 'first'],
    [stamp(2), 10, 10, 'W', 'Tag with spaces', 'one'],
    [stamp(3), 12, 12, 'E', 'AndroidRuntime', 'FATAL EXCEPTION: main'],
    [stamp(4), 10, 10, 'V', '', ''],
    [stamp(5), 10, 10, 'F', 'libc', 'Fatal signal 11 (SIGSEGV)'],
    [stamp(6), 10, 10, 'I', 'Bracket', '[ not a header ]'],
    [stamp(7), 10, 10, 'I', 'Trail', 'ends with newlines'],
    [stamp(8), 10, 10, 'I', 'Last', 'last']
  ])
  assert.deepEqual(texts(r).slice(1, 5), ['one', '', '', 'four'])
  assert.deepEqual(texts(r).slice(-4, -2), ['[ not a header ]', '[ 12-31 00:00:00.001 nor: this ]'])
  // 1 crash, 2 stack trace, 16 last line of its entry.
  assert.deepEqual(r.lines.slice(5, 11).map(l => l.flags), [3, 3, 3, 3, 3, 19])
  assert.equal(r.lines.find(l => l.tag === 'libc').flags, 1 + 16)
  assert.equal(r.lines.find(l => l.tag === 'Net').flags, 16)
  assert.equal(r.crashes, 2)
  assert.equal(r.end, r.lines.length)
  assert.equal(r.last, stamp(8))
})

test('any split of the stream yields the same entries', async t => {
  const transcript = Buffer.concat([
    long({time:1, tag:'A', text:'alpha\r\nbeta'}), long({time:2, tag:'B', text:''}),
    long({time:3, tag:'C', text:'x\n\ny'}), Buffer.from('--------- beginning of system\r\n'),
    long({time:4, tag:'D', text:'tail'})])
  const seen = []
  for (const size of [transcript.length, 1, 7, 64]) {
    const {s, feed} = await opened(t)
    for (let i = 0; i < transcript.length; i += size) {
      feed.write(transcript.subarray(i, i + size))
      if (size < transcript.length && i % (size * 16) === 0) await delay(1)
    }
    const r = await s.until(r => r.entries === 4)
    seen.push(r.lines.map(({row, ...rest}) => rest))
    s.child.stdin.end()
    await s.exited
  }
  assert.equal(seen[0].length, 7)
  assert.deepEqual(seen[0].map(l => l.text), ['alpha', 'beta', '', 'x', '', 'y', 'tail'])
  for (const other of seen.slice(1)) assert.deepEqual(other, seen[0])
})

test('threadtime lines and a pause inside a message are read without loss', async t => {
  const {s, feed} = await opened(t)
  feed.write('12-31 00:00:00.001  1234  5678 W Old Tag : threadtime message: with colons\n' +
    '2026-12-31 00:00:00.002  1234  5678 E Year    : with a year\n' +
    '        12.345   321   654 I Uptime  : counter clock\n' +
    'noise that is not a log line\n')
  let r = await s.until(r => r.entries === 3)
  assert.deepEqual(r.lines.map(l => [l.time, l.pid, l.tid, l.level, l.tag, l.text]), [
    [stamp(1), 1234, 5678, 'W', 'Old Tag', 'threadtime message: with colons'],
    [stamp(2), 1234, 5678, 'E', 'Year', 'with a year'],
    ['12.345', 321, 654, 'I', 'Uptime', 'counter clock']
  ])
  // The closing blank line arrives, the stream goes quiet, then the message goes on.
  feed.write('[ 12-31 00:00:00.010   77:   78 I/Slow     ]\nbefore the pause\n\n')
  r = await s.until(r => r.entries === 4)
  assert.equal(r.lines.at(-1).text, 'before the pause')
  await delay(120)
  feed.write('after the pause\n\n')
  r = await s.until(r => r.entries === 5)
  assert.deepEqual(r.lines.slice(-2).map(l => [l.tag, l.pid, l.text]), [['Slow', 77, 'before the pause'], ['Slow', 77, 'after the pause']])
})

test('bytes that are not text never break the stream or the reply', async t => {
  const {s, feed} = await opened(t)
  const raw = Buffer.from([0x61, 0x00, 0x62, 0x1b, 0x5b, 0x33, 0x31, 0x6d, 0xff, 0xfe, 0xc3, 0x28, 0xe2, 0x82, 0x7f, 0x09, 0x22, 0x5c])
  feed.write(Buffer.concat([
    long({time:1, tag:'Bin', text:raw}),
    long({time:2, tag:'Bidi', text:Buffer.from('safe \u202e evil \u2066 x \u0085 é 😀 \ud7ff')}),
    long({time:3, tag:'T\u00e4g\x01', text:Buffer.concat([Buffer.alloc(3000, 0x41), Buffer.from('\nshort')])}),
    long({time:4, tag:'Huge', text:Buffer.alloc(20000, 0x42)}),
    long({time:5, tag:'After', text:'still parsing'})]))
  let r = await s.until(r => r.entries === 5)
  assert.equal(r.lines[0].text, 'a\u2400b\u241b[31m\ufffd\ufffd\ufffd(\ufffd\ufffd\u2421\t"\\')
  assert.equal(r.lines[1].text, 'safe \ufffd evil \ufffd x \ufffd é 😀 \ud7ff')
  assert.equal(r.lines[2].tag, 'T\u00e4g\u2401')
  // A long line is shortened in the list and whole in the entry.
  assert.equal(r.lines[2].text.length, 2048)
  assert.equal(r.lines[2].flags & 8, 8)
  assert.equal(r.lines[3].text, 'short')
  const huge = r.lines.find(l => l.tag === 'Huge')
  assert.equal(huge.flags & 4, 4)
  assert.equal(r.lines.at(-1).text, 'still parsing')
  const whole = await s.send({op:'entry', row:r.lines[2].row})
  assert.equal(whole.text, 'A'.repeat(3000) + '\nshort')
  assert.deepEqual([whole.row, whole.lines, whole.level, whole.head[3]], [r.lines[2].row, 2, 'I', 'T\u00e4g\u2401'])
  assert.equal((await s.send({op:'entry', row:huge.row})).text.length, 8192)
  assert.match((await s.send({op:'entry', row:999})).error, /no longer stored/)
  // Filters see the raw bytes, including those after a NUL.
  await s.send({op:'filter', query:'message~:b.\\[31m'})
  r = await s.poll()
  assert.deepEqual(r.lines.map(l => l.tag), ['Bin'])
})

test('Android Studio filter syntax is evaluated in the worker', async t => {
  const {f, s, feed} = await opened(t)
  f.set('ps', 'USER PID PPID NAME\nu0_a1 10 1 com.example.orbit\nu0_a2 20 1 com.other.app:push\nroot 30 1 surfaceflinger\n')
  const entries = [
    {time:1, pid:10, level:'V', tag:'OrbitMain', text:'verbose start'},
    {time:2, pid:10, level:'D', tag:'OrbitNet', text:'GET /timer 200'},
    {time:3, pid:10, level:'W', tag:'OrbitNet', text:'slow response 1500ms'},
    {time:4, pid:20, level:'E', tag:'Push', text:'token refresh failed'},
    {time:5, pid:30, level:'I', tag:'SurfaceFlinger', text:'frame Timer drop'},
    {time:6, pid:10, level:'E', tag:'AndroidRuntime', text:'FATAL EXCEPTION: main\n\tat com.example.orbit.Main.run(Main.java:3)'},
    {time:7, pid:20, level:'I', tag:'two words', text:'a (b) c'},
    {time:600000, pid:30, level:'I', tag:'Later', text:'ten minutes on'}
  ]
  // The worker lists processes when the stream starts.
  await s.until(() => f.events().some(e => e.args[2] === 'shell'))
  await delay(150)
  feed.write(Buffer.concat(entries.map(long)))
  // Names arrive with the next process list, at most two seconds later.
  await s.until(r => r.entries === 8 && r.lines.every(l => l.line > 0 || l.process))
  async function tags(query) {
    const reply = await s.send({op:'filter', query})
    assert.equal(reply.error, undefined, query + ': ' + reply.error)
    return (await s.poll()).lines.filter(l => l.line === 0).map(l => l.tag)
  }
  const all = entries.map(e => e.tag)
  assert.deepEqual(await tags(''), all)
  assert.deepEqual(await tags('   '), all)
  assert.deepEqual(await tags('level:warn'), ['OrbitNet', 'Push', 'AndroidRuntime'])
  assert.deepEqual(await tags('level:E'), ['Push', 'AndroidRuntime'])
  assert.deepEqual(await tags('level:ASSERT'), [])
  assert.deepEqual(await tags('tag:orbitnet'), ['OrbitNet', 'OrbitNet'])
  assert.deepEqual(await tags('tag=:OrbitNet level:warn'), ['OrbitNet'])
  assert.deepEqual(await tags('tag=:orbitnet'), [])
  assert.deepEqual(await tags('tag:OrbitMain tag:Push'), ['OrbitMain', 'Push'])
  assert.deepEqual(await tags('tag:Orbit -tag:Net'), ['OrbitMain'])
  assert.deepEqual(await tags('-tag:Orbit -tag~:^(Push|Later)$ level:info'), ['SurfaceFlinger', 'AndroidRuntime', 'two words'])
  assert.deepEqual(await tags('tag~:^Orbit(Main|Net)$ level:debug'), ['OrbitNet', 'OrbitNet'])
  assert.deepEqual(await tags('message~:\\d{4}ms'), ['OrbitNet'])
  assert.deepEqual(await tags('message~:"^GET /\\w+ \\d+$"'), ['OrbitNet'])
  assert.deepEqual(await tags('-message~:e'), ['two words'])
  assert.deepEqual(await tags('message:"token refresh"'), ['Push'])
  assert.deepEqual(await tags("tag:'two words'"), ['two words'])
  assert.deepEqual(await tags('tag:two\\ words'), ['two words'])
  assert.deepEqual(await tags('message:(b)'), ['two words'])
  // Plain text is searched in the message, the tag and the process name.
  assert.deepEqual(await tags('timer'), ['OrbitNet', 'SurfaceFlinger'])
  assert.deepEqual(await tags('timer frame'), ['SurfaceFlinger'])
  assert.deepEqual(await tags('surfaceflinger'), ['SurfaceFlinger', 'Later'])
  assert.deepEqual(await tags('line:push'), ['Push', 'two words'])
  assert.deepEqual(await tags('package:com.example.orbit'), ['OrbitMain', 'OrbitNet', 'OrbitNet', 'AndroidRuntime'])
  assert.deepEqual(await tags('package=:com.other.app'), ['Push', 'two words'])
  assert.deepEqual(await tags('process:app:push'), ['Push', 'two words'])
  assert.deepEqual(await tags('package:orbit package:other level:error'), ['Push', 'AndroidRuntime'])
  assert.deepEqual(await tags('-package:com.example.orbit level:error'), ['Push'])
  assert.deepEqual(await tags('is:crash'), ['AndroidRuntime'])
  assert.deepEqual(await tags('is:stacktrace'), ['AndroidRuntime'])
  assert.deepEqual(await tags('-is:crash level:error'), ['Push'])
  assert.deepEqual(await tags('tag:Push | tag:Later'), ['Push', 'Later'])
  assert.deepEqual(await tags('(tag:Push | is:crash) & level:error'), ['Push', 'AndroidRuntime'])
  assert.deepEqual(await tags('(tag:Orbit (level:warn | message:GET)) | (tag:Later)'), ['OrbitNet', 'OrbitNet', 'Later'])
  assert.deepEqual(await tags('level:info tag:Later|tag:Push'), [])
  // Ages are measured from the newest entry of the device, not the host clock.
  assert.deepEqual(await tags('age:5m'), ['Later'])
  assert.deepEqual(await tags('age:1h level:error'), ['Push', 'AndroidRuntime'])
  assert.deepEqual(await tags('-age:5m level:error'), ['Push', 'AndroidRuntime'])

  // A broken query reports where, and the filter in use stays.
  assert.deepEqual(await tags('tag:Push'), ['Push'])
  const before = await s.poll()
  for (const [query, pattern, at] of [
    ['tag:a (level:warn', /parenthesis/, 6], ['tag:a )', /parenthesis/, 6], ['tag~:[a-', /regular expression/, 0],
    ['level:loud', /Unknown level/, 0], ['x is:nothing', /is:crash/, 2], ['age:soon', /age/, 0],
    ['message:"open', /quote/, 8], ['()', /term/, 1], ['tag:a | ', /term/, 8],
    ['tag~:a '.repeat(9), /too long/, 56], ['((((((((((x))))))))))', /too long/, 8]
  ]) {
    const reply = await s.send({op:'filter', query})
    assert.match(reply.error, pattern, query)
    assert.equal(reply.at, at, query)
  }
  assert.match((await s.send({op:'filter', query:'x'.repeat(1001)})).error, /too long/)
  const after = await s.poll()
  assert.deepEqual([after.e, after.hits, after.lines.map(l => l.tag)], [before.e, 1, ['Push']])
  // Each new filter restarts the rows at zero under a new epoch.
  assert.equal((await s.send({op:'filter', query:'level:verbose'})).e, before.e + 1)
})

test('package:mine follows the app through restarts by tracking its PIDs', async t => {
  const f = fixture(t)
  fs.mkdirSync(path.join(f.project, 'app/src/main'), {recursive:true})
  fs.writeFileSync(path.join(f.project, 'app/build.gradle'), "android {\n  namespace 'com.wrong.ns'\n  defaultConfig { applicationId \"com.example.orbit\" }\n}\n")
  f.set('ps', '  PID NAME\n    1 init\n  500 com.example.orbit\n  600 com.android.systemui\n')
  const s = f.start()
  const reply = await s.send({op:'open', query:'package:mine'})
  assert.equal(reply.mine, 'com.example.orbit')
  const feed = await f.feed()
  await s.until(() => f.events().some(e => e.args[2] === 'shell'))
  await delay(150)
  const mine = async count => (await s.until(r => r.hits === count)).lines.map(l => l.text)
  feed.write(Buffer.concat([
    long({time:1, pid:500, tag:'Orbit', text:'first run'}),
    long({time:2, pid:600, tag:'SysUI', text:'not mine'})]))
  assert.deepEqual(await mine(1), ['first run'])
  // The app is killed and started again under a new PID.
  feed.write(Buffer.concat([
    long({time:3, pid:400, tag:'ActivityManager', text:'Process com.example.orbit (pid 500) has died: fg TOP'}),
    long({time:4, pid:400, tag:'ActivityManager', text:'Start proc 777:com.example.orbit/u0a123 for top-activity {com.example.orbit/.MainActivity}'}),
    long({time:5, pid:777, tag:'Orbit', text:'second run'}),
    long({time:6, pid:400, tag:'ActivityManager', text:'Start proc com.example.orbit:sync for service com.example.orbit/.Sync: pid=778 uid=10123 gids={1}'}),
    long({time:7, pid:778, tag:'Sync', text:'old style start line'}),
    long({time:8, pid:401, tag:'ActivityManager', text:'Start proc 779:com.example.orbital/u0a9 for service'}),
    long({time:9, pid:779, tag:'Other', text:'similar name is not mine'})]))
  assert.deepEqual(await mine(3), ['first run', 'second run', 'old style start line'])
  // A process nobody announced is looked up once, then its rows appear.
  f.set('ps', '  PID NAME\n  777 com.example.orbit\n  901 com.example.orbit:remote\n  902 logd\n')
  const lists = f.events().filter(e => e.args[2] === 'shell').length
  feed.write(Buffer.concat([
    long({time:10, pid:901, tag:'Remote', text:'unannounced process'}),
    long({time:11, pid:902, tag:'logd', text:'someone else'}),
    long({time:12, pid:903, tag:'Ghost', text:'exited before the lookup'})]))
  const r = await s.until(r => r.hits === 4)
  assert.deepEqual(r.lines.map(l => [l.process, l.text]), [
    ['com.example.orbit', 'first run'], ['com.example.orbit', 'second run'],
    ['com.example.orbit:sync', 'old style start line'], ['com.example.orbit:remote', 'unannounced process']])
  assert.equal(f.events().filter(e => e.args[2] === 'shell').length, lists + 1)
  // More logs from the same unknown process never ask again.
  feed.write(Buffer.concat([long({time:13, pid:903, tag:'Ghost', text:'again'}), long({time:14, pid:903, tag:'Ghost', text:'and again'})]))
  await s.until(r => r.entries === 14)
  await delay(2300)
  assert.equal(f.events().filter(e => e.args[2] === 'shell').length, lists + 1)
  assert.deepEqual((await s.send({op:'filter', query:'process:remote | process:logd'})).hits, 2)

  // The last build names the package before the project files do.
  fs.writeFileSync(path.join(f.session, 'artifact.json'), JSON.stringify({ok:true, log:'"package":"com.fake.one"', package:'com.built.app', activity:'.Main'}))
  assert.equal((await s.send({op:'filter', query:'package:mine'})).mine, 'com.built.app')
  fs.rmSync(path.join(f.session, 'artifact.json'))
  fs.rmSync(path.join(f.project, 'app/build.gradle'))
  fs.writeFileSync(path.join(f.project, 'app/build.gradle.kts'), 'android { namespace = "com.kts.app" }')
  assert.equal((await s.send({op:'filter', query:'package:mine'})).mine, 'com.kts.app')
  fs.rmSync(path.join(f.project, 'app/build.gradle.kts'))
  fs.writeFileSync(path.join(f.project, 'app/src/main/AndroidManifest.xml'), '<manifest package="com.manifest.app">')
  assert.equal((await s.send({op:'filter', query:'package:mine'})).mine, 'com.manifest.app')
  fs.rmSync(path.join(f.project, 'app/src/main/AndroidManifest.xml'))
  const none = await s.send({op:'filter', query:'package:mine'})
  assert.deepEqual([none.mine, none.hits], ['', 0])
})

test('the ring keeps the newest entries within fixed bounds', async t => {
  const {s, feed} = await opened(t, {}, 'phone', {BS_LOGCAT_ENTRIES:'1000', BS_LOGCAT_BYTES:'65536'})
  const batch = (from, to, text) => Buffer.concat(Array.from({length:to - from}, (_, i) =>
    long({time:from + i, tag:'N', level:(from + i) % 2 ? 'I' : 'W', text:text(from + i)})))
  feed.write(batch(0, 5000, i => 'line ' + i))
  let r = await s.until(r => r.entries + r.dropped === 5000, {tail:true, count:3})
  assert.deepEqual([r.entries, r.dropped, r.base, r.end], [1000, 4000, 4000, 5000])
  assert.deepEqual(texts(r), ['line 4997', 'line 4998', 'line 4999'])
  assert.deepEqual([r.from, r.lines[0].row], [4997, 4997])
  // Rows keep their numbers while older ones fall out, and requests are clamped.
  assert.deepEqual(texts(await s.poll({from:4100, count:2})), ['line 4100', 'line 4101'])
  assert.deepEqual((await s.poll({from:0, count:1})).lines.map(l => [l.row, l.text]), [[4000, 'line 4000']])
  assert.deepEqual((await s.poll({from:999999, count:5})).lines, [])
  assert.equal((await s.poll({from:4000, count:100000})).lines.length, 128)
  assert.equal((await s.poll({from:4000, count:-5})).lines.length, 0)
  // A filtered view counts only its own rows.
  await s.send({op:'filter', query:'level:warn'})
  r = await s.poll({tail:true, count:2})
  assert.deepEqual([r.hits, r.base, r.end, texts(r)], [500, 0, 500, ['line 4996', 'line 4998']])
  feed.write(batch(5000, 5010, i => 'line ' + i))
  r = await s.until(r => r.entries + r.dropped === 5010, {tail:true, count:1})
  assert.deepEqual([r.hits, r.base, r.end, texts(r)], [500, 5, 505, ['line 5008']])
  // Text is bounded too: large messages push out more than one entry each.
  await s.send({op:'filter', query:''})
  feed.write(batch(6000, 6040, i => String(i).padEnd(4000, '.')))
  r = await s.until(r => r.lines.at(-1)?.text.startsWith('6039'), {tail:true, count:128})
  assert.ok(r.entries >= 14 && r.entries <= 16, String(r.entries))
  assert.equal(r.lines.length, r.entries)
  for (const [i, line] of r.lines.entries()) assert.equal(line.text, String(6040 - r.entries + i).padEnd(2048, '.'))
})

test('200,000 entries stay within the memory budget and an idle stream uses no CPU', async t => {
  const {s, feed} = await opened(t)
  const chunk = from => Buffer.concat(Array.from({length:10000}, (_, i) => long({
    time:from + i, pid:1000 + i % 7, tag:'Flood' + i % 13,
    text:'request ' + (from + i) + ' finished in 12 ms with a moderately long description of what happened'})))
  async function pour(from, to) {
    for (let i = from; i < to; i += 10000) {
      if (!feed.write(chunk(i))) await new Promise(done => feed.once('drain', done))
    }
    return s.until(r => r.entries + r.dropped === to, {tail:true, count:60})
  }
  let r = await pour(0, 100000)
  assert.deepEqual([r.entries, r.dropped, r.hits], [50000, 50000, 50000])
  const half = usage(s.child.pid)
  r = await pour(100000, 200000)
  assert.deepEqual([r.entries, r.dropped, r.end - r.base], [50000, 150000, 50000])
  assert.equal(r.lines.at(-1).text.startsWith('request 199999 '), true)
  const full = usage(s.child.pid)
  // 50,000 entries of this size fill 8 MiB of text. Nothing grows after that.
  assert.ok(full.peakKiB < 16 * 1024, 'peak ' + full.peakKiB + ' KiB')
  assert.ok(full.rssKiB - half.rssKiB < 1024, 'grew ' + (full.rssKiB - half.rssKiB) + ' KiB')
  // Refiltering all of it is quick enough to do on every keystroke.
  const start = performance.now()
  assert.equal((await s.send({op:'filter', query:'tag:Flood1 message~:9\\d{2} finished -message:zzz'})).error, undefined)
  const took = performance.now() - start
  assert.ok(took < 1500, 'refilter took ' + took + ' ms')
  // Many requests later the worker is no larger.
  for (let i = 0; i < 3000; i++) await s.poll({from:r.base + i * 13, count:60})
  for (let i = 0; i < 300; i++) await s.send({op:'filter', query:i % 2 ? 'tag:Flood' + i % 13 : 'package:mine level:info'})
  const later = usage(s.child.pid)
  assert.ok(later.rssKiB - full.rssKiB < 1024, 'requests grew ' + (later.rssKiB - full.rssKiB) + ' KiB')
  // A held poll costs nothing until the device logs again. The one process
  // list that the unknown PIDs asked for has come and gone by then.
  await delay(2300)
  const seen = (await s.poll()).v
  let answered = false
  const held = s.poll({seen, wait:true, tail:true, count:2}).then(reply => { answered = true; return reply })
  await delay(300)
  const before = usage(s.child.pid).ticks
  await delay(1200)
  assert.equal(usage(s.child.pid).ticks, before)
  assert.equal(answered, false)
  feed.write(long({time:300000, pid:1000, tag:'Flood1', text:'request 900 finished'}))
  const woken = await held
  assert.ok(woken.v > seen)
})

test('a held poll answers on new rows, and replies keep the order of commands', async t => {
  const {s, feed} = await opened(t, {query:'tag:Wanted'})
  const seen = (await s.poll()).v
  const order = []
  const held = s.poll({seen, wait:true}).then(r => { order.push('held'); return r })
  // Entries the filter rejects do not wake the panel.
  feed.write(long({time:1, tag:'Other', text:'ignored'}))
  await delay(150)
  assert.deepEqual(order, [])
  feed.write(long({time:2, tag:'Wanted', text:'shown'}))
  assert.deepEqual(texts(await held), ['shown'])
  // A second command releases a held poll first.
  const again = s.send({op:'poll', seen:(await s.poll()).v, wait:true}).then(r => { order.push('again'); return r })
  await delay(50)
  const wake = s.send({op:'wake'}).then(r => { order.push('wake'); return r })
  await Promise.all([again, wake])
  assert.deepEqual(order, ['held', 'again', 'wake'])
  // A poll that has not seen the current version is answered at once.
  assert.equal((await s.poll({seen:0, wait:true})).hits, 1)
})

test('pause stops adb, resume asks only for what is new and drops repeats', async t => {
  const {f, s, feed} = await opened(t)
  feed.write(Buffer.concat([
    long({time:1000, tag:'A', text:'one'}), long({time:2000, tag:'A', text:'two'}),
    long({time:2000, tag:'A', text:'two again, same millisecond'})]))
  await s.until(r => r.entries === 3)
  const adb = f.events().find(e => e.args[2] === 'logcat').pid
  const closed = new Promise(done => feed.once('close', done))
  assert.equal((await s.send({op:'pause', on:true})).state, 'paused')
  await closed
  await delay(100)
  assert.equal(alive(adb), false)
  // Nothing runs while paused, and the rows stay readable.
  const ticks = usage(s.child.pid).ticks
  await delay(600)
  assert.equal(usage(s.child.pid).ticks, ticks)
  assert.deepEqual(texts(await s.poll()), ['one', 'two', 'two again, same millisecond'])
  assert.equal((await s.send({op:'pause', on:true})).state, 'paused')

  assert.equal((await s.send({op:'pause', on:false})).state, 'live')
  const second = await f.feed(1)
  assert.deepEqual(second.info.args, ['logcat', '-v', 'long', '-T', stamp(2000)])
  // The device repeats the last moment it was asked about.
  second.write(Buffer.concat([
    long({time:1000, tag:'A', text:'one'}), long({time:2000, tag:'A', text:'two'}),
    long({time:2000, tag:'A', text:'two again, same millisecond'}),
    long({time:2000, tag:'A', text:'a third at that millisecond'}), long({time:2500, tag:'A', text:'three'})]))
  const r = await s.until(r => r.entries === 5)
  assert.deepEqual(texts(r), ['one', 'two', 'two again, same millisecond', 'a third at that millisecond', 'three'])
})

test('a device without -T is read from the start and still shows nothing twice', async t => {
  const {f, s, feed} = await opened(t)
  feed.write(Buffer.concat([long({time:1, tag:'A', text:'one'}), long({time:2, tag:'A', text:'two'})]))
  await s.until(r => r.entries === 2)
  await s.send({op:'pause', on:true})
  f.set('refuse', '-T')
  f.set('message', 'Invalid parameter "-T"')
  assert.equal((await s.send({op:'pause', on:false})).state, 'live')
  const plain = await f.feed(1)
  assert.deepEqual(plain.info.args, ['logcat', '-v', 'long'])
  plain.write(Buffer.concat([long({time:1, tag:'A', text:'one'}), long({time:2, tag:'A', text:'two'}), long({time:3, tag:'A', text:'three'})]))
  assert.deepEqual(texts(await s.until(r => r.entries === 3)), ['one', 'two', 'three'])
})

test('a phone on the network starts with its newest entries, then resumes like any other', async t => {
  const tail = ['logcat', '-v', 'long', '-T', '3000']
  for (const serial of ['192.168.1.20:5555', 'adb-R5CT1-aBcD._adb-tls-connect._tcp']) {
    const f = fixture(t)
    f.set('devices', serial + ' device')
    const s = f.start(serial)
    assert.equal((await s.send({op:'open', query:''})).state, 'live')
    const feed = await f.feed()
    assert.deepEqual(feed.info.args, tail)
    feed.write(long({time:1, tag:'A', text:'one'}))
    await s.until(r => r.entries === 1)
    await s.send({op:'pause', on:true})
    await s.send({op:'pause', on:false})
    assert.deepEqual((await f.feed(1)).info.args, ['logcat', '-v', 'long', '-T', stamp(1)])
  }
  // USB phones and emulators keep their whole history.
  for (const serial of ['phone', 'emulator-5554']) {
    const f = fixture(t)
    f.set('devices', serial + ' device')
    const s = f.start(serial)
    await s.send({op:'open', query:''})
    assert.deepEqual((await f.feed()).info.args, ['logcat', '-v', 'long'])
  }
  // A phone that does not know the option is read from the start.
  const f = fixture(t)
  f.set('devices', '10.0.0.2:5555 device')
  f.set('refuse', '-T')
  const s = f.start('10.0.0.2:5555')
  await s.send({op:'open', query:''})
  assert.deepEqual((await f.feed()).info.args, ['logcat', '-v', 'long'])
})

test('clear empties the view, and a reopened panel does not bring cleared rows back', async t => {
  const {s, feed} = await opened(t)
  feed.write(Buffer.concat([long({time:1, tag:'A', text:'old'}), long({time:2, level:'E', tag:'AndroidRuntime', text:'FATAL EXCEPTION: main'})]))
  const before = await s.until(r => r.entries === 2)
  const cleared = await s.send({op:'clear'})
  assert.deepEqual([cleared.entries, cleared.hits, cleared.end, cleared.crashes, cleared.dropped, cleared.e], [0, 0, 0, 0, 0, before.e + 1])
  assert.equal(cleared.last, stamp(2))
  feed.write(long({time:3, tag:'A', text:'new'}))
  assert.deepEqual(texts(await s.until(r => r.entries === 1)), ['new'])
  // The panel was hidden and shown again: the device replays its whole buffer.
  const again = await opened(t, {since:cleared.last})
  assert.deepEqual(again.feed.info.args, ['logcat', '-v', 'long', '-T', stamp(2)])
  again.feed.write(Buffer.concat([
    long({time:1, tag:'A', text:'old'}), long({time:2, level:'E', tag:'AndroidRuntime', text:'FATAL EXCEPTION: main'}),
    long({time:2, tag:'A', text:'same moment'}), long({time:3, tag:'A', text:'new'})]))
  assert.deepEqual(texts(await again.s.until(r => r.entries === 1)), ['new'])
})

test('a lost device is waited for without polling, then the stream resumes', async t => {
  const {f, s, feed} = await opened(t)
  feed.write(long({time:1, tag:'A', text:'before'}))
  await s.until(r => r.entries === 1)
  f.set('offline', '')
  f.set('message', "adb: device 'phone' not found")
  const seen = (await s.poll()).v
  const held = s.poll({seen, wait:true})
  feed.destroy()
  const lost = await held
  assert.deepEqual([lost.state, lost.note, texts(lost)], ['waiting', "adb: device 'phone' not found", ['before']])
  await s.until(() => f.events().some(e => e.args[2] === 'wait-for-device'))
  const ticks = usage(s.child.pid).ticks
  await delay(700)
  assert.equal(usage(s.child.pid).ticks, ticks)
  assert.equal(f.events().filter(e => e.args[2] === 'logcat').length, 1)
  // The phone is plugged back in.
  f.set('message', null)
  f.set('offline', null)
  const back = await f.feed(1)
  assert.deepEqual(back.info.args, ['logcat', '-v', 'long', '-T', stamp(1)])
  back.write(Buffer.concat([long({time:1, tag:'A', text:'before'}), long({time:9, tag:'A', text:'after'})]))
  const r = await s.until(r => r.entries === 2)
  assert.deepEqual([r.state, r.note, texts(r)], ['live', undefined, ['before', 'after']])
  // Pausing while waiting ends the wait too.
  f.set('offline', '')
  back.destroy()
  await s.until(r => r.state === 'waiting')
  await s.until(() => f.events().filter(e => e.args[2] === 'wait-for-device').length === 2)
  const waiter = f.events().filter(e => e.args[2] === 'wait-for-device').at(-1).pid
  assert.equal((await s.send({op:'pause', on:true})).state, 'paused')
  await delay(100)
  assert.equal(alive(waiter), false)
})

test('a device that keeps refusing ends the stream with what adb said', async t => {
  const f = fixture(t)
  f.set('refuse', '')
  f.set('message', 'error: device unauthorized.\nThis adb server\'s $ADB_VENDOR_KEYS is not set')
  const s = f.start()
  assert.equal((await s.send({op:'open', query:''})).state, 'live')
  const r = await s.until(r => r.state === 'ended')
  assert.match(r.note, /^error: device unauthorized\.\nThis adb server/)
  assert.equal(f.events().filter(e => e.args[2] === 'logcat').length, 3)
  assert.equal(f.events().filter(e => e.args[2] === 'wait-for-device').length, 2)
  // It stays ended and idle until asked to try again.
  const ticks = usage(s.child.pid).ticks
  await delay(500)
  assert.equal(usage(s.child.pid).ticks, ticks)
  f.set('refuse', null)
  f.set('message', null)
  assert.equal((await s.send({op:'pause', on:false})).state, 'live')
  const feed = await f.feed()
  feed.write(long({time:1, tag:'A', text:'authorized'}))
  assert.deepEqual(texts(await s.until(r => r.entries === 1)), ['authorized'])
})

test('closing the pipe ends the worker and every adb process it started', async t => {
  for (const how of ['end', 'kill']) {
    const {f, s, feed} = await opened(t)
    feed.write(long({time:1, pid:4242, tag:'A', text:'x'}))
    await s.until(r => r.entries === 1)
    const pids = f.events().filter(e => e.args[0] === '-s').map(e => e.pid)
    assert.ok(alive(f.events().find(e => e.args[2] === 'logcat').pid))
    if (how === 'end') s.child.stdin.end()
    else s.child.kill('SIGKILL')
    const [code, signal] = await s.exited
    assert.deepEqual([code, signal], how === 'end' ? [0, null] : [null, 'SIGKILL'])
    for (let i = 0; i < 100 && pids.some(alive); i++) await delay(10)
    assert.deepEqual(pids.filter(alive), [])
  }
})

test('each stream reads only the device it was started for', async t => {
  const f = fixture(t)
  const phone = f.start('phone'), other = f.start('other')
  assert.equal((await phone.send({op:'open', query:''})).state, 'live')
  const first = await f.feed(0)
  assert.equal((await other.send({op:'open', query:''})).state, 'live')
  const second = await f.feed(1)
  assert.deepEqual([first.info.serial, second.info.serial], ['phone', 'other'])
  first.write(long({time:1, tag:'P', text:'from the phone'}))
  second.write(long({time:1, tag:'O', text:'from the other'}))
  assert.deepEqual(texts(await phone.until(r => r.entries === 1)), ['from the phone'])
  assert.deepEqual(texts(await other.until(r => r.entries === 1)), ['from the other'])
  for (const e of f.events().filter(e => e.args[0] === '-s')) assert.ok(['phone', 'other'].includes(e.args[1]))

  // A device that is absent, not ready or not unique never starts a stream.
  f.set('devices', 'phone unauthorized\ntwin device\ntwin device')
  for (const [serial, pattern] of [['missing', /missing or ambiguous/], ['phone', /is unauthorized/], ['twin', /missing or ambiguous/]]) {
    const s = f.start(serial)
    const reply = await s.send({op:'open', query:''})
    assert.match(reply.error, pattern)
    assert.equal(reply.fatal, true)
    assert.deepEqual(await s.exited, [0, null])
  }
  for (const serial of ['-s', 'a b', '']) {
    const s = f.start(serial)
    assert.deepEqual(await s.exited, [1, null])
    assert.match(s.stderr(), /serial/)
  }
  const count = f.events().filter(e => e.args[2] === 'logcat').length
  assert.equal(count, 2)
})

test('the Studio guest is read through its private ADB server only', async t => {
  const f = fixture(t)
  const guest = path.join(f.data, 'guest')
  fs.mkdirSync(guest)
  const server = require('node:net').createServer().listen(path.join(guest, 'guest-adb.sock'))
  t.after(() => server.close())
  f.set('devices', '127.0.0.1:15555 device')
  const s = f.start('@studio')
  assert.equal((await s.send({op:'open', query:''})).state, 'live')
  const feed = await f.feed()
  assert.equal(feed.info.serial, '127.0.0.1:15555')
  // Its address is local, so the whole history is quick to read.
  assert.deepEqual(feed.info.args, ['logcat', '-v', 'long'])
  for (const e of f.events()) {
    assert.equal(e.socket, 'localfilesystem:./guest-adb.sock')
    assert.equal(e.cwd, guest)
  }
  // A stopped guest is never waited for: that could start an ADB server.
  feed.destroy()
  assert.equal((await s.until(r => r.state !== 'live')).state, 'ended')
  assert.equal(f.events().some(e => e.args[2] === 'wait-for-device'), false)
})

test('crash navigation and commands outside the protocol', async t => {
  const f = fixture(t)
  const s = f.start()
  assert.match((await s.send({op:'poll'})).error, /Open Logcat first/)
  await s.send({op:'open', query:'', paused:true})
  assert.match((await s.send({op:'open', query:''})).error, /already open/)
  assert.equal((await s.poll()).state, 'paused')
  assert.equal(f.events().some(e => e.args[2] === 'logcat'), false)
  await s.send({op:'pause', on:false})
  const feed = await f.feed()
  const crash = n => long({time:n, level:'E', tag:'AndroidRuntime', text:'FATAL EXCEPTION: main\nline ' + n})
  feed.write(Buffer.concat([
    long({time:1, tag:'A', text:'a'}), crash(2), long({time:3, tag:'A', text:'b\nc'}), crash(4),
    long({time:5, level:'E', tag:'ActivityManager', text:'ANR in com.example.orbit'}), long({time:6, tag:'A', text:'d'})]))
  await s.until(r => r.entries === 6)
  const jump = async (row, back) => (await s.send({op:'crash', row, back})).row
  assert.equal(await jump(0, false), 1)
  assert.equal(await jump(1, false), 5)
  assert.equal(await jump(2, false), 5)
  assert.equal(await jump(5, false), 7)
  assert.equal(await jump(7, false), -1)
  assert.equal(await jump(8, true), 7)
  assert.equal(await jump(6, true), 1)
  assert.equal(await jump(1, true), -1)
  assert.match((await s.send({op:'reboot'})).error, /Unknown Logcat command/)
  assert.match((await s.send({})).error, /Unknown Logcat command/)
  // A line that is not a command object ends the stream.
  s.child.stdin.write('x'.repeat(9000) + '\n')
  assert.deepEqual(await s.exited, [0, null])
})

test('saved filters are validated and kept across sessions', t => {
  const f = fixture(t)
  const call = (request, env = f.env) => {
    const r = spawnSync(path.join(bin, 'logcat'), ['filters'], {env, input:JSON.stringify(request), encoding:'utf8', timeout:5000})
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  assert.deepEqual(call({action:'list'}), {filters:[]})
  const filters = [{name:'Mine · warnings', query:'package:mine level:warn'}, {name:'"Quoted" \\ ü', query:'tag~:^(A|B)$ -message:"x y"'}]
  assert.deepEqual(call({action:'save', filters:[{name:'  Mine · warnings ', query:' package:mine level:warn '}, filters[1]]}), {filters})
  assert.deepEqual(call({action:'list'}), {filters})
  assert.equal(fs.statSync(path.join(f.data, 'logcat-filters.json')).mode & 0o777, 0o600)
  for (const bad of [
    [{name:'', query:'x'}], [{name:'x', query:''}], [{name:'x'.repeat(65), query:'x'}], [{name:'x', query:'y'.repeat(513)}],
    [{name:'x', query:'y', extra:1}], [{name:1, query:'y'}], ['x'], {name:'x', query:'y'},
    Array.from({length:33}, (_, i) => ({name:'n' + i, query:'q'}))
  ]) assert.match(call({action:'save', filters:bad}).error, /up to 32 filters/)
  assert.match(call({action:'drop'}).error, /Unknown filter action/)
  assert.deepEqual(call({action:'list'}), {filters})
  assert.equal(call({action:'save', filters:Array.from({length:32}, (_, i) => ({name:'n' + i, query:'q'}))}).filters.length, 32)
  assert.deepEqual(call({action:'save', filters:[]}), {filters:[]})
  // A damaged file reads as no filters and can be replaced.
  fs.writeFileSync(path.join(f.data, 'logcat-filters.json'), '{"filters":[{"name":"a"}]}')
  assert.deepEqual(call({action:'list'}), {filters:[]})
  assert.match(call({action:'list'}, {...f.env, BS_DATA:''}).error, /not configured/)
})
