// Compares the debug APK of a module-graph build with Gradle's for the same
// sources: packaged files, classes in DEX, the merged manifest and the
// resource table. Needs aapt, aapt2, dexdump and unzip on PATH.
//
//   node perf/forge/apk-compare.cjs OUR.apk GRADLE.apk
const {execFileSync} = require('node:child_process')
const run = (cmd, ...args) => execFileSync(cmd, args, {maxBuffer:1 << 30}).toString('latin1')

function describe(apk) {
  const names = run('unzip', '-Z1', apk).split('\n').filter(Boolean)
  const classes = new Set()
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-compare-'))
  for (const name of names.filter(n => /^classes\d*\.dex$/.test(n))) {
    const file = path.join(dir, name)
    fs.writeFileSync(file, execFileSync('unzip', ['-p', apk, name], {maxBuffer:1 << 30}))
    for (const m of run('dexdump', file).matchAll(/Class descriptor\s+: '([^']+)'/g)) classes.add(m[1])
  }
  fs.rmSync(dir, {recursive:true})
  // Signature files and DEX names differ by design, and D8 names its own helper classes.
  const files = new Set(names.filter(n => !/^classes\d*\.dex$/.test(n) && !/^META-INF\/[^/]*\.(SF|RSA|MF)$/.test(n)))
  const manifest = run('aapt', 'dump', 'xmltree', apk, 'AndroidManifest.xml').replace(/\(line=\d+\)/g, '')
  const table = run('aapt2', 'dump', 'resources', apk).split('\n').filter(l => /^\s+resource 0x/.test(l)).map(l => l.trim()).sort()
  return {files, classes, manifest, table, dex:names.filter(n => /^classes\d*\.dex$/.test(n)).length}
}

const minus = (a, b) => [...a].filter(x => !b.has(x)).sort()
const synthetic = name => /\$\$ExternalSynthetic|\$r8\$|-\$\$Lambda|^Lcom\/android\/tools\/r8\/annotations\//.test(name)
const [ours, gradle] = process.argv.slice(2).map(describe)
let different = 0
function report(label, left, right) {
  console.log(`${label}: ${left.length} only in ours, ${right.length} only in Gradle's`)
  for (const item of left.slice(0, 20)) console.log('  + ' + item)
  for (const item of right.slice(0, 20)) console.log('  - ' + item)
  different += left.length + right.length
}
console.log(`DEX files: ours ${ours.dex}, Gradle ${gradle.dex}. Classes: ours ${ours.classes.size}, Gradle ${gradle.classes.size}`)
// Classes that are no part of the app or its libraries: the coverage agent of
// a build with test coverage on, the platform stubs D8 adds for new APIs when
// Gradle merges, and the numbered helpers of the desugared Java library.
const aside = [
  ['test coverage agent', n => /^L(org\/jacoco|com\/vladium\/emma)\//.test(n)],
  ['platform stubs', n => /^L(android|dalvik)\//.test(n)],
  ['desugaring helpers', n => /^Lj\$\/.*\$\d+;$/.test(n) || /^L(j\$\/)?com\/android\/tools\/r8\//.test(n)],
]
const real = n => !synthetic(n) && !aside.some(([, test]) => test(n))
for (const [label, test] of aside) {
  const left = minus(ours.classes, gradle.classes).filter(test).length, right = minus(gradle.classes, ours.classes).filter(test).length
  if (left || right) console.log(`Not compared, ${label}: ${left} only in ours, ${right} only in Gradle's`)
}
report('Classes', minus(ours.classes, gradle.classes).filter(real), minus(gradle.classes, ours.classes).filter(real))
report('Packaged files', minus(ours.files, gradle.files), minus(gradle.files, ours.files))
report('Resources', minus(new Set(ours.table), new Set(gradle.table)), minus(new Set(gradle.table), new Set(ours.table)))
// The elements of a manifest, each with everything below it. Libraries are
// merged in the order they resolve, so the same elements can come in another order.
function elements(text) {
  const out = []
  for (const line of text.split('\n')) {
    if (/^ {0,6}E: /.test(line) || !out.length) out.push(line)
    else out[out.length - 1] += '\n' + line
  }
  return out
}
const same = ours.manifest === gradle.manifest
const a = elements(ours.manifest), b = elements(gradle.manifest)
const extra = minus(new Set(a), new Set(b)), missing = minus(new Set(b), new Set(a))
// Inside an element the entries of libraries, such as startup initializers, move the same way.
const lines = text => text.split('\n').map(l => l.trim()).sort().join('\n')
const reordered = !same && a.length === b.length && lines(ours.manifest) === lines(gradle.manifest)
console.log('Merged manifest: ' + (same ? 'identical' : reordered ? `same ${a.length} elements, library elements in another order` : 'different'))
if (!same && !reordered) {
  for (const item of extra.slice(0, 12)) console.log('  + ' + item.trim().split('\n').slice(0, 3).join(' | '))
  for (const item of missing.slice(0, 12)) console.log('  - ' + item.trim().split('\n').slice(0, 3).join(' | '))
  different++
}
process.exitCode = different ? 1 : 0
