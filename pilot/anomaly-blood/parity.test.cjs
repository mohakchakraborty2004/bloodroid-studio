// The ported worker must answer byte for byte like the one it replaces.
// BS_LEGACY=<legacy diagnostics> BS_PORT=<ported diagnostics> node --test pilot/anomaly-blood/parity.test.cjs
const {test} = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {spawn, spawnSync} = require('node:child_process')
const {setTimeout:pause} = require('node:timers/promises')
const {fixture} = require('../../tests/session.cjs')

const workers = [process.env.BS_LEGACY, process.env.BS_PORT]
const skip = workers.every(Boolean) ? false : 'Set BS_LEGACY and BS_PORT'
const java = 'app/src/main/java/Hello.java'
const kotlin = 'app/src/main/kotlin/Hello.kt'

function setup(t) {
  const f = fixture(t)
  f.write(java, 'class Hello {}')
  f.write(kotlin, 'class Hello {}')
  for (const tool of ['java', 'javac']) {
    fs.chmodSync(f.write('bin/' + tool, '#!/bin/sh\ncat "$BS_SESSION/err" >&2\ncat "$BS_SESSION/out"\n' +
      'printf "%s\\n" "$@" > "$BS_SESSION/args"\nexit $(cat "$BS_SESSION/code")\n', f.tools), 0o700)
  }
  const env = {...f.env, BS_PROJECT:f.project, BS_KEY:'window', JAVA_HOME:f.tools, BS_KOTLIN_CP:'/stub.jar',
    BS_KOTLIN_STDLIB:process.execPath, BS_ANDROID_JAR:process.execPath}
  const reply = (err, code = 0, out = '') => {
    fs.writeFileSync(path.join(env.BS_SESSION, 'err'), err)
    fs.writeFileSync(path.join(env.BS_SESSION, 'out'), out)
    fs.writeFileSync(path.join(env.BS_SESSION, 'code'), String(code))
  }
  reply('')
  const args = path.join(env.BS_SESSION, 'args')
  const same = (input, label, extra = {}) => {
    const [a, b] = workers.map(worker => {
      fs.rmSync(args, {force:true})
      const r = spawnSync(worker, ['diagnostics'], {input, env:{...env, ...extra}, timeout:20000})
      return {status:r.status, out:r.stdout.toString('latin1'),
        args:fs.existsSync(args) ? fs.readFileSync(args, 'utf8') : null}
    })
    assert.deepEqual(b, a, label)
    return a.out
  }
  const request = fields => JSON.stringify({key:'window', trust:true, path:java, text:'class Hello {}', revision:1, ...fields})
  return {...f, env, reply, same, request}
}

// A fixed seed keeps failures repeatable.
function random(seed) {
  return n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return Math.floor(seed / 4294967296 * n) }
}

test('mutated requests get identical answers', {skip}, t => {
  const {same, request} = setup(t)
  const pick = random(7)
  const parts = ['"', '\\', '\\u0000', '\\u0041', '\\ud83d\\ude00', '\\ud83d', '{', '}', '[', ']', ',', ':', ' ', '\n', '-0', '01',
    '1.5e+3', 'null', 'true', 'false', '\x01', '\xff', '\xc3\xa9', '"key":"window"', '"k\\u0065y":"x"', '\\/', '\\b\\f\\r\\t\\n']
  const fine = ['\\u0041', '\\ud83d\\ude00', '\\/', '\\b\\f\\r\\t\\n', '\\\\', '\\"', '\x7f', '{[,:]}', 'ü']
  let accepted = 0
  for (let n = 0; n < 1200; n++) {
    let bytes = request({note:{deep:[1, 'é😀', null]}, revision:pick(3)})
    // A third of the cases only add valid text, so that many requests are still accepted.
    const valid = n % 3 === 0
    for (let edits = pick(3) + 1; edits; edits--) {
      const at = valid ? bytes.indexOf('é') : pick(bytes.length + 1)
      bytes = bytes.slice(0, at) + (valid ? fine[pick(fine.length)] : parts[pick(parts.length)]) + bytes.slice(at + (valid ? 0 : pick(3)))
    }
    if (same(Buffer.from(bytes, n % 2 ? 'latin1' : 'utf8'), bytes).startsWith('{"ok"')) accepted++
  }
  assert.ok(accepted > 200, 'too few requests were accepted: ' + accepted)
})

test('edge requests get identical answers', {skip}, t => {
  const {same, request, env} = setup(t)
  const nest = n => '['.repeat(n) + ']'.repeat(n)
  const keys = n => JSON.stringify(Object.fromEntries(Array.from({length:n}, (_, i) => ['k' + i, 1])))
  for (const input of ['', ' ', '[]', 'null', request().slice(0, -1), request() + ' ', request() + '1', '\ufeff' + request(),
    ...[62, 63, 64, 65, 66, 67].map(n => request().replace('"revision":1', '"revision":1,"deep":' + nest(n))),
    request().slice(0, -1) + ',' + keys(27).slice(1), request().slice(0, -1) + ',' + keys(28).slice(1), request().slice(0, -1) + ',"revision":1}',
    Buffer.alloc(16777217, 32), request() + ' '.repeat(16777216 - request().length)]) same(input, String(input).slice(0, 80))
  for (const path of ['.java', 'a.java', 'x/.java', '.git/a.java', 'build/a.java', 'dist/a.kt', 'a//b.java', 'a/../b.java', './a.java',
    'a\\b.java', 'a:b.java', 'a\x7f.java', 'é.java', 'Hello.JAVA', java + '/', 'x'.repeat(4092) + '.java', null, 3, true, [], ''])
    same(request({path}), 'path ' + path)
  for (const text of ['a\rb', 'x'.repeat(524288), 'x'.repeat(524289), '', null, 5, '\u007f'])
    same(request({text}), 'text ' + String(text).slice(0, 20))
  for (const revision of [0, 2147483647, 2147483648, 99999999999, '1', null, -0.0, 1e3]) same(request({revision}), 'revision ' + revision)
  for (const extra of [{BS_KEY:''}, {BS_PROJECT:''}, {BS_PROJECT:env.BS_PROJECT + '/'}, {BS_PROJECT:'relative'}, {BS_SESSION:''}, {BS_SESSION:'/'},
    {BS_SESSION:'/missing'}, {BS_SESSION:env.BS_PROJECT}, {JAVA_HOME:''}, {JAVA_HOME:'bin'}, {BS_ANDROID_JAR:''}, {BS_ANDROID_JAR:'/a:b'},
    {BS_KOTLIN_CP:''}, {BS_KOTLIN_STDLIB:'/missing'}]) for (const path of [java, kotlin]) same(request({path}), JSON.stringify(extra), extra)
})

test('compiler output becomes identical diagnostics', {skip}, t => {
  const {same, request, reply, env} = setup(t)
  const pick = random(11)
  const texts = ['x', 'class Hello {}\n', '😀 x\nDate()\n\tList a.Map é', 'é\n\n😀😀\nlast_line$9', 'a\n'.repeat(40) + 'View b']
  const messages = ["';' expected", "')' expected", 'cannot find symbol', "unresolved reference 'X'.", "Unresolved reference: Date",
    "syntax error: Expecting '}'.", "syntax error: Expecting ')'.", 'quote " \\ \t é😀', '', 'm'.repeat(2048), 'm'.repeat(2049)]
  const names = ['source/Hello', 'Hello', path.join(fs.realpathSync(env.BS_SESSION), 'diagnostics/source/Hello'), 'source/Other', '/source/Hello']
  let found = 0
  for (let n = 0; n < 700; n++) {
    const isKotlin = pick(2) === 1
    const rows = []
    for (let i = pick(7) + 1; i; i--) {
      const kind = [' error: ', ' error: ', ' warning: ', ' note: ', 'error: '][pick(5)]
      const head = names[pick(3) ? pick(3) : pick(names.length)] + (isKotlin ? '.kt:' : '.java:') + (pick(4) ? pick(2) + 1 : pick(7)) + ':' + (isKotlin ? (pick(3) ? pick(3) + 1 : pick(9)) + ':' : '') + kind
      rows.push(head + messages[pick(messages.length)])
      if (!isKotlin && pick(5)) rows.push('echoed source', ' '.repeat(pick(3) ? pick(3) : pick(8)) + (pick(6) ? '^' : ''))
      if (!pick(6)) rows.push(['1 error', '', 'Hello.java:', 'Hello.kt:99999999999:1: error: x', 'Hello.kt:2'][pick(5)])
    }
    const body = rows.join(pick(5) ? '\n' : '\r\n') + (pick(3) ? '\n' : '')
    const swap = !pick(6)
    reply(swap ? '' : body, [0, 0, 1, 2][pick(4)], swap ? body : '')
    const extra = pick(3) ? {} : {BS_ANDROID_JAR:''}
    const out = same(request({path:isKotlin ? kotlin : java, text:texts[pick(texts.length)]}), body, extra)
    if (out.includes('"severity"')) found++
  }
  assert.ok(found > 150, 'too few diagnostics were produced: ' + found)
  reply('source/Hello.java:1: error: same\nx\n^\n'.repeat(150), 1)
  assert.equal(JSON.parse(same(request(), 'limit of 100')).diagnostics.length, 100)
  for (const [body, code] of [[Buffer.from('bad \xff', 'latin1'), 0], [Buffer.from('nul \0'), 0], ['x'.repeat(262144), 0], ['x'.repeat(262145), 0], ['', 2], ['', 255]]) {
    reply(body, code)
    same(request(), 'limits')
  }
})

test('a compiler dies with the worker group and at the time limit', {skip}, async t => {
  const {env, tools, write, request} = setup(t)
  const alive = pid => { try { process.kill(pid, 0); return !/^\d+ \(.*\) Z/.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8')) } catch { return false } }
  const note = path.join(env.BS_SESSION, 'pid')
  fs.chmodSync(write('bin/javac', `#!/bin/sh\necho $$ > "$BS_SESSION/pid.part"\nmv "$BS_SESSION/pid.part" "$BS_SESSION/pid"\nexec sleep 40\n`, tools), 0o700)
  const launch = async worker => {
    fs.rmSync(note, {force:true})
    const child = spawn(worker, ['diagnostics'], {env, detached:true})
    let out = ''
    child.stdout.on('data', data => { out += data })
    const done = new Promise(resolve => child.once('close', resolve))
    child.stdin.end(request())
    for (let i = 0; i < 300 && !fs.existsSync(note); i++) await pause(10)
    return {child, done, pid:Number(fs.readFileSync(note, 'utf8')), text:() => out}
  }
  for (const worker of workers) {
    const {child, done, pid} = await launch(worker)
    assert.ok(alive(pid))
    process.kill(-child.pid, 'SIGKILL')
    await done
    await pause(50)
    assert.equal(alive(pid), false, worker + ' left its compiler running')
  }
  const started = Date.now()
  const {done, pid, text} = await launch(workers[1])
  await done
  assert.match(text(), /timed out/)
  assert.ok(Date.now() - started < 17000)
  assert.equal(alive(pid), false)
})
