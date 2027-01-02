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

// Read the raw commit so even a shallow checkout records both PR parents.
// Hash the committed lockfile independently of working-tree line endings.
function sourceRecord() {
  const git = (...args) => execFileSync('git', args, {cwd:__dirname})
  const commit = git('rev-parse', 'HEAD').toString().trim()
  const header = git('cat-file', 'commit', commit).toString().split('\n\n')[0]
  const tree = header.match(/^tree ([a-f0-9]{40})$/m)[1]
  const parents = [...header.matchAll(/^parent ([a-f0-9]{40})$/gm)].map(match => match[1])
  const lockfile = createHash('sha256').update(git('cat-file', 'blob', commit + ':package-lock.json')).digest('hex')
  return {commit, tree, parents, lockfile}
}

async function retain(archive, directory, source, compilerSha256) {
  const expected = fs.readFileSync(archive + '.sha256', 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(expected) || !/^[a-f0-9]{40}$/.test(source.commit) ||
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
      ...source, version, platform:'windows-x64', electron:devDependencies.electron,
      compiler:{version:'0.0.30', archiveSha256:compilerSha256.toLowerCase()},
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
  const source = sourceRecord()
  if (process.platform !== 'win32' || process.arch !== 'x64' ||
      source.commit !== commit || execFileSync('git', ['status','--porcelain'], {cwd:__dirname}).length) {
    throw new Error('Expected a clean Windows x64 checkout at the tested commit')
  }
  retain(archive, directory, source, compiler).then(console.log).catch(error => {
    console.error(error.message)
    process.exitCode = 1
  })
}
module.exports = {retain, sourceRecord}
