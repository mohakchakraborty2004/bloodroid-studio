// Local test transport for the disposable Blood dependency resolver only.
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const config = fs.readFileSync(0, 'utf8')
const phase = process.env.JITPACK_FIXTURE_PHASE
for (const match of config.matchAll(/url = "([^"]+)"\noutput = "([^"]+)"\n/g)) {
  const [, url, name] = match
  fs.appendFileSync(process.env.JITPACK_FIXTURE_LOG, url + '\n')
  const artifact = /^https:\/\/jitpack\.io\/com\/github\/fixture\/demo\/(\d\.\d)\/demo-\1\.(pom|jar|module)(\.sha256|\.sha1)?$/.exec(url)
  let status = 404
  let body = 'File not found'
  if (artifact) {
    const [, version, ext, sum] = artifact
    const jar = 'fixture artifact ' + version
    const available = phase === 'ready' ? ext !== 'module'
      : phase === 'pom-only' ? ext === 'pom'
      : phase === 'module-only' && ext !== 'pom'
    if (available) {
      status = 200
      body = ext === 'pom'
        ? `<project><modelVersion>4.0.0</modelVersion><groupId>com.github.fixture</groupId><artifactId>demo</artifactId><version>${version}</version></project>`
        : ext === 'module' ? JSON.stringify({
          formatVersion: '1.1',
          component: { group: 'com.github.fixture', module: 'demo', version },
          variants: ['java-api', 'java-runtime'].map(usage => ({
            name: usage, attributes: { 'org.gradle.category': 'library', 'org.gradle.usage': usage },
            files: [{ name: `demo-${version}.jar`, url: `demo-${version}.jar`,
              sha256: createHash('sha256').update(jar).digest('hex') }]
          }))
        }) : jar
      // Published JitPack artifacts may only have a SHA-1 sidecar. The real
      // resolver must still verify and save its SHA-256 pin.
      if (sum === '.sha1') body = createHash('sha1').update(body).digest('hex')
      if (sum === '.sha256') { status = 404; body = 'File not found' }
    } else if (phase === 'forbidden') {
      status = 403
      body = 'Forbidden'
    }
  }
  fs.writeFileSync(name, body)
  process.stdout.write(`${status} ${name}\n`)
}
