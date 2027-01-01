// Runs the release step on R8 inputs captured from a Gradle build, for apps
// the module graph cannot compile yet. Measures its time and peak memory and
// puts its DEX files and resources into a copy of Gradle's APK, so
// release-compare.cjs can compare the two.
//
//   ./gradlew :app:assembleRelease -Dorg.gradle.jvmargs=-Dcom.android.tools.r8.dumpinputtodirectory=DIR
//   unzip DIR/dump*.zip -d DUMP
//   GRADLE_USER_HOME=... node perf/forge/r8-replay.cjs DUMP AGP_VERSION GRADLE.apk OUT.apk [heap MB]
//
// Needs JDK 17 and the SDK build-tools (aapt, aapt2) on PATH. R8 and the
// plugin come from the Gradle cache.
const {execFileSync, spawn} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const [dump, agp, reference, out, heap = '1200'] = process.argv.slice(2)
const cache = path.join(process.env.GRADLE_USER_HOME, 'caches/modules-2/files-2.1')
const jar = (group, name, version) => {
  const dir = path.join(cache, group, name, version)
  return fs.readdirSync(dir).map(hash => path.join(dir, hash, `${name}-${version}.jar`)).find(fs.existsSync)
}
const run = (cmd, ...args) => execFileSync(cmd, args, {stdio:['ignore', 'pipe', 'inherit'], maxBuffer:1 << 28}).toString()
const input = name => { const file = path.join(path.resolve(dump), name); return fs.existsSync(file) ? [file] : [] }
const properties = fs.readFileSync(input('build.properties')[0], 'utf8')
const property = name => properties.match(new RegExp(`^${name}=(.*)$`, 'm'))?.[1]

const work = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'r8-replay-'))
process.on('exit', () => fs.rmSync(work, {recursive:true, force:true}))
const r8 = jar('com.android.tools.build', 'builder', agp), plugin = jar('com.android.tools.build', 'gradle', agp)
const resources = input('feature-1.ap_')[0]
const lines = Object.entries({
  mode:['r8'], work:[work], report:[path.join(work, 'report')], min:[property('min-api')], agp:[agp], threads:['2'],
  lib:input('library.jar'), cp:input('classpath.jar'), program:input('program.jar'), data:input('program.jar'),
  rules:input('proguard.config'), plugin:[plugin], profgen:[plugin, jar('org.jetbrains.kotlin', 'kotlin-stdlib', '2.2.10'), jar('org.ow2.asm', 'asm', '9.8')],
  profile:input('art-profile-1.txt'), startup:input('startup-profile-1.txt'), desugar:input('desugared-library.json'),
  compat:property('force-proguard-compatibility') === 'true' ? ['1'] : [],
  ...(resources && {resin:[resources], resout:[path.join(work, 'shrunk.ap_')], optimized:property('optimized-resource-shrinking') === 'true' ? ['1'] : []}),
}).flatMap(([key, values]) => values.map(value => `${key}=${value}\n`))
fs.writeFileSync(path.join(work, 'args'), lines.join(''))
run('javac', '-Xlint:none', '-nowarn', '-d', work, '-cp', r8, path.join(__dirname, '../../forge/ForgeShrink.java'))

// The flags of `java` in native/forge_release.blood.
const mb = Number(heap), start = Date.now()
const child = spawn('java', [`-Xmx${mb}m`, '-Xms64m', '-XX:+UseSerialGC', `-XX:MaxNewSize=${mb >= 576 ? 96 : Math.floor(mb / 6)}m`,
  '-XX:TieredStopAtLevel=1', '-XX:MaxMetaspaceSize=192m', '-XX:ReservedCodeCacheSize=96m', '-XX:-UsePerfData', '-cp', work + ':' + r8, 'ForgeShrink', path.join(work, 'args')],
{stdio:'inherit', env:{...process.env, MALLOC_ARENA_MAX:'1'}})
let peak = 0
const timer = setInterval(() => {
  try { peak = Math.max(peak, Number(fs.readFileSync(`/proc/${child.pid}/status`, 'utf8').match(/VmHWM:\s+(\d+)/)?.[1] || 0)) } catch { /* ended */ }
}, 200)
child.on('exit', code => {
  clearInterval(timer)
  console.log(`R8 of AGP ${agp}, ${mb} MiB heap: ${((Date.now() - start) / 1000).toFixed(1)} s, peak ${(peak / 1024).toFixed(0)} MiB, exit ${code}`)
  if (code) return process.exit(code)
  fs.copyFileSync(reference, out)
  const names = run('unzip', '-Z1', reference).split('\n')
  const swap = (from, pick) => {
    const old = names.filter(pick)
    for (let i = 0; i < old.length; i += 500) run('aapt', 'remove', path.resolve(out), ...old.slice(i, i + 500))
    const dir = fs.mkdtempSync(path.join(work, 'x')), fresh = run('unzip', '-Z1', from).split('\n').filter(n => n && pick(n))
    run('unzip', '-q', from, '-d', dir)
    // Stored and compressed as the Android plugin does.
    const plain = name => /\.(arsc|png)$/.test(name)
    for (const [flags, list] of [['ufM0', fresh.filter(plain)], ['ufM', fresh.filter(n => !plain(n))]]) {
      for (let i = 0; i < list.length; i += 500) {
        execFileSync('jar', [flags, path.resolve(out), ...list.slice(i, i + 500)], {cwd:dir, stdio:['ignore', 'ignore', 'inherit']})
      }
    }
  }
  // The last DEX file of an app with core library desugaring is that library,
  // which a separate tool (L8) writes. It stays as Gradle made it.
  const number = name => Number(name.match(/^classes(\d*)\.dex$/)?.[1] || 1)
  const dexes = names.filter(n => /^classes\d*\.dex$/.test(n)).sort((a, b) => number(a) - number(b))
  const library = input('desugared-library.json').length ? dexes.at(-1) : undefined
  if (library) run('unzip', '-q', '-o', reference, library, '-d', work)
  swap(path.join(work, 'dex.zip'), n => /^classes\d*\.dex$/.test(n))
  if (library) {
    const next = `classes${run('unzip', '-Z1', path.join(work, 'dex.zip')).trim().split('\n').length + 1}.dex`
    fs.renameSync(path.join(work, library), path.join(work, next))
    execFileSync('aapt', ['add', path.resolve(out), next], {cwd:work, stdio:['ignore', 'ignore', 'inherit']})
  }
  if (resources) {
    run('aapt2', 'convert', '--output-format', 'binary', '-o', path.join(work, 'binary.ap_'), path.join(work, 'shrunk.ap_'))
    run('aapt2', 'optimize', '--shorten-resource-paths', '-o', path.join(work, 'small.ap_'), path.join(work, 'binary.ap_'))
    swap(path.join(work, 'small.ap_'), n => /^res\/|^resources\.arsc$/.test(n))
  }
})
