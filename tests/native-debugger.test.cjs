// The native JDWP client against a real JVM on loopback. No phone, SDK or
// configured ADB server needed. A local adb fixture hands out the JVM's port.
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {spawnSync, spawn} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {once} = require('node:events')
const {setTimeout: delay} = require('node:timers/promises')

const bin = process.env.BS_BIN || path.resolve(__dirname, '../build')
const worker = path.join(bin, 'debugger')
const jdk = !['javac', 'java'].some(tool => spawnSync(tool, ['-version']).error)

const source = `import java.util.*;
public class Probe {
  static int counter = 0;
  static final String TITLE = "probe";
  enum Mode { FAST, SLOW }
  String label = "first";
  int[] numbers = {4, 5, 6};
  List<String> names = new ArrayList<>(List.of("ann", "bob"));
  Map<String, Integer> ages = new HashMap<>();
  Mode mode = Mode.SLOW;
  Integer boxed = 41;
  double ratio = 1.5;
  int twice(int n) {
    return n * 2;
  }
  static String greet(String who) { return "hi " + who; }
  void work(int n) {
    int doubled = twice(n);
    String text = "n=" + n;
    counter += doubled;
    if (n % 5 == 4) {
      try {
        throw new IllegalStateException("five " + n);
      } catch (IllegalStateException e) {
        counter--;
      }
    }
    Runnable later = () -> {
      counter += text.length();
    };
    later.run();
  }
  public static void main(String[] args) throws Exception {
    Probe p = new Probe();
    p.ages.put("ann", 30);
    int i = 0;
    while (true) {
      p.work(i++);
      Thread.sleep(40);
    }
  }
}
`
const line = text => source.split('\n').findIndex(row => row.includes(text)) + 1

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'debugger test '))
  const join = name => path.join(root, name)
  const env = {
    BS_BIN:bin, BS_SESSION:root, BS_DATA:root, HOME:root, PATH:root + path.delimiter + process.env.PATH,
    BS_PROJECT:root, BS_ADB:join('adb'), RECORD:join('events'), MAPPING:join('mapping'),
    PHONES:'phone device model:Pixel_6', BS_ANDROID_JAR:process.env.BS_TEST_ANDROID_JAR || join('missing.jar'),
    BS_R8:process.env.BS_TEST_R8 || ''
  }
  fs.writeFileSync(join('artifact.json'), JSON.stringify({ok:true, apk:join('a.apk'), package:'org.example', activity:'.MainActivity'}))
  fs.writeFileSync(join('adb'), '#!' + process.execPath + `
    const env = process.env, args = process.argv.slice(2), fs = require('node:fs')
    fs.appendFileSync(env.RECORD, JSON.stringify(args) + '\\n')
    if (args.join(' ') === 'devices -l') { console.log('List of devices attached\\n' + env.PHONES); return }
    const cmd = args.slice(2).join(' ')
    if (cmd.startsWith('shell pidof ')) { if (env.PIDS !== '') console.log(env.PIDS ?? '123'); else process.exitCode = 1 }
    else if (cmd === 'forward --list') { if (fs.existsSync(env.MAPPING)) console.log(args[1] + ' tcp:' + env.PORT + ' jdwp:123') }
    else if (cmd === 'forward --no-rebind tcp:0 jdwp:123') { fs.writeFileSync(env.MAPPING, 'owned'); console.log(env.PORT) }
    else if (cmd === 'forward --remove tcp:' + env.PORT) fs.unlinkSync(env.MAPPING)
    else if (!cmd.startsWith('shell am ')) process.exit(3)
  `, {mode:0o700})
  function call(op, fields = {}) {
    const r = spawnSync(worker, [op], {env, input:JSON.stringify(fields), encoding:'utf8', timeout:40000, maxBuffer:32 << 20})
    assert.ifError(r.error)
    assert.equal(r.status, 0, r.stderr)
    return JSON.parse(r.stdout)
  }
  const debug = (command, fields = {}) => call('debug', {command, ...fields})
  const actions = () => fs.existsSync(env.RECORD)
    ? fs.readFileSync(env.RECORD, 'utf8').trim().split('\n').map(JSON.parse) : []
  t.after(() => {
    try { call('close') } finally { fs.rmSync(root, {recursive:true, force:true}) }
  })
  return {root, env, join, call, debug, actions}
}

async function jvm(t, f, main = 'Probe', text = source) {
  fs.writeFileSync(f.join(main + '.java'), text)
  const compiled = spawnSync('javac', ['-g', '-d', f.root, f.join(main + '.java')])
  assert.equal(compiled.status, 0, compiled.stderr.toString())
  const vm = spawn('java', ['-Xmx64m', '-agentlib:jdwp=transport=dt_socket,server=y,suspend=n,address=127.0.0.1:0', '-cp', f.root, main])
  t.after(() => vm.kill('SIGKILL'))
  const [first] = await once(vm.stdout, 'data', {signal:AbortSignal.timeout(15000)})
  f.env.PORT = first.toString().trim().split(' ').at(-1)
  return vm
}

const breakpoint = (lineNumber, more = {}) => ({path:'src/Probe.java', line:lineNumber, classes:['Probe'], enabled:true, condition:'', ...more})
const setBreakpoints = (f, list, more = {}) => f.debug('breakpoints', {list:{breakpoints:list, caught:false, uncaught:false, ...more}})

// Long-polls like the editor does. Returns the first state that matches.
async function until(f, matches, seq = 0) {
  const end = Date.now() + 20000
  let state = f.debug('state')
  while (Date.now() < end) {
    if (matches(state)) return state
    state = f.debug('wait', {seq:state.seq})
  }
  assert.fail('Timed out in state ' + JSON.stringify(state))
}
const stopped = (f, reason) => until(f, s => s.status === 'stopped' && (!reason || s.reason === reason))
const value = (f, expression, frame = 0) => f.debug('eval', {expression, frame})

test('requests without a session are answered from files', t => {
  if (!fs.existsSync(worker)) return t.skip('Build the native workers first')
  const f = fixture(t)
  const state = f.debug('state')
  assert.equal(state.active, false)
  assert.equal(state.status, 'ended')
  assert.match(f.debug('threads').error, /No app is being debugged/)
  assert.match(f.debug('nonsense').error, /Unknown debug command/)
  assert.match(f.debug('breakpoints', {list:{breakpoints:[{path:'a\nb', line:1, classes:[]}]}}).error, /Invalid breakpoint list/)
  assert.match(f.debug('breakpoints', {list:{breakpoints:[breakpoint(3, {classes:['a b']})]}}).error, /Invalid breakpoint list/)
  assert.match(f.debug('breakpoints', {list:{breakpoints:[breakpoint(0)]}}).error, /Invalid breakpoint list/)
  assert.equal(setBreakpoints(f, [breakpoint(3)]).active, false)
  assert.equal(JSON.parse(fs.readFileSync(f.join('debug.breakpoints'), 'utf8')).breakpoints[0].line, 3)
  assert.equal(f.actions().length, 0)
})

test('attach reports a missing or undebuggable process and leaves no forward', t => {
  if (!fs.existsSync(worker)) return t.skip('Build the native workers first')
  const f = fixture(t)
  f.env.PIDS = ''
  let answer = f.call('attach', {serial:'phone'})
  assert.equal(answer.ok, false)
  assert.match(answer.log, /No debuggable process found/)
  f.env.PIDS = '123'
  // Nothing answers the JDWP handshake on the forwarded port.
  f.env.PORT = '1'
  answer = f.call('attach', {serial:'phone'})
  assert.equal(answer.ok, false)
  assert.match(answer.log, /PID 123 does not accept a debugger/)
  assert.deepEqual(f.actions().filter(a => a[2] === 'forward' && a[3] !== '--list').map(a => a[3]), ['--no-rebind', '--remove'])
  assert.equal(fs.existsSync(f.env.MAPPING), false)
  assert.equal(f.debug('state').active, false)
  assert.match(f.call('attach', {serial:'missing'}).log, /not connected|Select|device/i)
})

test('breakpoints, frames, variables, stepping and evaluation on a live JVM', async t => {
  if (!fs.existsSync(worker)) return t.skip('Build the native workers first')
  if (!jdk) return t.skip('JDK unavailable')
  const f = fixture(t)
  await jvm(t, f)
  const start = f.call('attach', {serial:'phone'})
  assert.equal(start.ok, true, start.log)
  assert.match(start.log, /Attached to org\.example \(PID 123/)
  assert.equal(fs.existsSync(f.env.MAPPING), true)
  let state = f.debug('state')
  assert.equal(state.active, true)
  assert.equal(state.status, 'running')
  assert.match(f.debug('frames').error, /running/)

  // A line breakpoint set while running is verified against the loaded class.
  const at = line('counter += doubled')
  state = setBreakpoints(f, [breakpoint(at), breakpoint(1)])
  assert.deepEqual(state.breakpoints.map(b => b.verified), [true, false])
  assert.match(state.breakpoints[1].note, /No code/)
  state = await stopped(f, 'breakpoint')
  assert.deepEqual([state.at.file, state.at.line, state.at.class, state.at.method], ['Probe.java', at, 'Probe', 'work'])
  assert.match(state.log, new RegExp('Breakpoint at Probe.java:' + at))

  const threads = f.debug('threads')
  const main = threads.threads.find(thread => thread.name === 'main')
  assert.equal(main.id, state.thread)
  assert.equal(main.suspended, true)
  const frames = f.debug('frames', {start:0, count:20})
  assert.equal(frames.total, 2)
  assert.deepEqual(frames.frames.map(frame => frame.method), ['work', 'main'])
  assert.equal(frames.frames[1].line, line('p.work(i++)'))
  assert.equal(f.debug('frames', {start:1, count:20}).frames.length, 1)

  // Locals are a flat page. Objects expand one level per request.
  const locals = f.debug('locals', {frame:0}).vars
  const named = Object.fromEntries(locals.map(v => [v.name, v]))
  assert.deepEqual(Object.keys(named), ['this', 'n', 'doubled', 'text'])
  assert.equal(Number(named.doubled.value), Number(named.n.value) * 2)
  assert.deepEqual([named.text.kind, named.text.value, named.n.type], ['string', 'n=' + named.n.value, 'int'])
  assert.equal(named.this.type, 'Probe')
  const fields = Object.fromEntries(f.debug('children', {ref:named.this.ref}).vars.map(v => [v.name, v]))
  assert.equal(fields.label.value, 'first')
  assert.deepEqual([fields.numbers.kind, fields.numbers.value, fields.numbers.count], ['array', 'int[3]', 3])
  assert.equal(fields.names.value, 'ArrayList (size = 2)')
  assert.equal(fields.mode.value, 'Mode.SLOW')
  assert.equal(fields.boxed.value, '41')
  assert.equal(fields.ratio.value, '1.5')
  assert.equal(fields.counter, undefined)
  const items = f.debug('children', {ref:fields.numbers.ref, start:1, count:2})
  assert.deepEqual(items.vars.map(v => [v.name, v.value]), [['[1]', '5'], ['[2]', '6']])
  assert.equal(items.total, 3)
  assert.equal(f.debug('locals', {frame:1}).vars.find(v => v.name === 'p').type, 'Probe')

  // Native evaluation: names, fields, arrays, calls, arithmetic and logic.
  const n = Number(named.n.value)
  assert.equal(value(f, 'n').value, String(n))
  assert.equal(value(f, 'doubled + 1').value, String(n * 2 + 1))
  assert.equal(value(f, 'label').value, 'first')
  assert.equal(value(f, 'this.label.length()').value, '5')
  assert.equal(value(f, 'numbers[1] * 10').value, '50')
  assert.equal(value(f, 'numbers.length').value, '3')
  assert.equal(value(f, 'names.size()').value, '2')
  assert.equal(value(f, 'names.get(1)').value, 'bob')
  assert.equal(value(f, 'names[0]').value, 'ann')
  assert.equal(value(f, 'ages.get("ann") + 1').value, '31')
  assert.equal(value(f, 'twice(21)').value, '42')
  assert.equal(value(f, 'greet("you")').value, 'hi you')
  assert.equal(value(f, 'Probe.greet(label)').value, 'hi first')
  assert.equal(value(f, 'counter >= 0 && label == "first"').value, 'true')
  assert.equal(value(f, 'TITLE + ":" + n').value, 'probe:' + n)
  assert.equal(value(f, 'Math.max(3, 9)').value, '9')
  assert.equal(value(f, 'Integer.parseInt("12") + boxed').value, '53')
  assert.equal(value(f, 'ratio * 2').value, '3')
  assert.equal(value(f, '7 / 2').value, '3')
  assert.equal(value(f, '7 / 2.0').value, '3.5')
  assert.equal(value(f, 'mode == Mode.SLOW').value, 'true')
  assert.equal(value(f, 'names == null || names.isEmpty()').value, 'false')
  assert.equal(value(f, 'n > 1000 ? "big" : "small"').value, 'small')
  assert.equal(value(f, 'p.label', 1).value, 'first')
  assert.match(value(f, 'missing').failed, /Unknown name missing/)
  assert.match(value(f, 'names.get(9)').failed, /Threw java\.lang\.IndexOutOfBoundsException/)
  assert.match(value(f, '1 / 0').failed, /Division by zero/)
  const lambda = value(f, 'names.stream().map(x -> x.length())')
  assert.equal(lambda.complex, true)
  // A call leaves the thread where it was.
  assert.equal(f.debug('frames', {start:0, count:1}).frames[0].line, at)
  // A breakpoint inside the called method does not hold the call.
  setBreakpoints(f, [breakpoint(at), breakpoint(line('return n * 2'))])
  assert.equal(value(f, 'twice(21)').value, '42')
  assert.equal(f.debug('frames').total, 2)
  setBreakpoints(f, [breakpoint(at)])
  if (!process.env.BS_TEST_ANDROID_JAR) {
    assert.match(f.debug('eval', {expression:'names.stream().count()', frame:0, compile:true}).failed, /Set up the Android platform/)
  } else {
    // The compiler sees this JVM's classes as generated stubs. Only Android can load the result.
    assert.match(f.debug('eval', {expression:'this.names.stream().map(x -> x.lengthh()).count()', frame:0, compile:true}).failed, /cannot find symbol.*lengthh/)
    assert.match(f.debug('eval', {expression:'this.names.stream().map(x -> x.length() + Probe.greet(label).length() + mode.ordinal()).count()', frame:0, compile:true}).failed, /needs Android 8/)
    assert.equal(fs.readdirSync(f.root).filter(name => name.startsWith('debug-eval-')).length, 0)
  }

  // Step over, into and out.
  state = f.debug('step', {kind:'over'})
  state = await stopped(f, 'step')
  assert.equal(state.at.line, at + 1)
  setBreakpoints(f, [breakpoint(line('int doubled = twice(n)'))])
  f.debug('resume')
  state = await stopped(f, 'breakpoint')
  f.debug('step', {kind:'into'})
  state = await stopped(f, 'step')
  assert.deepEqual([state.at.method, state.at.line], ['twice', line('return n * 2')])
  assert.equal(f.debug('frames').total, 3)
  f.debug('step', {kind:'out'})
  state = await stopped(f, 'step')
  assert.equal(state.at.method, 'work')
  assert.equal(f.debug('frames').total, 2)

  // A lambda body is its own method on the same source file.
  setBreakpoints(f, [breakpoint(line('counter += text.length()'))])
  f.debug('resume')
  state = await stopped(f, 'breakpoint')
  assert.match(state.at.method, /^lambda\$work/)
  assert.match(value(f, 'text').value, /^n=\d+$/)

  // Pause stops a running app without any breakpoint.
  setBreakpoints(f, [])
  f.debug('resume')
  assert.equal((await until(f, s => s.status === 'running')).at, null)
  state = f.debug('pause')
  assert.deepEqual([state.status, state.reason], ['stopped', 'pause'])
  assert.ok(f.debug('frames').total >= 1)
  f.debug('resume')

  state = f.debug('exit')
  assert.equal(state.active, false)
  assert.equal(fs.existsSync(f.env.MAPPING), false)
  assert.deepEqual(f.actions().at(-1), ['-s', 'phone', 'forward', '--remove', 'tcp:' + f.env.PORT])
  for (const name of ['debug.sock', 'debug.events', 'debug.port']) assert.equal(fs.existsSync(f.join(name)), false, name)
})

test('conditions, exception breakpoints and a class that loads later', async t => {
  if (!fs.existsSync(worker)) return t.skip('Build the native workers first')
  if (!jdk) return t.skip('JDK unavailable')
  const f = fixture(t)
  const late = `public class Late {
  static class Helper {
    static int add(int a, int b) {
      int sum = a + b;
      return sum;
    }
  }
  public static void main(String[] args) throws Exception {
    int round = 0;
    while (true) {
      Thread.sleep(40);
      round++;
      if (round > 10) Helper.add(round, 1);
      if (round == 30) Integer.parseInt("x" + round);
    }
  }
}
`
  await jvm(t, f, 'Late', late)
  // Another tool already forwards this app. The session uses it and leaves it.
  fs.writeFileSync(f.env.MAPPING, 'theirs')
  // The breakpoints exist before the session and before their class loads.
  const helper = {path:'src/Late.java', line:5, classes:['Late'], enabled:true}
  setBreakpoints(f, [{...helper, condition:'sum == 19 && a > 2'}, {...helper, line:4, enabled:false}])
  const start = f.call('attach', {serial:'phone'})
  assert.equal(start.ok, true, start.log)
  let state = f.debug('state')
  assert.deepEqual(state.breakpoints.map(b => [b.key, b.verified]), [['src/Late.java:5', false]])
  state = await stopped(f, 'breakpoint')
  assert.equal(state.at.class, 'Late$Helper')
  assert.equal(value(f, 'a').value, '18')
  assert.equal(state.breakpoints[0].verified, true)

  // A condition that cannot be checked stops and says why.
  setBreakpoints(f, [{...helper, condition:'nothing > 1'}])
  f.debug('resume')
  state = await stopped(f, 'breakpoint')
  assert.match(state.log, /Condition could not be checked at Late\.java:5 in add: Unknown name nothing/)

  setBreakpoints(f, [], {uncaught:true})
  f.debug('resume')
  state = await stopped(f, 'exception')
  assert.deepEqual([state.exception.type, state.exception.caught], ['java.lang.NumberFormatException', false])
  assert.match(state.exception.message, /x30/)
  assert.equal(f.debug('frames').frames.find(frame => frame.class === 'Late').line, 14)
  f.debug('resume')
  state = await until(f, s => !s.active)
  assert.equal(state.status, 'ended')
  assert.match(state.log, /The app exited|The app disconnected/)
  assert.equal(fs.readFileSync(f.env.MAPPING, 'utf8'), 'theirs')
  assert.equal(f.actions().some(a => a[2] === 'forward' && a[3] !== '--list'), false)
})

test('the line tables of a large class are requested together, not one by one', async t => {
  if (!fs.existsSync(worker)) return t.skip('Build the native workers first')
  if (!jdk) return t.skip('JDK unavailable')
  const f = fixture(t)
  const body = Array.from({length:40}, (_, i) => `  static int m${i}(int n) {\n    return n + ${i};\n  }`).join('\n')
  const text = `public class Many {\n${body}\n  public static void main(String[] args) throws Exception {\n` +
    '    while (true) { Thread.sleep(40); m39(1); }\n  }\n}\n'
  await jvm(t, f, 'Many', text)
  // A slow connection: each line table request is held for 50 ms. The worker
  // calls block this process, so the connection lives in its own.
  const proxy = spawn(process.execPath, ['-e', `
    const net = require('node:net'), fs = require('node:fs')
    let held = 0, most = 0, total = 0
    net.createServer(near => {
      const far = net.connect(Number(process.argv[1]), '127.0.0.1')
      far.pipe(near)
      let data = Buffer.alloc(0), greeted = false, last = Promise.resolve()
      const pass = (bytes, wait) => {
        const ready = wait ? new Promise(done => setTimeout(done, 50)) : null
        last = last.then(() => ready).then(() => { if (wait) held--; far.write(bytes) })
      }
      near.on('data', chunk => {
        data = Buffer.concat([data, chunk])
        for (;;) {
          const size = greeted ? (data.length >= 11 ? data.readUInt32BE() : Infinity) : 14
          if (data.length < size) break
          const bytes = data.subarray(0, size)
          data = data.subarray(size)
          const table = greeted && bytes[8] === 0 && bytes[9] === 6 && bytes[10] === 1
          greeted = true
          if (table) { total++; most = Math.max(most, ++held); fs.writeFileSync(process.argv[2], JSON.stringify({most, total})) }
          pass(bytes, table)
        }
      })
      for (const [a, b] of [[near, far], [far, near]]) a.on('error', () => b.destroy()).on('close', () => b.destroy())
    }).listen(0, '127.0.0.1', function () { console.log(this.address().port) })
  `, f.env.PORT, f.join('tables')], {stdio:['ignore', 'pipe', 'inherit']})
  t.after(() => proxy.kill('SIGKILL'))
  const [port] = await once(proxy.stdout, 'data', {signal:AbortSignal.timeout(15000)})
  f.env.PORT = port.toString().trim()
  const start = f.call('attach', {serial:'phone'})
  assert.equal(start.ok, true, start.log)
  const at = text.split('\n').findIndex(row => row.includes('return n + 39')) + 1
  const state = setBreakpoints(f, [{path:'src/Many.java', line:at, classes:['Many'], enabled:true, condition:''}])
  assert.equal(state.breakpoints[0].verified, true)
  assert.equal((await stopped(f, 'breakpoint')).at.method, 'm39')
  // 40 methods, main and the constructor, at most 32 on their way at once.
  const tables = JSON.parse(fs.readFileSync(f.join('tables'), 'utf8'))
  assert.equal(tables.most, 32)
  assert.ok(tables.total >= 42)
})
