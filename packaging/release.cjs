// Offline candidate inventory and read-only post-publication checks. No tagging,
// release creation or uploads. Keep the approved SHA and local inventory.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { createHash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { name, version, devDependencies } = require('../package.json')
const root = path.resolve(__dirname, '..')
const repo = 'mohakchakraborty2004/bloodroid-studio'
const tag = 'v' + version
const source = `${name}-${version}-source.tar.gz`
const deb = `${name}_${version}_amd64.deb`
const previous = {
  [deb]:101004200,
  [source]:6754989,
  [`Bloodroid-Studio-${version}-arm64.tar.xz`]:84824836,
  [`Bloodroid-Studio-${version}-x64.tar.xz`]:93959312
}
const linuxFiles = [deb, source, `${name}-${version}-1.x86_64.rpm`, `${name}-${version}-linux-x64.tar.xz`]
const macFiles = ['arm64', 'x64'].map(arch => `Bloodroid-Studio-${version}-${arch}.tar.xz`)
const formats = new Set([...linuxFiles, ...macFiles])
const windowsZip = `${name}-${version}-windows-x64.zip`
const windowsCompiler = 'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'
const run = (cmd, args) => execFileSync(cmd, args, {cwd:root, encoding:'utf8'}).trim()
const git = (...args) => run('git', args)

async function digest(file) {
  const sha = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) sha.update(chunk)
  return sha.digest('hex')
}

function linkerStamp(comment) {
  const stamps = comment.split('\n').filter(line => line.includes('Linker:'))
  if (stamps.length !== 1 || !/Linker: (?:Ubuntu |Debian )?LLD 18\.1\.3(?:\s|$)/.test(stamps[0])) {
    throw new Error('Expected LLD 18.1.3 in ELF .comment')
  }
  return stamps[0].split('Linker: ')[1].trim()
}

// Check the actual binaries before recording the Linux candidate digests.
// Checking only the installed linker would allow a GNU ld fallback.
function linuxToolchain(file) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-deb-'))
  try {
    run('dpkg-deb', ['-x', file, tmp])
    const bin = path.join(tmp, 'opt', name, 'resources/app/build')
    const workers = fs.readFileSync(path.join(root, 'packaging/native.list'), 'utf8').trim().split(/\s+/)
    if (JSON.stringify(workers.sort()) !== JSON.stringify(fs.readdirSync(bin).sort())) {
      throw new Error('Unexpected worker list in deb')
    }
    const linkers = new Set()
    for (const worker of workers) {
      const linker = linkerStamp(run('readelf', ['-p', '.comment', path.join(bin, worker)]))
      console.log(worker, 'linked by', linker)
      linkers.add(linker)
    }
    if (linkers.size !== 1) throw new Error('Mixed Linux linkers')
    return {linker:[...linkers][0], hostClang:run('clang-18', ['--version']).split('\n')[0]}
  } finally {
    fs.rmSync(tmp, {recursive:true, force:true})
  }
}

// Accept a Windows ZIP only with its independent, tested Windows inventory.
// Never merge checksum files or use a filename supplied by another build.
async function windowsCandidate(dir, sha, lockfile) {
  const files = [windowsZip, 'PROVENANCE.json', 'SHA256SUMS']
  if (fs.readdirSync(dir).length !== files.length ||
      files.some(file => !fs.lstatSync(path.join(dir, file)).isFile())) {
    throw new Error('Expected the Windows ZIP and two regular manifest files')
  }
  const provenance = path.join(dir, 'PROVENANCE.json')
  const record = JSON.parse(fs.readFileSync(provenance, 'utf8'))
  // A shallow checkout may hide the parents from rev-list.
  const header = git('cat-file', 'commit', sha).split('\n\n')[0]
  const tree = header.match(/^tree ([a-f0-9]{40})$/m)[1]
  const parents = [...header.matchAll(/^parent ([a-f0-9]{40})$/gm)].map(match => match[1])
  if (record.commit !== sha || record.tree !== tree || JSON.stringify(record.parents) !== JSON.stringify(parents) ||
      record.version !== version || record.platform !== 'windows-x64' ||
      record.electron !== devDependencies.electron || record.lockfile !== lockfile ||
      record.compiler?.version !== '0.0.30' || record.compiler.archiveSha256 !== windowsCompiler ||
      !Array.isArray(record.assets) || record.assets.length !== 1) {
    throw new Error('Windows provenance differs from this checkout or compiler pin')
  }
  const zip = path.join(dir, windowsZip)
  const bytes = fs.statSync(zip).size
  const sha256 = await digest(zip)
  const asset = record.assets[0]
  const manifest = await digest(provenance)
  if (!bytes || asset?.file !== windowsZip || asset.bytes !== bytes || asset.sha256 !== sha256 ||
      fs.readFileSync(path.join(dir, 'SHA256SUMS'), 'utf8') !==
        `${sha256}  ${windowsZip}\n${manifest}  PROVENANCE.json\n`) {
    throw new Error('Windows ZIP or manifest mismatch')
  }
  return {asset:{file:windowsZip, bytes, sha256}, manifest}
}

async function inventory(dir, sha, toolchain, {windowsDir, inputs, mac = false} = {}) {
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('Expected full commit SHA')
  const files = fs.readdirSync(dir).sort()
  if (mac) {
    if (files.length !== 2 || !macFiles.every(file => files.includes(file))) throw new Error('Expected both Mac archives')
  } else if (!files.includes(source) || !files.includes(deb)) throw new Error('Missing source or deb')
  const assets = []
  for (const file of files) {
    const target = path.join(dir, file)
    const stat = fs.lstatSync(target)
    if (!formats.has(file) || !stat.isFile() || !stat.size) throw new Error('Unexpected or empty asset: ' + file)
    assets.push({file, bytes:stat.size, sha256:await digest(target), previousBytes:previous[file]})
  }
  const lockfile = await digest(path.join(root, 'package-lock.json'))
  const record = {
    repository:repo, commit:sha, tag,
    compiler:run('packaging/toolchain.sh', ['stamp']),
    linux:toolchain, electron:devDependencies.electron,
    lockfile, inputs, assets
  }
  if (mac) Object.assign(record, {
    platform:'darwin', tree:git('rev-parse', sha + '^{tree}'), signed:'ad hoc', notarized:false
  })
  if (windowsDir) {
    const {asset, manifest} = await windowsCandidate(windowsDir, sha, lockfile)
    const destination = path.join(dir, windowsZip)
    fs.copyFileSync(path.join(windowsDir, windowsZip), destination, fs.constants.COPYFILE_EXCL)
    if (await digest(destination) !== asset.sha256) throw new Error('Windows ZIP changed during copy')
    record.windows = {compiler:{version:'0.0.30', archiveSha256:windowsCompiler}, provenanceSha256:manifest}
    assets.push(asset)
  }
  const provenance = path.join(dir, 'PROVENANCE.json')
  fs.writeFileSync(provenance, JSON.stringify(record, null, 2) + '\n', {flag:'wx'})
  const lines = assets.map(({file, sha256}) => sha256 + '  ' + file)
  lines.push(await digest(provenance) + '  PROVENANCE.json')
  fs.writeFileSync(path.join(dir, 'SHA256SUMS'), lines.join('\n') + '\n', {flag:'wx'})
  console.table(assets.map(({file, bytes, previousBytes}) =>
    ({file, bytes, previousBytes, delta:previousBytes ? bytes - previousBytes : null})))
}

// Combine the tested source archive and binaries without rebuilding them.
// Preserve the builder's Clang version even if assembly runs on a different host.
async function combine(dir, sha, linuxDir, macDir, windowsDir) {
  const lockfile = await digest(path.join(root, 'package-lock.json'))
  const compiler = run('packaging/toolchain.sh', ['stamp'])
  const tree = git('rev-parse', sha + '^{tree}')
  const inputs = {tree}
  let toolchain
  fs.mkdirSync(dir)
  for (const [platform, folder, files] of [['linux', linuxDir, linuxFiles], ['mac', macDir, macFiles]]) {
    const expected = [...files, 'SHA256SUMS', 'PROVENANCE.json']
    if (fs.readdirSync(folder).length !== expected.length ||
        expected.some(file => !fs.lstatSync(path.join(folder, file)).isFile())) {
      throw new Error('Unexpected ' + platform + ' inventory')
    }
    const manifest = path.join(folder, 'PROVENANCE.json')
    const record = JSON.parse(fs.readFileSync(manifest, 'utf8'))
    if (record.repository !== repo || record.commit !== sha || record.tag !== tag ||
        record.compiler !== compiler || record.lockfile !== lockfile || record.electron !== devDependencies.electron ||
        !Array.isArray(record.assets) || record.assets.length !== files.length) {
      throw new Error('Mismatched ' + platform + ' provenance')
    }
    if (platform === 'linux') {
      toolchain = record.linux
      if (!toolchain?.hostClang || toolchain.linker !== 'Ubuntu LLD 18.1.3') throw new Error('Unexpected Linux toolchain')
    } else if (record.tree !== tree || record.platform !== 'darwin' || record.signed !== 'ad hoc' || record.notarized !== false) {
      throw new Error('Unexpected Mac source or signing record')
    }
    const checks = []
    for (const file of files) {
      const asset = record.assets.find(item => item.file === file)
      const destination = path.join(dir, file)
      fs.copyFileSync(path.join(folder, file), destination, fs.constants.COPYFILE_EXCL)
      if (!asset || asset.bytes !== fs.statSync(destination).size || asset.sha256 !== await digest(destination)) {
        throw new Error('Changed candidate: ' + file)
      }
      checks.push(asset.sha256 + '  ' + file)
    }
    inputs[platform] = await digest(manifest)
    checks.push(inputs[platform] + '  PROVENANCE.json')
    const actual = fs.readFileSync(path.join(folder, 'SHA256SUMS'), 'utf8').trimEnd().split('\n')
    if (JSON.stringify(checks.sort()) !== JSON.stringify(actual.sort())) throw new Error('Invalid ' + platform + ' checksums')
  }
  await inventory(dir, sha, toolchain, {windowsDir, inputs})
}

async function verify(dir, sha) {
  const gh = (...args) => run('gh', [...args, '--repo', repo])
  const entry = JSON.parse(gh('release', 'view', tag, '--json', 'isDraft,isPrerelease,assets'))
  if (entry.isDraft || entry.isPrerelease || gh('release', 'view', '--json', 'tagName', '--jq', '.tagName') !== tag) {
    throw new Error('Expected latest stable ' + tag)
  }
  const commit = run('gh', ['api', 'repos/' + repo + '/commits/' + tag, '--jq', '.sha'])
  if (commit !== sha) throw new Error('Tag does not resolve to tested commit')
  const local = fs.readdirSync(dir).sort()
  const published = entry.assets.map(a => a.name).sort()
  if (JSON.stringify(local) !== JSON.stringify(published)) throw new Error('Published asset list differs')
  const record = JSON.parse(fs.readFileSync(path.join(dir, 'PROVENANCE.json')))
  if (record.commit !== sha || record.tag !== tag) throw new Error('Inventory mismatch')
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-verify-'))
  try {
    gh('release', 'download', tag, '--dir', tmp)
    for (const file of local) {
      if (await digest(path.join(tmp, file)) !== await digest(path.join(dir, file))) {
        throw new Error('Download mismatch: ' + file)
      }
    }
    execFileSync('sha256sum', ['-c', 'SHA256SUMS'], {cwd:tmp, stdio:'inherit'})
  } finally {
    fs.rmSync(tmp, {recursive:true, force:true})
  }
}

async function main([op, folder, sha, ...extra]) {
  if (!folder || !/^[0-9a-f]{40}$/.test(sha) || extra.length !== (op === 'combine' ? 3 : 0)) {
    throw new Error('Usage: release.cjs prepare|mac|verify DIRECTORY FULL_SHA or combine OUTPUT FULL_SHA LINUX MAC WINDOWS')
  }
  const dir = path.resolve(folder)
  if (op === 'verify') return verify(dir, sha)
  if (!['prepare', 'mac', 'combine'].includes(op) || git('rev-parse', 'HEAD') !== sha || git('status', '--porcelain')) {
    throw new Error('Prepare from a clean checkout of the tested commit')
  }
  if (op === 'mac') return inventory(dir, sha, undefined, {mac:true})
  if (op === 'combine') return combine(dir, sha, ...extra)
  const file = path.join(dir, source)
  if (fs.existsSync(file)) throw new Error('Use a new staging directory')
  git('archive', '--format=tar.gz', '--prefix=' + name + '-' + version + '/', '-o', file, sha)
  await inventory(dir, sha, linuxToolchain(path.join(dir, deb)))
}

if (require.main === module) main(process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
module.exports = { inventory, combine, source, deb, linkerStamp }
