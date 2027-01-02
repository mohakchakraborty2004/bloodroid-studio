const { workerOptions, killWorker } = require('./platform.cjs')
const { spawn } = require('node:child_process')

// Read exactly one native packet per pull. Keep at most the unread tail of
// one pipe chunk in addition to the requested access unit. Never skip deltas.
function packets(stdout, arm) {
  const chunks = stdout[Symbol.asyncIterator]()
  let rest
  async function take(bytes) {
    const out = Buffer.allocUnsafeSlow(bytes)
    for (let pos = 0; pos < bytes;) {
      if (!rest?.length) {
        const chunk = await chunks.next()
        if (chunk.done) throw new Error('Mirror disconnected')
        rest = chunk.value
      }
      if (!pos) arm()
      const n = rest.copy(out, pos)
      rest = rest.subarray(n)
      pos += n
    }
    return out
  }
  return async () => {
    const header = await take(9)
    const size = header.readUInt32BE()
    if (!size || size > 8 * 1024 * 1024 || header[4] > 1) throw new Error('Invalid mirror packet')
    const data = await take(size)
    return { data: new Uint8Array(data.buffer), key: header[4] === 1,
      width: header.readUInt16BE(5), height: header.readUInt16BE(7),
      timestamp: Math.floor(performance.now() * 1000) }
  }
}

function createMirror(router, cwd, env, timeout = 10_000) {
  let current, closing, starting = false, sequence = 0

  function stop(id) {
    if (id !== undefined && current?.id !== id) return
    sequence++
    if (!current) return closing
    const { child, timer, done } = current
    current = null
    clearTimeout(timer)
    // Closing the output pipe lets Blood reap its recorder and display
    // probe. Escalate to the entire group if startup or cleanup hangs.
    child.stdout.destroy()
    child.stdin.destroy()
    const kill = setTimeout(() => {
      killWorker(child)
      child.stderr.destroy()
    }, 750)
    return closing = done.finally(() => clearTimeout(kill))
  }

  async function start(args) {
    if (starting || !args || typeof args.key !== 'string' || !/^[a-f0-9]{32}$/.test(args.key) ||
        typeof args.serial !== 'string' || (args.serial !== '@studio' &&
        !/^(?!-)[\w.:%\[\]-]{1,512}$/.test(args.serial))) throw new Error('Invalid mirror request')
    starting = true
    const done = stop()
    const id = sequence
    try {
      await done
      if (id !== sequence) throw new Error('Mirror cancelled')
      const child = spawn(router, ['mirror'], { cwd, env, ...workerOptions })
      const stream = current = { id, child, done: new Promise(resolve => child.once('close', resolve)) }
      function arm() {
        if (stream !== current) throw new Error('Mirror closed')
        clearTimeout(stream.timer)
        stream.timer = setTimeout(() => stop(id), timeout)
      }
      stream.arm = arm
      stream.next = packets(child.stdout, arm)
      arm()
      // Drain stderr even when stdout is backpressured. Keep a short diagnostic.
      stream.error = ''
      child.stderr.setEncoding('utf8').on('data', text => {
        if (stream.error.length < 1024) stream.error += text.slice(0, 1024 - stream.error.length)
      })
      for (const pipe of [child, child.stdin, child.stdout, child.stderr]) {
        pipe.on('error', () => stop(id))
      }
      child.stdin.end(JSON.stringify({ key: args.key, serial: args.serial }))
      return id
    } finally {
      starting = false
    }
  }

  async function read(id) {
    const stream = current
    if (!stream || id !== stream.id) throw new Error('Mirror closed')
    if (stream.busy) throw new Error('Mirror read in progress')
    stream.busy = true
    // screenrecord may emit nothing for minutes when the display is static.
    // Time out only startup, partial packets, and a consumer that stops pulling.
    if (stream.playing) clearTimeout(stream.timer)
    try {
      const packet = await stream.next()
      if (stream !== current) throw new Error('Mirror closed')
      stream.playing = true
      stream.arm()
      return packet
    } catch (error) {
      stop(id)
      throw new Error(stream.error.trim() || error.message)
    } finally {
      stream.busy = false
    }
  }
  return { start, read, stop }
}

module.exports = { createMirror }
