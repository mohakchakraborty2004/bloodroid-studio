// Logcat panel. Loaded the first time the panel is opened.
//
// The native worker keeps the log, evaluates the filter and answers with the
// rows that are on screen, so this file holds one screen of rows and draws
// one screen of elements however long the log is. A poll that has nothing
// new is held by the worker: an idle device costs no work here either.
const rowHeight = 18
// Browsers stop laying out beyond some tens of millions of pixels. A longer
// list keeps this height and scrolls proportionally.
const maxHeight = 8000000
const frame = /\(([\w$-]+\.(?:kt|kts|java)):(\d+)\)/g
const levels = {V:'Verbose', D:'Debug', I:'Info', W:'Warn', E:'Error', F:'Assert'}

export function createLogcat({api, node, button, warn, getProject, getSerial, getDevices, openFrame, canOpen}) {
  const host = window.bloodroid
  let root, view, spacer, sheet, rows = [], query, saved, pick, state, detail, pauseButton, followButton
  let stream = null, session = 0, serial = '', filters = [], typing
  // What was cleared stays cleared when the panel is opened again.
  const cleared = new Map()
  let text = '', paused = false

  function fresh() {
    return {id:null, v:-1, e:-1, base:0, end:0, first:0, follow:true, from:0, lines:[], status:null,
      dirty:true, held:false, waking:false, expected:-1, selected:-1}
  }

  async function send(s, command) {
    return JSON.parse(await host.logcatSend(s.id, JSON.stringify(command)))
  }

  function devices() {
    const ready = getDevices().filter(d => d.state === 'device')
    const wanted = ready.some(d => d.serial === serial) ? serial
      : ready.some(d => d.serial === getSerial()) ? getSerial() : ready.length === 1 ? ready[0].serial : ''
    pick.replaceChildren(...ready.map(d => new Option(d.model ? d.model + ' · ' + d.serial : d.serial, d.serial)))
    if (!wanted) pick.prepend(new Option(ready.length ? 'Select device' : 'No device', ''))
    pick.value = wanted
    return wanted
  }

  function visible() { return Math.min(128, Math.ceil(view.clientHeight / rowHeight) + 1) }

  // Start, restart or stop the stream to match what is on screen.
  async function connect() {
    if (!root) return
    const wanted = root.isConnected && !document.hidden && getProject()?.root ? devices() : ''
    if (stream && wanted === serial && stream.key === getProject()?.key) return
    disconnect()
    serial = wanted
    if (!wanted) {
      draw()
      return note(getProject()?.root ? 'Connect a phone with USB debugging to read its log.' : 'Open a project to read device logs.')
    }
    const id = ++session, s = stream = fresh()
    s.key = getProject().key
    note('Connecting…')
    try {
      s.id = await host.logcatStart({key:s.key, serial:wanted})
      if (id !== session) return host.logcatStop(s.id)
      const since = cleared.get(wanted)
      const reply = await send(s, {op:'open', query:text, paused, ...(since ? {since} : {})})
      if (reply.error && !reply.at) throw new Error(reply.error)
      problem(reply.error ? reply : null)
      await pump(s, id)
    } catch (error) {
      if (id !== session) return
      stream = null
      note(error.message === 'Logcat closed' ? 'Logcat stopped.' : error.message)
    }
  }

  function disconnect() {
    session++
    if (stream?.id != null) host.logcatStop(stream.id)
    clearTimeout(restore)
    shown = null
    held = 0
    stream = null
  }

  // One request at a time. Nothing is asked while the last answer still
  // describes the screen: that poll waits in the worker until rows change.
  async function pump(s, id) {
    while (id === session) {
      const wait = !s.dirty
      s.dirty = false
      s.held = wait
      const reply = await send(s, {op:'poll', seen:wait ? s.v : -1, wait, tail:s.follow, from:s.first, count:visible()})
      s.held = false
      if (id !== session) return
      if (reply.error) throw new Error(reply.error)
      apply(s, reply)
      // At most about ten updates a second while the device is busy.
      if (!s.dirty) await new Promise(done => setTimeout(done, 90))
    }
  }

  // The view changed: ask again now, releasing a poll that is being held.
  function kick() {
    const s = stream
    if (!s) return
    s.dirty = true
    if (s.held && !s.waking) {
      s.waking = true
      send(s, {op:'wake'}).catch(() => {}).finally(() => { s.waking = false })
    }
  }

  function apply(s, reply) {
    if (reply.e !== s.e) {
      // Another filter, or a cleared log: rows are numbered from zero again.
      s.e = reply.e
      s.follow = true
      s.selected = -1
      close()
    }
    s.v = reply.v
    s.base = reply.base
    s.end = reply.end
    s.status = reply
    if (reply.rows) {
      s.from = reply.from
      s.lines = reply.rows
      if (s.follow) s.first = Math.max(s.base, s.end - Math.max(1, visible() - 1))
    }
    if (s.first < s.base) { s.first = s.base; s.dirty = true }
    draw()
  }

  function total(s) { return s.end - s.base }
  function scaled(s) { return total(s) * rowHeight > maxHeight }

  function draw() {
    const s = stream
    const count = s ? total(s) : 0
    spacer.style.height = Math.min(count * rowHeight, maxHeight) + 'px'
    const need = s ? visible() : 0
    while (rows.length < need) rows.push(sheet.appendChild(line()))
    while (rows.length > need) rows.pop().remove()
    if (!s) return
    // Keep the scroll bar where the first row is.
    const most = Math.max(0, view.scrollHeight - view.clientHeight)
    const top = s.follow ? most : scaled(s)
      ? Math.round((s.first - s.base) / Math.max(1, count - (need - 1)) * most)
      : Math.min(most, (s.first - s.base) * rowHeight)
    if (Math.abs(view.scrollTop - top) > 1) {
      s.expected = top
      view.scrollTop = top
    }
    const start = s.follow ? Math.max(s.base, s.end - (need - 1)) : s.first
    // Following: the last row sits on the bottom edge. A list too long to
    // lay out at full height is drawn where the viewport is.
    const height = Math.min(count * rowHeight, maxHeight)
    const offset = s.follow ? Math.max(0, height - (s.end - start) * rowHeight)
      : scaled(s) ? view.scrollTop : (start - s.base) * rowHeight
    sheet.style.transform = 'translateY(' + offset + 'px)'
    for (let i = 0; i < rows.length; i++) fill(rows[i], s, start + i)
    followButton.classList.toggle('active', s.follow)
    summary(s)
  }

  function line() {
    const el = node('div', '', 'lc-row')
    for (const name of ['time', 'ids', 'tag', 'proc', 'level', 'text']) el.append(node('span', '', 'lc-' + name))
    return el
  }

  // Text with the stack frames of this project as links.
  function message(target, value, linked) {
    target.replaceChildren()
    let last = 0
    if (linked) {
      for (const match of value.matchAll(frame)) {
        const before = value.slice(0, match.index)
        const type = /([\w$.]+)\.[\w$<>]+$/.exec(before)?.[1] || ''
        if (!canOpen(match[1], type)) continue
        target.append(value.slice(last, match.index + 1))
        const link = node('a', match[1] + ':' + match[2], 'lc-frame')
        link.dataset.file = match[1]
        link.dataset.type = type
        link.dataset.line = match[2]
        link.title = 'Open ' + match[1] + ' at line ' + match[2]
        target.append(link)
        last = match.index + match[0].length - 1
      }
    }
    target.append(value.slice(last))
  }

  function fill(el, s, row) {
    const data = row >= s.from && row < s.from + s.lines.length && row < s.end ? s.lines[row - s.from] : null
    const cells = el.children
    el.dataset.row = data ? row : ''
    // A row without data takes no room, so the list never scrolls past its end.
    el.hidden = !data
    if (!data) return
    const [index, flags, level] = data
    const head = data.length > 4
    el.className = 'lc-row lc-' + level + (flags & 1 ? ' lc-crash' : '') + (index ? ' lc-more' : '') +
      (row === s.selected ? ' lc-selected' : '')
    cells[0].textContent = head ? data[3] : ''
    cells[1].textContent = head ? data[4] + '-' + data[5] : ''
    cells[2].textContent = head ? data[6] : ''
    cells[3].textContent = head ? data[7] : ''
    cells[4].textContent = head ? level : ''
    cells[2].title = head ? data[6] : ''
    cells[3].title = head ? data[7] : ''
    const value = data[head ? 8 : 3]
    message(cells[5], flags & 8 ? value + '…' : value, flags & 3)
  }

  let shown = null, held = 0, restore = 0

  function summary(s) {
    const r = s.status
    if (!r) return
    shown = s
    paused = r.state === 'paused'
    pauseButton.textContent = paused || r.state === 'ended' ? 'Resume' : 'Pause'
    if (performance.now() < held) return
    const parts = [r.hits === r.entries ? r.entries + ' entries' : r.hits + ' of ' + r.entries + ' entries']
    if (r.dropped) parts.push(r.dropped + ' older dropped')
    if (r.crashes) parts.push(r.crashes + (r.crashes === 1 ? ' crash' : ' crashes'))
    if (r.mine) parts.push('mine = ' + r.mine)
    else if (/(^|[\s(|&-])package[:=~]*:mine\b/.test(text)) parts.push('mine = unknown, build the app first')
    if (r.state === 'paused') parts.push('Paused')
    if (r.state === 'waiting' || r.state === 'ended') parts.push(r.note || 'Stopped')
    state.textContent = parts.join(' · ')
    state.classList.toggle('red', r.state === 'ended' || r.state === 'waiting')
  }

  // A short answer to a button stays readable; the counts return after it.
  function brief(value) {
    note(value)
    held = performance.now() + 2000
    clearTimeout(restore)
    restore = setTimeout(() => { held = 0; if (shown) summary(shown) }, 2000)
  }

  function note(value) {
    state.textContent = value
    state.classList.remove('red')
  }

  function problem(reply) {
    query.classList.toggle('invalid', !!reply)
    query.title = reply ? reply.error + ' (at ' + (reply.at + 1) + ')' : 'Filter, for example: package:mine level:warn tag:Foo -tag~:^Gms message:"timed out"'
    if (reply) note(reply.error + ' at character ' + (reply.at + 1))
  }

  async function command(body) {
    const s = stream
    if (!s || s.id == null) return null
    try {
      const reply = await send(s, body)
      if (s !== stream) return null
      if (reply.v !== undefined) { s.status = reply; s.v = -1 }
      kick()
      return reply
    } catch (error) {
      if (s === stream) warn(error)
      return null
    }
  }

  async function filter() {
    clearTimeout(typing)
    text = query.value.trim()
    const reply = await command({op:'filter', query:text})
    if (reply) problem(reply.error ? reply : null)
    choose()
  }

  function scrolled() {
    const s = stream
    if (!s) return
    if (s.expected >= 0 && Math.abs(view.scrollTop - s.expected) <= 1) { s.expected = -1; return }
    s.expected = -1
    const most = Math.max(0, view.scrollHeight - view.clientHeight)
    const need = visible()
    s.follow = view.scrollTop >= most - 2
    s.first = s.follow ? Math.max(s.base, s.end - (need - 1)) : s.base + (scaled(s)
      ? Math.round(view.scrollTop / Math.max(1, most) * Math.max(0, total(s) - (need - 1)))
      : Math.floor(view.scrollTop / rowHeight))
    draw()
    if (s.first < s.from || s.first + need > s.from + s.lines.length) kick()
  }

  function show(row) {
    const s = stream
    if (!s || row < 0) return
    s.follow = false
    s.first = Math.max(s.base, Math.min(row - 2, s.end - 1))
    s.selected = row
    draw()
    kick()
  }

  async function crash(back) {
    const s = stream
    if (!s) return
    const from = s.selected >= 0 ? s.selected : s.follow ? (back ? s.end : s.base - 1) : s.first + (back ? 0 : 2)
    const reply = await command({op:'crash', row:from, back})
    if (!reply) return
    if (reply.row < 0) return brief(back ? 'No earlier crash.' : 'No later crash.')
    show(reply.row)
  }

  function close() {
    detail.hidden = true
    detail.replaceChildren()
  }

  async function open(row) {
    const s = stream
    const reply = await command({op:'entry', row})
    if (!reply || reply.error || s !== stream) return
    s.selected = reply.row
    const [time, pid, tid, tag, process] = reply.head
    const title = node('div', '', 'lc-detail-head')
    title.append(node('b', (levels[reply.level] || reply.level) + ' · ' + tag),
      node('span', [time, 'pid ' + pid, 'tid ' + tid, process].filter(Boolean).join(' · ')),
      button('Close', close, 'secondary'))
    const body = node('pre', '', 'lc-detail-text lc-' + reply.level)
    message(body, reply.text, true)
    detail.replaceChildren(title, body)
    if (reply.flags & 4) detail.append(node('div', 'This entry was longer than 8 KiB. The rest was not kept.', 'hint'))
    detail.hidden = false
    draw()
  }

  function clicked(event) {
    const link = event.target.closest('.lc-frame')
    if (link) return openFrame(link.dataset.file, link.dataset.type, Number(link.dataset.line))
    if (String(getSelection())) return
    const row = event.target.closest('.lc-row')?.dataset.row
    if (row) open(Number(row))
  }

  // Saved filters are shared by all projects.
  function choose() {
    const match = filters.find(f => f.query === text)
    saved.replaceChildren(new Option('Saved filters', ''), ...filters.map(f => new Option(f.name, f.query)),
      new Option(match ? 'Remove “' + match.name + '”' : 'Save this filter…', match ? '\u0000remove' : '\u0000save'))
    saved.value = match ? match.query : ''
    saved.lastChild.disabled = !match && !text
  }

  async function store(next) {
    try {
      filters = (await api('logcatFilters', {action:'save', filters:next})).filters
    } catch (error) { warn(error) }
    choose()
  }

  function picked() {
    const value = saved.value
    if (value === '\u0000remove') return store(filters.filter(f => f.query !== text))
    if (value === '\u0000save') {
      choose()
      const name = node('input')
      name.placeholder = 'Name this filter, then press Enter'
      name.maxLength = 64
      name.className = 'lc-name'
      // Removing a focused field blurs it, which must not remove it again.
      const done = () => { name.onblur = null; name.remove() }
      name.onkeydown = event => {
        if (event.key === 'Escape') return done()
        if (event.key !== 'Enter' || !name.value.trim()) return
        const item = {name:name.value.trim(), query:text.slice(0, 512)}
        done()
        store([...filters.filter(f => f.name !== item.name), item].slice(-32))
      }
      name.onblur = done
      saved.after(name)
      return name.focus()
    }
    if (!value) return
    query.value = value
    filter()
  }

  function build() {
    root = node('div', '', 'logcat')
    const bar = node('div', '', 'lc-bar')
    pick = node('select')
    pick.title = 'Device'
    pick.setAttribute('aria-label', 'Logcat device')
    pick.onchange = () => { serial = pick.value; disconnect(); connect() }
    query = node('input')
    query.type = 'search'
    query.spellcheck = false
    query.placeholder = 'package:mine level:warn tag:Foo'
    query.setAttribute('aria-label', 'Logcat filter')
    query.value = text
    query.oninput = () => { clearTimeout(typing); typing = setTimeout(filter, 250) }
    query.onkeydown = event => { if (event.key === 'Enter') filter() }
    saved = node('select')
    saved.setAttribute('aria-label', 'Saved Logcat filters')
    saved.onchange = picked
    pauseButton = button('Pause', async () => {
      const resume = paused || stream?.status?.state === 'ended'
      paused = !resume
      if (!stream) return connect()
      await command({op:'pause', on:!resume})
    }, 'secondary')
    followButton = button('Follow', () => {
      const s = stream
      if (!s) return
      s.follow = true
      s.selected = -1
      draw()
      kick()
    }, 'secondary')
    followButton.title = 'Scroll to the newest entry and stay there'
    state = node('span', '', 'lc-state')
    bar.append(pick, query, saved, pauseButton,
      button('Clear', async () => {
        const last = stream?.status?.last
        if (last) cleared.set(serial, last)
        close()
        await command({op:'clear'})
      }, 'secondary'),
      followButton,
      button('↑ Crash', () => crash(true), 'secondary'), button('↓ Crash', () => crash(false), 'secondary'), state)
    const body = node('div', '', 'lc-body')
    view = node('div', '', 'lc-view')
    view.tabIndex = 0
    spacer = node('div', '', 'lc-spacer')
    sheet = node('div', '', 'lc-sheet')
    view.append(spacer, sheet)
    view.onscroll = scrolled
    view.onclick = clicked
    detail = node('div', '', 'lc-detail')
    detail.hidden = true
    detail.onclick = event => {
      const link = event.target.closest('.lc-frame')
      if (link) openFrame(link.dataset.file, link.dataset.type, Number(link.dataset.line))
    }
    body.append(view, detail)
    root.append(bar, body)
    new ResizeObserver(() => { if (stream) { draw(); kick() } }).observe(view)
    document.addEventListener('visibilitychange', connect)
    // A minimized window may not count as hidden. Its stream is stopped all the same.
    window.addEventListener('focus', connect)
    problem(null)
  }

  function mount(output) {
    if (!root) build()
    rows = []
    sheet.replaceChildren()
    output.classList.add('lc-host')
    output.append(root)
    choose()
    api('logcatFilters', {action:'list'}).then(reply => { filters = reply.filters; choose() }).catch(() => {})
    connect()
  }

  // The panel was closed or replaced: nothing keeps reading the device.
  function unmount(output) {
    output.classList.remove('lc-host')
    root?.remove()
    disconnect()
  }

  return {mount, unmount, refresh:connect}
}
