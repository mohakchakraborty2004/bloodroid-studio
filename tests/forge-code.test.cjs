// Kotlin, Java and DEX in the build helper: incremental rebuilds, compiler
// plugins, KSP and kapt. Run with BS_FORGE_APK=1, BS_ANDROID_JAR, a JDK and
// SDK build tools on PATH, plus BS_KOTLIN_CP, BS_KOTLIN_STDLIB and BS_R8 from
// a Kotlin install that includes the Build Tools API jars.
// Optional: BS_KSP_DIR with the three KSP 2.1.21-2.0.2 jars, and
// BS_TEST_LIBS with kotlin-parcelize-runtime and kotlinx-serialization-core.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync} = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const {test} = require('node:test')
const {fixture} = require('./session.cjs')

const stdlib = process.env.BS_KOTLIN_STDLIB || ''
const kotlinDir = path.dirname(stdlib)
const has = name => fs.existsSync(path.join(kotlinDir, name))
const ready = process.env.BS_FORGE_APK === '1' && process.env.BS_KOTLIN_CP && has('kotlin-build-tools-impl-2.1.21.jar')
const kotlin = {skip:!ready && 'Set BS_FORGE_APK=1 and the Kotlin tools with the Build Tools API jars'}
const kspDir = process.env.BS_KSP_DIR || ''
const kspJar = name => path.join(kspDir, name + '-2.1.21-2.0.2.jar')
const libs = process.env.BS_TEST_LIBS || ''
const lib = prefix => libs && fs.readdirSync(libs).filter(name => name.startsWith(prefix) && name.endsWith('.jar')).map(name => path.join(libs, name))[0]

function setup(t) {
  const f = fixture(t, () => spawnSync('pkill', ['-f', 'ForgeHelper ' + f.env.BS_SESSION]))
  const {env, dir, tools} = f
  Object.assign(env, {BS_PROJECT:f.project, BS_KEY:'forge', BS_BIN:process.env.BS_BIN || env.BS_BIN,
    PATH:tools + path.delimiter + process.env.PATH})
  for (const name of ['JAVA_HOME', 'BS_ANDROID_JAR', 'BS_KOTLIN_CP', 'BS_KOTLIN_STDLIB', 'BS_R8']) {
    if (process.env[name]) env[name] = process.env[name]
  }
  if (kspDir) {
    const target = path.join(env.BS_DATA, 'ksp/2.1.21-2.0.2')
    fs.mkdirSync(target, {recursive:true})
    for (const name of fs.readdirSync(kspDir)) if (name.startsWith('symbol-processing')) fs.copyFileSync(path.join(kspDir, name), path.join(target, name))
  }
  function call(op, request, extra = {}) {
    const child = spawnSync(path.join(env.BS_BIN, 'builder'), [op], {cwd:dir, env:{...env, ...extra}, timeout:300000,
      input:JSON.stringify(request), encoding:'utf8', maxBuffer:32 << 20})
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.signal || child.stderr)
    return JSON.parse(child.stdout)
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, {cwd:dir, env, timeout:120000, stdio:'pipe', maxBuffer:64 << 20}).toString()
  const code = (model, out) => call('code', {trust:true, model, out:path.join(dir, out)})
  const classes = out => fs.readdirSync(path.join(dir, out, 'classes'), {recursive:true}).map(String).filter(name => name.endsWith('.class')).sort()
  return {...f, call, run, code, classes}
}

test('a Kotlin edit compiles and dexes only what changed', kotlin, t => {
  const f = setup(t)
  const build = () => f.call('build', {trust:true})
  const apk = path.join(f.project, 'app/build/outputs/apk/debug/app-debug.apk')
  const dex = () => f.run('unzip', '-p', apk, 'classes.dex')
  assert.deepEqual(f.call('create', {root:f.project, name:'Orbit', package:'com.example.orbit', language:'kotlin'}), {ok:true})
  const main = 'app/src/main/java/com/example/orbit/MainActivity.kt'
  const original = f.read(main)
  f.write('app/src/main/java/com/example/orbit/Labels.kt', 'package com.example.orbit\nobject Labels { fun resume() = "First" }\n')
  f.write(main, original.replace('"Resume"', 'Labels.resume()'))

  const first = build()
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /\nKotlin · \d+ ms/)
  assert.match(first.log, /\nJava · \d+ ms/)
  assert.match(first.log, /DEX, (\d+) of \1 classes/)
  assert.match(first.log, /Sign and verify/)
  f.run('apksigner', 'verify', apk)
  f.run('zipalign', '-c', '4', apk)
  assert.ok(dex().includes('First'))
  // The Kotlin runtime is dexed once and sits beside the application.
  assert.ok(f.run('unzip', '-p', apk, 'classes2.dex').includes('Lkotlin/jvm/internal/Intrinsics;'))

  // A body edit: one file compiles, javac has nothing to do, one class is dexed.
  f.write('app/src/main/java/com/example/orbit/Labels.kt', 'package com.example.orbit\nobject Labels { fun resume() = "Second" }\n')
  const body = build()
  assert.equal(body.ok, true, body.log)
  assert.match(body.log, /Kotlin, changed files only/)
  assert.match(body.log, /Java unchanged/)
  assert.match(body.log, /DEX, 1 of \d+ classes/)
  assert.doesNotMatch(body.log, /Library DEX built/)
  assert.ok(dex().includes('Second') && !dex().includes('First'))

  // A signature change reaches the file that calls it.
  f.write('app/src/main/java/com/example/orbit/Labels.kt', 'package com.example.orbit\nobject Labels { fun resume(times: Int = 2) = "Third".repeat(times) }\n')
  const shape = build()
  assert.equal(shape.ok, true, shape.log)
  assert.match(shape.log, /DEX, [2-9] of \d+ classes/)

  // An error names the file the way the command-line compiler does and keeps the last APK.
  const before = fs.readFileSync(apk)
  f.write('app/src/main/java/com/example/orbit/Labels.kt', 'package com.example.orbit\nobject Labels { fun resume(): String = 3 }\n')
  const broken = build()
  assert.equal(broken.ok, false)
  assert.match(broken.log, /Labels\.kt:2:\d+: error: /)
  assert.ok(before.equals(fs.readFileSync(apk)))

  // The fix is again an incremental build, and a removed file takes its class along.
  fs.rmSync(path.join(f.project, 'app/src/main/java/com/example/orbit/Labels.kt'))
  f.write(main, original.replace('"Resume"', '"Fourth"'))
  const fixed = build()
  assert.equal(fixed.ok, true, fixed.log)
  assert.match(fixed.log, /Kotlin, changed files only/)
  assert.ok(dex().includes('Fourth') && !dex().includes('Lcom/example/orbit/Labels;'))

  // Without the helper code stage the command-line compilers build the same app.
  f.write(main, original.replace('"Resume"', '"Fifth"'))
  const plain = f.call('build', {trust:true}, {BS_FORGE_CODE:'0'})
  assert.equal(plain.ok, true, plain.log)
  assert.match(plain.log, /\nKotlin · \d+ ms\nJava · \d+ ms/)
  assert.ok(dex().includes('Fifth'))

  // Removing app/build asks for a clean build.
  fs.rmSync(path.join(f.project, 'app/build'), {recursive:true})
  const clean = build()
  assert.equal(clean.ok, true, clean.log)
  assert.match(clean.log, /\nKotlin · \d+ ms/)
})

test('Java compiles in a warm helper and desugaring follows an interface into its users', kotlin, t => {
  const f = setup(t)
  // Java alone goes through the helper only when it is kept warm.
  const build = () => f.call('build', {trust:true}, {BS_FORGE_WARM:'1'})
  const apk = path.join(f.project, 'app/build/outputs/apk/debug/app-debug.apk')
  assert.deepEqual(f.call('create', {root:f.project, name:'Orbit', package:'com.example.orbit', language:'java'}), {ok:true})
  const source = 'app/src/main/java/com/example/orbit/'
  f.write(source + 'Named.java', 'package com.example.orbit; interface Named { default String name() { return "one"; } }')
  f.write(source + 'Thing.java', 'package com.example.orbit; class Thing implements Named { }')
  f.write(source + 'Tally.java', 'package com.example.orbit; class Tally { static int sum(int[] values) { int runningTotal = 0; for (int value : values) runningTotal += value; return runningTotal; } }')
  const first = build()
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /\nJava · \d+ ms\nDEX, (\d+) of \1 classes/)
  assert.doesNotMatch(first.log, /Kotlin/)
  // The debugger shows Java locals by the names the compiler records.
  assert.ok(f.run('unzip', '-p', apk, 'classes.dex').includes('runningTotal'), 'Java local names are in the DEX')

  // Thing.class is the same bytes, but its DEX carries a bridge to the new default method.
  f.write(source + 'Named.java', 'package com.example.orbit; interface Named { default String name() { return "one"; } default String more() { return "two"; } }')
  const second = build()
  assert.equal(second.ok, true, second.log)
  assert.match(second.log, /DEX, 2 of \d+ classes/)
  fs.writeFileSync(path.join(f.dir, 'classes.dex'), execFileSync('unzip', ['-p', apk, 'classes.dex'], {maxBuffer:64 << 20}))
  assert.match(f.run('dexdump', path.join(f.dir, 'classes.dex')), /Class descriptor +: 'Lcom\/example\/orbit\/Thing;'[^]*?name +: 'more'/)

  const unchanged = build()
  assert.match(unchanged.log, /APK cache hit/)
})

test('a module model compiles with KSP, then reprocesses only what changed', {skip:kotlin.skip || (!kspDir && 'Set BS_KSP_DIR to the KSP jars')}, t => {
  const f = setup(t)
  fs.mkdirSync(f.project, {recursive:true})
  // A processor that writes one class per annotated class, built with the same operation.
  f.write('processor/src/Maker.kt', `package maker
import com.google.devtools.ksp.processing.*
import com.google.devtools.ksp.symbol.*
annotation class Make
class Maker(private val env: SymbolProcessorEnvironment) : SymbolProcessor {
    override fun process(resolver: Resolver): List<KSAnnotated> {
        for (found in resolver.getSymbolsWithAnnotation("maker.Make")) {
            val type = found as? KSClassDeclaration ?: continue
            val name = type.simpleName.asString() + "Made"
            env.codeGenerator.createNewFile(Dependencies(false, type.containingFile!!), type.packageName.asString(), name)
                .use { it.write("package \${type.packageName.asString()}\\nclass $name { val label = \\"\${env.options["label"]} \${type.simpleName.asString()}\\" }\\n".toByteArray()) }
        }
        return emptyList()
    }
}
class MakerProvider : SymbolProcessorProvider {
    override fun create(environment: SymbolProcessorEnvironment): SymbolProcessor = Maker(environment)
}
`)
  const made = f.code({name:'processor', sources:[path.join(f.project, 'processor/src')], classpath:[kspJar('symbol-processing-api'), stdlib], jvmTarget:'17'}, 'processor-out')
  assert.equal(made.ok, true, made.log)
  const services = f.write('processor/res/META-INF/services/com.google.devtools.ksp.processing.SymbolProcessorProvider', 'maker.MakerProvider\n')
  const jar = path.join(f.dir, 'processor.jar')
  f.run('jar', '--create', '--file', jar, '-C', made.classes[0], '.', '-C', path.join(f.project, 'processor/res'), '.')
  assert.ok(services)

  f.write('app/src/One.kt', 'package demo\n@maker.Make class One\nfun one() = OneMade().label\n')
  f.write('app/src/Two.kt', 'package demo\n@maker.Make class Two\nfun two() = TwoMade().label\n')
  f.write('app/src/Plain.java', 'package demo; class Plain { String both() { return OneKt.one() + TwoKt.two(); } }')
  const model = {name:'app', sources:[path.join(f.project, 'app/src')], classpath:[stdlib, jar], jvmTarget:'17',
    ksp:{processors:[jar, stdlib], options:{label:'made'}}, dex:true, minSdk:'23'}
  const first = f.code(model, 'app-out')
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /KSP · \d+ ms/)
  assert.deepEqual(f.classes('app-out').map(name => path.basename(name)), ['Plain.class', 'One.class', 'OneKt.class', 'OneMade.class', 'Two.class', 'TwoKt.class', 'TwoMade.class'])
  assert.ok(fs.readFileSync(path.join(f.dir, 'app-out/classes.dex')).includes('made One'))

  const again = f.code(model, 'app-out')
  assert.match(again.log, /KSP unchanged/)
  assert.match(again.log, /Java unchanged/)
  assert.match(again.log, /DEX, 0 of 7 classes/)

  // One changed source: KSP is told about that file and Kotlin recompiles it alone.
  f.write('app/src/Two.kt', 'package demo\n@maker.Make class Two\nfun two() = TwoMade().label + "!"\n')
  const edit = f.code(model, 'app-out')
  assert.equal(edit.ok, true, edit.log)
  assert.match(edit.log, /KSP, 1 changed of 3 sources/)
  assert.match(edit.log, /Kotlin, changed files only/)

  // A removed annotation removes what was generated for it.
  f.write('app/src/Two.kt', 'package demo\nclass Two\nfun two() = "none"\n')
  const removed = f.code(model, 'app-out')
  assert.equal(removed.ok, true, removed.log)
  assert.ok(!f.classes('app-out').some(name => name.endsWith('TwoMade.class')))

  // A processor error is the build error.
  f.write('app/src/Two.kt', 'package demo\n@maker.Make class Two\nfun two() = MissingMade().label\n')
  const broken = f.code(model, 'app-out')
  assert.equal(broken.ok, false)
  assert.match(broken.log, /Two\.kt:3:\d+: error: /)
})

test('kapt runs Java annotation processors over Kotlin sources', {skip:kotlin.skip || (!has('kotlin-annotation-processing-embeddable-2.1.21.jar') && 'Install kapt next to the Kotlin compiler')}, t => {
  const f = setup(t)
  fs.mkdirSync(f.project, {recursive:true})
  f.write('processor/maker/Make.java', 'package maker; public @interface Make {}')
  f.write('processor/maker/Maker.java', `package maker;
import java.io.Writer;
import java.util.Set;
import javax.annotation.processing.*;
import javax.lang.model.SourceVersion;
import javax.lang.model.element.*;
@SupportedAnnotationTypes("maker.Make")
public class Maker extends AbstractProcessor {
    @Override public SourceVersion getSupportedSourceVersion() { return SourceVersion.latestSupported(); }
    @Override public boolean process(Set<? extends TypeElement> annotations, RoundEnvironment round) {
        for (Element e : round.getElementsAnnotatedWith(Make.class)) {
            String name = e.getSimpleName() + "Made";
            try (Writer w = processingEnv.getFiler().createSourceFile("demo." + name, e).openWriter()) {
                w.write("package demo; public class " + name + " { public String label() { return \\"kapt " + e.getSimpleName() + "\\"; } }");
            } catch (Exception x) { throw new RuntimeException(x); }
        }
        return true;
    }
}`)
  f.write('processor/res/META-INF/services/javax.annotation.processing.Processor', 'maker.Maker\n')
  const out = path.join(f.dir, 'processor-classes')
  fs.mkdirSync(out)
  f.run('javac', '-proc:none', '-d', out, path.join(f.project, 'processor/maker/Make.java'), path.join(f.project, 'processor/maker/Maker.java'))
  const jar = path.join(f.dir, 'processor.jar')
  f.run('jar', '--create', '--file', jar, '-C', out, '.', '-C', path.join(f.project, 'processor/res'), '.')

  f.write('app/src/One.kt', 'package demo\n@maker.Make class One\nfun one() = OneMade().label()\n')
  const model = {name:'app', sources:[path.join(f.project, 'app/src')], classpath:[stdlib, jar], jvmTarget:'17', kapt:{processors:[jar]}}
  const first = f.code(model, 'app-out')
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /kapt · \d+ ms/)
  assert.deepEqual(f.classes('app-out').map(name => path.basename(name)), ['OneMade.class', 'One.class', 'OneKt.class'])
  assert.match(f.code(model, 'app-out').log, /kapt unchanged/)
})

test('Parcelize and serialization plugins generate their members', {skip:kotlin.skip || (!lib('kotlin-parcelize-runtime') || !lib('kotlinx-serialization-core')) && 'Set BS_TEST_LIBS to the plugin runtime jars'}, t => {
  const f = setup(t)
  fs.mkdirSync(f.project, {recursive:true})
  f.write('app/src/Models.kt', `package demo
import android.os.Parcelable
import kotlinx.parcelize.Parcelize
import kotlinx.serialization.Serializable
@Parcelize data class Seat(val row: Int, val name: String) : Parcelable
@Serializable data class Ticket(val id: Long, val seat: String)
`)
  const model = {name:'app', sources:[path.join(f.project, 'app/src')], jvmTarget:'17', plugins:['parcelize', 'serialization'],
    classpath:[stdlib, lib('kotlin-parcelize-runtime'), lib('kotlinx-serialization-core')]}
  const built = f.code(model, 'app-out')
  assert.equal(built.ok, true, built.log)
  const names = f.classes('app-out').map(name => path.basename(name))
  assert.ok(names.includes('Seat$Creator.class'), names.join(' '))
  assert.ok(names.includes('Ticket$$serializer.class'), names.join(' '))
  const missing = f.code({...model, plugins:['nonsense']}, 'other-out')
  assert.equal(missing.ok, false)
  assert.match(missing.log, /Compiler plugin not installed: nonsense/)
})

test('the helper leaves with the build unless it is kept warm', kotlin, t => {
  const f = setup(t)
  const socket = path.join(f.env.BS_SESSION, 'forge.sock')
  const alive = () => spawnSync('pgrep', ['-f', 'ForgeHelper ' + socket]).status === 0
  const gone = () => { for (let i = 0; i < 100 && alive(); i++) spawnSync('sleep', ['0.1']); return !alive() }
  const main = 'app/src/main/java/com/example/orbit/MainActivity.kt'
  assert.deepEqual(f.call('create', {root:f.project, name:'Orbit', package:'com.example.orbit', language:'kotlin'}), {ok:true})
  const first = f.call('build', {trust:true})
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /\nKotlin · \d+ ms/)
  assert.ok(gone(), 'a helper stayed after the build')
  assert.ok(!fs.existsSync(socket))

  f.write(main, f.read(main).replace('"Pause"', '"Hold"'))
  const edit = f.call('build', {trust:true})
  assert.equal(edit.ok, true, edit.log)
  assert.match(edit.log, /Kotlin, changed files only/)
  assert.match(edit.log, /DEX, 1 of \d+ classes/)
  assert.ok(gone(), 'a helper stayed after the edit')

  f.write(main, f.read(main).replace('"Hold"', '"Wait"'))
  const warm = f.call('build', {trust:true}, {BS_FORGE_WARM:'1'})
  assert.equal(warm.ok, true, warm.log)
  assert.ok(alive(), 'the warm helper left')
  spawnSync('pkill', ['-f', 'ForgeHelper ' + socket])
})

test('only Setup writes the compiler class archive, and builds use it', kotlin, t => {
  const f = setup(t)
  const home = path.join(f.env.BS_DATA, 'forge-helper')
  const archives = () => fs.readdirSync(home, {recursive:true}).map(String).filter(name => name.includes('helper.jsa'))
  const main = 'app/src/main/java/com/example/orbit/MainActivity.kt'
  assert.deepEqual(f.call('create', {root:f.project, name:'Orbit', package:'com.example.orbit', language:'kotlin'}), {ok:true})
  const first = f.call('build', {trust:true})
  assert.equal(first.ok, true, first.log)
  f.write(main, f.read(main).replace('"Pause"', '"Hold"'))
  assert.equal(f.call('build', {trust:true}).ok, true)
  spawnSync('sleep', ['0.5'])
  assert.deepEqual(archives(), [], 'a build wrote a class archive')

  const prepare = extra => spawnSync(path.join(f.env.BS_BIN, 'builder'), ['forge-archive'], {cwd:f.dir, env:{...f.env, ...extra}, timeout:180000, encoding:'utf8'})
  assert.equal(prepare({BS_FORGE_ARCHIVE:'0'}).status, 1)
  assert.deepEqual(archives(), [])
  const made = prepare({})
  if (made.status !== 0 && /Under 2 GiB/.test(made.stdout)) return t.skip('Under 2 GiB of memory is free')
  assert.equal(made.status, 0, made.stdout)
  assert.equal(archives().length, 1)
  assert.deepEqual(fs.readdirSync(path.join(f.env.BS_DATA, 'forge-code')).filter(name => name.startsWith('.build-')), [])
  assert.equal(prepare({}).status, 0)

  f.write(main, f.read(main).replace('"Hold"', '"Wait"'))
  const edit = f.call('build', {trust:true})
  assert.equal(edit.ok, true, edit.log)
  assert.match(edit.log, /Kotlin, changed files only/)
  assert.equal(archives().length, 1)
})
