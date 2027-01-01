// Compile a disposable copy with local test inputs. The production workers
// never accept overrides for metadata, download URLs or checksums.
const fs = require('node:fs')
const path = require('node:path')
const {execFileSync} = require('node:child_process')

module.exports = function build(dir, main, output) {
  const root = path.resolve(__dirname, '..')
  const blood = execFileSync(path.join(root, 'packaging/toolchain.sh'), {encoding:'utf8'}).trim()
  const source = path.join(root, 'native')
  fs.cpSync(source, dir, {
    recursive:true, force:false,
    filter:file => file.endsWith('.blood') || fs.statSync(file).isDirectory()
  })
  const env = {...process.env, BLOOD_TOOLCHAIN:'local', BLOOD_OFFLINE:'1', BLOOD_CPU:'generic',
    BLOOD_CC:process.env.BLOOD_CC || 'clang-18', XDG_CACHE_HOME:process.env.XDG_CACHE_HOME || path.join(root, '.tools/cache')}
  for (const name of ['BLOOD_DB','BLOOD_STD_STORE','BLOOD_PKG_CACHE','BLOOD_TOOLCHAIN_REPO']) delete env[name]
  execFileSync(path.join(blood, 'blood'), ['build', main, '-o', output], {cwd:dir, env})
}
