// Retain the exact ZIP that the Windows probe extracted and tested.
const fs = require('node:fs')
const path = require('node:path')
const {createHash} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const {name, version, devDependencies} = require('../../package.json')

async function digest(file) {
  const hash = createHash('sha256')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

async function retain(archive, directory, commit, compilerSha256) {
  const expected = fs.readFileSync(archive + '.sha256', 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(expected) || !/^[a-f0-9]{40}$/.test(commit) ||
      !/^[a-f0-9]{64}$/i.test(compilerSha256)) throw new Error('Invalid candidate provenance')
  const file = `${name}-${version}-windows-x64.zip`
  const zip = path.join(directory, file)
  const provenance = path.join(directory, 'PROVENANCE.json')
  fs.mkdirSync(directory)
  try {
    fs.copyFileSync(archive, zip, fs.constants.COPYFILE_EXCL)
    const sha256 = await digest(zip)
    if (sha256 !== expected) throw new Error('ZIP changed since extraction')
    const asset = {file, bytes:fs.statSync(zip).size, sha256}
    const record = {
      commit, version, platform:'windows-x64', electron:devDependencies.electron,
      compiler:{version:'0.0.30', archiveSha256:compilerSha256.toLowerCase()},
      lockfile:await digest(path.resolve(__dirname, '../../package-lock.json')),
      assets:[asset]
    }
    fs.writeFileSync(provenance, JSON.stringify(record, null, 2) + '\n', {flag:'wx'})
    fs.writeFileSync(path.join(directory, 'SHA256SUMS'),
      `${sha256}  ${file}\n${await digest(provenance)}  PROVENANCE.json\n`, {flag:'wx'})
    return asset
  } catch (error) {
    fs.rmSync(directory, {recursive:true, force:true})
    throw error
  }
}

if (require.main === module) {
  const [archive, directory, commit, compiler] = process.argv.slice(2)
  const git = (...args) => execFileSync('git', args, {encoding:'utf8', cwd:__dirname}).trim()
  if (process.platform !== 'win32' || process.arch !== 'x64' ||
      git('rev-parse', 'HEAD') !== commit || git('status', '--porcelain')) {
    throw new Error('Expected a clean Windows x64 checkout at the tested commit')
  }
  retain(archive, directory, commit, compiler).then(console.log).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
module.exports = {retain}
