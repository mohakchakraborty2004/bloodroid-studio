// Local TERM=dumb console. Never interpret output as markup, links, clipboard
// actions, terminal replies, or input. Escape sequences may straddle reads.
function transcript() {
  const history = []
  let line = [], column = 0, state = '', bytes = 0
  function newline() {
    const text = line.join('') + '\n'
    history.push(text)
    bytes += text.length
    while (bytes > 65536 || history.length > 1000) bytes -= history.shift().length
    line = []
    column = 0
  }
  function append(data) {
    for (const ch of data) {
      if (state === 'string' || state === 'end') {
        if (ch === '\x07' || ch === '\x9c' || (state === 'end' && ch === '\\')) state = ''
        else state = ch === '\x1b' ? 'end' : 'string'
      } else if (ch === '\x1b') state = 'escape'
      else if (state === 'escape') {
        state = ch === '[' ? 'csi' : ']PX^_'.includes(ch) ? 'string' : ''
      } else if (state === 'csi') {
        if (ch >= '@' && ch <= '~') {
          if (ch === 'K') line.length = column
          state = ''
        }
      } else if (ch === '\n') newline()
      else if (ch === '\r') column = 0
      else if (ch === '\b') column = Math.max(0, column - 1)
      else if (ch === '\t') {
        do { line[column++] = ' ' } while (column % 8)
      } else if (!/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(ch)) line[column++] = ch
      if (line.length >= 4096) newline()
    }
  }
  return {append, render(before, after) {
    before.textContent = history.join('') + line.slice(0, column).join('')
    after.textContent = line.slice(column).join('')
  }}
}

const special = new Map(Object.entries({
  Enter:'\r', Tab:'\t', Escape:'\x1b', Backspace:'\x7f', Delete:'\x1b[3~',
  ArrowUp:'\x1b[A', ArrowDown:'\x1b[B', ArrowRight:'\x1b[C', ArrowLeft:'\x1b[D',
  Home:'\x01', End:'\x05'
}))

function keystroke(e, posix) {
  if (e.metaKey || e.isComposing || (e.shiftKey && e.key === 'Insert')) return
  // Keep AltGr (Ctrl+Alt), modifier-only events and paste shortcuts out of the terminal.
  if (e.altKey) {
    if (posix && !e.ctrlKey && /^[^\p{C}]$/u.test(e.key)) return '\x1b' + e.key
    return
  }
  if (e.ctrlKey) {
    if (/^[a-z]$/i.test(e.key) && !e.shiftKey && e.key.toLowerCase() !== 'v')
      return String.fromCharCode(e.key.toUpperCase().charCodeAt(0) - 64)
    return
  }
  if (posix && e.shiftKey && e.key === 'Tab') return '\x1b[Z'
  if (special.has(e.key)) return special.get(e.key)
  if (/^[^\p{C}]$/u.test(e.key)) return e.key
}

export function createTerminal({node, button, warn, getProject}) {
  const api = window.bloodroid
  const posix = api.platform !== 'win32'
  const leave = posix ? 'F6' : 'Shift+Tab'
  const root = node('section', '', 'local-terminal')
  const actions = node('div', '', 'actions')
  const start = button('Open terminal', launch, 'primary')
  const close = button('Close terminal', () => reset())
  const status = node('span', '', 'hint')
  status.setAttribute('role', 'status')
  const consoleView = node('pre')
  consoleView.tabIndex = 0
  consoleView.setAttribute('aria-label', `Local terminal. Type commands here. Ctrl+C interrupts. ${leave} leaves the terminal.`)
  const before = node('span'), after = node('span'), caret = node('span', '', 'terminal-caret')
  const measure = node('span', 'M', 'terminal-measure')
  consoleView.append(before, caret, after, measure)
  actions.append(start, close, status)
  root.append(actions, consoleView)

  let session
  const observer = new ResizeObserver(resize)
  function current(s) { return s && session === s && s.key === getProject()?.key }
  function stop(id) {
    if (id != null) api.terminalStop(id).catch(() => {})
  }
  function reset(message = 'Only open a shell in a project you trust.') {
    const old = session
    session = null
    observer.disconnect()
    stop(old?.id)
    before.textContent = after.textContent = ''
    status.textContent = message
    close.hidden = consoleView.hidden = true
    start.disabled = start.hidden = false
  }

  async function launch(event) {
    const project = getProject()
    if (!event.isTrusted || session || !project?.root || !project.key || !start.isConnected) return
    const s = session = {key:project.key, log:transcript(), queue:[]}
    start.disabled = true
    status.textContent = 'Waiting for confirmation…'
    try {
      const id = await api.terminalStart({key:s.key})
      if (!current(s)) return stop(id)
      s.id = id
      start.hidden = true
      close.hidden = consoleView.hidden = false
      status.textContent = `Local ${posix ? 'Bash' : 'cmd.exe'} · Ctrl+C interrupts · ${leave} leaves · Paste disabled`
      observer.observe(consoleView)
      resize()
      consoleView.focus()
      while (current(s)) {
        const data = await api.terminalRead(id)
        if (!current(s)) return
        s.log.append(data)
        // Bound rendering and let the stream apply backpressure to noisy jobs.
        await new Promise(requestAnimationFrame)
        if (current(s) && root.isConnected) draw(s)
      }
    } catch (error) {
      if (!current(s)) return
      if (s.id == null) {
        reset()
        warn(error)
      } else {
        observer.disconnect()
        stop(s.id)
        s.id = null
        status.textContent = 'Terminal disconnected.'
      }
    }
  }

  function draw(s) {
    const follow = consoleView.scrollHeight - consoleView.scrollTop <= consoleView.clientHeight + 4
    s.log.render(before, after)
    if (follow) consoleView.scrollTop = consoleView.scrollHeight
  }

  async function drain(s) {
    if (s.writing) return
    s.writing = true
    try {
      while (current(s) && s.id != null && (s.size || s.queue.length)) {
        if (s.size) {
          const size = s.size
          s.size = null
          await api.terminalResize(s.id, ...size)
        } else await api.terminalWrite(s.id, s.queue.shift())
      }
    } catch (error) {
      if (current(s)) {
        reset()
        warn(error)
      }
    } finally { s.writing = false }
  }

  function resize() {
    const s = session
    if (!current(s) || s.id == null || !consoleView.clientWidth) return
    const {width, height} = measure.getBoundingClientRect()
    if (!width || !height) return
    s.size = [Math.max(10, Math.min(500, Math.floor(consoleView.clientWidth / width))),
      Math.max(2, Math.min(200, Math.floor(consoleView.clientHeight / height)))]
    drain(s)
  }

  consoleView.onkeydown = event => {
    event.stopPropagation()
    if (!posix && event.shiftKey && event.key === 'Tab') return
    event.preventDefault()
    const s = session
    if (!event.isTrusted || !current(s) || s.id == null || document.activeElement !== consoleView) return
    if (posix && event.key === 'F6' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      close.focus()
      return
    }
    const key = keystroke(event, posix)
    if (!key) return
    if (s.queue.length >= 128) return reset('Terminal closed because input stalled.')
    s.queue.push(key)
    drain(s)
  }
  for (const type of ['paste', 'drop', 'dragover', 'beforeinput']) {
    root.addEventListener(type, event => { event.preventDefault(); event.stopPropagation() })
  }
  window.addEventListener('pagehide', () => reset())
  reset()
  return {reset, mount(output) {
    if (!current(session)) reset()
    output.replaceChildren(root)
    if (session?.id != null) {
      draw(session)
      consoleView.focus()
    }
  }}
}
