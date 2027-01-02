const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { hash } = require('node:crypto')
const { name, version } = require('../package.json')

const { stageApp, bloodNotices, projectNotices } = require('./package-app.cjs')

function checkWorkers(root) {
  if (process.platform !== 'linux' || process.arch !== 'x64') throw new Error('Linux packages require Linux x86-64')
  const verify = path.join(root, 'packaging/toolchain.sh')
  const blood = execFileSync(verify, {encoding:'utf8'}).trim()
  const stamp = execFileSync(verify, ['stamp'], {encoding:'utf8'}).trim()
  const [compiler, ...entries] = fs.readFileSync(path.join(root, 'build/toolchain.txt'), 'utf8').trim().split('\n')
  if (compiler !== stamp) throw new Error('Rebuild workers with the pinned compiler')
  const programs = fs.readFileSync(path.join(root, 'packaging/native.list'), 'utf8').trim().split(/\s+/)
  for (const program of programs) {
    const worker = path.join(root, 'build', program)
    const digest = hash('sha256', fs.readFileSync(worker))
    if (!entries.includes(program + ' ' + digest)) throw new Error('Unchecked worker: ' + program)
  }
  return blood
}

function stage(root, runtime, output, blood = checkWorkers(root)) {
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
  const archive = path.join(dist, `${name}-${version}-linux-x64.tar.xz`)
  stage(root, path.dirname(require('electron')), path.join(dist, folder))
  const compressor = 'xz -T2 --x86 --lzma2=preset=5'
  execFileSync('tar', ['-I', compressor, '-cf', archive, '-C', dist, folder])
  console.log(`${archive} (${(fs.statSync(archive).size / 1048576).toFixed(1)} MiB)`)
}

module.exports = { stage, checkWorkers }
