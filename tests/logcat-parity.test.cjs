// The ported Logcat worker must answer byte for byte like the one it replaces.
// BS_LEGACY=<legacy logcat> BS_PORT=<ported logcat> node --test tests/logcat-parity.test.cjs
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {spawn, spawnSync} = require('node:child_process')
const {once} = require('node:events')
const {setTimeout: delay} = require('node:timers/promises')
const {long} = require('./logcat-fixture.cjs')

const workers = [process.env.BS_LEGACY, process.env.BS_PORT]
const skip = workers.every(Boolean) ? false : 'Set BS_LEGACY and BS_PORT'

// The feed is a file, so both workers read the same bytes and then wait.
const adb = `#!/bin/sh
case "$*" in
  'devices -l') printf 'List of devices attached\\nphone device model:Pixel_6\\n' ;;
  *shell*) cat "$STATE/ps" ;;
  *logcat*) cat "$STATE/feed"; exec sleep 100 ;;
esac
`
const ps = 'USER PID PPID NAME\nu0_a1 100 1 com.example.app\nu0_a1 101 1 com.example.app:remote\n' +
  'system 200 1 system_server\nroot 1 0 init\nu0_a2 300 1 ' + 'very.long.'.repeat(14) + 'name\n'
const pids = [100, 101, 200, 1, 300]

// A fixed seed keeps failures repeatable.
function random(seed) {
  return n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n) }
}

function setup(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'parity-')))
  t.after(() => fs.rmSync(root, {recursive:true, force:true}))
  const at = name => path.join(root, name)
  for (const dir of ['session', 'data', 'project/app']) fs.mkdirSync(at(dir), {recursive:true})
  fs.writeFileSync(at('adb'), adb, {mode:0o700})
  fs.writeFileSync(at('ps'), ps)
  fs.writeFileSync(at('project/app/build.gradle'), "android { namespace 'com.example.wrong'\n applicationId = \"com.example.app\" }")
  const env = {HOME:root, PATH:'/usr/bin:/bin', BS_SESSION:at('session'), BS_DATA:at('data'), BS_PROJECT:at('project'),
    BS_ADB:at('adb'), BS_ARCH:process.arch, BS_OS:'linux', STATE:root}
  const children = []
  t.after(() => { for (const child of children) child.kill('SIGKILL') })

  // Sends raw lines and returns raw replies. The version counts changes as
  // they arrive, which depends on timing, so it is left out.
  function start(worker, extra) {
    const child = spawn(worker, ['stream', 'phone'], {env:{...env, ...extra}, stdio:['pipe', 'pipe', 'inherit']})
    children.push(child)
    const waiting = []
    let buffered = Buffer.alloc(0)
    child.stdout.on('data', chunk => {
      buffered = Buffer.concat([buffered, chunk])
      while (buffered.length >= 4 && buffered.length >= 4 + buffered.readUInt32BE()) {
        const size = buffered.readUInt32BE()
        waiting.shift()(buffered.subarray(4, 4 + size).toString('latin1').replace(/^\{"v":\d+/, '{"v":0'))
        buffered = buffered.subarray(4 + size)
      }
    })
    child.stdin.on('error', () => {})
    const exit = once(child, 'close').then(() => { for (const done of waiting.splice(0)) done('exited'); return child.exitCode })
    const send = line => new Promise(done => {
      if (child.exitCode !== null) return done('exited')
      waiting.push(done)
      child.stdin.write(Buffer.concat([Buffer.isBuffer(line) ? line : Buffer.from(JSON.stringify(line)), Buffer.from('\n')]))
    })
    return {child, send, exit}
  }

  // Both workers with the same feed, once they have read all of it.
  async function pair(feed, extra = {}) {
    const end = long({time:80000000, pid:1, tag:'End', text:'end'})
    fs.writeFileSync(at('feed'), Buffer.concat([feed, Buffer.from('\n\n'), end]))
    const both = workers.map(worker => start(worker, extra))
    async function same(line) {
      const [a, b] = await Promise.all(both.map(s => s.send(line)))
      assert.equal(b, a, line.toString('latin1').slice(0, 300) || JSON.stringify(line))
      return a
    }
    const opened = await same({op:'open', query:''})
    assert.match(opened, /"state":"live"/)
    for (const s of both) {
      for (let i = 0; ; i++) {
        const reply = JSON.parse(await s.send({op:'poll', tail:true, count:1}))
        if (reply.rows[0]?.[6] === 'End' && reply.rows[0][7] === 'init') break
        assert.ok(i < 500, 'The stream did not end: ' + JSON.stringify(reply))
        await delay(10)
      }
    }
    async function rows() {
      const {base, end} = JSON.parse(await same({op:'wake'}))
      for (let from = base; from < end; from += 128) await same({op:'poll', from, count:128})
      return end - base
    }
    const close = () => { for (const s of both) s.child.stdin.end(); return Promise.all(both.map(s => s.exit)) }
    return {both, same, rows, close}
  }
  return {root, at, env, pair}
}

const pieces = ['at com.example.Main.run(Main.java:12)', '\tat a.b.C.d(E.java:1)', 'Caused by: java.lang.Error: x', 'timeout', 'Timeout 42 ms',
  '\0', '\x1b[31m', '\x7f', '"quoted"', '\\', '\t', '\r', '\r\n', '\n', '\n\n', '\n\n\n', 'é😀', '\xe2\x80\xae', '--------- beginning of crash\n',
  '--------- switch to main\n', '12-31 21:59:01.123  100  101 E Inline: one line\n', '12-31 21:59:01.123  100  101 E Inline:\n', '[ not a header ]\n',
  '2026-12-31 01:02:03.456789  100  101 W Year: dated: twice\n', '   1234.567  100  101 D Counter: since boot\n', 'FATAL EXCEPTION: main', 'Fatal signal 11', 'ANR in com.example.app',
  ...[[0xff], [0xc3], [0xc3, 0xa9], [0xc2, 0x85], [0xe2, 0x80, 0xae], [0xe2, 0x81, 0xa6], [0xed, 0xa0, 0x80], [0xf0, 0x9f, 0x98, 0x80], [0xf0, 0x9f], [0xf4, 0x90, 0x80, 0x80]].map(b => Buffer.from(b))]
const tags = ['Main', 'main', 'AndroidRuntime', 'libc', 'ActivityManager', 'Net.Http', '', 'With space', 'a:b', 'T'.repeat(300), 'é']

function feed(pick, count) {
  const out = []
  for (let i = 0; i < count; i++) {
    const text = []
    for (let n = pick(6); n > 0; n--) text.push(Buffer.from(pieces[pick(pieces.length)]))
    if (pick(60) === 0) text.push(Buffer.alloc(pick(20000), 'long '))
    const pid = pids[pick(pids.length)]
    let entry = long({time:pick(8) ? i * 37 : '1' + pick(3) + '-' + pick(4) + pick(10) + ' 2' + pick(6) + ':59:0' + pick(10) + '.123',
      pid, tid:pid + pick(3), level:'VDIWEFAX'[pick(8)], tag:tags[pick(tags.length)], text:Buffer.concat(text)})
    if (pick(5) === 0) {
      // Damage the header or the blank line after the message.
      const at = pick(4) ? pick(Math.min(40, entry.length)) : entry.length - 1
      entry = pick(2) ? Buffer.concat([entry.subarray(0, at), entry.subarray(at + 1)])
        : Buffer.concat([entry.subarray(0, at), Buffer.from([32 + pick(95)]), entry.subarray(at)])
    }
    out.push(entry)
  }
  return Buffer.concat(out)
}

const terms = ['main', 'TIMEOUT', 'tag:Main', 'tag=:Main', 'tag:', '-tag:main', 'tag~:^net\\.', 'message~:\\d+\\s*ms$', 'message~:[^\\d]\\D', 'package:mine', '-package:mine',
  'package:com.example', 'package=:com.example.app', 'process:remote', 'process~:^sys', 'level:warn', 'level:E', 'level:nope', 'is:crash', 'is:stacktrace', 'is:x', 'age:5s', 'age:1d', 'age:0s', 'age:5',
  'message:"two words"', "'single \\' quote'", '"open', 'line:\\ x', 'tag~:(', 'tag~:(a|b)', 'tag~:a{2,1}', '(', ')', '|', '&', '(tag:a | tag:Main)', '(tag:Main)', 'message:at', 'message:caused', 'é', '\u0000', 'x\u0000y',
  'message~:x\u0000', 'message~:', 'package~:app$', '-', '~', 'LEVEL:warn', 'level~:info', '-is:crash', '((((((((a))))))))', '(((((((((a)))))))))']

test('any stream is stored, filtered and shown the same', {skip, timeout:100000}, async t => {
  const {pair} = setup(t)
  let rows = 0, refused = 0
  for (let seed = 1; seed <= 24; seed++) {
    const pick = random(seed)
    const s = await pair(feed(pick, 150), seed % 4 ? {} : {BS_LOGCAT_ENTRIES:'40', BS_LOGCAT_BYTES:'65536'})
    rows += await s.rows()
    for (let n = 0; n < 30; n++) {
      const query = Array.from({length:1 + pick(4)}, () => terms[pick(terms.length)]).join(pick(6) ? ' ' : '')
      if ((await s.same({op:'filter', query})).startsWith('{"error"')) refused++
      await s.same({op:'poll', tail:true, count:pick(130)})
      await s.same({op:'crash', row:pick(60), back:pick(2) === 1})
      await s.same({op:'entry', row:pick(200) - 1})
    }
    await s.rows()
    await s.same({op:'clear'})
    await s.same({op:'poll', count:5})
    assert.deepEqual(await s.close(), [0, 0])
  }
  assert.ok(rows > 2000 && refused > 50, rows + ' rows, ' + refused + ' refused filters')
})

test('mutated commands get the same answers', {skip, timeout:100000}, async t => {
  const {pair} = setup(t)
  const pick = random(5)
  const s = await pair(feed(pick, 40))
  await s.same(Buffer.from('{"count":2,"from":3,"op":"poll","count":8,"from":5,"op":"clear"}'))
  await s.same(Buffer.from('{"ignored":"x,y","tail":true,"count":2,"op":"poll","wait":false}'))
  const commands = [{op:'poll', from:0, count:3, tail:false}, {op:'poll', seen:-5, tail:true, count:2, wait:false}, {op:'filter', query:'tag:"é" \\ 😀'},
    {op:'filter', query:''}, {op:'crash', row:0, back:true}, {op:'entry', row:4}, {op:'wake'}, {op:'open', query:'', paused:true}, {op:'none'}]
  const parts = ['"', '\\', '\\u0000', '\\u0041', '\\ud83d\\ude00', '\\ud83d', '\\udc00', '\\x', '{', '}', ',', ':', ' ', '-', '9', '0', 'true', 'false', '\x01', '\xff', '\xc3\xa9',
    '"op":"wake",', '"row":3,', '\\/', '\\b\\f\\r\\t\\n', 'x'.repeat(1100)]
  for (let n = 0; n < 3000; n++) {
    let line = Buffer.from(JSON.stringify(commands[pick(commands.length)]))
    for (let k = pick(3); k > 0; k--) {
      const at = pick(line.length + 1), part = Buffer.from(parts[pick(parts.length)], 'latin1')
      line = Buffer.concat([line.subarray(0, at), part, line.subarray(at + pick(3))])
    }
    if (!line.length) continue
    // A held poll gets no reply until something changes.
    if (/"wait"\s*:\s*true/.test(line.toString('latin1'))) continue
    await s.same(line)
  }
  await s.same({op:'filter', query:''})
  assert.ok(await s.rows() > 30)
  // A line that does not fit ends the worker.
  assert.equal(await s.same(Buffer.alloc(9000, 'x')), 'exited')
  assert.deepEqual(await s.close(), [0, 0])
})

test('saved filters and refused starts are the same', {skip}, t => {
  const {env, at} = setup(t)
  const file = path.join(env.BS_DATA, 'logcat-filters.json')
  const run = (args, input, extra = {}) => {
    const before = fs.existsSync(file) ? fs.readFileSync(file) : null
    const [a, b] = workers.map(worker => {
      if (before) fs.writeFileSync(file, before); else fs.rmSync(file, {force:true})
      const r = spawnSync(worker, args, {input, env:{...env, ...extra}, timeout:5000})
      return {status:r.status, out:r.stdout.toString('latin1'), err:r.stderr.toString('latin1'),
        saved:fs.existsSync(file) ? fs.readFileSync(file, 'latin1') : null}
    })
    assert.deepEqual(b, a, args + ' ' + input)
    return a
  }
  const pick = random(9)
  const parts = ['"', '\\', '\\u0000', '\\u0041', '\\ud83d\\ude00', '\\ud83d', '{', '}', '[', ']', ',', ':', ' ', '\n', '-0', '1.5e+3', 'null', '\x01', '\\/', '\\b\\f\\r\\t\\n', '"name":"again",', 'x'.repeat(70), 'y'.repeat(600)]
  let saved = 0
  for (let n = 0; n < 400; n++) {
    const filters = Array.from({length:pick(12) ? pick(4) : 33}, (_, i) => ({name:' Filter é ' + i, query:'tag:"a" \\ 😀\t'}))
    let input = JSON.stringify({action:pick(5) ? 'save' : 'list', filters})
    for (let k = pick(3); k > 0; k--) {
      const spot = pick(input.length + 1)
      input = input.slice(0, spot) + parts[pick(parts.length)] + input.slice(spot + pick(3))
    }
    if (run(['filters'], input).saved) saved++
  }
  assert.ok(saved > 20, saved + ' saved')
  for (const text of ['', 'x', '{"filters":[{"name":"a","query":"b"}]}', '{"filters":{}}', '{"filters":[' + '{"name":"a","query":"b"},'.repeat(4000) + '0]}']) {
    fs.writeFileSync(file, text)
    run(['filters'], '{"action":"list"}')
  }
  run(['filters'], '{"action":"list"}', {BS_DATA:'relative'})
  run(['filters'], '{"action":"save","filters":[{"name":"a","query":"b"}]}', {BS_DATA:at('adb')})
  for (const args of [[], ['stream'], ['stream', '-s'], ['stream', 'a b'], ['stream', ''], ['other', 'phone'], ['stream', 'phone', 'more']]) run(args, '')
  run(['stream', 'phone'], '', {BS_SESSION:'relative'})
  // Without a command the worker ends with its input, and without a device it says so.
  run(['stream', 'phone'], '')
  for (const serial of ['missing', '@studio']) run(['stream', serial], '{"op":"wake"}\n{"op":"open","query":""}\n{"op":"wake"}\n')
})
