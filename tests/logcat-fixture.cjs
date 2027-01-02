// A scripted adb for the Logcat suites. No phone, SDK or ADB server needed.
// Each "adb logcat" connects to a socket owned by the test, which then
// decides exactly which bytes arrive, in which pieces, and when the device
// goes away.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const {spawn} = require('node:child_process')
const {once} = require('node:events')
const {setTimeout: delay} = require('node:timers/promises')

const app = path.resolve(process.env.BS_APP || path.join(__dirname, '..'))
const bin = process.env.BS_BIN || path.join(app, 'build')

const adb = `
const fs = require('node:fs'), net = require('node:net'), env = process.env
const args = process.argv.slice(2)
fs.appendFileSync(env.RECORD, JSON.stringify({args, socket:env.ADB_SERVER_SOCKET || null, cwd:process.cwd(), pid:process.pid}) + '\\n')
const text = name => { try { return fs.readFileSync(env.STATE + '/' + name, 'utf8') } catch { return null } }
if (args.join(' ') === 'devices -l') {
  console.log('List of devices attached\\n' + (text('devices') ?? 'phone device model:Pixel_6\\nother device model:Pixel_7'))
} else if (args[0] === '-s' && args[2] === 'logcat') {
  const refusal = text('refuse')
  if (refusal !== null && (refusal === '' || args.includes(refusal))) {
    console.error(text('message') || 'logcat: unknown option')
    process.exit(1)
  }
  const socket = net.connect(env.STATE + '/feed')
  socket.on('error', () => process.exit(1))
  socket.write(JSON.stringify({serial:args[1], args:args.slice(2)}) + '\\n')
  socket.pipe(process.stdout)
  socket.on('close', () => {
    console.error(text('message') || '')
    process.exit(text('message') ? 1 : 0)
  })
} else if (args[0] === '-s' && args[2] === 'shell' && args[3].startsWith('ps ')) {
  process.stdout.write(text('ps-' + args[1]) ?? text('ps') ?? 'USER PID PPID NAME\\n')
} else if (args[0] === '-s' && args[2] === 'wait-for-device') {
  const check = () => {
    if (text('offline') === null) process.exit(0)
    if (text('gone') !== null) process.exit(1)
    setTimeout(check, 15)
  }
  check()
} else process.exit(2)
`

// "12-31 21:59:01.123" for a number of milliseconds into the test day.
function stamp(ms, day = '12-31') {
  const two = n => String(n).padStart(2, '0')
  return day + ' ' + two(Math.floor(ms / 3600000) % 24) + ':' + two(Math.floor(ms / 60000) % 60) + ':' +
    two(Math.floor(ms / 1000) % 60) + '.' + String(ms % 1000).padStart(3, '0')
}

// One entry as "adb logcat -v long" prints it.
function long({time = 0, pid = 100, tid = pid, level = 'I', tag = 'Test', text = ''}) {
  const when = typeof time === 'number' ? stamp(time) : time
  return Buffer.concat([
    Buffer.from('[ ' + when + ' ' + String(pid).padStart(5) + ':' + String(tid).padStart(5) + ' ' + level + '/' + tag.padEnd(8) + ' ]\n'),
    Buffer.isBuffer(text) ? text : Buffer.from(text), Buffer.from('\n\n')])
}

function fixture(t, extra = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'logcat-')))
  const state = path.join(root, 'state'), session = path.join(root, 'session')
  const data = path.join(root, 'data'), project = path.join(root, 'Orbit')
  for (const dir of [state, session, data, project]) fs.mkdirSync(dir)
  fs.writeFileSync(path.join(root, 'adb'), '#!' + process.execPath + '\n' + adb, {mode:0o700})
  const env = {
    HOME:root, PATH:root + ':/usr/bin:/bin', BS_BIN:bin, BS_APP:app, BS_SESSION:session, BS_DATA:data,
    BS_PROJECT:project, BS_ADB:path.join(root, 'adb'), BS_ARCH:process.arch,
    BS_OS:process.platform === 'darwin' ? 'mac' : 'linux',
    RECORD:path.join(root, 'events'), STATE:state, ...extra
  }
  // Every logcat process is one connection, newest last.
  const feeds = [], arrivals = []
  const server = net.createServer(socket => {
    let head = ''
    socket.on('error', () => {})
    socket.on('data', chunk => {
      if (socket.info) return
      head += chunk
      if (!head.includes('\n')) return
      socket.info = JSON.parse(head)
      feeds.push(socket)
      arrivals.shift()?.(socket)
    })
  })
  server.listen(path.join(state, 'feed'))
  const children = []
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    }
    for (const socket of feeds) socket.destroy()
    await new Promise(done => server.close(done))
    fs.rmSync(root, {recursive:true, force:true})
  })
  const set = (name, value) => value === null ? fs.rmSync(path.join(state, name), {force:true})
    : fs.writeFileSync(path.join(state, name), value)
  const events = () => fs.existsSync(env.RECORD)
    ? fs.readFileSync(env.RECORD, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : []
  // The next logcat process to connect, or the one that already has.
  function feed(index = feeds.length) {
    if (feeds[index]) return Promise.resolve(feeds[index])
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('adb logcat did not start')), 8000)
      arrivals.push(socket => { clearTimeout(timer); resolve(socket) })
    })
  }

  // Speaks the worker's protocol: one JSON line in, one framed reply out.
  function client(child) {
    const waiting = []
    let buffered = Buffer.alloc(0)
    child.stdout.on('data', chunk => {
      buffered = Buffer.concat([buffered, chunk])
      while (buffered.length >= 4) {
        const size = buffered.readUInt32BE()
        if (buffered.length < 4 + size) break
        const text = buffered.subarray(4, 4 + size).toString()
        buffered = buffered.subarray(4 + size)
        assert.ok(waiting.length, 'Reply without a command: ' + text)
        // Every reply is valid UTF-8 JSON whatever the device logged.
        assert.equal(Buffer.from(text).length, size)
        waiting.shift().resolve(JSON.parse(text))
      }
    })
    const exited = once(child, 'close')
    exited.then(() => { for (const w of waiting.splice(0)) w.reject(new Error('Logcat worker exited')) })
    child.stdin.on('error', () => {})
    function send(command) {
      return new Promise((resolve, reject) => {
        waiting.push({resolve, reject})
        child.stdin.write(JSON.stringify(command) + '\n')
      })
    }
    // Rows as objects. A continuation line inherits its entry's level.
    function decode(reply) {
      return reply.rows.map(([line, flags, level, ...rest], i) => rest.length === 1
        ? {row:reply.from + i, line, flags, level, text:rest[0]}
        : {row:reply.from + i, line, flags, level, time:rest[0], pid:rest[1], tid:rest[2], tag:rest[3], process:rest[4], text:rest[5]})
    }
    async function poll(options = {}) {
      const reply = await send({op:'poll', count:128, from:0, ...options})
      return {...reply, lines:reply.rows ? decode(reply) : []}
    }
    // Ask until the stream has settled on what the test expects.
    async function until(check, options) {
      let reply
      for (let i = 0; i < 400; i++) {
        reply = await poll(options)
        if (check(reply)) return reply
        if (child.exitCode !== null) break
        await delay(10)
      }
      assert.fail('Timed out: ' + JSON.stringify(reply).slice(0, 2000))
    }
    return {child, send, poll, until, exited, decode}
  }

  function start(serial = 'phone', overrides = {}) {
    const child = spawn(path.join(bin, 'logcat'), ['stream', serial], {
      env:{...env, ...overrides}, stdio:['pipe', 'pipe', 'pipe']
    })
    children.push(child)
    let stderr = ''
    child.stderr.setEncoding('utf8').on('data', text => { stderr += text })
    return Object.assign(client(child), {stderr:() => stderr})
  }
  return {root, env, state, session, data, project, set, events, feed, feeds, start, client}
}

// Resident memory and CPU ticks of a live process.
function usage(pid) {
  const status = fs.readFileSync('/proc/' + pid + '/status', 'utf8')
  const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8')
  const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
  return {
    rssKiB:Number(/^VmRSS:\s+(\d+)/m.exec(status)[1]), peakKiB:Number(/^VmHWM:\s+(\d+)/m.exec(status)[1]),
    ticks:Number(fields[11]) + Number(fields[12])
  }
}

module.exports = {app, bin, fixture, long, stamp, usage}
