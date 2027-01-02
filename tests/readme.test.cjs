const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { summary } = require('../perf/desktop.cjs')
const { bloodroid020 } = require('../perf/orbit.json')

const root = path.resolve(__dirname, '..')
const english = path.join(root, 'README.md')
const index = path.join(root, 'docs/languages.md')
const directory = path.join(root, 'docs/readme')
const pages = [english, ...fs.readdirSync(directory).filter(name => name.endsWith('.md'))
  .map(name => path.join(directory, name))]

function read(file) {
  return fs.readFileSync(file, 'utf8')
}

// Resolve reference links relative to their own page, including the screenshot.
function links(file) {
  const markdown = read(file)
  const targets = new Map()
  for (const [, key, url] of markdown.matchAll(/^\[([^\]]+)\]: (\S+)/gm)) {
    assert.ok(!targets.has(key), `${file}: duplicate [${key}]`)
    if (url.startsWith('https://')) {
      targets.set(key, url)
    } else {
      const [name, anchor] = url.split('#')
      const target = path.resolve(path.dirname(file), name)
      assert.ok(fs.existsSync(target), `${file}: missing ${url}`)
      targets.set(key, anchor ? target + '#' + anchor : target)
    }
  }
  const used = [...markdown.matchAll(/\]\[([^\]]+)\]/g)].map(match => match[1])
  assert.deepEqual(new Set(used), new Set(targets.keys()), file)
  return targets
}

test('README translations are indexed and share working local paths and consistent URLs', () => {
  assert.deepEqual([...links(index).values()].sort(), [...pages].sort())
  const shared = links(english)
  for (const [key, target] of shared) if (pages.includes(target)) shared.delete(key)
  assert.equal(shared.get('languages'), index)
  for (const file of pages.slice(1)) {
    const translated = links(file)
    assert.equal(translated.get('en'), english, file)
    translated.delete('en')
    assert.deepEqual(translated, shared, file)
  }
})

test('all 21 READMEs link to published releases and the v0.4.0 guides', () => {
  assert.equal(pages.length, 21)
  for (const file of pages) {
    const markdown = read(file)
    const targets = links(file)
    assert.match(markdown, /^## .*v0\.4\.0$/m, file)
    assert.equal(targets.get('releases'), 'https://github.com/mohakchakraborty2004/bloodroid-studio/releases', file)
    assert.equal(targets.get('blood'), 'https://github.com/anomalyco/blood/releases/tag/v0.0.30', file)
    assert.equal(targets.get('install'), path.join(root, 'docs/installer.md'), file)
    assert.equal(targets.get('config'), path.join(root, 'docs/android-build.md#native-configuration-preview'), file)
    assert.equal(targets.get('matrix'), path.join(root, 'docs/support.md'), file)
    assert.equal(targets.get('measured'), path.join(root, 'perf/README.md#v040'), file)
    assert.match(markdown, /sh packaging\/toolchain\.sh\nnpm run build:native\nnpm run check:native/, file)
  }
  assert.match(read(path.join(root, 'perf/README.md')), /^## v0\.4\.0$/m)
})

test('translated project read medians match the four-CPU benchmark', () => {
  const results = read(path.join(root, 'perf/README.md')).split('### Repeat a full read')[0]
  const rows = [...results.matchAll(/^\| \[([^\]]+)\]\(https:\/\/github\.com\/[^)]+\) \| \d+ \| (\d+\.\d{3}) \|/gm)]
  assert.equal(rows.length, 3)
  for (const file of pages) {
    const markdown = read(file)
    assert.ok(markdown.includes('4 vCPU · n=9][measured]'), file)
    for (const [, name, ms] of rows) assert.ok(markdown.includes(`${name} **${ms} ms**`), file)
  }
})

test('archived downloads match the published previews for each platform', () => {
  const file = path.join(root, 'docs/installer.md')
  const release = 'https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v'
  const targets = links(file)
  assert.equal(targets.get('checksums'), release + '0.3.2/SHA256SUMS')
  assert.equal(targets.get('win-checksums'), release + '0.2.0/SHA256SUMS')
  assert.equal(targets.get('source'), release + '0.3.2/bloodroid-studio-0.3.2-source.tar.gz')
  const packages = [
    ['ubuntu', '0.3.2', 'bloodroid-studio_0.3.2_amd64.deb', 101004200],
    ['mac-arm', '0.3.2', 'Bloodroid-Studio-0.3.2-arm64.tar.xz', 84824836],
    ['mac-intel', '0.3.2', 'Bloodroid-Studio-0.3.2-x64.tar.xz', 93959312],
    ['windows', '0.2.0', 'Bloodroid-Studio-0.2.0-windows-x64.7z', 102430280]
  ]
  for (const [key, version, filename, bytes] of packages) {
    assert.equal(targets.get(key), release + version + '/' + filename)
    const size = (bytes / 1048576).toFixed(1)
    const label = `**${version}** | [\`${filename}\`][${key}]<br>${size} MiB`
    assert.ok(read(file).includes(label), `${file}: missing ${label}`)
  }
})

test('README comparisons match the recorded Orbit medians and percentage changes', () => {
  const rows = summary(bloodroid020)
  function cells(key, factor, unit, digits = 2) {
    const { median, studio } = rows[key]
    const format = value => (value * factor).toLocaleString('en-US', {
      minimumFractionDigits: digits, maximumFractionDigits: digits
    }) + unit
    const change = studio.changePct.toFixed(2).replace('-', '−')
    return `| ${format(median)} | ${format(studio.median)} | ${change}% |`
  }
  const expected = [
    cells('warmSeconds', 1000, ' ms'),
    cells('coldSeconds', 1000, ' ms'),
    cells('idleMiB', 1, ' MiB'),
    cells('activeCorePct', 1, '%', 3),
    cells('installedBytes', 1e-6, ' MB'),
    cells('cleanSeconds', 1000, ' ms')
  ]
  for (const file of pages) {
    const markdown = read(file)
    for (const row of expected) assert.ok(markdown.includes(row), `${file}: missing ${row}`)
  }
})

test('every README page credits the tooling and links support channels', () => {
  for (const file of pages) {
    const lines = read(file).split('\n')
    assert.match(lines[0], /^# .*Bloodroid Studio$/, file)
    assert.equal(lines[2], 'Built with [orchestrator.inc](https://orchestrator.inc)', file)
    assert.match(lines[4], /\*\*\[Buy Me a Coffee\]\[coffee\]\*\*.*\*\*\[[^\]]+\]\[discord\]\*\*/, file)
    const targets = links(file)
    assert.equal(targets.get('coffee'), 'https://buymeacoffee.com/cmohak2004z', file)
    assert.equal(targets.get('discord'), 'https://discord.gg/nXWTCq6Fkk', file)
    assert.equal(targets.get('license'), path.join(root, 'LICENSE'), file)
  }
})
