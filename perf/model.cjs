#!/usr/bin/env node
// Times the native project model reader and checks it against Gradle.
// node perf/model.cjs <project>                   read time, peak memory, native and unread counts
// node perf/model.cjs <project> --gradle          also run Gradle once here and diff every project
// node perf/model.cjs <project> --reference FILE  diff against an export saved earlier (no Gradle run)
// node perf/model.cjs <project> --save FILE       with --gradle: keep the export for later runs
// Studio itself never runs Gradle. Only this developer tool does, through
// perf/model.init.gradle, to prove that the reader and Gradle agree.
// BS_BIN selects the worker build. MODEL_PLUGINS limits the compared plugin ids
// for exports written when fewer were known. JDK_DEFAULT names the JDK that wrote
// the export, whose version Gradle reports as jvmTarget where none is set.
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// Reader state is not part of the model. Dependency order is not significant.
// Left out of the comparison, because Gradle's export cannot carry them or adds
// them on its own: files under a build folder and desktop-only Compose
// artifacts among the dependencies, BuildConfig fields set per variant, the
// compile task's own jvmTarget, and the JDK's version standing in for an unset
// jvmTarget of a JVM project.
function canonical(m, exported = false) {
  const { status, reasons, ...rest } = JSON.parse(JSON.stringify(m))
  const key = d => JSON.stringify(d, Object.keys(d).sort())
  const only = process.env.MODEL_PLUGINS ? new Set(process.env.MODEL_PLUGINS.split(' ')) : null
  if (only) rest.plugins = (rest.plugins || []).filter(p => only.has(p))
  if (rest.android && typeof rest.android.compileSdk === 'string') rest.android.compileSdk = rest.android.compileSdk.replace(/\.0$/, '')
  // Gradle's export has no packaging rules; they are checked by comparing APKs.
  for (const k of ['kotlinVersion', 'agpVersion', 'kspVersion', 'kspArgs', 'roomSchemaDirectory', 'protobuf',
    'compilerArgs', 'optIn', 'compilerOptions', 'composeStability', 'composeFlags', 'composeCompiler']) delete rest[k]
  if (rest.android) for (const k of ['excludes', 'pickFirsts', 'merges', 'jniExcludes', 'jniPickFirsts', 'jniLegacyPackaging']) delete rest.android[k]
  // Settings of native code, packaging and tests, release options and the plugin
  // version: an export from Gradle does not carry them. Builds check them.
  if (rest.android) for (const k of ['settings', 'options', 'agp']) delete rest.android[k]
  if (rest.android) rest.android.buildConfigFields = (rest.android.buildConfigFields || []).filter(f => f.scope !== 'variants')
  if (rest.kotlin) {
    delete rest.kotlin.compileTaskJvmTarget
    if (!rest.android && (rest.kotlin.jvmTarget == null || (exported && rest.kotlin.jvmTarget === process.env.JDK_DEFAULT))) rest.kotlin.jvmTarget = '<jdk>'
  }
  const kept = (m.dependencies || []).filter(d => !(d.kind === 'files' && (d.files || []).every(f => f.includes('/build/'))) &&
    !/^org\.jetbrains\.compose\.(desktop|hot-reload)$/.test(d.group || ''))
  return { ...rest, dependencies: kept.sort((a, b) => key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0) }
}

// One Gradle run on a small heap with no daemon left behind. Developer use only.
function exportWithGradle(root, app, bin, env, out) {
  const wrapper = path.join(root, 'gradlew')
  const launcher = fs.existsSync(wrapper) ? ['/bin/sh', wrapper] : env.BS_GRADLE ? [env.BS_GRADLE] : null
  if (!launcher) throw new Error('The project has no gradlew and BS_GRADLE is not set')
  const known = spawnSync(path.join(bin, 'model'), ['plugins'], { env, input: '{}', encoding: 'utf8' }).stdout.trim()
  const args = [...launcher.slice(1), '--init-script', path.join(app, 'perf/model.init.gradle'), '--console=plain', '--no-daemon',
    '-Dorg.gradle.jvmargs=-Xmx1g -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8', '-Dkotlin.daemon.jvm.options=-Xmx1g',
    '-Dorg.gradle.configuration-cache=false', '-Dorg.gradle.unsafe.configuration-cache=false', '-Dorg.gradle.unsafe.isolated-projects=false',
    '-Dbloodroid.model.out=' + out, '-Dbloodroid.model.plugins=' + known, 'help']
  const run = spawnSync(launcher[0], args, { cwd: root, env, encoding: 'utf8', timeout: 1500000, maxBuffer: 1 << 28 })
  if (run.status !== 0) throw new Error('Gradle exited with ' + run.status + '\n' + (run.stderr || '').slice(-4000))
  return JSON.parse(fs.readFileSync(out, 'utf8'))
}

function differences(a, b, at = '', out = []) {
  const plain = v => v && typeof v === 'object' && !Array.isArray(v)
  if (plain(a) && plain(b)) {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      if (!(k in a)) out.push([at + '.' + k, undefined, b[k]])
      else if (!(k in b)) out.push([at + '.' + k, a[k], undefined])
      else differences(a[k], b[k], at + '.' + k, out)
    }
  } else if (Array.isArray(a) && Array.isArray(b)) {
    const text = v => JSON.stringify(v, plain(v) ? Object.keys(v).sort() : undefined)
    const left = a.map(text), right = b.map(text)
    const before = out.length
    for (const x of left) if (!right.includes(x)) out.push([at + '[]', JSON.parse(x), undefined])
    for (const x of right) if (!left.includes(x)) out.push([at + '[]', undefined, JSON.parse(x)])
    if (out.length === before && left.join() !== right.join()) out.push([at, 'order', 'order'])
  } else if (a !== b) out.push([at, a, b])
  return out
}

function worker(bin, op, env, input, timeout) {
  // /usr/bin/time reports the peak resident set of the worker itself.
  const timed = fs.existsSync('/usr/bin/time')
  const file = path.join(env.BS_DATA, 'rss')
  const start = process.hrtime.bigint()
  const run = timed
    ? spawnSync('/usr/bin/time', ['-f', '%M', '-o', file, path.join(bin, 'model'), op], { env, input, encoding: 'utf8', timeout, maxBuffer: 1 << 28 })
    : spawnSync(path.join(bin, 'model'), [op], { env, input, encoding: 'utf8', timeout, maxBuffer: 1 << 28 })
  const ms = Number(process.hrtime.bigint() - start) / 1e6
  if (run.status !== 0) throw new Error(run.stderr || 'model worker failed')
  return { result: JSON.parse(run.stdout), ms, kib: timed ? Number(fs.readFileSync(file, 'utf8').trim().split('\n').pop()) : null }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1]
}

function main() {
  const args = process.argv.slice(2)
  const gradle = args.includes('--gradle')
  const verbose = args.includes('--verbose')
  const option = name => args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : ''
  const reference = option('--reference'), save = option('--save')
  const target = args.find(a => !a.startsWith('--'))
  if (!target) { console.error('usage: node perf/model.cjs <project> [--gradle [--save FILE] | --reference FILE] [--verbose]'); process.exit(2) }
  const root = fs.realpathSync(target)
  const app = path.resolve(__dirname, '..')
  const bin = process.env.BS_BIN || path.join(app, 'build')
  const runs = Number(process.env.RUNS || 11)
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'model-perf-'))
  const data = path.join(scratch, 'data')
  const base = { PATH: process.env.PATH, HOME: process.env.HOME, BS_BIN: bin, BS_APP: app, BS_PROJECT: root }
  for (const name of ['JAVA_HOME', 'ANDROID_HOME', 'GRADLE_USER_HOME', 'BS_GRADLE']) if (process.env[name]) base[name] = process.env[name]
  try {
    const cold = [], warm = []
    let native, peak = 0
    for (let i = 0; i < runs; i++) {
      const fresh = path.join(scratch, 'run' + i)
      fs.mkdirSync(fresh)
      const first = worker(bin, 'read', { ...base, BS_DATA: fresh }, '{"full":true}', 120000)
      const again = worker(bin, 'read', { ...base, BS_DATA: fresh }, '{}', 120000)
      if (first.result.cached || !again.result.cached) throw new Error('cache did not behave as expected')
      cold.push(first.ms); warm.push(again.ms); peak = Math.max(peak, first.kib || 0)
      native = first.result
    }
    const report = { project: path.basename(root), projects: native.modules.length, native: native.native, unread: native.unread,
      readMs: +median(cold).toFixed(1), cachedMs: +median(warm).toFixed(1), peakMiB: +(peak / 1024).toFixed(1), reason: native.reason }
    if (gradle || reference) {
      let exported
      if (reference) exported = JSON.parse(fs.readFileSync(reference, 'utf8'))
      else {
        const began = Date.now()
        exported = exportWithGradle(root, app, bin, { ...base, BS_DATA: data }, save || path.join(scratch, 'export.json'))
        report.gradleMs = Date.now() - began
      }
      const byPath = new Map(exported.modules.map(m => [m.path, m]))
      report.gradle = exported.gradle
      report.identical = 0; report.different = 0; report.unreadDifferent = 0
      for (const m of native.modules) {
        const other = byPath.get(m.path)
        const found = other ? differences(canonical(m), canonical(other, true)) : [['', 'present', undefined]]
        if (m.status === 'native') found.length ? report.different++ : report.identical++
        else if (found.length) report.unreadDifferent++
        if (m.status !== 'native' && verbose) console.log(`${m.path} [unread] ${m.reasons[0]}`)
        if (found.length && (m.status === 'native' || verbose)) {
          console.log(`${m.path} [${m.status}] ${found.length} differences`)
          for (const [at, a, b] of found.slice(0, 12)) console.log('  ' + at, '| native:', JSON.stringify(a), '| gradle:', JSON.stringify(b))
        }
      }
      report.gradleOnly = exported.modules.filter(m => !native.modules.some(n => n.path === m.path)).map(m => m.path)
    }
    console.log(JSON.stringify(report))
    if (report.different) process.exitCode = 1
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true })
  }
}

module.exports = { canonical, differences }
if (require.main === module) main()
