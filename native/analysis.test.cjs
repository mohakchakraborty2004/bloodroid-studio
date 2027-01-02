// Direct worker contract tests. No running desktop or Android SDK required.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { resolve } = require('node:path')

function call(op, request, env = {}) {
  const stdout = execFileSync(resolve(__dirname, '../build/analysis'), [op], {
    env: { ...process.env, BS_PROJECT: '', BS_SESSION: '', ...env },
    input: JSON.stringify(request), timeout: 12000, maxBuffer: 32 * 1024 * 1024
  })
  return JSON.parse(stdout)
}

test('plain and escaped JSON documents produce the same token ranges', () => {
  const plain = call('analyze', {path:'A.java', text:'class Café {}'})
  const escaped = execFileSync(resolve(__dirname, '../build/analysis'), ['analyze'], {
    input: String.raw`{"path":"A.java","text":"cl\u0061ss Caf\u00e9 {}"}`
  })
  assert.equal(plain.tokens[0].kind, 'keyword')
  assert.deepEqual(JSON.parse(escaped), plain)
})

test('UTF-16 token ranges and symbol positions', () => {
  const text = '/* 🌻 */ fun café() { println("}") }'
  const result = call('analyze', { path: 'Main.kt', text })
  assert.deepEqual(result.tokens[1], { kind: 'keyword', start: 9, end: 12 })
  assert.deepEqual(result.symbols, [{ line: 1, column: 14, kind: 'symbol', name: 'café' }])
  assert.deepEqual(result.diagnostics, [])
  const t = result.tokens.at(-1)
  assert.equal(text.slice(t.start, t.end), '"}"')
})

test('incomplete code, diagnostic order and response limits', () => {
  const analyze = text => call('analyze', { path: 'App.java', text })
  const broken = analyze('class A {\n String x = "unfinished\n')
  assert.deepEqual(broken.diagnostics.map(d => d.line), [2, 1])
  assert.equal(analyze('}'.repeat(500)).diagnostics.length, 100)
  assert.equal(analyze('class A {}\n'.repeat(600)).symbols.length, 500)
  assert.match(analyze('x'.repeat(524289)).error, /512 KiB/)
})

test('Android XML validation keeps partial symbols and reports UTF-16 columns', () => {
  const analyze = text => call('analyze', { path: 'page.xml', text })
  const broken = analyze('<View>\n  😀</Other>')
  assert.equal(broken.symbols[0].name, 'View')
  assert.equal(broken.diagnostics[0].column, 7)
  for (const text of ['<x>', '<x a="1" a="2"/>', '<x>&foo;</x>',
    '<?xml version="1.0" encoding="missing"?><x/>', '<!DOCTYPE test><test/>']) {
    assert.ok(analyze(text).diagnostics.length, text)
  }
  assert.deepEqual(analyze('<View text="é &amp; 🌻"><!-- > --><![CDATA[<]]></View>').diagnostics, [])
})

const fs = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')

function workspace(t) {
  const base = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'analysis-')))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'project')
  const session = join(base, 'session')
  fs.mkdirSync(session)
  const write = (path, data) => {
    const file = join(root, path)
    fs.mkdirSync(require('node:path').dirname(file), { recursive: true })
    fs.writeFileSync(file, data)
    return file
  }
  const run = (op, req = {}) => call(op, req, { BS_PROJECT: root, BS_SESSION: session, BS_KEY: 'exam' })
  return { root, session, write, run }
}

test('search honors unsaved text and file boundaries', t => {
  const { write, run } = workspace(t)
  write('A.java', 'disk only')
  write('B.kt', 'BaBa')
  write('C.xml', Buffer.from([0xff]))
  write('build/D.kt', 'BaBa')
  const edits = { 'A.java': '🟢 bAbA\nbody', '../outside.txt': 'BaBa' }
  const result = run('search', { query: 'BABA', edits })
  assert.equal(result.skipped, 1)
  assert.deepEqual(result.hits, [
    { path: 'A.java', line: 1, column: 4, length: 4, text: '🟢 bAbA' },
    { path: 'B.kt', line: 1, column: 1, length: 4, text: 'BaBa' }
  ])
  assert.equal(run('search', { query: 'yB', edits }).hits.length, 0)
  assert.equal(run('search', { query: 'BaBa', edits: { 'B.kt': '' } }).hits.length, 0)
  assert.equal(run('search', { query: '🟢', edits }).hits[0].length, 2)
})

test('search caps hits and previews without splitting emoji', t => {
  const { write, run } = workspace(t)
  write('A.kt', '  ' + '🌻'.repeat(1000))
  const { hits } = run('search', { query: '🌻' })
  assert.equal(hits.length, 200)
  assert.equal(hits[199].column, 401)
  assert.equal(hits[0].text, '🌻'.repeat(200))
})

test('index resolves saved sources and invalidates cached records', t => {
  const { write, run, session } = workspace(t)
  write('A.java', 'int a = R.layout.home, b = R.id.go;')
  write('B.kt', 'val text = R.string.label')
  write('res/layout/home.xml', '<Button id="@+id/go" text="@string/label" icon="@drawable/button"/>')
  write('res/drawable-xhdpi/button.9.png', Buffer.from([0xff, 0x00]))
  write('res/values-fr/title.xml', '<resources><string name="other"/></resources>')
  const path = write('res/values/title.xml', '<resources><string name="label"/></resources>')
  const first = run('index')
  assert.deepEqual(first.diagnostics, [])
  assert.deepEqual(first.symbols.map(s => s.name), [
    '@drawable/button', '@layout/home', '@id/go', '@string/label', '@string/other'
  ])
  assert.equal(fs.readdirSync(session).length, 1)
  assert.deepEqual(run('index'), first)
  fs.writeFileSync(path, '<resources><string name="title"/></resources>')
  const changed = run('index')
  assert.deepEqual(changed.diagnostics.map(d => d.path), ['B.kt', 'res/layout/home.xml'])
  assert.ok(changed.diagnostics.every(d => d.message === 'Unresolved resource @string/label'))
  fs.unlinkSync(path)
  assert.equal(run('index').symbols.length, 4)
  write('res/values/labels.xml', '<resources><string name="label"/></resources>')
  assert.deepEqual(run('index').diagnostics, [])
})

test('index validates malformed, oversized and non-text sources', t => {
  const { write, run } = workspace(t)
  write('App.kt', 'val msg = R.string.')
  write('Bad.java', Buffer.from([0xff]))
  write('Binary.kt', 'text\0')
  write('Big.java', 'x'.repeat(524289))
  write('res/raw/opaque.xml', Buffer.from([0xff]))
  write('res/layout/broken.xml', '<View>\n  😀</Other>')
  write('res/values/a.xml', '<resources><string name="app"/></resources>')
  write('res/values/b.xml', '<resources><string name="app"/></resources>')
  const { diagnostics, symbols } = run('index')
  assert.ok(symbols.some(s => s.name === '@raw/opaque'))
  assert.equal(diagnostics.length, 6)
  assert.deepEqual(diagnostics.find(d => d.path === 'res/values/b.xml'), {
    path: 'res/values/b.xml', line: 1, column: 26, message: 'Duplicate resource @string/app'
  })
  const error = diagnostics.find(d => d.path === 'res/layout/broken.xml')
  assert.match(error.message, /Invalid XML/)
  assert.equal(error.column, 7)
})

test('XML numeric characters and duplicate attribute scopes', () => {
  const analyze = text => call('analyze', { path: 'activity.xml', text })
  for (const entity of ['&#0;', '&#xD800;', '&#x110000;', '&#9999999999999;']) {
    assert.ok(analyze('<x>' + entity + '</x>').diagnostics.length)
  }
  assert.deepEqual(analyze('<x a="&#x1F33B;"><y a="&#65;"/></x>').diagnostics, [])
  const attrs = Array.from({ length: 1024 }, (_, i) => ' a' + i + '="v"').join('')
  assert.deepEqual(analyze('<x' + attrs + '/>').diagnostics, [])
  assert.equal(analyze('<x' + attrs + ' a0="v"/>').diagnostics[0].message, 'Duplicate attribute')
})

test('index keeps stamps aligned across ignored files, binary resources and replacements', t => {
  const { write, run } = workspace(t)
  write('A.txt', 'ignored')
  write('B.java', 'int title = R.string.title;')
  write('res/drawable/icon.png', Buffer.from([0xff]))
  write('res/raw/data.xml', 'opaque')
  const path = 'res/values/labels.xml'
  const original = write(path, '<resources><string name="title"/></resources>')
  const before = run('index')
  assert.deepEqual(before.diagnostics, [])
  assert.deepEqual(before.symbols.map(s => s.name), ['@drawable/icon', '@raw/data', '@string/title'])
  const replacement = write('new.tmp', '<resources><string name="other"/></resources>')
  fs.renameSync(replacement, original)
  const changed = run('index')
  assert.deepEqual(changed.diagnostics.map(d => d.message), ['Unresolved resource @string/title'])
  write('B.java', 'int title = R.string.other;')
  assert.deepEqual(run('index').diagnostics, [])
})

test('editor XML prefixes follow element scope and declaration order', () => {
  const analyze = text => call('analyze', { path: 'layout.xml', text })
  for (const xml of [
    '<View android:layout_width="wrap_content" xmlns:android="urn:android"/>',
    '<ui:View ui:name="title" xmlns:ui="urn:ui"/>',
    '<root xmlns:ui="urn:ui"><child><ui:View ui:name="x"/></child><ui:View/></root>',
    '<root xmlns:ui="urn:one"><child xmlns:ui="urn:two"/><ui:View/></root>',
    '<root xml:lang="en"><View xml:space="preserve"/></root>'
  ]) assert.deepEqual(analyze(xml).diagnostics, [], xml)

  const broken = analyze('<root>\n  😀<View android:layout_width="wrap_content"/></root>')
  assert.deepEqual(broken.diagnostics, [{ line: 2, column: 5, message: 'unbound prefix' }])
  assert.ok(broken.symbols.some(s => s.name === 'View'))
  for (const xml of [
    '<ui:View/>',
    '<root xmlns="urn:ui"><ui:View/></root>',
    '<root><x xmlns:ui="urn:ui"/><ui:View/></root>',
    '<root><x xmlns:ui="urn:ui"><ui:View/></x><y ui:name="x"/></root>'
  ]) assert.equal(analyze(xml).diagnostics[0].message, 'unbound prefix', xml)
})

test('resource navigation tolerates XML fragments with missing prefix bindings', t => {
  const { write, run } = workspace(t)
  write('res/layout/page.xml', '<View android:id="@+id/header"/>')
  const result = run('index')
  assert.deepEqual(result.diagnostics, [])
  assert.deepEqual(result.symbols.map(s => s.name), ['@layout/page', '@id/header'])
})
