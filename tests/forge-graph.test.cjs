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
  const call = (op, request = {}, extra = {}) => {
    const child = spawnSync(path.join(bin, 'builder'), [op], {input:JSON.stringify({trust:true, ...request}), env:{...env, ...extra},
      encoding:'utf8', timeout:900000, maxBuffer:32 << 20})
    assert.ifError(child.error)
    assert.equal(child.status, 0, child.stderr)
    return JSON.parse(child.stdout)
  }
  const build = (extra, request) => call('build', request, extra)
  const edit = (name, from, to) => {
    const file = path.join(root, name), text = fs.readFileSync(file, 'utf8')
    assert.ok(typeof from === 'string' ? text.includes(from) : from.test(text), String(from))
    fs.writeFileSync(file, text.replace(from, to))
  }
  return {root, env, call, build, edit}
}

test('unsupported projects stop with the reason and never invoke Gradle', t => {
  const {root, build, edit} = project(t)
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran-wrapper\nexit 7\n')
  edit('core/build.gradle', "compileSdk 35", "compileSdk 35\n    buildFeatures { dataBinding true }")
  const binding = build()
  assert.equal(binding.ok, false)
  assert.match(binding.log, /:core: data binding, RenderScript and ML model binding need Gradle/)
  edit('core/build.gradle', 'dataBinding true', 'dataBinding false')
  edit('app/build.gradle', "implementation project(':feature')", "implementation project(':feature')\n    kapt 'com.example:processor:1.0'")
  assert.match(build().log, /:app: kapt dependencies need Gradle/)
  // The graph is off on request.
  edit('app/build.gradle', "\n    kapt 'com.example:processor:1.0'", '')
  assert.match(build({BS_FORGE_GRAPH:'0'}).log, /disabled by BS_FORGE_GRAPH/)
  assert.equal(fs.existsSync(path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')), false)
  // A Protobuf compiler plugin is refused by name, and so is a compiler that is not a Maven artifact.
  edit('util/build.gradle', "id 'org.jetbrains.kotlin.jvm'", "id 'org.jetbrains.kotlin.jvm'\n    id 'com.google.protobuf' version '0.9.6'")
  fs.appendFileSync(path.join(root, 'util/build.gradle'), `protobuf {
    protoc { artifact = 'com.google.protobuf:protoc:4.29.2' }
    plugins { grpc { artifact = 'io.grpc:protoc-gen-grpc-java:1.70.0' } }
}
`)
  assert.match(build().log, /:util: Protobuf compiler plugins such as gRPC need Gradle/)
  edit('util/build.gradle', "    plugins { grpc { artifact = 'io.grpc:protoc-gen-grpc-java:1.70.0' } }\n", '')
  edit('util/build.gradle', "protoc { artifact = 'com.google.protobuf:protoc:4.29.2' }", "protoc { path = '/usr/bin/protoc' }")
  assert.match(build().log, /:util: Protobuf needs its compiler named as protoc \{ artifact/)
  assert.equal(fs.existsSync(path.join(root, 'ran-wrapper')), false)
})

test('a single app with its own scripts builds and reuses its APK without invoking its wrapper', real, t => {
  const {root, build, edit} = project(t)
  edit('settings.gradle', "include ':app', ':feature', ':core', ':util'", "include ':app'")
  edit('app/build.gradle', "implementation project(':feature')", '')
  fs.writeFileSync(path.join(root, 'app/src/main/java/com/example/multi/MainActivity.kt'),
    'package com.example.multi\nclass MainActivity : android.app.Activity()\n')
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran-wrapper\nexit 7\n')
  const first = build()
  assert.equal(first.ok, true, first.log)
  assert.match(first.log, /Module graph of 1 module from the project model/)
  assert.equal(first.package, 'com.example.multi')
  assert.equal(first.sha256, createHash('sha256').update(fs.readFileSync(first.apk)).digest('hex'))
  const again = build()
  assert.equal(again.ok, true, again.log)
  assert.match(again.log, /APK cache hit/)
  assert.equal(again.sha256, first.sha256)
  assert.equal(fs.existsSync(path.join(root, 'ran-wrapper')), false)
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
  edit('core/src/main/java/com/example/core/Store.java',
    'return context.getString(R.string.core_label) + VERSION;',
    'String described = context.getString(R.string.core_label) + "-" + VERSION; return described;')
  const body = build()
  assert.match(body.log, /1 of 6 nodes built, 1 kept by an unchanged ABI/)
  assert.match(body.log, /:feature · not recompiled/)
  assert.match(body.log, /Resources unchanged/)
  // The debugger needs the new local name in the rebuilt DEX.
  const editedDex = run('unzip', '-p', apk, 'classes*.dex')
  assert.ok(editedDex.includes('described'), 'Java local names are in the DEX')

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
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran-wrapper\nexit 7\n')
  assert.match(build().log, /:app: packaging rules that merge files need Gradle/)
  assert.equal(fs.existsSync(path.join(root, 'ran-wrapper')), false)
})

test('desugaring, Protobuf, symbol processing and the resources of Firebase plugins build without Gradle', real, t => {
  const {root, call, build, edit, env} = project(t)
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), {recursive:true})
    fs.writeFileSync(path.join(root, name), text)
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, {env, maxBuffer:64 << 20}).toString('latin1')
  edit('build.gradle', "apply false", `apply false
    id 'com.google.gms.google-services' version '4.4.2' apply false
    id 'com.google.firebase.crashlytics' version '3.0.3' apply false
    id 'com.google.android.gms.oss-licenses-plugin' version '0.10.6' apply false
    id 'com.google.devtools.ksp' version '2.1.21-2.0.1' apply false
    id 'com.google.protobuf' version '0.9.6' apply false`)
  // The app: a flavor and a build type that both change its ID, the Firebase plugins and the desugared Java library.
  edit('app/build.gradle', "id 'org.jetbrains.kotlin.android'", `id 'org.jetbrains.kotlin.android'
    id 'com.google.gms.google-services'
    id 'com.google.firebase.crashlytics'
    id 'com.google.android.gms.oss-licenses-plugin'`)
  edit('app/build.gradle', "    kotlinOptions { jvmTarget = '17' }\n", `    kotlinOptions { jvmTarget = '17' }
    compileOptions { coreLibraryDesugaringEnabled true }
    flavorDimensions 'content'
    productFlavors { demo { dimension 'content'
        applicationIdSuffix '.demo' } }
    buildTypes { debug { applicationIdSuffix '.debug' } }
`)
  edit('app/build.gradle', "implementation project(':feature')", "implementation project(':feature')\n    coreLibraryDesugaring 'com.android.tools:desugar_jdk_libs:2.1.4'")
  write('app/google-services.json', JSON.stringify({
    project_info:{project_number:'1234567', project_id:'multi-demo', storage_bucket:'multi-demo.example'},
    client:[
      {client_info:{mobilesdk_app_id:'1:1:android:other', android_client_info:{package_name:'com.example.multi'}}, api_key:[{current_key:'other-key'}]},
      {client_info:{mobilesdk_app_id:'1:1:android:demo', android_client_info:{package_name:'com.example.multi.demo.debug'}},
        oauth_client:[{client_id:'web.example', client_type:3}], api_key:[{current_key:"demo-key's"}]},
    ]}))
  edit('app/src/main/java/com/example/multi/MainActivity.kt', 'title = ', 'title = java.time.LocalDate.of(2027, 1, 1).toString() + com.example.feature.Card("card").title + ')
  // A Kotlin module with Protobuf sources and a packed file among its resources.
  edit('util/build.gradle', "id 'org.jetbrains.kotlin.jvm'", "id 'org.jetbrains.kotlin.jvm'\n    id 'com.google.protobuf'")
  fs.appendFileSync(path.join(root, 'util/build.gradle'), `protobuf {
    protoc { artifact = 'com.google.protobuf:protoc:4.29.2' }
    generateProtoTasks {
        all().configureEach { task ->
            task.builtins {
                java { option 'lite' }
                kotlin { option 'lite' }
            }
        }
    }
}
dependencies { api 'com.google.protobuf:protobuf-kotlin-lite:4.29.2' }
`)
  write('util/src/main/proto/com/example/util/note.proto', `syntax = "proto3";
option java_package = "com.example.util.proto";
option java_multiple_files = true;
message Note { string text = 1; }
`)
  edit('util/src/main/java/com/example/util/Words.kt', 'text.uppercase() + "!"',
    'com.example.util.proto.note { this.text = text.uppercase() + "!" }.text')
  const packed = require('node:zlib').gzipSync('a list of words\n')
  fs.mkdirSync(path.join(root, 'util/src/main/resources/words'), {recursive:true})
  fs.writeFileSync(path.join(root, 'util/src/main/resources/words/list.gz'), packed)
  // An Android module whose adapter class is written by a symbol processor.
  edit('feature/build.gradle', "id 'org.jetbrains.kotlin.android'", "id 'org.jetbrains.kotlin.android'\n    id 'com.google.devtools.ksp'")
  edit('feature/build.gradle', "implementation project(':core')", `implementation project(':core')
    implementation 'com.squareup.moshi:moshi:1.15.2'
    ksp 'com.squareup.moshi:moshi-kotlin-codegen:1.15.2'`)
  write('feature/src/main/java/com/example/feature/Card.kt', `package com.example.feature

import com.squareup.moshi.JsonClass

@JsonClass(generateAdapter = true)
data class Card(val title: String)
`)
  const built = build()
  assert.equal(built.ok, true, built.log)
  assert.doesNotMatch(built.log, /wrapper|Gradle build/)
  assert.match(built.log, /Protobuf sources of :util/)
  assert.match(built.log, /:feature · KSP/)
  assert.match(built.log, /Desugared library/)
  const apk = path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')
  const names = run('unzip', '-Z1', apk).split('\n')
  const dex = run('unzip', '-p', apk, 'classes*.dex')
  assert.match(run('aapt', 'dump', 'badging', apk), /package: name='com\.example\.multi\.demo\.debug'/)
  // What the plugins of the app add to its resources, for the client that matches its ID.
  const table = run('aapt2', 'dump', 'resources', apk)
  for (const [name, value] of [['google_app_id', '1:1:android:demo'], ['google_api_key', "demo-key's"], ['gcm_defaultSenderId', '1234567'],
    ['project_id', 'multi-demo'], ['default_web_client_id', 'web.example'], ['com.google.firebase.crashlytics.mapping_file_id', '0'.repeat(32)]]) {
    const at = table.indexOf(`string/${name}`)
    assert.ok(at > 0 && table.slice(at, at + 400).includes(`"${value}"`), name)
  }
  assert.match(table, /raw\/third_party_licenses/)
  assert.match(table, /raw\/third_party_license_metadata/)
  // Generated sources: Protobuf classes for Java and Kotlin, and the adapter of the symbol processor.
  for (const made of ['Lcom/example/util/proto/Note;', 'Lcom/example/util/proto/NoteKt;', 'Lcom/example/feature/CardJsonAdapter;']) assert.ok(dex.includes(made), made)
  // Files of a module are packaged as they are: the .proto file, and a packed file keeps its name and bytes.
  assert.ok(names.includes('com/example/util/note.proto'))
  assert.deepEqual(execFileSync('unzip', ['-p', apk, 'words/list.gz'], {env}), packed)
  // java.time on API 23 goes to the desugared library, which is in the APK.
  assert.ok(dex.includes('Lj$/time/LocalDate;'))
  assert.ok(!dex.includes('Lcom/squareup/moshi/kotlin/codegen/ksp/JsonClassSymbolProcessorProvider;'), 'processors stay out of the app')
  run('apksigner', 'verify', apk)
  // An edited .proto file writes its sources again; nothing else in the graph is resolved again.
  edit('util/src/main/proto/com/example/util/note.proto', 'string text = 1;', 'string text = 1;\n  int32 stars = 2;')
  const again = build()
  assert.equal(again.ok, true, again.log)
  assert.match(again.log, /Protobuf sources of :util/)
  assert.ok(run('unzip', '-p', apk, 'classes*.dex').includes('getStars'))
  // No client for the app's ID is an error that names the ID.
  edit('app/build.gradle', "applicationIdSuffix '.demo'", "applicationIdSuffix '.other'")
  const lost = build()
  assert.equal(lost.ok, false)
  assert.match(lost.log, /google-services\.json has no client for the package com\.example\.multi\.other\.debug/)
  edit('app/build.gradle', "applicationIdSuffix '.other'", "applicationIdSuffix '.demo'")

  // Local tests compile against what the processor and the Protobuf compiler write.
  edit('feature/build.gradle', "    ksp 'com", "    testImplementation 'junit:junit:4.13.2'\n    ksp 'com")
  write('feature/src/test/java/com/example/feature/CardTest.kt', `package com.example.feature

class CardTest {
    @org.junit.Test fun adapts() { CardJsonAdapter(com.squareup.moshi.Moshi.Builder().build()).fromJson("{}") }
}
`)
  fs.appendFileSync(path.join(root, 'util/build.gradle'), "dependencies { testImplementation 'org.jetbrains.kotlin:kotlin-test:2.1.21' }\n")
  write('util/src/test/java/com/example/util/NoteTest.kt', `package com.example.util

class NoteTest {
    // JUnit comes with kotlin-test, as the Kotlin plugin adds it.
    @org.junit.Test fun holds() { kotlin.test.assertTrue(true); org.junit.Assert.assertEquals(2, com.example.util.proto.note { stars = 2 }.stars) }
}
`)
  for (const [module, name] of [[':feature', 'com/example/feature/CardTest.class'], [':util', 'com/example/util/NoteTest.class']]) {
    const tests = call('tests', {module})
    assert.equal(tests.ok, true, tests.reason || tests.log)
    assert.ok(fs.existsSync(path.join(tests.classes, name)), name)
  }

  // Keep desugaring and the licence plugin enabled for the release build.
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran-wrapper\nexit 7\n')
  edit('app/build.gradle', 'buildTypes {', 'buildTypes { release { minifyEnabled false }\n       ')
  edit('app/google-services.json', 'com.example.multi.demo.debug', 'com.example.multi.demo')
  const shipped = build({}, {variant:'demoRelease'})
  assert.equal(shipped.ok, true, shipped.log)
  assert.equal(fs.existsSync(path.join(root, 'ran-wrapper')), false)
  assert.doesNotMatch(shipped.log, /wrapper|Gradle build/)
  assert.match(shipped.log, /:feature · KSP/)
  const made = path.join(root, 'app/build/outputs/apk/demo/release/app-demo-release-unsigned.apk')
  const code = run('unzip', '-p', made, 'classes*.dex')
  assert.ok(code.includes('Lj$/time/LocalDate;'))
  const resources = run('aapt2', 'dump', 'resources', made)
  assert.match(resources, /raw\/third_party_licenses/)
  assert.match(resources, /raw\/third_party_license_metadata/)
  for (const name of ['Lcom/example/util/proto/Note;', 'Lcom/example/feature/CardJsonAdapter;']) assert.ok(code.includes(name), name)
})

test('multiplatform modules, Compose resources, tasks of the build logic, a project\'s own compiler plugin and AIDL build without Gradle', real, t => {
  const {root, build, edit, env} = project(t)
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(root, name)), {recursive:true})
    fs.writeFileSync(path.join(root, name), text)
  }
  const run = (cmd, ...args) => execFileSync(cmd, args, {env, maxBuffer:64 << 20}).toString('latin1')
  edit('settings.gradle', "include ':app'", "pluginManagement { includeBuild('build-logic') }\ninclude ':shared', ':rules', ':app'")
  edit('app/build.gradle', "implementation project(':feature')", "implementation project(':feature')\n    implementation project(':shared')")
  edit('app/src/main/java/com/example/multi/MainActivity.kt', 'title = ',
    'title = com.example.shared.Hello.words + com.example.shared.flags.Flags.FIRST.key + com.example.util.build.BuildConfig2.label + ')
  // A multiplatform module: an expected function, a source set between common and Android, resources.
  write('shared/build.gradle.kts', `plugins {
    id("org.jetbrains.kotlin.multiplatform")
    id("com.android.kotlin.multiplatform.library")
    id("org.jetbrains.compose") version "1.8.2"
    id("org.jetbrains.kotlin.plugin.compose")
    id("sample.flags")
    id("sample.rules")
}
compose.resources { packageOfResClass = "com.example.shared.res" }
kotlin {
    android { namespace = "com.example.shared"; compileSdk = 35; minSdk = 23; androidResources.enable = true
        compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }
    sourceSets {
        commonMain.dependencies {
            implementation("org.jetbrains.compose.runtime:runtime:1.8.2")
            implementation("org.jetbrains.compose.components:components-resources:1.8.2")
        }
    }
}
`)
  write('shared/src/commonMain/kotlin/com/example/shared/Hello.kt', `package com.example.shared

import com.example.shared.res.hello

expect fun place(): String

object Hello {
    val greeting = com.example.shared.res.Res.string.hello
    val words: String = place() + "PLUGIN_INPUT_42C7" + greeting.toString()
}
`)
  write('shared/src/androidMain/kotlin/com/example/shared/Place.kt', 'package com.example.shared\n\nactual fun place(): String = "on Android " + R.raw.flag_list\n')
  write('shared/src/commonMain/composeResources/values/strings.xml', '<resources>\n    <string name="hello">Hello %1$s</string>\n</resources>\n')
  write('flags.txt', 'first\nfixture_before_edit\n')
  // Two tasks of the build logic, one for sources and one for resources. The
  // file also holds what only Gradle can run.
  write('build-logic/build.gradle.kts', `plugins { \`kotlin-dsl\` }
dependencies { implementation("com.squareup:kotlinpoet:2.0.0") }
gradlePlugin { plugins {
    register("flags") { id = "sample.flags"; implementationClass = "logic.FlagsPlugin" }
    register("rules") { id = "sample.rules"; implementationClass = "logic.RulesPlugin" }
} }
`)
  write('build-logic/settings.gradle.kts', 'rootProject.name = "build-logic"\n')
  write('build-logic/src/main/kotlin/logic/Names.kt', 'package logic\n\ntypealias Names = List<String>\n\nfun enumName(name: String) = name.uppercase()\n')
  write('build-logic/src/main/kotlin/logic/Tasks.kt', `package logic

import com.squareup.kotlinpoet.*
import java.io.File
import javax.inject.Inject
import org.gradle.api.DefaultTask
import org.gradle.api.Project
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.provider.Property
import org.gradle.api.provider.ProviderFactory
import org.gradle.api.tasks.*

@CacheableTask
abstract class WriteFlags @Inject constructor(private val providers: ProviderFactory) : DefaultTask() {
    @get:Input abstract val pkg: Property<String>
    @get:InputFile abstract val list: RegularFileProperty
    @get:OutputDirectory abstract val into: DirectoryProperty

    @TaskAction
    fun write() {
        val names: Names = providers.fileContents(list).asText.get().trim().lines()
        val type = TypeSpec.enumBuilder("Flags")
            .primaryConstructor(FunSpec.constructorBuilder().addParameter("key", String::class).build())
            .addProperty(PropertySpec.builder("key", String::class).initializer("key").build())
        for (name in names) type.addEnumConstant(enumName(name), TypeSpec.anonymousClassBuilder().addSuperclassConstructorParameter("%S", name).build())
        FileSpec.builder(pkg.get(), "Flags").addType(type.build()).build().writeTo(into.get().asFile)
    }
}

abstract class CopyFlags : DefaultTask() {
    @get:InputFile abstract val list: RegularFileProperty
    @get:OutputDirectory abstract val into: DirectoryProperty

    @TaskAction
    fun copy() {
        val raw: File = into.get().asFile.resolve("raw")
        raw.mkdirs()
        list.get().asFile.copyTo(raw.resolve("flag_list.txt"), overwrite = true)
    }
}

fun Project.onlyForGradle() = configurations.names
`)
  write('build-logic/src/main/kotlin/logic/FlagsPlugin.kt', `package logic

import com.android.build.api.variant.KotlinMultiplatformAndroidComponentsExtension
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.getByType
import org.gradle.kotlin.dsl.register
import org.jetbrains.kotlin.gradle.dsl.KotlinMultiplatformExtension

class FlagsPlugin : Plugin<Project> {
    override fun apply(target: Project) = with(target) {
        val flags = rootProject.layout.projectDirectory.file("flags.txt")
        val sources = tasks.register<WriteFlags>("writeFlags") {
            pkg.set("com.example.shared.flags")
            list.set(flags)
            into.set(layout.buildDirectory.dir("generated/flags"))
        }
        val raw = tasks.register<CopyFlags>("copyFlags") {
            list.set(flags)
            into.set(layout.buildDirectory.dir("generated/res"))
        }
        extensions.getByType<KotlinMultiplatformExtension>().sourceSets.named("commonMain") {
            kotlin.srcDir(sources.flatMap { it.into })
        }
        extensions.getByType<KotlinMultiplatformAndroidComponentsExtension>().onVariants { variant ->
            variant.sources.res?.addGeneratedSourceDirectory(raw, CopyFlags::into)
        }
    }
}
`)
  write('build-logic/src/main/kotlin/logic/RulesPlugin.kt', `package logic

import org.gradle.api.Project
import org.gradle.api.provider.Provider
import org.jetbrains.kotlin.gradle.plugin.*

class RulesPlugin : KotlinCompilerPluginSupportPlugin {
    override fun apply(target: Project) {
        target.configurations.configureEach {
            resolutionStrategy.dependencySubstitution { substitute(module("com.example:rules")).using(project(":rules")) }
        }
    }
    override fun getCompilerPluginId(): String = "com.example.rules"
    override fun getPluginArtifact(): SubpluginArtifact = SubpluginArtifact(groupId = "com.example", artifactId = "rules", version = "1")
    override fun isApplicable(kotlinCompilation: KotlinCompilation<*>): Boolean = true
    override fun applyToCompilation(kotlinCompilation: KotlinCompilation<*>): Provider<List<SubpluginOption>> =
        kotlinCompilation.target.project.provider { emptyList() }
}
`)
  // The compiler plugin replaces one string.
  write('rules/build.gradle.kts', 'plugins { id("org.jetbrains.kotlin.jvm") }\nkotlin { jvmToolchain(17) }\ndependencies { compileOnly("org.jetbrains.kotlin:kotlin-compiler-embeddable:2.1.21") }\n')
  const services = 'rules/src/main/resources/META-INF/services/org.jetbrains.kotlin.compiler.plugin.'
  write(`${services}CommandLineProcessor`, 'com.example.rules.Options\n')
  write(`${services}CompilerPluginRegistrar`, 'com.example.rules.Registrar\n')
  write('rules/src/main/kotlin/com/example/rules/Rules.kt', `@file:OptIn(org.jetbrains.kotlin.compiler.plugin.ExperimentalCompilerApi::class)
package com.example.rules

import org.jetbrains.kotlin.backend.common.extensions.IrGenerationExtension
import org.jetbrains.kotlin.backend.common.extensions.IrPluginContext
import org.jetbrains.kotlin.compiler.plugin.*
import org.jetbrains.kotlin.config.CompilerConfiguration
import org.jetbrains.kotlin.ir.declarations.IrModuleFragment
import org.jetbrains.kotlin.ir.expressions.*
import org.jetbrains.kotlin.ir.expressions.impl.IrConstImpl
import org.jetbrains.kotlin.ir.visitors.*

class Options : CommandLineProcessor {
    override val pluginId = "com.example.rules"
    override val pluginOptions: Collection<AbstractCliOption> = emptyList()
}

class Registrar : CompilerPluginRegistrar() {
    override val supportsK2 = true
    override fun ExtensionStorage.registerExtensions(configuration: CompilerConfiguration) { IrGenerationExtension.registerExtension(Marker()) }
}

class Marker : IrGenerationExtension {
    override fun generate(moduleFragment: IrModuleFragment, pluginContext: IrPluginContext) {
        moduleFragment.transformChildrenVoid(object : IrElementTransformerVoid() {
            override fun visitConst(expression: IrConst): IrExpression =
                if (expression.value != "PLUGIN_INPUT_42C7") super.visitConst(expression)
                else IrConstImpl.string(expression.startOffset, expression.endOffset, expression.type, "PLUGIN_ORIGINAL_42C7")
        })
    }
}
`)
  // Constants that com.github.gmazzo.buildconfig writes into a Kotlin module.
  edit('util/build.gradle', "id 'org.jetbrains.kotlin.jvm'", "id 'org.jetbrains.kotlin.jvm'\n    id 'com.github.gmazzo.buildconfig' version '5.5.1'")
  fs.appendFileSync(path.join(root, 'util/build.gradle'), `buildConfig {
    packageName('com.example.util.build')
    buildConfigField('String', 'LABEL', '"costs $5"')
    buildConfigField('boolean', 'ON', 'true')
}
`)
  write('util/src/main/java/com/example/util/Label.kt', 'package com.example.util.build\n\nobject BuildConfig2 { val label: String = if (BuildConfig.ON) BuildConfig.LABEL else "off" }\n')
  // Parcelize supplies its own runtime even without a dependency declaration.
  edit('feature/build.gradle', "id 'org.jetbrains.kotlin.android'", "id 'org.jetbrains.kotlin.android'\n    id 'kotlin-parcelize'")
  write('feature/src/main/java/com/example/feature/Packet.kt', `package com.example.feature

@kotlinx.parcelize.Parcelize
data class Packet(val message: String) : android.os.Parcelable
`)
  // AIDL in a library module, used by Kotlin.
  edit('feature/build.gradle', 'compileSdk 35', 'compileSdk 35\n    buildFeatures { aidl true }')
  write('feature/src/main/aidl/com/example/feature/IEcho.aidl', 'package com.example.feature;\n\ninterface IEcho { String echo(String text); }\n')
  write('feature/src/main/java/com/example/feature/Echo.kt', 'package com.example.feature\n\nclass Echo : IEcho.Stub() { override fun echo(text: String?): String? = text }\n')

  const built = build()
  assert.equal(built.ok, true, built.log)
  assert.doesNotMatch(built.log, /wrapper|Gradle build/)
  assert.match(built.log, /Generated sources of :shared/)
  assert.match(built.log, /AIDL interfaces of :feature/)
  const apk = path.join(root, 'app/build/outputs/apk/debug/app-debug.apk')
  const names = run('unzip', '-Z1', apk).split('\n')
  const dex = run('unzip', '-p', apk, 'classes*.dex')
  for (const made of ['Lcom/example/shared/PlaceKt;', 'Lcom/example/shared/flags/Flags;', 'Lcom/example/shared/res/Res;', 'Lcom/example/feature/IEcho$Stub;', 'costs $5']) assert.ok(dex.includes(made), made)
  // Common names such as SECOND also occur in library DEX files.
  assert.ok(dex.includes('FIXTURE_BEFORE_EDIT') && !dex.includes('FIXTURE_AFTER_EDIT'))
  assert.ok(dex.includes('Lcom/example/feature/Packet$Creator;'))
  assert.ok(dex.includes('Lkotlinx/parcelize/Parcelize;'))
  assert.ok(dex.includes('PLUGIN_ORIGINAL_42C7') && !dex.includes('PLUGIN_INPUT_42C7'), 'the compiler plugin ran')
  assert.ok(!dex.includes('Lcom/example/rules/'), 'the compiler plugin stays out of the app')
  assert.ok(!names.some(name => name.includes('org.jetbrains.kotlin.compiler.plugin')))
  const strings = 'assets/composeResources/com.example.shared.res/values/strings.commonMain.cvr'
  assert.ok(names.includes(strings), names.join('\n'))
  const packedString = () => Buffer.from(run('unzip', '-p', apk, strings).split('string|hello|')[1].trim(), 'base64').toString()
  assert.equal(packedString(), 'Hello %1$s')
  assert.match(run('aapt2', 'dump', 'resources', apk), /raw\/flag_list/)
  // A changed input runs the tasks again, and a changed plugin compiles its users again.
  edit('shared/src/commonMain/composeResources/values/strings.xml', 'Hello %1$s', 'Welcome %1$s')
  write('flags.txt', 'first\nfixture_after_edit\n')
  edit('rules/src/main/kotlin/com/example/rules/Rules.kt', '"PLUGIN_ORIGINAL_42C7"', '"PLUGIN_EDITED_42C7"')
  const again = build()
  assert.equal(again.ok, true, again.log)
  assert.match(again.log, /Generated sources of :shared/)
  assert.equal(packedString(), 'Welcome %1$s')
  const after = run('unzip', '-p', apk, 'classes*.dex')
  assert.ok(after.includes('FIXTURE_AFTER_EDIT') && !after.includes('FIXTURE_BEFORE_EDIT'))
  assert.ok(after.includes('PLUGIN_EDITED_42C7'), 'edited plugin did not rewrite the literal: ' + again.log)
  assert.ok(!after.includes('PLUGIN_ORIGINAL_42C7'), 'stale plugin output in edited APK')
  assert.ok(!after.includes('PLUGIN_INPUT_42C7'), 'plugin was skipped for an edited source')
  // A task that needs more of Gradle is refused by name, with what it uses.
  edit('build-logic/src/main/kotlin/logic/Tasks.kt', 'raw.mkdirs()', 'raw.mkdirs()\n        project.copy { from(list); into(raw) }')
  const refused = build()
  assert.equal(refused.ok, false)
  assert.match(refused.log, /:shared: the task CopyFlags of the build logic cannot run without Gradle: it uses more of Gradle than Studio provides:[^]*unresolved reference 'project'/)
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
