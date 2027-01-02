// Linux-side consistency checks for the ad-hoc signed macOS bundles.
// A native codesign assessment is still needed on macOS.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { hash } = require('node:crypto')
const { execFileSync, spawnSync } = require('node:child_process')
const { productName, version } = require('../package.json')
const [folder, arch] = process.argv.slice(2)
const cpu = {x64: 0x1000007, arm64: 0x100000c}[arch]
assert.ok(folder && cpu, 'Usage: node tests/installer-mac.cjs APP_PATH arm64|x64')
const app = fs.realpathSync(folder)
const sha = bytes => hash('sha256', bytes, 'buffer')
let signed = 0, pages = 0, sealed = 0

// Verify the primary SHA-256 CodeDirectory in each thin Mach-O slice.
function checkSignature(bytes, target, file) {
  assert.equal(bytes.readUInt32LE(0), 0xfeedfacf, file)
  assert.equal(bytes.readUInt32LE(4), target, file)
  let offset = 32
  for (let i = 0; i < bytes.readUInt32LE(16); i++) {
    if (bytes.readUInt32LE(offset) === 0x1d) break // LC_CODE_SIGNATURE
    offset += bytes.readUInt32LE(offset + 4)
  }
  assert.equal(bytes.readUInt32LE(offset), 0x1d, file)
  const limit = bytes.readUInt32LE(offset + 8)
  const sig = bytes.subarray(limit, limit + bytes.readUInt32LE(offset + 12))
  assert.equal(sig.readUInt32BE(0), 0xfade0cc0, file)
  assert.ok(sig.readUInt32BE(4) <= sig.length)
  for (let i = 0; i < sig.readUInt32BE(8); i++) {
    if (sig.readUInt32BE(12 + 8 * i) !== 0) continue
    const cd = sig.subarray(sig.readUInt32BE(16 + 8 * i))
    assert.equal(cd.readUInt32BE(0), 0xfade0c02, file)
    assert.ok(cd.readUInt32BE(12) & 2, 'Expected ad-hoc signature in ' + file)
    assert.equal(cd.readUInt32BE(32), limit, file)
    assert.equal(cd[36], 32)
    assert.equal(cd[37], 2)
    const page = 2 ** cd[39]
    assert.equal(cd.readUInt32BE(28), Math.ceil(limit / page), file)
    let slot = cd.readUInt32BE(16)
    for (let start = 0; start < limit; start += page, slot += 32) {
      assert.ok(sha(bytes.subarray(start, Math.min(limit, start + page))).equals(cd.subarray(slot, slot + 32)), file)
      pages++
    }
    signed++
    return
  }
  assert.fail('Missing CodeDirectory in ' + file)
}

function resources(file) {
  const xml = fs.readFileSync(file, 'utf8').split('<key>files2</key>')[1]
  assert.ok(xml, file)
  for (const record of xml.matchAll(/<key>([^<]+)<\/key>\s*<dict>([\s\S]*?)<\/dict>/g)) {
    const digest = record[2].match(/<key>hash2<\/key>\s*<data>([^<]+)<\/data>/)
    if (!digest) continue
    const target = path.resolve(path.dirname(file), '..', record[1].replaceAll('&amp;', '&'))
    assert.ok(target.startsWith(app + '/'), target)
    assert.ok(sha(fs.readFileSync(target)).equals(Buffer.from(digest[1], 'base64')), target)
    sealed++
  }
}

const seen = new Set()
for (const entry of fs.readdirSync(app, { recursive: true, withFileTypes: true })) {
  const file = path.join(entry.parentPath, entry.name)
  const key = file.toLowerCase()
  assert.ok(!seen.has(key), 'Case-insensitive collision at ' + file)
  seen.add(key)
  if (entry.isSymbolicLink()) {
    assert.ok(fs.realpathSync(file).startsWith(app + '/'), file)
    continue
  }
  if (!entry.isFile()) continue
  if (entry.name === 'CodeResources') resources(file)
  if (file.endsWith('.app/Contents/Info.plist')) {
    const xml = fs.readFileSync(file, 'utf8')
    const value = name => xml.match(new RegExp('<key>' + name + '</key>\\s*<string>([^<]+)</string>'))?.[1]
    assert.equal(value('CFBundleVersion'), version, file)
    assert.ok(value('CFBundleName').startsWith(productName))
    assert.ok(fs.statSync(path.join(entry.parentPath, 'MacOS', value('CFBundleExecutable'))).mode & 0o111)
    assert.ok(!xml.includes('ElectronAsarIntegrity'))
  }
  const fd = fs.openSync(file, 'r')
  const header = Buffer.alloc(4)
  fs.readSync(fd, header)
  fs.closeSync(fd)
  const magic = header.readUInt32BE(0)
  assert.notEqual(magic, 0x7f454c46, file)
  if (magic === 0xcffaedfe) checkSignature(fs.readFileSync(file), cpu, file)
  else if (magic === 0xcafebabe) {
    const bytes = fs.readFileSync(file)
    const supported = new Set()
    for (let i = 0; i < bytes.readUInt32BE(4); i++) {
      const base = 8 + 20 * i
      const target = bytes.readUInt32BE(base)
      const start = bytes.readUInt32BE(base + 8)
      checkSignature(bytes.subarray(start, start + bytes.readUInt32BE(base + 12)), target, file)
      supported.add(target)
    }
    assert.ok(supported.has(cpu), file)
  }
}
const payload = path.join(app, 'Contents/Resources/app')
const bin = path.join(payload, 'build')
assert.equal(JSON.parse(fs.readFileSync(path.join(payload, 'package.json'))).version, version)
assert.deepEqual(fs.readdirSync(bin).sort(), ['analysis','builder','debugger','deps','device','diagnostics','guest','logcat','model','profiler','router','terminal','tester','tools','vcs','workspace'])
for (const file of fs.readdirSync(bin)) {
  const data = fs.readFileSync(path.join(bin, file))
  assert.equal(data.readUInt32LE(0), 0xfeedfacf, file)
  assert.ok(fs.statSync(path.join(bin, file)).mode & 0o111)
  if (arch === 'x64') {
    const worker = path.join(bin, file)
    const headers = process.platform === 'darwin'
      ? execFileSync('otool', ['-l', worker])
      : execFileSync('llvm-objdump-18', ['--macho', '--private-headers', worker])
    const layout = spawnSync('awk', ['-f', path.join(__dirname, '../packaging/macos/tls.awk')], {input:headers})
    assert.ifError(layout.error)
    assert.equal(layout.status, 0, 'Missing or misaligned Intel TLS sections in ' + file)
  }
}
const notices = path.join(app, 'Contents/Resources/Notices')
assert.deepEqual(fs.readdirSync(notices).sort(), ['Blood-LICENSE', 'Blood-THIRD-PARTY-NOTICES.md', 'Blood-UNICODE-LICENSE.txt', 'Bloodroid-Studio-LICENSE',
  'Bloodroid-Studio-NOTICE', 'Electron-LICENSE', 'LICENSES.chromium.html', 'THIRD_PARTY_NOTICES.md'])
for (const [file, name] of Object.entries(require('../electron/package-app.cjs').projectFiles)) {
  assert.ok(fs.readFileSync(path.join(notices, name)).equals(fs.readFileSync(path.join(__dirname, '..', file))), name)
}
assert.ok(signed > 8 && sealed > 0)
console.log(arch, { signed, pages, sealed })
