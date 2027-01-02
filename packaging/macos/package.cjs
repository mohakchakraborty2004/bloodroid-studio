// Build ad-hoc signed macOS applications from checked Electron distributions.
const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { stageApp, bloodNotices, projectNotices } = require('../../electron/package-app.cjs')
const { productName, version, devDependencies } = require('../../package.json')
const root = path.resolve(__dirname, '../..')
const hashes = {
  arm64: '84f1ec67f762bcdefc201c230cbbf289259e9e095ff7327094f6a3c9776a9cb2',
  x64: 'f95e531c5e2c6ecc4f867b9b8f3e5d636115e4f4cd55b34acc74ff43e6119a5b'
}
const id = 'com.mohakchakraborty2004.bloodroidstudio'

async function checkArchive(file, arch) {
  const hash = createHash('sha256')
  for await (const data of fs.createReadStream(file)) hash.update(data)
  if (hash.digest('hex') !== hashes[arch]) throw new Error('Checksum mismatch: ' + file)
}

function customize(folder, helper = false) {
  const plist = path.join(folder, 'Contents/Info.plist')
  // These exact XML plists come from pinned, hash-checked Electron archives.
  let xml = fs.readFileSync(plist, 'utf8')
  const old = xml.match(/<key>CFBundleName<\/key>\s*<string>([^<]+)<\/string>/)[1]
  const name = old.replace('Electron', productName)
  const suffix = old.match(/\((\w+)\)/)?.[1].toLowerCase()
  const fields = {
    CFBundleName: name, CFBundleDisplayName: name, CFBundleExecutable: name,
    CFBundleShortVersionString: version, CFBundleVersion: version,
    CFBundleIdentifier: id + (helper ? '.helper' : '') + (suffix ? '.' + suffix : '')
  }
  for (const [key, value] of Object.entries(fields)) {
    const entry = '<key>' + key + '</key>'
    const pattern = new RegExp(entry + '\\s*<string>[^<]*</string>')
    xml = xml.replace(pattern, '').replace('<dict>', '<dict>\n\t' + entry + '<string>' + value + '</string>')
  }
  xml = xml.replace(/<key>ElectronAsarIntegrity<\/key>\s*<dict>[\s\S]*?<\/dict>\s*<\/dict>/, '')
  fs.writeFileSync(plist, xml)
  const bin = path.join(folder, 'Contents/MacOS')
  fs.renameSync(path.join(bin, old), path.join(bin, name))
  if (helper) fs.renameSync(folder, path.join(path.dirname(folder), name + '.app'))
}

function bundle(arch, archive, blood, work, out) {
  const dir = fs.mkdtempSync(path.join(work, 'bundle-'))
  const run = (tool, args) => execFileSync(tool, args, { cwd: dir, stdio: 'inherit' })
  run('unzip', ['-q', archive])
  const app = path.join(dir, productName + '.app')
  fs.renameSync(path.join(dir, 'Electron.app'), app)
  customize(app)
  const contents = path.join(app, 'Contents')
  const frameworks = path.join(contents, 'Frameworks')
  for (const file of fs.readdirSync(frameworks)) {
    if (file.startsWith('Electron') && file.endsWith('.app')) customize(path.join(frameworks, file), true)
  }
  for (const file of fs.readdirSync(contents, { recursive: true })) {
    if (file.endsWith('.lproj') && path.basename(file) !== 'en.lproj') {
      fs.rmSync(path.join(contents, file), { recursive: true, force: true })
    }
  }
  const resources = path.join(contents, 'Resources')
  fs.unlinkSync(path.join(resources, 'default_app.asar'))
  const png = fs.readFileSync(path.join(root, 'electron/icon.png'))
  const icon = Buffer.alloc(16)
  icon.write('icns')
  icon.writeUInt32BE(16 + png.length, 4)
  icon.write('ic08', 8)
  icon.writeUInt32BE(8 + png.length, 12)
  fs.writeFileSync(path.join(resources, 'electron.icns'), Buffer.concat([icon, png]))

  const notices = path.join(resources, 'Notices')
  bloodNotices(blood, notices)
  projectNotices(root, notices)
  fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(notices, 'Electron-LICENSE'))
  fs.copyFileSync(path.join(dir, 'LICENSES.chromium.html'), path.join(notices, 'LICENSES.chromium.html'))
  stageApp(root, path.join(resources, 'app'), path.join(work, arch), 'darwin')
  run('rcodesign', ['sign', '--config-file', '/dev/null', app])
  const output = path.join(out, 'Bloodroid-Studio-' + version + '-' + arch + '.tar.xz')
  const xz = arch === 'x64' ? 'xz -T2 --x86 --lzma2=preset=5' : 'xz -T2 -6'
  run('tar', ['-I', xz, '-cf', 'app.tar.xz', path.basename(app)])
  fs.renameSync(path.join(dir, 'app.tar.xz'), output)
  console.log(output, fs.statSync(output).size, 'bytes')
  fs.rmSync(dir, { recursive: true })
}

async function main([arch, cache, dest = 'dist']) {
  if (!cache || (arch !== 'all' && !Object.hasOwn(hashes, arch))) {
    throw new Error('Usage: npm run package:mac -- arm64|x64|all CACHE [OUTPUT]')
  }
  const arches = arch === 'all' ? Object.keys(hashes) : [arch]
  const archives = {}
  for (const target of arches) {
    archives[target] = path.resolve(cache, 'electron-v' + devDependencies.electron + '-darwin-' + target + '.zip')
    await checkArchive(archives[target], target)
  }
  const blood = execFileSync(path.join(root, 'packaging/toolchain.sh'), {encoding:'utf8'}).trim()
  const out = path.resolve(dest)
  fs.mkdirSync(out, { recursive: true })
  const work = fs.mkdtempSync(path.join(out, '.mac-'))
  try {
    execFileSync('sh', [path.join(__dirname, 'native.sh'), work, ...arches], {stdio:'inherit', env:{...process.env, MAC_WORKERS:''}})
    for (const target of arches) bundle(target, archives[target], blood, work, out)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
module.exports = { customize, checkArchive }
