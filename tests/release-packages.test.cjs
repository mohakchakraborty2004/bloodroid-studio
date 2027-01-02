const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { version, devDependencies } = require('../package.json')
const { inventory, combine, source, deb, linkerStamp } = require('../packaging/release.cjs')
const { checkedRuntime, configure, assemble } = require('../electron/package-appimage.cjs')
const { spec } = require('../electron/package-rpm.cjs')
const { checkWorkers } = require('../electron/package-linux.cjs')

function directory(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-release-'))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  return dir
}

test('version and sandbox permissions agree across packages', () => {
  const lock = require('../package-lock.json')
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  assert.ok(spec().includes('Version: ' + version + '\n'))
  assert.match(spec(), /%defattr\(-,root,root,-\)/)
  assert.match(spec(), /glibc >= 2\.36/)
  assert.ok(require('../electron/package-deb.cjs').depends.includes('libc6 (>= 2.36)'))
})

test('AppImage refuses an altered runtime and provides an unprivileged desktop entry', t => {
  const dir = directory(t)
  assert.throws(() => checkedRuntime(), /APPIMAGE_RUNTIME/)
  assert.throws(() => checkedRuntime(__filename), /checksum mismatch/)
  fs.mkdirSync(path.join(dir, 'resources/Notices'), {recursive:true})
  configure(dir)
  assert.equal(fs.readlinkSync(path.join(dir, 'AppRun')), 'bloodroid-studio')
  assert.equal(fs.readlinkSync(path.join(dir, '.DirIcon')), 'bloodroid-studio.png')
  const entry = fs.readFileSync(path.join(dir, 'bloodroid-studio.desktop'), 'utf8')
  assert.match(entry, /^Exec=bloodroid-studio$/m)
  assert.doesNotMatch(entry, /--no-sandbox|--disable-setuid-sandbox/)
  assert.match(fs.readFileSync(path.join(dir, 'resources/Notices/AppImage-LICENSE'), 'utf8'), /probonopd/)
  const notices = fs.readFileSync(path.join(dir, 'resources/Notices/AppImage-NOTICES'), 'utf8')
  for (const name of ['libfuse', 'squashfuse', 'musl', 'Zstandard', 'zlib', 'mimalloc', 'GNU LESSER GENERAL PUBLIC LICENSE']) {
    assert.ok(notices.includes(name), name)
  }
})

test('Linux packaging checks recorded compiler and worker hashes', {skip:process.platform !== 'linux' || process.arch !== 'x64'}, t => {
  const root = directory(t)
  const write = (file, content) => fs.writeFileSync(path.join(root, file), content, {mode:0o755})
  fs.mkdirSync(path.join(root, 'packaging'))
  fs.mkdirSync(path.join(root, 'build'))
  write('packaging/toolchain.sh', '#!/bin/sh\necho pin\n')
  write('packaging/native.list', 'router\n')
  write('build/router', 'updated after build')
  write('build/toolchain.txt', 'incorrect')
  assert.throws(() => checkWorkers(root), /pinned compiler/)
  write('build/toolchain.txt', 'pin\nrouter incorrect')
  assert.throws(() => checkWorkers(root), /Unchecked worker: router/)
})

test('inventory rejects extras and links and detects changes after packaging',
  {skip:process.platform !== 'linux' || process.arch !== 'x64'}, async t => {
    const dir = directory(t)
    const sha = 'a'.repeat(40)
    await assert.rejects(inventory(dir, 'main'), /full commit/)
    await assert.rejects(inventory(dir, sha), /Missing/)
    fs.writeFileSync(path.join(dir, source), 'source')
    fs.symlinkSync(source, path.join(dir, deb))
    await assert.rejects(inventory(dir, sha), /Unexpected/)
    fs.unlinkSync(path.join(dir, deb))
    fs.writeFileSync(path.join(dir, deb), 'package')
    fs.writeFileSync(path.join(dir, '.env'), 'unexpected')
    await assert.rejects(inventory(dir, sha), /Unexpected/)
    fs.unlinkSync(path.join(dir, '.env'))
    const held = path.join(dir, `Bloodroid-Studio-${version}-x86_64.AppImage`)
    fs.writeFileSync(held, 'test only')
    await assert.rejects(inventory(dir, sha), /Unexpected/)
    fs.unlinkSync(held)
    await inventory(dir, sha)
    const verify = () => spawnSync('sha256sum', ['-c', 'SHA256SUMS'], {cwd:dir}).status
    assert.equal(verify(), 0)
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'PROVENANCE.json'))).commit, sha)
    fs.appendFileSync(path.join(dir, deb), 'corrupt')
    assert.notEqual(verify(), 0)
  })

test('Windows import requires the tested ZIP and matching Windows inventory',
  {skip:process.platform !== 'linux' || process.arch !== 'x64'}, async t => {
    const dir = directory(t), win = directory(t)
    const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
    const git = (...args) => execFileSync('git', args, {cwd:__dirname, encoding:'utf8'}).trim()
    const commit = git('rev-parse', 'HEAD')
    const tree = git('rev-parse', 'HEAD^{tree}')
    const parents = git('cat-file', 'commit', commit).split('\n\n')[0].split('\n')
      .filter(line => line.startsWith('parent ')).map(line => line.slice(7))
    const file = `bloodroid-studio-${version}-windows-x64.zip`
    const zip = path.join(win, file)
    const metadata = path.join(win, 'PROVENANCE.json')
    const sums = path.join(win, 'SHA256SUMS')
    fs.writeFileSync(path.join(dir, source), 'source')
    fs.writeFileSync(path.join(dir, deb), 'package')
    fs.writeFileSync(zip, 'test archive')
    const asset = {file, bytes:fs.statSync(zip).size, sha256:hash(zip)}
    const compiler = {version:'0.0.30', archiveSha256:'cd2afe5aeeb4a63d72cf7800b27bb349a99b069ddbae7592852778dbf9fddbec'}
    const write = overrides => {
      fs.writeFileSync(metadata, JSON.stringify({
        commit, tree, parents, version, platform:'windows-x64', electron:devDependencies.electron, compiler,
        lockfile:hash(path.resolve(__dirname, '../package-lock.json')), assets:[asset], ...overrides
      }))
      fs.writeFileSync(sums, `${asset.sha256}  ${file}\n${hash(metadata)}  PROVENANCE.json\n`)
    }
    const prepare = () => inventory(dir, commit, undefined, {windowsDir:win})
    const imported = path.join(dir, file)
    fs.copyFileSync(zip, imported)
    await assert.rejects(inventory(dir, commit), /Unexpected/)
    fs.unlinkSync(imported)
    for (const mismatch of [{commit:'c'.repeat(40)}, {tree:'d'.repeat(40)}, {parents:['e'.repeat(40)]},
      {version:'0.3.2'}, {platform:'windows-arm64'},
      {electron:'0'}, {lockfile:'0'.repeat(64)}, {compiler:{...compiler, archiveSha256:'1'.repeat(64)}},
      {compiler:{...compiler, version:'0.0.29'}}, {assets:[]}, {assets:[asset, asset]}]) {
      write(mismatch)
      await assert.rejects(prepare(), /Windows provenance/)
    }
    for (const mismatch of [{bytes:0}, {file:'other.zip'}, {sha256:'0'.repeat(64)}]) {
      write({assets:[{...asset, ...mismatch}]})
      await assert.rejects(prepare(), /manifest mismatch/)
    }
    write()
    fs.appendFileSync(sums, 'extra')
    await assert.rejects(prepare(), /manifest mismatch/)
    write()
    fs.writeFileSync(zip, 'fake archive')
    await assert.rejects(prepare(), /manifest mismatch/)
    fs.unlinkSync(zip)
    fs.symlinkSync(metadata, zip)
    await assert.rejects(prepare(), /regular manifest/)
    fs.unlinkSync(zip)
    fs.writeFileSync(zip, 'test archive')
    await prepare()
    const record = JSON.parse(fs.readFileSync(path.join(dir, 'PROVENANCE.json')))
    assert.deepEqual(record.windows.compiler, compiler)
    assert.equal(record.windows.provenanceSha256, hash(metadata))
    assert.deepEqual(record.assets.find(item => item.file === file), asset)
    assert.equal(spawnSync('sha256sum', ['-c', 'SHA256SUMS'], {cwd:dir}).status, 0)

    const linux = directory(t), mac = directory(t), output = directory(t)
    for (const item of [source, deb, `bloodroid-studio-${version}-1.x86_64.rpm`, `bloodroid-studio-${version}-linux-x64.tar.xz`]) {
      fs.writeFileSync(path.join(linux, item), item)
    }
    const toolchain = {hostClang:'hosted builder', linker:'Ubuntu LLD 18.1.3'}
    await inventory(linux, commit, toolchain)
    await assert.rejects(inventory(mac, commit, undefined, {mac:true}), /both Mac/)
    for (const arch of ['arm64','x64']) fs.writeFileSync(path.join(mac, `Bloodroid-Studio-${version}-${arch}.tar.xz`), arch)
    await inventory(mac, commit, undefined, {mac:true})
    const assemble = folder => combine(path.join(output, folder), commit, linux, mac, win)
    await assemble('ok')
    const final = path.join(output, 'ok')
    assert.equal(fs.readdirSync(final).length, 9)
    const combined = JSON.parse(fs.readFileSync(path.join(final, 'PROVENANCE.json')))
    assert.deepEqual(combined.linux, toolchain)
    assert.equal(combined.inputs.tree, tree)
    assert.equal(combined.inputs.mac, hash(path.join(mac, 'PROVENANCE.json')))
    assert.equal(spawnSync('sha256sum', ['-c', 'SHA256SUMS'], {cwd:final}).status, 0)
    fs.appendFileSync(path.join(mac, 'SHA256SUMS'), 'extra')
    await assert.rejects(assemble('bad-sums'), /Invalid mac checksums/)
    fs.appendFileSync(path.join(linux, source), 'extra')
    await assert.rejects(assemble('bad-archive'), /Changed candidate/)
  })

test('AppImage runtime survives mksquashfs and runs the staged entry point',
  {skip:!process.env.APPIMAGE_RUNTIME || process.platform !== 'linux' || process.arch !== 'x64'}, t => {
    const dir = directory(t)
    const app = path.join(dir, 'AppDir')
    fs.mkdirSync(path.join(app, 'resources/Notices'), {recursive:true})
    fs.writeFileSync(path.join(app, 'bloodroid-studio'), '#!/bin/sh\necho launched\n', {mode:0o755})
    configure(app)
    const archive = path.join(dir, 'fixture.AppImage')
    assemble(app, archive, checkedRuntime(process.env.APPIMAGE_RUNTIME))
    const run = spawnSync(archive, ['--appimage-extract-and-run'], {encoding:'utf8', timeout:10000})
    assert.equal(run.status, 0, run.stderr)
    assert.equal(run.stdout.trim(), 'launched')
  })

test('0.3.2 upgrade fixture detects lost settings and unexpected project changes', t => {
  const {seed, verify} = require('./upgrade-fixture.cjs')
  const dir = directory(t)
  const app = path.join(dir, 'app')
  fs.mkdirSync(app)
  fs.cpSync(path.join(__dirname, '../template'), path.join(app, 'template'), {recursive:true})
  const manifest = path.join(app, 'package.json')
  fs.writeFileSync(manifest, JSON.stringify({version}))
  assert.throws(() => seed(dir))
  fs.writeFileSync(manifest, JSON.stringify({version:'0.3.2'}))
  const home = seed(dir)
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  verify(home)
  assert.throws(() => verify(home, true))
  const file = path.join(home, 'Smoke Project/app/src/main/java/demo/editor/MainActivity.java')
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"Resume"', '"Studio edit verified"'))
  verify(home, true)
  fs.appendFileSync(file, 'extra')
  assert.throws(() => verify(home, true))
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(0, -5))
  const data = process.platform === 'darwin' ? 'Library/Application Support' : 'data'
  fs.unlinkSync(path.join(home, data, 'bloodroid-studio/logcat-filters.json'))
  assert.throws(() => verify(home, true), /logcat-filters/)
})

test('Linux release requires an exact ELF linker stamp', () => {
  const stamp = '  [    33]  Linker: Ubuntu LLD 18.1.3'
  assert.equal(linkerStamp('GCC: 13\n' + stamp), 'Ubuntu LLD 18.1.3')
  for (const other of ['GCC: 13', stamp + '0', stamp.replace('18.1.3', '19.1.0'), stamp + '\n' + stamp]) {
    assert.throws(() => linkerStamp(other), /Expected LLD/)
  }
})
