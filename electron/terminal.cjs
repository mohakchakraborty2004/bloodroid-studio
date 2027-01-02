const { spawn } = require('node:child_process')
const { randomInt } = require('node:crypto')
const path = require('node:path')

// Only the native worker starts a shell, resolves its cwd and owns the PTY.
// One open terminal, one outstanding read and one keystroke/resize at a time.
function createTerminal(cwd, env) {
  let session, pending, closing
  function active(id) {
    if (!session || id !== session.id) throw new Error('Terminal disconnected')
    return session
  }

  function stop(id) {
    if (id !== undefined && session?.id !== id) return
    if (pending) pending.cancelled = true
    if (!session) return closing
    const {child, done} = session
    session = null
    // Give Blood EOF so it can reap the foreground process group and shell.
    child.stdin.end()
    child.stdout.destroy()
    const timeout = setTimeout(() => {
      if (child.pid && child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
    }, 1000)
    return closing = done.finally(() => clearTimeout(timeout))
  }

  async function start(args, confirm) {
    if (process.platform === 'win32') throw new Error('The Bash terminal is unavailable on Windows')
    if (pending || session || !args || Object.keys(args).length !== 1 ||
        typeof args.key !== 'string' || !/^[0-9a-f]{32}$/.test(args.key)) {
      throw new Error('Terminal unavailable')
    }
    const {key} = args
    pending = { cancelled:false }
    try {
      await closing
      if (pending.cancelled || !await confirm(key) || pending.cancelled) throw new Error('Terminal cancelled')
      const id = randomInt(1, 2 ** 47)
      const child = spawn(path.join(env.BS_BIN, 'terminal'), [], {
        cwd, env, detached:true, stdio:['pipe','pipe','ignore']
      })
      const done = new Promise(resolve => child.once('close', resolve))
      const output = child.stdout.setEncoding('utf8')[Symbol.asyncIterator]()
      session = { id, child, done, output }
      for (const pipe of [child, child.stdin, child.stdout]) pipe.on('error', () => stop(id))
      child.stdin.write(JSON.stringify({key, trust:true}) + '\n')
      return id
    } finally {
      pending = null
    }
  }

  async function read(id) {
    const s = active(id)
    if (s.reading) throw new Error('Terminal read in progress')
    s.reading = true
    try {
      const {done, value} = await s.output.next()
      if (done || s !== session) throw new Error('Terminal disconnected')
      return value
    } catch (error) {
      stop(id)
      throw error
    } finally { s.reading = false }
  }

  async function send(id, packet) {
    const s = active(id)
    if (s.writing) throw new Error('Terminal write in progress')
    s.writing = true
    try {
      await new Promise((resolve, reject) => {
        s.child.stdin.write(packet, err => err ? reject(err) : resolve())
      })
    } catch (error) {
      stop(id)
      throw error
    } finally { s.writing = false }
  }

  function write(id, text) {
    if (typeof text !== 'string' || !text.length || text.length > 32 || Buffer.byteLength(text) > 32) {
      throw new Error('Invalid terminal input')
    }
    const packet = Buffer.alloc(1 + Buffer.byteLength(text))
    packet[0] = packet.write(text, 1)
    return send(id, packet)
  }

  function resize(id, cols, rows) {
    if (!Number.isInteger(cols) || cols < 10 || cols > 500 ||
        !Number.isInteger(rows) || rows < 2 || rows > 200) throw new Error('Invalid terminal size')
    const packet = Buffer.alloc(5)
    packet.writeUInt16BE(cols, 1)
    packet.writeUInt16BE(rows, 3)
    return send(id, packet)
  }
  return {start, read, write, resize, stop}
}

module.exports = { createTerminal }
