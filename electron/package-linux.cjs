const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { name } = require('../package.json')

const { stageApp, bloodNotices, projectNotices } = require('./package-app.cjs')

function stage(root, runtime, output, blood = execFileSync(path.join(root, 'packaging/toolchain.sh'), {encoding:'utf8'}).trim()) {
  fs.rmSync(output, { recursive: true, force: true })
  fs.cpSync(runtime, output, {
    recursive: true,
    filter(source) {
      const file = path.relative(runtime, source)
      return file !== 'resources/default_app.asar' &&
        (!file.startsWith('locales/') || file === 'locales/en-US.pak')
    }
  })
  fs.renameSync(path.join(output, 'electron'), path.join(output, name))
  stageApp(root, path.join(output, 'resources/app'), path.join(root, 'build'))
  bloodNotices(blood, path.join(output, 'resources/Notices'))
  projectNotices(root, path.join(output, 'resources/Notices'))
}

if (require.main === module) {
  if (process.platform !== 'linux') throw new Error('Build this package on Linux')
  const root = path.resolve(__dirname, '..')
  const dist = path.join(root, 'dist')
  const folder = `${name}-linux-${process.arch}`
  const archive = path.join(dist, folder + '.tar.xz')
  stage(root, path.dirname(require('electron')), path.join(dist, folder))
  const compressor = process.arch === 'x64' ? 'xz -T2 --x86 --lzma2=preset=5' : 'xz -T2 -5'
  execFileSync('tar', ['-I', compressor, '-cf', archive, '-C', dist, folder])
  console.log(`${archive} (${(fs.statSync(archive).size / 1048576).toFixed(1)} MiB)`)
}

module.exports = { stage }
