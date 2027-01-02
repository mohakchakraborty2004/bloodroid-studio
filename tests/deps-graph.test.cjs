// Run with node --test tests/deps-graph.test.cjs. Everything here resolves
// offline from a fixture cache. Network, D8 and Gradle comparisons are opt-in.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const sha = data => createHash('sha256').update(data).digest('hex')

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'Graph Test '))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const root = path.join(home, 'Project')
  const data = path.join(home, 'Studio データ')
  const cache = path.join(data, 'maven-v2')
  const env = { ...process.env, HOME: home, BS_BIN: bin, BS_APP: app, BS_PROJECT: root, BS_DATA: data,
    BS_SESSION: home, BS_DEPS_OFFLINE: '1' }
  fs.mkdirSync(root, { recursive: true })
  const dir = (g, a, v) => path.join(cache, ...g.split('.'), a, v)
  function put(id, ext, content) {
    const [g, a, v] = id.split(':')
    const file = path.join(dir(g, a, v), `${a}-${v}${ext}`)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    fs.writeFileSync(file + '.sha256', sha(content))
    return file
  }
  const tag = (name, value) => value ? `<${name}>${value}</${name}>` : ''
  const coordinates = id => { const [g, a, v] = id.split(':'); return tag('groupId', g) + tag('artifactId', a) + tag('version', v) }
  // dep: 'g:a:v' or { id, scope, optional, exclusions: ['g:a'], type }
  const entry = dep => {
    const d = typeof dep === 'string' ? { id: dep } : dep
    const exclusions = (d.exclusions || []).map(e => `<exclusion>${tag('groupId', e.split(':')[0])}${tag('artifactId', e.split(':')[1])}</exclusion>`).join('')
    return `<dependency>${coordinates(d.id)}${tag('scope', d.scope)}${tag('optional', d.optional)}${tag('type', d.type)}${tag('exclusions', exclusions)}</dependency>`
  }
  // A POM library with a JAR next to it.
  function pom(id, deps = [], extra = '') {
    put(id, '.pom', `<?xml version="1.0"?><project xmlns="http://maven.apache.org/POM/4.0.0"><modelVersion>4.0.0</modelVersion>${coordinates(id)}${extra}` +
      `<dependencies>${deps.map(entry).join('')}</dependencies></project>`)
    if (!/<packaging>pom/.test(extra)) return put(id, /<packaging>aar/.test(extra) ? '.aar' : '.jar', 'jar ' + id)
  }
  const managed = deps => `<dependencyManagement><dependencies>${deps.map(entry).join('')}</dependencies></dependencyManagement>`
  // Module metadata. variants: [{ name, attributes, dependencies, constraints, files, at, capabilities }]
  function module(id, variants) {
    const [group, name, version] = id.split(':')
    const dep = d => {
      const o = typeof d === 'string' ? { id: d } : d
      const [g, m, v] = o.id.split(':')
      const out = { group: g, module: m }
      if (v) out.version = o.strictly ? { strictly: v, requires: v } : { requires: v }
      if (o.exclusions) out.excludes = o.exclusions.map(e => ({ group: e.split(':')[0], module: e.split(':')[1] }))
      if (o.platform) out.attributes = { 'org.gradle.category': 'platform' }
      return out
    }
    put(id, '.module', JSON.stringify({ formatVersion: '1.1', component: { group, module: name, version },
      variants: variants.map(v => ({ name: v.name, attributes: v.attributes || {},
        ...(v.capabilities ? { capabilities: v.capabilities } : {}),
        ...(v.at ? { 'available-at': { url: 'x', group: v.at.split(':')[0], module: v.at.split(':')[1], version: v.at.split(':')[2] } } : {
          dependencies: (v.dependencies || []).map(dep), dependencyConstraints: (v.constraints || []).map(dep), files: v.files || [] })
      })) }, null, 1))
  }
  const runtimeAttributes = extra => ({ 'org.gradle.category': 'library', 'org.gradle.usage': 'java-runtime', ...extra })
  const apiAttributes = extra => ({ 'org.gradle.category': 'library', 'org.gradle.usage': 'java-api', ...extra })
  // A plain Gradle-published JAR library: api and runtime variants.
  function gradle(id, { api = [], runtime = [], constraints = [] } = {}) {
    const [, a, v] = id.split(':')
    const content = 'jar ' + id
    const file = put(id, '.jar', content)
    const files = [{ name: `${a}-${v}.jar`, url: `${a}-${v}.jar`, sha256: sha(content) }]
    module(id, [
      { name: 'apiElements', attributes: apiAttributes(), dependencies: api, constraints, files },
      { name: 'runtimeElements', attributes: runtimeAttributes(), dependencies: [...api, ...runtime], constraints, files }])
    return file
  }
  function graph(modules, options = {}) {
    const request = { schema: 1, root: ':app', modules: {}, ...options }
    for (const [name, deps] of Object.entries(modules)) {
      request.modules[name] = Array.isArray(deps) ? { dependencies: deps } : deps
    }
    const stdout = execFileSync(path.join(bin, 'deps'), ['graph'], { env, encoding: 'utf8', timeout: 180000,
      input: JSON.stringify(request), maxBuffer: 64 << 20 })
    const result = JSON.parse(stdout)
    result.ids = key => result.ok ? result.components.filter(c => c[key]).map(c => c.id).sort() : result.error
    return result
  }
  const impl = (id, extra = {}) => ({ scope: 'implementation', module: id, ...extra })
  return { home, root, data, cache, env, put, pom, managed, module, gradle, graph, impl, runtimeAttributes, apiAttributes, dir }
}

test('selects the highest version and applies constraints, strict and forced versions', t => {
  const { pom, gradle, graph, impl } = fixture(t)
  pom('t:c:1'); pom('t:c:2'); pom('t:c:3'); pom('t:c:1.10'); pom('t:c:1.9'); pom('t:z:9')
  pom('t:a:1', ['t:c:1'])
  pom('t:b:1', ['t:c:2'])
  let r = graph({ ':app': [impl('t:a:1'), impl('t:b:1')] })
  assert.deepEqual(r.ids('runtime'), ['t:a:1', 't:b:1', 't:c:2'], r.error)
  // Numeric parts compare as numbers: 1.10 is newer than 1.9.
  assert.deepEqual(graph({ ':app': [impl('t:c:1.9'), impl('t:c:1.10')] }).ids('runtime'), ['t:c:1.10'])
  // A constraint raises a library that is in the graph and adds nothing itself.
  gradle('t:k:1', { api: ['t:c:1'], constraints: ['t:c:3', 't:z:9'] })
  assert.deepEqual(graph({ ':app': [impl('t:k:1')] }).ids('runtime'), ['t:c:3', 't:k:1'])
  // The loser's dependencies leave the graph with it.
  pom('t:old:1', ['t:z:9']); pom('t:old:2')
  assert.deepEqual(graph({ ':app': [impl('t:old:1'), impl('t:old:2')] }).ids('runtime'), ['t:old:2'])
  r = graph({ ':app': [impl('t:a:1'), impl('t:b:1'), impl('t:c:1', { strictly: '1' })] })
  assert.deepEqual(r.ids('runtime'), ['t:a:1', 't:b:1', 't:c:1'])
  r = graph({ ':app': [impl('t:a:1'), impl('t:b:1')] }, { force: ['t:c:1'] })
  assert.deepEqual(r.ids('runtime'), ['t:a:1', 't:b:1', 't:c:1'])
  r = graph({ ':app': [impl('t:a:1'), { scope: 'implementation', module: 't:c:3', constraint: true },
    { scope: 'implementation', module: 't:z:9', constraint: true }] })
  assert.deepEqual(r.ids('runtime'), ['t:a:1', 't:c:3'])
})

test('excludes apply per dependency, only when every path excludes, per module and for transitive=false', t => {
  const { pom, gradle, graph, impl } = fixture(t)
  pom('t:x:1'); pom('t:y:1', ['t:x:1'])
  pom('t:a:1', ['t:x:1']); pom('t:b:1', ['t:x:1'])
  const drop = { exclude: [{ group: 't', module: 'x' }] }
  assert.deepEqual(graph({ ':app': [impl('t:a:1', drop), impl('t:b:1')] }).ids('runtime'), ['t:a:1', 't:b:1', 't:x:1'])
  assert.deepEqual(graph({ ':app': [impl('t:a:1', drop), impl('t:b:1', drop)] }).ids('runtime'), ['t:a:1', 't:b:1'])
  assert.deepEqual(graph({ ':app': { dependencies: [impl('t:a:1'), impl('t:b:1')], exclude: [{ group: 't', module: 'x' }] } }).ids('runtime'),
    ['t:a:1', 't:b:1'])
  assert.deepEqual(graph({ ':app': [impl('t:a:1', { exclude: [{ group: 't', module: '' }] })] }).ids('runtime'), ['t:a:1'])
  assert.deepEqual(graph({ ':app': [impl('t:y:1', { transitive: false })] }).ids('runtime'), ['t:y:1'])
  // Exclusions declared in a POM and in module metadata.
  pom('t:p:1', [{ id: 't:y:1', exclusions: ['t:x'] }])
  assert.deepEqual(graph({ ':app': [impl('t:p:1')] }).ids('runtime'), ['t:p:1', 't:y:1'])
  gradle('t:g:1', { api: [{ id: 't:y:1', exclusions: ['*:x'] }] })
  assert.deepEqual(graph({ ':app': [impl('t:g:1')] }).ids('runtime'), ['t:g:1', 't:y:1'])
  // A project's own exclusion covers what is reached through that project.
  const r = graph({ ':app': [{ scope: 'implementation', project: ':lib' }, impl('t:b:1')],
    ':lib': { dependencies: [impl('t:a:1')], exclude: [{ group: 't', module: 'x' }] } })
  assert.deepEqual(r.ids('runtime'), ['t:a:1', 't:b:1', 't:x:1'])
  assert.deepEqual(graph({ ':app': [{ scope: 'implementation', project: ':lib' }],
    ':lib': { dependencies: [impl('t:a:1')], exclude: [{ group: 't', module: 'x' }] } }).ids('runtime'), ['t:a:1'])
})

test('api and implementation decide what reaches the compile classpath', t => {
  const { pom, gradle, graph, impl } = fixture(t)
  pom('t:deep:1'); pom('t:late:1'); pom('t:priv:1'); pom('t:only:1'); pom('t:run:1'); pom('t:v:1'); pom('t:v:2')
  pom('t:pub:1', ['t:deep:1', { id: 't:late:1', scope: 'runtime' }, { id: 't:only:1', scope: 'provided' },
    { id: 't:only:1', scope: 'test' }])
  gradle('t:kit:1', { api: ['t:deep:1'], runtime: ['t:late:1'] })
  const modules = {
    ':app': [{ scope: 'implementation', project: ':lib' }, { scope: 'compileOnly', module: 't:only:1' },
      { scope: 'runtimeOnly', module: 't:run:1' }, impl('t:v:1')],
    ':lib': [{ scope: 'api', module: 't:pub:1' }, impl('t:priv:1'), impl('t:kit:1'), { scope: 'api', project: ':base' }, impl('t:v:2')],
    ':base': [{ scope: 'api', module: 't:kit:1' }, { scope: 'compileOnly', module: 't:only:1' }],
    ':unused': [impl('t:missing:1')]
  }
  let r = graph(modules, { consistentResolution: false })
  assert.deepEqual(r.ids('runtime'), ['t:deep:1', 't:kit:1', 't:late:1', 't:priv:1', 't:pub:1', 't:run:1', 't:v:2'], r.error)
  assert.deepEqual(r.ids('compile'), ['t:deep:1', 't:kit:1', 't:only:1', 't:pub:1', 't:v:1'])
  assert.deepEqual(r.projects, [{ path: ':app', runtime: true, compile: true }, { path: ':lib', runtime: true, compile: true },
    { path: ':base', runtime: true, compile: true }])
  // The Android plugin before 9.0 raises compile versions to the runtime ones.
  r = graph(modules)
  assert.deepEqual(r.ids('compile'), ['t:deep:1', 't:kit:1', 't:only:1', 't:pub:1', 't:v:2'])
  assert.equal(r.runtime.length, 7)
  assert.equal(r.compile.length, 5)
  assert.ok(r.compile.every(file => fs.readFileSync(file, 'utf8').startsWith('jar t:')))
  assert.match(graph({ ':app': [{ scope: 'api', project: ':nowhere' }] }).error, /unknown project :nowhere/)
  assert.match(graph({ ':lib': [] }).error, /root module/)
})

test('platforms: BOM POMs with imports and properties, module metadata platforms and enforced platforms', t => {
  const { pom, managed, module, graph, impl } = fixture(t)
  pom('t:x:5'); pom('t:x:9'); pom('t:y:7'); pom('t:w:2'); pom('t:needs:1', ['t:x:9'])
  pom('t:inner-bom:1', [], '<packaging>pom</packaging>' + managed(['t:y:7', 't:x:1']))
  pom('t:bom:1', [], '<packaging>pom</packaging><properties><x.version>5</x.version></properties>' +
    managed(['t:x:${x.version}', { id: 't:inner-bom:1', type: 'pom', scope: 'import' }, 't:unused:3']))
  const bom = { scope: 'implementation', module: 't:bom:1', platform: true }
  const bare = id => ({ scope: 'implementation', module: id })
  let r = graph({ ':app': [bom, bare('t:x'), bare('t:y')] })
  assert.deepEqual(r.ids('runtime'), ['t:bom:1', 't:x:5', 't:y:7'], r.error)
  assert.deepEqual(r.components.find(c => c.id === 't:bom:1'), { id: 't:bom:1', kind: 'none', runtime: true, compile: true,
    platform: true, metadata: 'pom' })
  // A platform recommends: a higher request still wins. An enforced one does not move.
  assert.deepEqual(graph({ ':app': [bom, impl('t:needs:1')] }).ids('runtime'), ['t:bom:1', 't:needs:1', 't:x:9'])
  assert.deepEqual(graph({ ':app': [{ ...bom, platform: 'enforced' }, impl('t:needs:1')] }).ids('runtime'),
    ['t:bom:1', 't:needs:1', 't:x:5'])
  assert.match(graph({ ':app': [bare('t:x')] }).error, /no version for t:x/)
  // Published with Gradle: constraints of the platform variant.
  module('t:gbom:1', [{ name: 'apiElements', attributes: { 'org.gradle.category': 'platform', 'org.gradle.usage': 'java-api' }, constraints: ['t:w:2'] },
    { name: 'runtimeElements', attributes: { 'org.gradle.category': 'platform', 'org.gradle.usage': 'java-runtime' }, constraints: ['t:w:2'] }])
  assert.deepEqual(graph({ ':app': [{ scope: 'api', module: 't:gbom:1', platform: true }, bare('t:w')] }).ids('compile'), ['t:gbom:1', 't:w:2'])
  // A library that brings its own BOM.
  module('t:core:1', [{ name: 'runtimeElements', attributes: { 'org.gradle.category': 'library', 'org.gradle.usage': 'java-runtime' },
    dependencies: [{ id: 't:gbom:1', platform: true }, 't:w'] }])
  assert.deepEqual(graph({ ':app': [impl('t:core:1')] }).ids('runtime'), ['t:core:1', 't:gbom:1', 't:w:2'])
})

test('module metadata: Android variants, redirects, sibling files, digests and feature variants', t => {
  const { put, pom, module, graph, impl, runtimeAttributes, apiAttributes, cache } = fixture(t)
  pom('t:dep-a:1'); pom('t:dep-j:1'); pom('t:fixture-dep:1')
  const android = { 'org.gradle.jvm.environment': 'android', 'org.jetbrains.kotlin.platform.type': 'androidJvm' }
  const desktop = { 'org.gradle.jvm.environment': 'standard-jvm', 'org.jetbrains.kotlin.platform.type': 'jvm', 'org.gradle.libraryelements': 'jar' }
  const aar = put('t:multi-android:1', '.aar', 'aar bytes')
  module('t:multi-android:1', [{ name: 'androidRuntimeElements-published', attributes: runtimeAttributes(android),
    dependencies: ['t:dep-a:1'], files: [{ name: 'multi.aar', url: 'multi-android-1.aar', sha256: sha('aar bytes') }] }])
  module('t:multi-desktop:1', [{ name: 'desktopRuntimeElements-published', attributes: runtimeAttributes(desktop), dependencies: ['t:dep-j:1'] }])
  module('t:multi:1', [
    { name: 'metadataApiElements', attributes: { 'org.gradle.category': 'library', 'org.gradle.usage': 'kotlin-metadata', 'org.jetbrains.kotlin.platform.type': 'common' } },
    { name: 'desktopRuntimeElements-published', attributes: runtimeAttributes(desktop), at: 't:multi-desktop:1' },
    { name: 'androidRuntimeElements-published', attributes: runtimeAttributes(android), at: 't:multi-android:1' },
    { name: 'iosArm64ApiElements-published', attributes: { 'org.gradle.category': 'library', 'org.gradle.usage': 'kotlin-api', 'org.jetbrains.kotlin.platform.type': 'native' }, at: 't:multi-ios:1' },
    { name: 'sourcesElements', attributes: runtimeAttributes({ 'org.gradle.category': 'documentation', 'org.gradle.docstype': 'sources' }) },
    { name: 'testFixturesRuntimeElements', attributes: runtimeAttributes(android), dependencies: ['t:fixture-dep:1'],
      capabilities: [{ group: 't', name: 'multi-test-fixtures', version: '1' }] }])
  let r = graph({ ':app': [impl('t:multi:1')] }, { unpack: false })
  assert.deepEqual(r.ids('runtime'), ['t:dep-a:1', 't:multi-android:1', 't:multi:1'], r.error)
  const picked = r.components.find(c => c.id === 't:multi-android:1')
  assert.deepEqual([picked.kind, picked.file, picked.sha256, picked.variant], ['aar', aar, sha('aar bytes'), 'androidRuntimeElements-published'])
  assert.equal(r.components.find(c => c.id === 't:multi:1').kind, 'none')
  // An explicitly requested wrapper has a digest in the report, but
  // only the selected implementation belongs on the runtime classpath.
  pom('t:consumer:1', [{ id: 't:multi:1', type: 'aar' }])
  const wrapper = put('t:multi:1', '.aar', 'wrapper')
  const reported = graph({ ':app': [impl('t:consumer:1')] }, { unpack: false, dependencyReport: true })
  assert.equal(reported.ok, true, reported.error)
  assert.ok(Buffer.from(reported.dependencyReport, 'base64').includes(Buffer.from(sha('wrapper'), 'hex')))
  assert.ok(!reported.runtime.includes(wrapper))
  // Without the Kotlin plugin nothing asks for a Kotlin platform. With no
  // JVM environment either, Gradle's preference for a plain JAR decides.
  const plainAndroid = { 'org.jetbrains.kotlin.platform.type': 'androidJvm' }
  const plainDesktop = { 'org.jetbrains.kotlin.platform.type': 'jvm', 'org.gradle.libraryelements': 'jar' }
  module('t:shapes:1', [{ name: 'releaseRuntimeElements-published', attributes: runtimeAttributes(plainAndroid), at: 't:multi-android:1' },
    { name: 'desktopRuntimeElements-published', attributes: runtimeAttributes(plainDesktop), at: 't:multi-desktop:1' }])
  assert.deepEqual(graph({ ':app': [impl('t:shapes:1')] }, { unpack: false }).ids('runtime'), ['t:dep-a:1', 't:multi-android:1', 't:shapes:1'])
  assert.deepEqual(graph({ ':app': [impl('t:shapes:1')] }, { kotlin: false }).ids('runtime'), ['t:dep-j:1', 't:multi-desktop:1', 't:shapes:1'])
  // The runtime variant is the classpath, the API variant what consumers compile against.
  const jar = put('t:split:1-android', '.jar', 'android jar')
  put('t:split:1', '.jar', 'jre jar')
  const files = [{ name: 'split-1-android.jar', url: '../1-android/split-1-android.jar', sha256: sha('android jar') }]
  module('t:split:1', [
    { name: 'jreRuntimeElements', attributes: runtimeAttributes({ 'org.gradle.jvm.environment': 'standard-jvm' }), dependencies: ['t:dep-j:1'],
      files: [{ name: 'split-1.jar', url: 'split-1.jar', sha256: sha('jre jar') }] },
    { name: 'androidApiElements', attributes: apiAttributes({ 'org.gradle.jvm.environment': 'android' }), dependencies: ['t:dep-a:1'], files },
    { name: 'androidRuntimeElements', attributes: runtimeAttributes({ 'org.gradle.jvm.environment': 'android' }),
      dependencies: ['t:dep-a:1', 't:fixture-dep:1'], files }])
  r = graph({ ':app': [{ scope: 'implementation', project: ':lib' }], ':lib': [{ scope: 'api', module: 't:split:1' }] })
  assert.deepEqual(r.ids('runtime'), ['t:dep-a:1', 't:fixture-dep:1', 't:split:1'], r.error)
  assert.deepEqual(r.ids('compile'), ['t:dep-a:1', 't:split:1'])
  assert.equal(r.components.find(c => c.id === 't:split:1').file, jar)
  // The file must be the one its metadata names.
  fs.writeFileSync(jar, 'other jar')
  fs.writeFileSync(jar + '.sha256', sha('other jar'))
  assert.match(graph({ ':app': [impl('t:split:1')] }).error, /t:split:1 – artifact does not match its module metadata/)
  // One library listed at two versions keeps the higher request.
  pom('t:two:1'); pom('t:two:2')
  module('t:twice:1', [{ name: 'runtimeElements', attributes: runtimeAttributes(), dependencies: ['t:two:1', 't:two:2'] }])
  assert.deepEqual(graph({ ':app': [impl('t:twice:1')] }).ids('runtime'), ['t:twice:1', 't:two:2'])
  // Metadata with no usable variant falls back to the POM beside it.
  pom('t:odd:1', ['t:dep-j:1'])
  module('t:odd:1', [{ name: 'jsRuntimeElements', attributes: { 'org.gradle.usage': 'kotlin-runtime', 'org.jetbrains.kotlin.platform.type': 'js' } }])
  assert.deepEqual(graph({ ':app': [impl('t:odd:1')] }).ids('runtime'), ['t:dep-j:1', 't:odd:1'])
  for (const url of ['../../escape/x.jar', '/etc/passwd.jar', '../1/../x.jar', 'a/b.jar', '..%2f1%2fx.jar']) {
    module('t:bad:1', [{ name: 'runtimeElements', attributes: runtimeAttributes(), files: [{ name: 'x.jar', url, sha256: sha('x') }] }])
    assert.match(graph({ ':app': [impl('t:bad:1')] }).error, /t:bad:1 – unsupported file/, url)
  }
  assert.equal(fs.existsSync(path.join(cache, 'escape')), false)
})

test('POM model: parents, properties, managed versions and exclusions, scopes, relocation', t => {
  const { put, pom, managed, graph, impl } = fixture(t)
  pom('t:m:4'); pom('t:n:1', ['t:noise:1']); pom('t:noise:1'); pom('t:o:1'); pom('t:inherited:1'); pom('t:new-home:2')
  pom('t:grand:1', [], '<packaging>pom</packaging><properties><m.version>3</m.version><n.version>1</n.version></properties>')
  pom('t:parent:1', ['t:inherited:1'], '<packaging>pom</packaging><parent><groupId>t</groupId><artifactId>grand</artifactId><version>1</version></parent>' +
    '<properties><m.version>4</m.version></properties>' +
    managed(['t:m:${m.version}', { id: 't:n:${n.version}', exclusions: ['t:noise'] }, { id: 't:o:1', scope: 'runtime' }]))
  // The child inherits group, version, dependencies, properties and managed entries.
  put('t:child:1', '.pom', `<project><modelVersion>4.0.0</modelVersion><parent><groupId>t</groupId><artifactId>parent</artifactId><version>1</version></parent>
    <artifactId>child</artifactId><!-- <dependencies><dependency><groupId>t</groupId><artifactId>comment</artifactId><version>1</version></dependency></dependencies> -->
    <build><plugins><plugin><configuration><bnd><![CDATA[ <dependency> ]]></bnd></configuration>
      <dependencies><dependency><groupId>t</groupId><artifactId>plugin</artifactId><version>1</version></dependency></dependencies></plugin></plugins></build>
    <dependencies><dependency><groupId>\${project.groupId}</groupId><artifactId>m</artifactId></dependency>
      <dependency><groupId>t</groupId><artifactId>n</artifactId></dependency><dependency><groupId>t</groupId><artifactId>o</artifactId></dependency>
      <dependency><groupId>t</groupId><artifactId>skip</artifactId><version>1</version><optional>true</optional></dependency></dependencies></project>`)
  put('t:child:1', '.jar', 'child')
  let r = graph({ ':app': [{ scope: 'implementation', project: ':lib' }], ':lib': [{ scope: 'api', module: 't:child:1' }] })
  assert.deepEqual(r.ids('runtime'), ['t:child:1', 't:inherited:1', 't:m:4', 't:n:1', 't:o:1'], r.error)
  // o is managed to runtime scope, so consumers do not compile against it.
  assert.deepEqual(r.ids('compile'), ['t:child:1', 't:inherited:1', 't:m:4', 't:n:1'])
  pom('t:moved:1', [], '<distributionManagement><relocation><artifactId>new-home</artifactId><version>2</version></relocation></distributionManagement>')
  r = graph({ ':app': [impl('t:moved:1')] })
  assert.deepEqual(r.ids('runtime'), ['t:moved:1', 't:new-home:2'])
  assert.equal(r.components[0].kind, 'none')
  pom('t:aar:1', ['t:m:4'], '<packaging>aar</packaging>')
  assert.equal(graph({ ':app': [impl('t:aar:1@aar')] }, { unpack: false }).components[0].kind, 'aar')
  for (const [body, reason] of [['<project><modelVersion>4.0.0</modelVersion><groupId>t</groupId><artifactId>other</artifactId><version>1</version></project>', /coordinate mismatch/],
    ['<!DOCTYPE project [<!ENTITY x "y">]><project/>', /t:broken:1 – invalid POM/], ['<project><dependencies></project>', /t:broken:1 – invalid POM/],
    ['<project><modelVersion>4.0.0</modelVersion><groupId>t</groupId><artifactId>broken</artifactId><version>1</version><dependencies><dependency>' +
      '<groupId>t</groupId><artifactId>m</artifactId><version>${undefined}</version></dependency></dependencies></project>', /unsupported coordinate/]]) {
    put('t:broken:1', '.pom', body)
    assert.match(graph({ ':app': [impl('t:broken:1')] }).error, reason)
  }
  assert.match(graph({ ':app': [impl('t:../x:1')] }).error, /unsupported coordinate/)
  assert.match(graph({ ':app': [impl('t:x:1/../2')] }).error, /unsupported coordinate/)
})

test('version catalog entries, bundles and Gradle configuration names', t => {
  const { pom, graph, root } = fixture(t)
  for (const id of ['t:core:1.2', 't:ktx:1.2', 't:rich:3', 't:plain:4', 't:split:5', 't:debug:1', 't:demo:1', 't:test:1', 't:managed:6']) pom(id)
  pom('t:bom:1', [], '<packaging>pom</packaging><dependencyManagement><dependencies><dependency><groupId>t</groupId><artifactId>managed</artifactId><version>6</version></dependency></dependencies></dependencyManagement>')
  fs.mkdirSync(path.join(root, 'gradle'))
  fs.writeFileSync(path.join(root, 'gradle/libs.versions.toml'), `# catalog
[versions]
core = "1.2" # trailing comment
rich = { strictly = "3", prefer = "3" }
"quoted" = '4'

[libraries]
androidx-core = { module = "t:core", version.ref = "core" }
androidx_core-ktx = { group = "t", name = "ktx", version = { ref = "core" } }
rich = { module = "t:rich", version.ref = "rich" }
plain = "t:plain:4"
split = { module = "t:split", version = "5" }
managed = { module = "t:managed" }
bom = { module = "t:bom", version = "1" }

[bundles]
kit = [
  "androidx-core", # the core
  "androidx_core-ktx",
]

[plugins]
android = { id = "com.android.application", version = "9.0.0" }
`)
  const use = (configuration, entry, extra = {}) => ({ configuration, catalog: entry, ...extra })
  const r = graph({ ':app': [use('implementation', 'libs.bundles.kit'), use('demoDebugImplementation', 'libs.rich'),
    use('api', 'libs.plain'), use('debugRuntimeOnly', 'libs.split'), use('implementation', 'libs.bom', { platform: true }),
    use('demoImplementation', 'libs.managed'),
    { configuration: 'debugImplementation', module: 't:debug:1' }, { configuration: 'demoCompileOnly', module: 't:demo:1' },
    { configuration: 'testImplementation', module: 't:test:1' }, { configuration: 'androidTestImplementation', module: 't:test:1' },
    { configuration: 'prodImplementation', module: 't:test:1' }, { configuration: 'releaseImplementation', module: 't:test:1' },
    { configuration: 'ksp', module: 't:test:1' }, { configuration: 'kapt', module: 't:test:1' }] },
  { catalog: 'gradle/libs.versions.toml', variant: { buildType: 'debug', flavors: ['demo'] } })
  assert.deepEqual(r.ids('runtime'), ['t:bom:1', 't:core:1.2', 't:debug:1', 't:ktx:1.2', 't:managed:6', 't:plain:4', 't:rich:3', 't:split:5'], r.error)
  assert.deepEqual(r.ids('compile'), ['t:bom:1', 't:core:1.2', 't:debug:1', 't:demo:1', 't:ktx:1.2', 't:managed:6', 't:plain:4', 't:rich:3'])
  const options = { catalog: 'gradle/libs.versions.toml' }
  assert.match(graph({ ':app': [use('implementation', 'libs.nothing')] }, options).error, /unknown version catalog entry libs.nothing/)
  assert.match(graph({ ':app': [] }, { catalog: '../outside.toml' }).error, /inside the project/)
  assert.match(graph({ ':app': [] }, { catalog: 'gradle/missing.toml' }).error, /cannot read version catalog/)
  assert.match(graph({ ':app': [{ scope: 'sideways', module: 't:core:1.2' }] }).error, /unknown dependency scope sideways/)
})

test('ranges and prefixes use the pinned version listing', t => {
  const { pom, graph, impl, cache } = fixture(t)
  for (const v of ['1.0', '1.5', '1.9', '2.0', '2.1-SNAPSHOT']) pom(`t:r:${v}`)
  const listing = `<metadata><groupId>t</groupId><artifactId>r</artifactId><versioning><latest>2.0</latest><versions>
    <version>1.0</version><version>1.5</version><version>1.9</version><version>2.0</version><version>2.1-SNAPSHOT</version></versions></versioning></metadata>`
  const file = path.join(cache, 't/r/maven-metadata.xml')
  fs.writeFileSync(file, listing)
  fs.writeFileSync(file + '.sha256', sha(listing))
  assert.deepEqual(graph({ ':app': [impl('t:r:[1.0,2.0)')] }).ids('runtime'), ['t:r:1.9'])
  assert.deepEqual(graph({ ':app': [impl('t:r:1.+')] }).ids('runtime'), ['t:r:1.9'])
  assert.deepEqual(graph({ ':app': [impl('t:r:latest.release')] }).ids('runtime'), ['t:r:2.0'])
  assert.deepEqual(graph({ ':app': [impl('t:r:[1.5]')] }).ids('runtime'), ['t:r:1.5'])
  assert.deepEqual(graph({ ':app': [impl('t:r:(,1.5]'), impl('t:r:1.0')] }).ids('runtime'), ['t:r:1.5'])
  assert.match(graph({ ':app': [impl('t:r:[3,4)')] }).error, /no version for t:r/)
  fs.appendFileSync(file, ' ')
  assert.match(graph({ ':app': [impl('t:r:1.+')] }).error, /integrity/)
})

test('offline misses, damaged files and unsafe cache entries fail with a reason and no partial answer', t => {
  const { pom, graph, impl, cache, data, home, env } = fixture(t)
  const jar = pom('t:a:1', ['t:b:1'])
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /offline cache miss for t\/b\/1\/b-1.pom/)
  const b = pom('t:b:1')
  assert.equal(graph({ ':app': [impl('t:a:1')] }).ok, true)
  assert.equal(graph({ ':app': [impl('t:a:1')] }, { offline: true }).ok, true)
  fs.appendFileSync(b, 'changed')
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /integrity/)
  // Metadata alone never touches the damaged JAR.
  assert.equal(graph({ ':app': [impl('t:a:1')] }, { metadataOnly: true }).ok, true)
  fs.unlinkSync(b)
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /offline cache miss for t\/b\/1\/b-1.jar/)
  fs.symlinkSync(jar, b)
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /unsafe dependency cache entry/)
  fs.unlinkSync(b)
  fs.writeFileSync(b, 'jar t:b:1')
  fs.unlinkSync(b + '.sha256')
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /integrity/)
  fs.rmSync(cache, { recursive: true })
  fs.symlinkSync(home, cache)
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /unsafe or unavailable dependency cache/)
  env.BS_DATA = 'relative'
  assert.match(graph({ ':app': [impl('t:a:1')] }).error, /unsafe or unavailable dependency cache/)
  env.BS_DATA = data
  const raw = input => JSON.parse(execFileSync(path.join(bin, 'deps'), ['graph'], { env, encoding: 'utf8', input }))
  assert.equal(raw('[]').ok, false)
  assert.equal(raw('{"modules":{":app":{}}}').ok, false)
})

test('resolves far more than 32 libraries with a small, flat memory footprint', t => {
  const { pom, gradle, graph, impl } = fixture(t)
  const count = 600
  for (let i = 0; i < count; i++) {
    const next = i + 1 < count ? [`t:n${i + 1}:1`] : []
    if (i % 2) pom(`t:n${i}:1`, next)
    else gradle(`t:n${i}:1`, { api: next, constraints: next })
  }
  const r = graph({ ':app': [impl('t:n0:1')] })
  assert.equal(r.ok, true, r.error)
  assert.equal(r.stats.components, count)
  assert.equal(r.runtime.length, count)
  assert.equal(r.compile.length, count)
  assert.equal(r.runtime[count - 1].endsWith(`n${count - 1}-1.jar`), true)
  assert.ok(r.stats.peakRssMiB < 48, `peak ${r.stats.peakRssMiB} MiB`)
})

function archive(home, name, entries) {
  const stage = fs.mkdtempSync(path.join(home, 'stage-'))
  for (const [entry, content] of Object.entries(entries)) {
    fs.mkdirSync(path.dirname(path.join(stage, entry)), { recursive: true })
    fs.writeFileSync(path.join(stage, entry), content)
  }
  const file = path.join(home, name)
  execFileSync('jar', ['--create', '--no-manifest', '--file', file, '-C', stage, '.'])
  return fs.readFileSync(file)
}

test('unpacks each AAR once into a content-addressed directory and exposes its parts', t => {
  const { put, pom, graph, impl, data, home } = fixture(t)
  const classes = archive(home, 'classes.jar', { 'com/example/Widget.class': 'class bytes' })
  const aar = archive(home, 'widget.aar', { 'classes.jar': classes, 'libs/b-helper.jar': classes, 'libs/a-helper.jar': classes,
    'libs/notes.txt': 'not a jar', 'AndroidManifest.xml': '<manifest package="com.example.widget"/>', 'R.txt': 'int string title 0x0\n',
    'res/values/strings.xml': '<resources><string name="title">Widget</string></resources>', 'proguard.txt': '-keep class com.example.**',
    'jni/arm64-v8a/libwidget.so': 'elf', 'assets/data.bin': 'asset' })
  pom('t:widget:1', ['t:plain:1'], '<packaging>aar</packaging>')
  put('t:widget:1', '.aar', aar)
  pom('t:bare:1', [], '<packaging>aar</packaging>')
  put('t:bare:1', '.aar', archive(home, 'bare.aar', { 'AndroidManifest.xml': '<manifest package="com.example.bare"/>' }))
  pom('t:plain:1')
  const modules = { ':app': [impl('t:widget:1'), { scope: 'compileOnly', module: 't:bare:1' }] }
  const r = graph(modules)
  assert.equal(r.ok, true, r.error)
  const dir = path.join(data, 'aar-v1', createHash('sha256').update(aar).digest('hex'))
  const widget = r.components.find(c => c.id === 't:widget:1')
  assert.deepEqual(widget.aar, { dir, manifest: path.join(dir, 'AndroidManifest.xml'), res: path.join(dir, 'res'), rtxt: path.join(dir, 'R.txt'),
    proguard: path.join(dir, 'proguard.txt'), jni: path.join(dir, 'jni'), assets: path.join(dir, 'assets'),
    jars: [path.join(dir, 'classes.jar'), path.join(dir, 'libs/a-helper.jar'), path.join(dir, 'libs/b-helper.jar')] })
  assert.equal(fs.readFileSync(path.join(dir, 'jni/arm64-v8a/libwidget.so'), 'utf8'), 'elf')
  assert.equal(fs.readFileSync(path.join(dir, 'res/values/strings.xml'), 'utf8').includes('Widget'), true)
  const bare = r.components.find(c => c.id === 't:bare:1')
  assert.deepEqual(Object.keys(bare.aar), ['dir', 'manifest', 'jars'])
  assert.deepEqual(bare.aar.jars, [])
  // Classes of the AAR and its bundled JARs are on the classpaths, in order.
  assert.deepEqual(r.runtime, [...widget.aar.jars, r.components.find(c => c.id === 't:plain:1').file])
  assert.deepEqual(r.compile, r.runtime)
  // A second resolution reuses the directory: nothing is extracted again.
  const marker = path.join(dir, 'classes.jar')
  const before = fs.statSync(marker).ino
  fs.writeFileSync(path.join(dir, 'kept'), 'still here')
  assert.deepEqual(graph(modules).components, r.components)
  assert.equal(fs.statSync(marker).ino, before)
  assert.equal(fs.existsSync(path.join(dir, 'kept')), true)
  assert.deepEqual(fs.readdirSync(path.join(data, 'aar-v1')).filter(name => name.startsWith('.')), [])
  assert.equal(graph(modules, { unpack: false }).components.find(c => c.id === 't:widget:1').aar, undefined)
  // Not an archive: a clear failure, and nothing is published for it.
  put('t:bare:1', '.aar', 'not a zip')
  assert.match(graph(modules).error, /t:bare:1 – cannot unpack the Android library/)
  assert.equal(fs.readdirSync(path.join(data, 'aar-v1')).length, 2)
})

test('an AAR must not leave a link in the cache', t => {
  const { put, pom, graph, impl, data, home } = fixture(t)
  const file = path.join(home, 'link.aar')
  // An archive entry that is a symbolic link (Unix mode 0120777).
  const script = 'import sys, zipfile\nz = zipfile.ZipFile(sys.argv[1], "w")\nz.writestr("AndroidManifest.xml", "<manifest/>")\n' +
    'i = zipfile.ZipInfo("res")\ni.create_system = 3\ni.external_attr = 0o120777 << 16\nz.writestr(i, "/etc")\nz.close()\n'
  try { execFileSync('python3', ['-I', '-c', script, file]) } catch { t.skip('python3 is unavailable'); return }
  pom('t:link:1', [], '<packaging>aar</packaging>')
  put('t:link:1', '.aar', fs.readFileSync(file))
  assert.match(graph({ ':app': [impl('t:link:1')] }).error, /cannot unpack/)
  assert.deepEqual(fs.readdirSync(path.join(data, 'aar-v1')), [])
})

test('writes one signature index per library JAR, shared by content', t => {
  const { put, pom, graph, impl, home, data } = fixture(t)
  const source = path.join(home, 'src/com/example/Box.java')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, `package com.example;
    public class Box<T extends Comparable<T>> implements Runnable {
      public static final long LIMIT = 1L << 40; protected java.util.List<T> items; private int hidden; double weight;
      public Box(T first) {} public <R> R map(java.util.function.Function<T, R> f) { return null; }
      public void run() {} private void secret() {} void local() {}
      public interface Listener { void changed(String name); }
    }
    class Quiet { public void unseen() {} }`)
  const out = path.join(home, 'classes')
  execFileSync('javac', ['-d', out, '--release', '8', '-proc:none', source], { stdio: 'pipe' })
  const jar = path.join(home, 'box.jar')
  execFileSync('jar', ['--create', '--file', jar, '-C', out, '.'])
  const bytes = fs.readFileSync(jar)
  pom('t:box:1')
  put('t:box:1', '.jar', bytes)
  pom('t:empty:1')
  pom('t:widget:1', ['t:box:1', 't:empty:1'], '<packaging>aar</packaging>')
  const aar = archive(home, 'widget.aar', { 'classes.jar': bytes, 'AndroidManifest.xml': '<manifest/>' })
  put('t:widget:1', '.aar', aar)
  const r = graph({ ':app': [impl('t:widget:1')] }, { signatures: true })
  assert.equal(r.ok, true, r.error)
  const store = path.join(data, 'sig-v1')
  assert.deepEqual(r.signatures.map(e => e.index), [path.join(store, sha(aar) + '-0.sig'), path.join(store, sha(bytes) + '.sig')])
  assert.deepEqual(r.signatures.map(e => e.jar), r.runtime.slice(0, 2))
  const text = fs.readFileSync(r.signatures[1].index, 'utf8')
  assert.equal(text, fs.readFileSync(r.signatures[0].index, 'utf8'))
  const lines = text.split('\n').slice(0, -1)
  assert.equal(lines[0], 'bloodroid-signatures 1')
  for (const line of [
    'C\t1537\tcom/example/Box$Listener\tjava/lang/Object\t\t',
    'M\t1025\tchanged\t(Ljava/lang/String;)V\t',
    'C\t33\tcom/example/Box\tjava/lang/Object\tjava/lang/Runnable\t<T::Ljava/lang/Comparable<TT;>;>Ljava/lang/Object;Ljava/lang/Runnable;',
    'F\t25\tLIMIT\tJ\t', 'F\t4\titems\tLjava/util/List;\tLjava/util/List<TT;>;',
    'M\t1\t<init>\t(Ljava/lang/Comparable;)V\t(TT;)V',
    'M\t1\tmap\t(Ljava/util/function/Function;)Ljava/lang/Object;\t<R:Ljava/lang/Object;>(Ljava/util/function/Function<TT;TR;>;)TR;',
    'M\t1\trun\t()V\t']) assert.ok(lines.includes(line), line + '\n' + text)
  assert.doesNotMatch(text, /hidden|secret|weight|local|Quiet|unseen/)
  assert.equal(lines.length, 9)
  // Built once: the second resolution leaves the files alone.
  const stamp = r.signatures.map(e => fs.statSync(e.index).ino)
  const again = graph({ ':app': [impl('t:widget:1')] }, { signatures: true })
  assert.deepEqual(again.signatures, r.signatures)
  assert.deepEqual(again.signatures.map(e => fs.statSync(e.index).ino), stamp)
  assert.deepEqual(fs.readdirSync(store).filter(name => !name.endsWith('.sig')), [])
  // Not a class archive: no index, and the build still resolves.
  put('t:box:1', '.jar', 'not a zip')
  const damaged = graph({ ':app': [impl('t:box:1')] }, { signatures: true })
  assert.equal(damaged.ok, true, damaged.error)
  assert.deepEqual(damaged.signatures, [])
  assert.equal(graph({ ':app': [impl('t:empty:1')] }).signatures, undefined)
})

test('dexes each library once and reuses it by content', { skip: process.env.BS_DEPS_D8 !== '1' }, t => {
  const { put, pom, graph, impl, home, data } = fixture(t)
  const source = path.join(home, 'src/com/example/Greeter.java')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'package com.example; public class Greeter { public Runnable hello() { return () -> System.out.println("hi"); } }')
  const out = path.join(home, 'classes')
  execFileSync('javac', ['-d', out, '--release', '8', '-proc:none', source], { stdio: 'pipe' })
  const jar = path.join(home, 'greeter.jar')
  execFileSync('jar', ['--create', '--file', jar, '-C', out, '.'])
  pom('t:greeter:1')
  put('t:greeter:1', '.jar', fs.readFileSync(jar))
  pom('t:widget:1', ['t:greeter:1'], '<packaging>aar</packaging>')
  put('t:widget:1', '.aar', archive(home, 'widget.aar', { 'classes.jar': fs.readFileSync(jar), 'AndroidManifest.xml': '<manifest/>' }))
  const options = { predex: true, minSdk: 24 }
  const r = graph({ ':app': [impl('t:widget:1')] }, options)
  assert.equal(r.ok, true, r.error)
  assert.equal(r.dex.length, 2)
  assert.deepEqual(r.dex.map(d => d.jar), r.runtime)
  for (const { dex } of r.dex) {
    assert.equal(dex.startsWith(path.join(data, 'predex-v1') + path.sep), true)
    assert.match(execFileSync('unzip', ['-Z1', dex], { encoding: 'utf8' }), /classes\.dex/)
  }
  const stamp = r.dex.map(d => fs.statSync(d.dex).mtimeMs)
  const again = graph({ ':app': [impl('t:widget:1')] }, options)
  assert.deepEqual(again.dex, r.dex)
  assert.deepEqual(again.dex.map(d => fs.statSync(d.dex).mtimeMs), stamp)
  // Below API 24 desugaring depends on the other libraries, so the key changes.
  const low = graph({ ':app': [impl('t:widget:1')] }, { predex: true, minSdk: 21 })
  assert.equal(low.ok, true, low.error)
  assert.notEqual(path.dirname(low.dex[0].dex), path.dirname(r.dex[0].dex))
  assert.match(path.basename(path.dirname(low.dex[0].dex)), /-min21-cp[0-9a-f]{32}$/)
})

test('real Google Maven and Maven Central graph, then offline and byte-identical',
  { skip: process.env.BS_DEPS_NETWORK !== '1' }, t => {
    const { graph, impl, env } = fixture(t)
    env.BS_DEPS_OFFLINE = '0'
    const modules = { ':app': [impl('androidx.core:core-ktx:1.13.0'), impl('com.squareup.okhttp3:okhttp:4.12.0'),
      impl('com.google.guava:guava:33.0.0-jre')] }
    const online = graph(modules)
    assert.equal(online.ok, true, online.error)
    assert.ok(online.stats.downloaded > 40)
    const by = id => online.components.find(c => c.id.startsWith(id + ':'))
    assert.deepEqual([by('androidx.core:core').kind, by('androidx.core:core').repository], ['aar', 'google'])
    assert.deepEqual([by('com.squareup.okio:okio-jvm').kind, by('com.squareup.okio:okio-jvm').repository], ['jar', 'central'])
    assert.match(by('com.google.guava:guava').file, /guava-33\.0\.0-android\.jar$/)
    assert.equal(by('org.jetbrains.kotlin:kotlin-stdlib').id, 'org.jetbrains.kotlin:kotlin-stdlib:1.9.10')
    assert.equal(fs.existsSync(path.join(by('androidx.core:core').aar.dir, 'classes.jar')), true)
    for (const c of online.components.filter(c => c.file)) {
      assert.equal(sha(fs.readFileSync(c.file)), c.sha256, c.id)
    }
    // Kotlin metadata travels with the class it describes.
    const signed = graph(modules, { signatures: true })
    const stdlib = signed.signatures.find(e => /kotlin-stdlib-1\.9\.10\.jar$/.test(e.jar))
    const index = fs.readFileSync(stdlib.index, 'utf8')
    assert.match(index, /^C\t\d+\tkotlin\/collections\/CollectionsKt\t.*\nK\tmv\t1\t9\t0\nK\tk\t4\n/m)
    assert.match(index, /^K\td1\t.+\nK\td2\t/m)
    assert.ok(signed.runtime.every(jar => signed.signatures.some(e => e.jar === jar)))
    env.BS_DEPS_OFFLINE = '1'
    const offline = graph(modules)
    assert.deepEqual(offline.components, online.components)
    assert.equal(offline.stats.downloaded, 0)
  })

test('public JitPack graph, then warm and offline without a download',
  { skip: process.env.BS_DEPS_JITPACK_NETWORK !== '1' }, t => {
    const { graph, impl, env } = fixture(t)
    env.BS_DEPS_OFFLINE = '0'
    // Published official JitPack example; no private repositories or build setup.
    const modules = { ':app': [impl('com.github.jitpack:maven-simple:1.0')] }
    const online = graph(modules, { jitpack: true })
    assert.equal(online.ok, true, online.error)
    assert.equal(online.components.length, 1)
    const lib = online.components[0]
    assert.deepEqual([lib.id, lib.kind, lib.repository],
      ['com.github.jitpack:maven-simple:1.0', 'jar', 'jitpack'])
    assert.equal(sha(fs.readFileSync(lib.file)), lib.sha256)
    assert.match(online.log, /JitPack/)
    assert.ok(online.stats.downloaded >= 2)
    const warm = graph(modules, { jitpack: true })
    assert.deepEqual(warm.components, online.components)
    assert.equal(warm.stats.downloaded, 0)
    env.BS_DEPS_OFFLINE = '1'
    const offline = graph(modules, { jitpack: true })
    assert.deepEqual(offline.components, online.components)
    assert.equal(offline.stats.downloaded, 0)
  })

test('release dependency metadata uses selected runtime artifacts, hashes and edges', t => {
  const { pom, graph, impl } = fixture(t)
  pom('t:a:1', ['t:b:1', 't:c:1'])
  pom('t:b:1')
  pom('t:b:2')
  pom('t:c:1')
  const modules = { ':app': [impl('t:a:1', { exclude: [{ group:'t', module:'c' }] }),
    { scope:'compileOnly', module:'t:c:1' }] }
  const opts = { force:['t:b:2'] }
  assert.equal(graph(modules, opts).dependencyReport, undefined)
  const result = graph(modules, { ...opts, dependencyReport:true })
  assert.deepEqual(result.ids('runtime'), ['t:a:1', 't:b:2'])
  // AppDependencies with two Maven libraries, one edge (0 -> 1) and
  // one dependency of the base module (0). The fixture has no origin URL.
  const library = (name, version) => Buffer.concat([
    Buffer.from([10,47, 10,9, 10,1,116, 18,1,name.charCodeAt(0), 42,1,version.charCodeAt(0), 18,34,10,32]),
    Buffer.from(sha('jar t:' + name + ':' + version), 'hex')
  ])
  assert.deepEqual(Buffer.from(result.dependencyReport, 'base64'), Buffer.concat([
    library('a', '1'), library('b', '2'),
    Buffer.from([18,3,18,1,1, 26,9,10,4,98,97,115,101,18,1,0])
  ]))
})
