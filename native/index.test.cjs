// Large-project engine contract: stepwise, incremental and persistent
// indexing, folder listings, resumable search and index-backed code actions.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const fs = require('node:fs')
const { join, dirname, resolve } = require('node:path')
const { tmpdir } = require('node:os')

const bin = name => resolve(__dirname, '../build', name)

function project(t) {
  const base = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'index-')))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'project')
  const data = join(base, 'data')
  let session = join(base, 'session')
  for (const dir of [root, data, session]) fs.mkdirSync(dir)
  const write = (path, text) => {
    const file = join(root, path)
    fs.mkdirSync(dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
    return file
  }
  const call = (worker, op, request = {}, env = {}) => JSON.parse(execFileSync(bin(worker), [op], {
    env: { ...process.env, BS_PROJECT: root, BS_SESSION: session, BS_DATA: data, BS_KEY: 'exam', ...env },
    input: JSON.stringify(request), timeout: 30000, maxBuffer: 64 * 1024 * 1024
  }))
  // Repeat the request until the index is complete, as the editor does.
  const index = (env = {}) => {
    let steps = 0, files = -1, result
    do {
      result = call('analysis', 'index', steps ? { progress: true } : {}, env)
      assert.equal(result.error, undefined)
      steps++
      if (result.pending) {
        assert.ok(result.pending.files >= files, 'progress never goes back')
        files = result.pending.files
      }
      assert.ok(steps < 5000)
    } while (result.pending)
    return { steps, result }
  }
  const restart = () => {
    session = join(base, 'session-' + Math.random().toString(16).slice(2))
    fs.mkdirSync(session)
  }
  return { base, root, data, write, call, index, restart }
}

function app(write, modules, perModule) {
  for (let m = 0; m < modules; m++) {
    const dir = `m${m}/src/main`
    for (let i = 0; i < perModule; i++) {
      write(`${dir}/java/com/app/m${m}/Screen${m}x${i}.kt`,
        `package com.app.m${m}\n\nclass Screen${m}x${i} {\n    val title = R.string.title_${m}_${i}\n` +
        `    fun open(): Screen${m}x${(i + 1) % perModule} = Screen${m}x${(i + 1) % perModule}()\n}\n`)
      write(`${dir}/res/values/strings_${i}.xml`,
        `<resources><string name="title_${m}_${i}">T</string></resources>`)
    }
  }
  return modules * perModule * 2
}

test('index advances in bounded steps and matches a single pass', t => {
  const { write, index } = project(t)
  const files = app(write, 4, 15)
  const stepped = index({ BS_INDEX_BATCH: '7' })
  assert.ok(stepped.steps >= files / 2 / 7, 'sources are read a few per step')
  assert.equal(stepped.result.symbols.length, 60)
  assert.deepEqual(stepped.result.diagnostics, [])

  const other = project(t)
  app(other.write, 4, 15)
  const whole = other.index()
  assert.equal(whole.steps, 1)
  assert.deepEqual(whole.result, stepped.result)
})

test('pending responses report progress and keep the previous result', t => {
  const { write, call, index } = project(t)
  app(write, 2, 10)
  const first = call('analysis', 'index', {}, { BS_INDEX_BATCH: '3' })
  assert.deepEqual(first.symbols, [])
  assert.equal(first.pending.phase, 'scan')
  assert.deepEqual(call('analysis', 'index', { progress: true }, { BS_INDEX_BATCH: '3' }).symbols, undefined)
  const done = index().result
  assert.equal(done.symbols.length, 20)

  write('m0/src/main/res/values/extra.xml', '<resources><string name="extra">E</string></resources>')
  write('m1/src/main/res/values/more.xml', '<resources><string name="more">M</string></resources>')
  const during = call('analysis', 'index', {}, { BS_INDEX_BATCH: '1' })
  assert.equal(during.symbols.length, 20, 'earlier symbols stay visible while a pass runs')
  assert.ok(during.pending.total >= 40)
  assert.equal(index().result.symbols.length, 22)
})

test('only changed files are read again', t => {
  const { root, write, index } = project(t)
  const files = app(write, 3, 20)
  const one = { BS_INDEX_BATCH: '1' }
  assert.ok(index(one).steps >= files)
  // With one read allowed per step, a pass that reads nothing only pauses
  // between folders: an unchanged project is verified by stamps alone.
  const verify = index(one).steps
  assert.ok(verify < files / 8, `verification took ${verify} steps`)

  write('m1/src/main/res/values/strings_3.xml', '<resources><string name="renamed">T</string></resources>')
  const edited = index(one)
  assert.ok(edited.steps <= verify + 2, `one edit took ${edited.steps} steps`)
  const names = edited.result.symbols.map(s => s.name)
  assert.ok(names.includes('@string/renamed') && !names.includes('@string/title_1_3'))
  assert.deepEqual(edited.result.diagnostics.map(d => [d.path, d.message]),
    [['m1/src/main/java/com/app/m1/Screen1x3.kt', 'Unresolved resource @string/title_1_3']])

  fs.rmSync(join(root, 'm2'), { recursive: true })
  write('m0/src/main/res/values/new.xml', '<resources><string name="added">T</string></resources>')
  const moved = index(one)
  assert.ok(moved.steps <= verify + 2)
  assert.equal(moved.result.symbols.filter(s => s.path.startsWith('m2/')).length, 0)
  assert.equal(moved.result.symbols.length, 41)
})

test('the index persists across sessions and is private to each project', t => {
  const { root, data, write, index, restart } = project(t)
  app(write, 2, 12)
  const first = index()
  restart()
  const again = index({ BS_INDEX_BATCH: '1' })
  assert.ok(again.steps < 12, 'a new session reuses the stored index')
  assert.deepEqual(again.result, first.result)
  const stores = fs.readdirSync(join(data, 'index'))
  assert.equal(stores.length, 1)
  assert.match(stores[0], /^[0-9a-f]{16}$/)
  const store = join(data, 'index', stores[0])
  assert.ok(!fs.readFileSync(join(store, 'state'), 'utf8').includes('class Screen'))
  for (const fan of fs.readdirSync(join(store, 'd'))) for (const record of fs.readdirSync(join(store, 'd', fan)))
    assert.ok(!fs.readFileSync(join(store, 'd', fan, record), 'utf8').includes('fun open'), 'source text is never stored')

  // The store of a project that no longer exists is removed by the next
  // pass that finds a different set of folders, here another project's first.
  const gone = join(data, 'index', '0123456789abcdef')
  fs.mkdirSync(join(gone, 'd', 'ab'), { recursive: true })
  fs.writeFileSync(join(gone, 'state'), 'bloodroid-index 2\n"/no/such/project"\n0\n""\n0\n0\n0\n0\n1\n0\n')
  fs.writeFileSync(join(gone, 'd', 'ab', 'record'), 'x')
  write('m9/src/main/res/values/new.xml', '<resources><string name="fresh">T</string></resources>')
  assert.equal(index().result.symbols.length, first.result.symbols.length + 1)
  fs.rmSync(join(root, 'm9'), { recursive: true })
  assert.deepEqual(index().result, first.result)
  assert.deepEqual(fs.readdirSync(join(data, 'index')), stores)

  // A damaged store is rebuilt instead of trusted.
  fs.writeFileSync(join(store, 'state'), 'garbage')
  assert.deepEqual(index().result, first.result)
})

test('a second window waits while another one holds the pass', { skip: !fs.existsSync('/usr/bin/flock') }, t => {
  const { data, write, call, index } = project(t)
  app(write, 1, 4)
  index()
  const store = join(data, 'index', fs.readdirSync(join(data, 'index'))[0])
  const { spawn } = require('node:child_process')
  // Hold the store lock the way a running pass does.
  const holder = spawn('flock', ['-x', join(store, 'lock'), 'sleep', '5'], { stdio: 'ignore' })
  t.after(() => holder.kill())
  const started = Date.now()
  let seen
  while (Date.now() - started < 4000 && !seen) {
    const result = call('analysis', 'index')
    if (result.pending) seen = result
  }
  assert.equal(seen.pending.busy, true)
  assert.equal(seen.symbols.length, 4, 'the last complete result is still served')
  holder.kill()
})

test('a store that cannot be written ends the pass with an error', { skip: process.getuid?.() === 0 }, t => {
  const { data, write, call, index } = project(t)
  app(write, 2, 6)
  const first = index().result
  const store = join(data, 'index', fs.readdirSync(join(data, 'index'))[0])
  const stop = () => {
    // The editor repeats pending answers, so one must never come back forever.
    for (let i = 0; i < 20; i++) {
      const result = call('analysis', 'index', i ? { progress: true } : {})
      if (!result.pending) return result
    }
    assert.fail('the pass never ended')
  }

  // The state cannot be replaced, as on a full disk.
  write('m0/src/main/res/values/extra.xml', '<resources><string name="extra">E</string></resources>')
  fs.rmSync(join(store, 'state'))
  fs.mkdirSync(join(store, 'state'))
  assert.match(stop().error, /Cannot write the project index/)
  fs.rmdirSync(join(store, 'state'))
  assert.equal(index().result.symbols.length, first.symbols.length + 1)

  // A read-only store is not mistaken for another window holding the pass.
  write('m1/src/main/res/values/more.xml', '<resources><string name="more">M</string></resources>')
  const modes = [store, join(store, 'lock')].map(path => [path, fs.statSync(path).mode])
  t.after(() => modes.forEach(([path, mode]) => fs.existsSync(path) && fs.chmodSync(path, mode)))
  fs.chmodSync(join(store, 'lock'), 0o400)
  fs.chmodSync(store, 0o500)
  assert.match(stop().error, /Cannot write the project index/)
  modes.forEach(([path, mode]) => fs.chmodSync(path, mode))
  assert.equal(index().result.symbols.length, first.symbols.length + 2)
})

test('without a data folder the index lives in the session', t => {
  const { base, write, call } = project(t)
  app(write, 1, 3)
  const result = call('analysis', 'index', {}, { BS_DATA: '' })
  assert.equal(result.symbols.length, 3)
  assert.ok(fs.existsSync(join(base, 'session', 'index')))
})

test('build output and dependency folders are skipped by default', t => {
  const { write, call, index } = project(t)
  const res = name => `<resources><string name="${name}">T</string></resources>`
  write('app/src/main/res/values/a.xml', res('kept'))
  for (const dir of ['build', '.gradle', 'node_modules', '.idea', 'dist', 'out', 'target', 'bin'])
    write(`app/${dir}/res/values/x.xml`, res('skipped_' + dir.replace('.', '')))
  write('app/src/main/java/out/Inside.kt', 'package out\nclass Inside')
  write('tools/generated/res/values/g.xml', res('listed_only'))
  const listed = call('workspace', 'info').files
  assert.deepEqual(listed, ['app/src/main/java/out/Inside.kt', 'app/src/main/res/values/a.xml',
    'tools/generated/res/values/g.xml'])
  assert.deepEqual(index().result.symbols.map(s => s.name), ['@string/kept'])
  assert.deepEqual(call('analysis', 'search', { query: 'string name' }).hits.map(h => h.path),
    ['app/src/main/res/values/a.xml', 'tools/generated/res/values/g.xml'])

  // .bloodroidignore hides folders by name or path, and "!" lists one again.
  write('.bloodroidignore', '# comment\ntools\n!out\napp/src/main/res\n')
  assert.deepEqual(call('workspace', 'info').files,
    ['app/out/res/values/x.xml', 'app/src/main/java/out/Inside.kt'])
  assert.deepEqual(index().result.symbols, [])
})

test('huge results are capped and stay searchable', t => {
  const { write, call, index } = project(t)
  app(write, 2, 20)
  write('m0/src/main/java/com/app/m0/Broken.kt', 'val a = R.string.missing_one\nval b = R.string.missing_two\nval c = R.string.missing_three')
  const env = { BS_INDEX_SYMBOLS: '5', BS_INDEX_PROBLEMS: '2' }
  const { result } = index(env)
  assert.equal(result.symbols.length, 5)
  assert.equal(result.diagnostics.length, 2)
  assert.equal(result.truncated, true)
  assert.deepEqual(result.total, { symbols: 40, diagnostics: 3 })
  const found = call('analysis', 'index', { query: 'TITLE_1_19' })
  assert.deepEqual(found.symbols.map(s => [s.path, s.name]),
    [['m1/src/main/res/values/strings_19.xml', '@string/title_1_19']])
  assert.equal(call('analysis', 'index', { query: 'title_' }).symbols.length, 40)
  assert.deepEqual(call('analysis', 'index', { query: 'absent' }).symbols, [])
})

test('search continues from a cursor and finds the same matches', t => {
  const { write, call } = project(t)
  app(write, 5, 12)
  const whole = call('analysis', 'search', { query: 'fun open' })
  assert.equal(whole.hits.length, 60)
  assert.equal(whole.next, undefined)
  const hits = []
  let cursor, steps = 0
  do {
    const step = call('analysis', 'search',
      { query: 'fun open', ...(cursor ? { cursor, found: hits.length } : {}) }, { BS_SEARCH_BATCH: '10' })
    hits.push(...step.hits)
    cursor = step.next
    steps++
  } while (cursor)
  assert.ok(steps >= 5)
  assert.deepEqual(hits, whole.hits)

  // The 200-match limit holds across steps, and unsaved text still wins.
  let total = 0, next
  do {
    const step = call('analysis', 'search',
      { query: 'a', ...(next ? { cursor: next, found: total } : {}) }, { BS_SEARCH_BATCH: '10' })
    total += step.hits.length
    next = step.next
  } while (next)
  assert.equal(total, 200)
  const path = 'm3/src/main/java/com/app/m3/Screen3x4.kt'
  const edited = call('analysis', 'search', { query: 'fun open', edits: { [path]: 'class Screen3x4' } })
  assert.equal(edited.hits.length, 59)
})

test('code actions use the index once a project exceeds the listing limit', t => {
  const { write, call, index } = project(t)
  app(write, 3, 10)
  const path = 'm0/src/main/java/com/app/m0/Home.kt'
  const source = 'package com.app.m0\n\nimport com.app.m1.Screen1x2\n\nclass Home {\n' +
    '    val next = Screen1x2()\n    val here = Screen0x5()\n    val far: Screen2x\n}\n'
  write(path, source)
  index()
  const large = { BS_EAGER_FILES: '5' }
  const code = (request, env) => call('analysis', 'code', { path, ...request }, env)
  assert.equal(call('workspace', 'info', {}, large).partial, true)

  for (const word of ['Screen1x2()', 'Screen0x5()']) {
    const offset = source.indexOf(word) + 3
    for (const action of ['definition', 'references']) {
      const eager = code({ action, offset })
      assert.ok(eager.locations.length >= 1, action)
      assert.deepEqual(code({ action, offset }, large), eager, `${action} at ${word}`)
    }
  }
  const offset = source.indexOf('Screen2x') + 8
  const eager = code({ action: 'complete', offset })
  const items = code({ action: 'complete', offset }, large).items
  assert.equal(eager.items.length, 10)
  assert.deepEqual(items.map(i => i.qualified).sort(), eager.items.map(i => i.qualified).sort())
  assert.ok(items.every(i => i.importEdit), 'other packages are offered with an import')

  // Unsaved text of the active file and of other files is honored.
  const fresh = source.replace('val far: Screen2x', 'val far = Fresh()')
  const edits = { [path]: fresh, 'm1/src/main/java/com/app/m1/Fresh.kt': 'package com.app.m1\nclass Fresh' }
  write('m1/src/main/java/com/app/m1/Fresh.kt', '')
  const fix = code({ action: 'diagnostics', edits }, large).diagnostics
  assert.deepEqual(fix.map(d => d.message), ['Import com.app.m1.Fresh'])

  const rename = code({ action: 'rename', offset: source.indexOf('Screen1x2()') + 3, newName: 'Renamed' }, large)
  assert.deepEqual(rename, code({ action: 'rename', offset: source.indexOf('Screen1x2()') + 3, newName: 'Renamed' }))
  assert.deepEqual([...new Set(rename.changes.map(c => c.path))].sort(), [
    'm0/src/main/java/com/app/m0/Home.kt', 'm1/src/main/java/com/app/m1/Screen1x1.kt',
    'm1/src/main/java/com/app/m1/Screen1x2.kt'])

  const symbols = call('analysis', 'code', { action: 'symbols', query: 'screen2x7' }, large).symbols
  assert.deepEqual(symbols.map(s => [s.name, s.kind, s.path]),
    [['Screen2x7', 'class', 'm2/src/main/java/com/app/m2/Screen2x7.kt']])
})

test('a memory ceiling below the worker footprint forces resumable indexing', t => {
  const { write, index } = project(t)
  app(write, 1, 4)
  const stepped = index({ BS_INDEX_MEMORY_MB: '1' })
  assert.ok(stepped.steps > 1, 'the ceiling splits the pass')
  assert.equal(stepped.result.symbols.length, 4)
  assert.deepEqual(stepped.result.diagnostics, [])
})

test('a step stays within its memory ceiling', { skip: !fs.existsSync('/usr/bin/time') }, t => {
  const { base, root, data, write } = project(t)
  const body = Array.from({ length: 120 }, (_, i) => `    fun f${i}(a: Int, b: Int): Int { val s = a + b * ${i}; return s }`).join('\n')
  for (let i = 0; i < 600; i++) write(`app/src/main/java/com/app/p${i % 20}/C${i}.kt`, `package com.app.p${i % 20}\nclass C${i} {\n${body}\n}\n`)
  const report = join(base, 'rss')
  let peak = 0, steps = 0, done = false
  while (!done) {
    const darwin = process.platform === 'darwin'
    const options = darwin ? ['-l'] : ['-f', '%M', '-o', report]
    const result = spawnSync('/usr/bin/time', [...options, bin('analysis'), 'index'], {
      env: { ...process.env, BS_PROJECT: root, BS_SESSION: join(base, 'session'), BS_DATA: data, BS_KEY: 'exam',
        BS_INDEX_MEMORY_MB: '32' },
      input: '{"progress":true}', maxBuffer: 64 * 1024 * 1024
    })
    assert.ifError(result.error)
    assert.equal(result.status, 0, result.stderr.toString())
    done = !JSON.parse(result.stdout).pending
    // Darwin reports bytes on stderr. GNU time writes KiB to the report.
    const kib = darwin ? Number(/(\d+)\s+maximum resident set size/.exec(result.stderr)?.[1]) / 1024
      : Number(fs.readFileSync(report, 'utf8').trim().split('\n').pop())
    assert.ok(kib > 0, 'expected a peak RSS measurement')
    peak = Math.max(peak, kib)
    assert.ok(++steps < 2000)
  }
  // A worker that reuses scratch memory may finish below the limit in a single pass.
  assert.ok(steps > 1 || peak < 32 * 1024, `single pass used ${peak} KiB`)
  // One file may be read past the ceiling before the step yields.
  assert.ok(peak < 48 * 1024, `peak ${peak} KiB`)
})
