// Compares a release APK or App Bundle with Gradle's for the same sources:
// size, DEX bytes, defined classes and methods, referenced methods,
// resources and packaged files. Names are obfuscated, so counts are compared.
//
//   node perf/forge/release-compare.cjs OURS GRADLE [percent]
//
// Exits with 1 when a count or size differs by more than `percent` (1).
// Signing tools start the signature block on a 4 KiB boundary or do not, so
// the files may also differ by one such step, and stored native libraries
// start on a 16 KiB one. It only shows in tiny apps. "Packed bytes" leaves
// all padding out.
// Needs unzip on PATH.
const {execFileSync} = require('node:child_process')
const fs = require('node:fs')
const run = (...args) => execFileSync('unzip', args, {maxBuffer:1 << 30})

// Header fields and class data of a DEX file, read directly.
function dex(data) {
  const methods = data.readUInt32LE(88), classes = data.readUInt32LE(96), at = data.readUInt32LE(100)
  let defined = 0, code = 0
  for (let i = 0; i < classes; i++) {
    let p = data.readUInt32LE(at + i * 32 + 24)
    if (!p) continue
    const leb = () => { let v = 0, s = 0, b; do { b = data[p++]; v |= (b & 127) << s; s += 7 } while (b & 128); return v >>> 0 }
    const [statics, fields, direct, virtual] = [leb(), leb(), leb(), leb()]
    for (let k = 0; k < statics + fields; k++) { leb(); leb() }
    for (let k = 0; k < direct + virtual; k++) { leb(); leb(); if (leb()) code++ }
    defined += direct + virtual
  }
  return {classes, methods, defined, code, bytes:data.length}
}

function describe(file) {
  const names = run('-Z1', file).toString().split('\n').filter(n => n && !n.endsWith('/'))
  const total = {classes:0, defined:0, code:0, methods:0, bytes:0, files:0}
  for (const name of names.filter(n => /(^|\/)classes\d*\.dex$/.test(n))) {
    const d = dex(run('-p', file, name))
    for (const k of Object.keys(d)) total[k] += d[k]
    total.files++
  }
  const resources = names.filter(n => /^(base\/)?res\//.test(n)).length
  const other = new Set(names.filter(n => !/^(base\/)?res\/|(^|\/)classes\d*\.dex$|^META-INF\/[^/]*\.(SF|RSA|MF|EC|DSA)$/.test(n)))
  const packed = Number(run('-v', file).toString().trim().split('\n').pop().trim().split(/\s+/)[1])
  return {size:fs.statSync(file).size, packed, native:names.some(n => n.endsWith('.so')), dex:total, resources, other}
}

const [a, b] = process.argv.slice(2, 4).map(describe)
const limit = Number(process.argv[4] || 1)
let bad = 0
function row(label, ours, gradle, slack = 0) {
  const change = gradle ? (ours - gradle) / gradle * 100 : ours ? 100 : 0
  const ok = Math.abs(change) <= limit || Math.abs(ours - gradle) <= slack
  if (!ok) bad++
  console.log(`${label.padEnd(20)} ${String(ours).padStart(10)} ${String(gradle).padStart(10)} ${(change >= 0 ? '+' : '') + change.toFixed(3)} % ${ok ? '' : ' OVER'}`)
}
console.log(`${''.padEnd(20)} ${'ours'.padStart(10)} ${'Gradle'.padStart(10)}`)
row('File bytes', a.size, b.size, 4096 + (b.native ? 16384 : 0))
row('Packed bytes', a.packed, b.packed)
row('DEX files', a.dex.files, b.dex.files)
row('DEX bytes', a.dex.bytes, b.dex.bytes)
row('Classes', a.dex.classes, b.dex.classes)
row('Defined methods', a.dex.defined, b.dex.defined)
row('Methods with code', a.dex.code, b.dex.code)
row('Method references', a.dex.methods, b.dex.methods)
row('Resource files', a.resources, b.resources)
const only = (x, y) => [...x].filter(n => !y.has(n)).sort()
for (const [label, list] of [['Only in ours', only(a.other, b.other)], ["Only in Gradle's", only(b.other, a.other)]]) {
  console.log(`${label}: ${list.length}${list.length ? '\n  ' + list.slice(0, 20).join('\n  ') : ''}`)
}
process.exitCode = bad ? 1 : 0
