// Module-graph builds: an app with library modules built without Gradle.
// The first test needs only the compiled workers. The others build a real
// APK: run them with BS_GRAPH_APK=1, JDK 17, BS_ANDROID_JAR, SDK build-tools
// (aapt, aapt2, apksigner, zipalign) on PATH, BS_KOTLIN_CP, BS_KOTLIN_STDLIB,
// BS_R8, the manifest merger jars (BS_MERGER_DIR, GRADLE_USER_HOME or
// GRADLE_RO_DEP_CACHE) and network access to Maven Central.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const real = {skip:process.env.BS_GRAPH_APK !== '1' && 'Set BS_GRAPH_APK=1 with Android and Kotlin tools'}

const {files} = require('./graph-fixture.cjs')

function project(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-graph-'))
  t.after(() => fs.rmSync(home, {recursive:true, force:true}))
  const root = path.join(home, 'project')
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), {recursive:true})
    fs.writeFileSync(path.join(root, name), text)
  }
  fs.mkdirSync(path.join(home, 'session'), {mode:0o700})
  const env = {...process.env, HOME:home, BS_SESSION:path.join(home, 'session'), BS_APP:app, BS_BIN:bin,
    BS_DATA:path.join(home, 'data'), BS_PROJECT:root, BS_KEY:'graph'}
  const build = (extra = {}) => {
    const child = spawnSync(path.join(bin, 'builder'), ['build'], {input:'{"trust":true}', env:{...env, ...extra},
      encoding:'utf8', timeout:900000, maxBuffer:32 << 20})
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    return JSON.parse(child.stdout)
  }
  const edit = (name, from, to) => {
    const file = path.join(root, name), text = fs.readFileSync(file, 'utf8')
    assert.ok(typeof from === 'string' ? text.includes(from) : from.test(text), String(from))
    fs.writeFileSync(file, text.replace(from, to))
  }
  return {root, env, build, edit}
}

test('a project the graph cannot build goes to Gradle with the reason', t => {
  const {root, build, edit} = project(t)
  fs.writeFileSync(path.join(root, 'gradlew'), 'echo "wrapper $@" >&2\nexit 7\n')
  edit('core/build.gradle', "compileSdk 35", "compileSdk 35\n    buildFeatures { dataBinding true }")
  const binding = build()
  assert.equal(binding.ok, false)
  assert.match(binding.log, /:core: Compose, data binding and AIDL need Gradle[^]*wrapper --console=plain :app:assembleDebug/)
  edit('core/build.gradle', 'dataBinding true', 'dataBinding false')
  edit('app/build.gradle', "implementation project(':feature')", "implementation project(':feature')\n    kapt 'com.example:processor:1.0'")
  assert.match(build().log, /wrapper --console=plain/)
  // The graph is off on request, and a single app with a wrapper keeps the wrapper.
  edit('app/build.gradle', "\n    kapt 'com.example:processor:1.0'", '')
  assert.match(build({BS_FORGE_GRAPH:'0'}).log, /wrapper --console=plain/)
  assert.equal(fs.existsSync(path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')), false)
})

test('modules build once, in parallel, and only again when their inputs or an ABI below them change', real, t => {
  const {root, build, edit, env} = project(t)
  // A project may be on a different disk from the build cache.
  const other = process.env.BS_GRAPH_DATA_TMP
  if (other) {
    env.BS_DATA = fs.mkdtempSync(path.join(other, 'graph-cache-'))
    t.after(() => fs.rmSync(env.BS_DATA, {recursive:true, force:true}))
    assert.notEqual(fs.statSync(root).dev, fs.statSync(env.BS_DATA).dev)
  }
  const apk = path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')
  const first = build()
  assert.equal(first.ok, true, first.log)
  assert.equal(first.apk, apk)
  assert.equal(first.package, 'com.example.multi')
  assert.equal(first.activity, 'com.example.multi.MainActivity')
  assert.match(first.log, /Module graph of 4 modules/)
  assert.match(first.log, /6 of 6 nodes built, 0 kept/)
  assert.equal(first.sha256, createHash('sha256').update(fs.readFileSync(apk)).digest('hex'))
  const run = (cmd, ...args) => execFileSync(cmd, args, {env, maxBuffer:64 << 20}).toString('latin1')
  const names = run('unzip', '-Z1', apk).split('\n')
  for (const name of ['AndroidManifest.xml', 'resources.arsc', 'classes.dex', 'classes5.dex', 'assets/note.txt',
    'kotlin/kotlin.kotlin_builtins']) {
    assert.ok(names.includes(name), name)
  }
  assert.equal(run('unzip', '-p', apk, 'assets/note.txt'), 'app\n')
  assert.ok(!names.some(name => name.endsWith('.kotlin_module')), 'Gradle leaves Kotlin module files out')
  const dex = run('unzip', '-p', apk, 'classes*.dex')
  for (const name of ['Lcom/example/multi/MainActivity;', 'Lcom/example/feature/Greeter;', 'Lcom/example/core/Store;',
    'Lcom/example/util/Words;', 'Lcom/example/feature/R$string;', 'Lcom/example/multi/core/R$string;', 'Lkotlin/jvm/internal/Intrinsics;']) {
    assert.ok(dex.includes(name), name)
  }
  assert.match(run('aapt', 'dump', 'badging', apk), /uses-permission: name='android.permission.VIBRATE'/)
  run('apksigner', 'verify', apk)
  run('zipalign', '-c', '4', apk)

  assert.match(build().log, /^APK cache hit/)

  // A method body in a leaf module: one node, and its dependent is kept.
  edit('core/src/main/java/com/example/core/Store.java', '+ VERSION', '+ "-" + VERSION')
  const body = build()
  assert.match(body.log, /1 of 6 nodes built, 1 kept by an unchanged ABI/)
  assert.match(body.log, /:feature · not recompiled/)
  assert.match(body.log, /Resources unchanged/)

  // A constant is part of the ABI, because compilers copy it into dependents.
  edit('core/src/main/java/com/example/core/Store.java', 'VERSION = 3', 'VERSION = 4')
  assert.match(build().log, /2 of 6 nodes built, 1 kept/)

  // A new parameter changes the ABI of :util, which :feature exports to the app.
  edit('util/src/main/java/com/example/util/Words.kt', 'text: String)', 'text: String, mark: String = "!")')
  const abi = build({BS_FORGE_JOBS:'1'})
  assert.match(abi.log, /3 of 6 nodes built, 0 kept/)
  assert.match(abi.log, /at most 1 at once \(1 cores/)

  // A string value changes no class. A new name recompiles what can see it.
  edit('feature/src/main/res/values/strings.xml', '>Feature<', '>Feature two<')
  const value = build()
  assert.match(value.log, /0 of 6 nodes built/)
  assert.ok(run('aapt', 'dump', '--values', 'resources', apk).includes('Feature two'))
  edit('core/src/main/res/values/strings.xml', '</resources>', '    <string name="core_extra">Extra</string>\n</resources>')
  assert.match(build().log, /[34] of 6 nodes built/)

  // A compile error keeps the last good APK and the work of the other nodes.
  const good = fs.readFileSync(apk)
  edit('feature/src/main/java/com/example/feature/Greeter.kt', '+ " " + name', '+ " " + nam')
  edit('core/src/main/java/com/example/core/Store.java', 'VERSION = 4', 'VERSION = 5')
  const broken = build()
  assert.equal(broken.ok, false)
  assert.equal(broken.apk, '')
  assert.match(broken.log, /:feature failed\.[^]*Greeter\.kt/)
  assert.deepEqual(fs.readFileSync(apk), good)
  edit('feature/src/main/java/com/example/feature/Greeter.kt', '+ " " + nam', '+ " " + name')
  const fixed = build()
  assert.equal(fixed.ok, true, fixed.log)
  assert.doesNotMatch(fixed.log, /:core · Java/)

  // Memory for jobs bounds how many run at once.
  fs.rmSync(path.join(env.BS_DATA, 'forge-graph'), {recursive:true})
  const tight = build({BS_FORGE_MEM_MB:'800'})
  assert.equal(tight.ok, true, tight.log)
  assert.match(tight.log, /6 of 6 nodes built/)
  assert.match(tight.log, /at most [12] at once \(\d+ cores, 800 MiB/)

  // Builds never write class archives. Setup does, and builds then map them.
  const cds = path.join(env.BS_DATA, 'forge-graph/cds')
  assert.equal(fs.existsSync(cds), false)
  execFileSync(path.join(bin, 'builder'), ['forge-archive'], {env})
  assert.deepEqual(fs.readdirSync(cds).map(name => name.replace(/-.*/, '')).sort(), ['d8', 'javac', 'kotlinc'])
  const stamps = () => fs.readdirSync(cds).map(name => name + fs.statSync(path.join(cds, name)).mtimeMs).join()
  const before = stamps()
  fs.appendFileSync(path.join(root, 'util/src/main/java/com/example/util/Words.kt'), '\n// mapped\n')
  const mapped = build()
  assert.equal(mapped.ok, true, mapped.log)
  assert.match(mapped.log, /1 of 6 nodes built/)
  assert.equal(stamps(), before)
})

test('flavors, view binding, an annotation processor and packaging rules build without Gradle', real, t => {
  const {root, build, edit, env} = project(t)
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), {recursive:true})
    fs.writeFileSync(path.join(root, name), text)
  }
  const tiers = "    flavorDimensions 'tier'\n    productFlavors { paid { dimension 'tier' }\n        free { dimension 'tier' } }\n"
  edit('app/build.gradle', "    kotlinOptions { jvmTarget = '17' }\n", "    kotlinOptions { jvmTarget = '17' }\n" + tiers +
    "    packaging { resources { excludes += ['kotlin/annotation/**', '/kotlin/{ranges,reflect}/*.kotlin_builtins'] } }\n")
  edit('core/build.gradle', 'compileSdk 35', "compileSdk 35\n    buildFeatures { viewBinding true }\n" + tiers)
  fs.appendFileSync(path.join(root, 'core/build.gradle'), `dependencies {
    freeImplementation 'androidx.annotation:annotation:1.9.1'
    compileOnly 'com.google.auto.service:auto-service-annotations:1.1.1'
    annotationProcessor 'com.google.auto.service:auto-service:1.1.1'
}
`)
  write('core/src/main/res/layout/store_row.xml', `<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android"
    android:layout_width="match_parent" android:layout_height="wrap_content">
    <TextView android:id="@+id/row_title" android:layout_width="wrap_content" android:layout_height="wrap_content" />
</LinearLayout>
`)
  write('core/src/free/java/com/example/core/Tier.java', `package com.example.core;

import androidx.annotation.NonNull;

public class Tier { @NonNull public static String name() { return "tier-free"; } }
`)
  write('core/src/paid/java/com/example/core/Tier.java', 'package com.example.core;\n\npublic class Tier { public static String name() { return "tier-paid"; } }\n')
  write('core/src/free/res/values/tier.xml', '<resources>\n    <string name="tier_label">Free</string>\n</resources>\n')
  write('core/src/main/java/com/example/core/Job.java', `package com.example.core;

import com.google.auto.service.AutoService;

@AutoService(Runnable.class)
public class Job implements Runnable {
    public void run() { }
}
`)
  edit('core/src/main/java/com/example/core/Store.java', 'public String label() { return context.getString(R.string.core_label) + VERSION; }',
    `public String label() {
        com.example.multi.core.databinding.StoreRowBinding row =
            com.example.multi.core.databinding.StoreRowBinding.inflate(android.view.LayoutInflater.from(context));
        row.rowTitle.setText(Tier.name() + context.getString(R.string.tier_label));
        return context.getString(R.string.core_label) + VERSION + row.rowTitle.getText();
    }`)
  const built = build()
  assert.equal(built.ok, true, built.log)
  assert.doesNotMatch(built.log, /wrapper|Gradle build/)
  const apk = path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')
  const run = (cmd, ...args) => execFileSync(cmd, args, {env, maxBuffer:64 << 20}).toString('latin1')
  const names = run('unzip', '-Z1', apk).split('\n')
  const dex = run('unzip', '-p', apk, 'classes*.dex')
  // The flavor that is first by name, in every module.
  assert.ok(dex.includes('tier-free') && !dex.includes('tier-paid'))
  assert.match(run('aapt2', 'dump', 'resources', apk), /string\/tier_label/)
  // The binding class, and the library Gradle adds for it.
  assert.ok(dex.includes('Lcom/example/multi/core/databinding/StoreRowBinding;'))
  assert.ok(dex.includes('Landroidx/viewbinding/ViewBindings;'))
  // The processor ran inside the module's compile and its output is packaged.
  assert.equal(run('unzip', '-p', apk, 'META-INF/services/java.lang.Runnable').trim(), 'com.example.core.Job')
  assert.ok(!dex.includes('Lcom/google/auto/service/processor/AutoServiceProcessor;'), 'processors stay out of the app')
  // Packaging rules of the app.
  assert.ok(names.includes('kotlin/kotlin.kotlin_builtins'))
  for (const gone of ['kotlin/annotation/annotation.kotlin_builtins', 'kotlin/ranges/ranges.kotlin_builtins', 'kotlin/reflect/reflect.kotlin_builtins']) {
    assert.ok(!names.includes(gone), gone)
  }
  run('apksigner', 'verify', apk)
  // An edit of a layout writes its binding again and compiles only that module.
  edit('core/src/main/res/layout/store_row.xml', 'row_title', 'row_name')
  edit('core/src/main/java/com/example/core/Store.java', /rowTitle/g, 'rowName')
  const again = build()
  assert.equal(again.ok, true, again.log)
  assert.ok(run('unzip', '-p', apk, 'classes*.dex').includes('rowName'))
  // Rules the packager does not follow are refused by name, not skipped.
  edit('app/build.gradle', "excludes += ['kotlin/annotation/**'", "merges += ['META-INF/notes.txt']\n        excludes += ['kotlin/annotation/**'")
  fs.writeFileSync(path.join(root, 'gradlew'), 'echo "wrapper $@" >&2\nexit 7\n')
  assert.match(build().log, /:app: packaging rules that merge files need Gradle[^]*wrapper/)
})

test('resource folders a build file adds to the local tests join their class path', real, t => {
  const {root, edit, env} = project(t)
  fs.mkdirSync(path.join(root, 'core/src/test/java'), {recursive:true})
  fs.writeFileSync(path.join(root, 'core/src/test/java/PlainTest.java'), 'public class PlainTest { }\n')
  for (const dir of ['shared/data', 'core/more', 'core/src/test/resources']) fs.mkdirSync(path.join(root, dir), {recursive:true})
  const tests = () => {
    const child = spawnSync(path.join(bin, 'builder'), ['tests'], {input:'{"trust":true,"set":"test","module":":core"}', env,
      encoding:'utf8', timeout:300000, maxBuffer:32 << 20})
    assert.ifError(child.error)
    return JSON.parse(child.stdout)
  }
  const folders = plan => {
    assert.equal(plan.ok, true, plan.reason || plan.log)
    return plan.classpath.filter(name => name.startsWith(root)).map(name => path.relative(root, name))
  }
  const sets = text => edit('core/build.gradle', /compileSdk 35[^]*?defaultConfig/, `compileSdk 35\n    ${text}\n    defaultConfig`)
  sets("sourceSets { test.resources.srcDirs '../shared/data', 'more' }")
  assert.deepEqual(folders(tests()).sort(), ['core/more', 'core/src/test/resources', 'shared/data'])
  sets("sourceSets { test.resources.srcDirs = ['more'] }")
  assert.deepEqual(folders(tests()), ['core/more'])
  // Folders of device tests say nothing about the local ones. Code still does.
  sets("sourceSets { androidTest.java.srcDir 'more' }")
  assert.deepEqual(folders(tests()), ['core/src/test/resources'])
  sets("sourceSets { test.java.srcDir 'more' }")
  assert.match(tests().reason, /:core: custom source sets of tests need Gradle/)
})
