const { workerOptions, killWorker } = require('./platform.cjs')
const { spawn } = require('node:child_process')

// One native Logcat stream at a time. It exists only while the panel is
// visible: the renderer starts it, sends one command at a time and gets one
// framed reply back. Rows are filtered and cut to the visible range in the
// worker, so nothing is buffered here beyond one reply.
function createLogcat(router, cwd, env) {
  let current, closing, starting = false, sequence = 0

  function stop(id) {
    if (id !== undefined && current?.id !== id) return
    sequence++
    if (!current) return closing
    const { child, done, waiting } = current
    current = null
    for (const item of waiting.splice(0)) item.reject(new Error('Logcat closed'))
    // The worker ends its adb processes when its input closes.
    child.stdin.destroy()
    child.stdout.destroy()
    const kill = setTimeout(() => {
      killWorker(child)
      child.stderr.destroy()
    }, 750)
    return closing = done.finally(() => clearTimeout(kill))
  }

  async function start(args) {
    if (starting || !args || typeof args.key !== 'string' || !/^[a-f0-9]{32}$/.test(args.key) ||
        typeof args.serial !== 'string' || (args.serial !== '@studio' &&
        !/^(?!-)[\w.:%\[\]-]{1,512}$/.test(args.serial))) throw new Error('Invalid Logcat request')
    starting = true
    const done = stop()
    const id = sequence
    try {
      await done
      if (id !== sequence) throw new Error('Logcat cancelled')
      const child = spawn(router, ['logcat'], { cwd, ...workerOptions,
        env: { ...env, BS_LOGCAT_KEY: args.key, BS_LOGCAT_SERIAL: args.serial } })
      const stream = current = { id, child, waiting: [], error: '',
        done: new Promise(resolve => child.once('close', resolve)) }
      let rest = Buffer.alloc(0)
      child.stdout.on('data', chunk => {
        rest = rest.length ? Buffer.concat([rest, chunk]) : chunk
        while (rest.length >= 4) {
          const size = rest.readUInt32BE()
          if (size > 4 * 1024 * 1024 || !stream.waiting.length) return stop(id)
          if (rest.length < 4 + size) break
          // The renderer parses the reply. It is passed on as text.
          stream.waiting.shift().resolve(rest.toString('utf8', 4, 4 + size))
          rest = rest.subarray(4 + size)
        }
      })
      child.stderr.setEncoding('utf8').on('data', text => {
        if (stream.error.length < 1024) stream.error += text.slice(0, 1024 - stream.error.length)
      })
      // A worker that exits says why on stderr: wait for it to close rather
      // than report the broken pipe.
      child.stdin.on('error', () => {})
      for (const pipe of [child, child.stdout, child.stderr]) pipe.on('error', () => stop(id))
      child.once('close', () => {
        const error = new Error(stream.error.trim() || 'Logcat stopped')
        for (const item of stream.waiting.splice(0)) item.reject(error)
        if (stream === current) current = null
      })
      return id
    } finally {
      starting = false
    }
  }

  // A held poll may stay unanswered for as long as the device is quiet.
  function send(id, command) {
    const stream = current
    if (!stream || id !== stream.id) return Promise.reject(new Error('Logcat closed'))
    if (typeof command !== 'string' || command.length > 4096 || command[0] !== '{' || /[\n\r]/.test(command) ||
        stream.waiting.length >= 8) return Promise.reject(new Error('Invalid Logcat command'))
    return new Promise((resolve, reject) => {
      stream.waiting.push({ resolve, reject })
      stream.child.stdin.write(command + '\n')
    })
  }
  return { start, send, stop }
}

module.exports = { createLogcat }
