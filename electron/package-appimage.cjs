const fs = require('node:fs')
const path = require('node:path')
const { hash } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { name, version } = require('../package.json')

// AppImage/type2-runtime 20251108, runtime-x86_64. Avoid a moving continuous build.
const runtimeHash = '2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d'
function checkedRuntime(file) {
  if (!file) throw new Error('Set APPIMAGE_RUNTIME to the pinned runtime-x86_64 file')
  const data = fs.readFileSync(file)
  if (hash('sha256', data) !== runtimeHash) throw new Error('AppImage runtime checksum mismatch')
  return data
}

function configure(app) {
  const desktop = name + '.desktop'
  const entry = fs.readFileSync(path.join(__dirname, desktop), 'utf8')
  fs.writeFileSync(path.join(app, desktop), entry.replace('Exec=/opt/' + name + '/', 'Exec='))
  fs.copyFileSync(path.join(__dirname, 'icon.png'), path.join(app, name + '.png'))
  for (const file of ['AppImage-LICENSE', 'AppImage-NOTICES']) {
    fs.copyFileSync(path.join(__dirname, '../packaging/linux', file), path.join(app, 'resources/Notices', file))
  }
  fs.symlinkSync(name + '.png', path.join(app, '.DirIcon'))
  fs.symlinkSync(name, path.join(app, 'AppRun'))
}

function assemble(app, archive, runtime) {
  execFileSync('mksquashfs', [app, archive, '-offset', String(runtime.length),
    '-comp', 'zstd', '-Xcompression-level', '15', '-b', '1M', '-processors', '2',
    '-all-root', '-noappend', '-no-progress'], {stdio:'inherit'})
  // -noappend truncates its output. Fill the reserved prefix only afterwards.
  fs.writeFileSync(archive, runtime, {flag:'r+'})
  fs.chmodSync(archive, 0o755)
}

if (require.main === module) {
  const { stage } = require('./package-linux.cjs')
  const runtime = checkedRuntime(process.env.APPIMAGE_RUNTIME)
  const root = path.resolve(__dirname, '..')
  const dist = path.join(root, 'dist')
  fs.mkdirSync(dist, { recursive:true })
  const work = fs.mkdtempSync(path.join(dist, '.image-'))
  try {
    const app = path.join(work, 'AppDir')
    const archive = path.join(work, `Bloodroid-Studio-${version}-x86_64.AppImage`)
    stage(root, path.dirname(require('electron')), app)
    configure(app)
    assemble(app, archive, runtime)
    console.log(path.basename(archive), fs.statSync(archive).size, 'bytes')
    fs.renameSync(archive, path.join(dist, path.basename(archive)))
  } finally {
    fs.rmSync(work, { recursive:true, force:true })
  }
}

module.exports = { checkedRuntime, configure, assemble, runtimeHash }
