// Run with node --test tests/project-model.test.cjs. The Gradle comparison is opt-in.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { session } = require('./session.cjs')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')

function fixture(t) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'Model Test ')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const root = path.join(home, 'Sample App')
  const data = path.join(home, 'Studio データ')
  fs.mkdirSync(root)
  const env = { PATH: process.env.PATH, HOME: home, BS_BIN: bin, BS_APP: app, BS_PROJECT: root, BS_DATA: data, BS_SESSION: home }
  function write(name, text) {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, text)
    return file
  }
  function call(op = 'read', req = { full: true }, extra = {}) {
    const run = spawnSync(path.join(bin, 'model'), [op], { env: { ...env, ...extra }, encoding: 'utf8', input: JSON.stringify(req), timeout: 60000 })
    assert.equal(run.status, 0, run.stderr)
    return JSON.parse(run.stdout)
  }
  const module = (result, name) => result.modules.find(m => m.path === name)
  return { home, root, data, env, write, call, module }
}

const settings = modules => `pluginManagement { repositories { google(); mavenCentral() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "Sample"
${modules.map(m => `include("${m}")`).join('\n')}
`

const catalog = `[versions]
agp = "8.7.3"
kotlin = "2.1.21"
compileSdk = "35"
core = { strictly = "1.15.0" }
[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "core" }
compose-bom = { module = "androidx.compose:compose-bom", version = "2025.01.00" }
compose-ui = { module = "androidx.compose.ui:ui" }
junit = "junit:junit:4.13.2"
okhttp = { module = "com.squareup.okhttp3:okhttp", version = { require = "4.12.0" } }
[bundles]
network = ["okhttp", "androidx-core-ktx"]
[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
android-library = { id = "com.android.library", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
conventions-library = { id = "sample.android.library" }
`

test('Kotlin scripts, a version catalog and every modelled field', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle.kts', settings([':app', ':core:data-store']) + 'enableFeaturePreview("TYPESAFE_PROJECT_ACCESSORS")\n')
  write('gradle/libs.versions.toml', catalog)
  write('gradle.properties', '# comment\nappVersion=2.3\norg.gradle.jvmargs=-Xmx1g\n')
  write('build.gradle.kts', `plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
}
tasks.register("clean", Delete::class) { delete(rootProject.layout.buildDirectory) }
`)
  write('app/libs/local.jar', 'jar')
  write('app/libs/notes.txt', 'text')
  write('app/build.gradle.kts', `import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    id("com.google.devtools.ksp") version "2.1.21-1.0.30"
    kotlin("plugin.serialization")
}

val appName = "Sample"
val composeBom = platform(libs.compose.bom)

@Suppress("UnstableApiUsage")
android {
    namespace = "org.example.sample"
    compileSdk = libs.versions.compileSdk.get().toInt()

    defaultConfig {
        applicationId = "org.example.sample"
        minSdk = 23
        targetSdk = 35
        versionCode = 1_002
        versionName = providers.gradleProperty("appVersion").get()
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "API", "\\"https://example.org/$appName\\"")
        resValue("string", "app_label", "\${appName} app")
    }
    flavorDimensions += listOf("store", "tier")
    productFlavors {
        create("play") { dimension = "store"; applicationIdSuffix = ".play" }
        create("free") {
            dimension = "tier"
            versionNameSuffix = "-free"
            buildConfigField("boolean", "PAID", "false")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
        getByName("debug") { applicationIdSuffix = ".debug" }
        create("staging") {
            initWith(getByName("release"))
            isDebuggable = true
            versionNameSuffix = "-staging"
        }
    }
    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
        isCoreLibraryDesugaringEnabled = true
    }
    sourceSets {
        getByName("main") {
            java.srcDirs("src/main/gen")
            res.setSrcDirs(listOf("src/main/res", "src/main/res-extra"))
            manifest.srcFile("src/main/Manifest.xml")
        }
    }
    packaging { resources.excludes += "/META-INF/{AL2.0,LGPL2.1}" }
    lint { abortOnError = false }
}

kotlin {
    jvmToolchain(17)
    compilerOptions { jvmTarget = JvmTarget.JVM_17 }
}

dependencies {
    implementation(projects.core.dataStore)
    implementation(composeBom)
    implementation(libs.compose.ui)
    implementation(libs.bundles.network)
    api("com.google.code.gson:gson:2.11.0")
    implementation("org.example:tagged:1.0:sources@jar")
    implementation(libs.okhttp) { exclude(group = "org.jetbrains.kotlin", module = "kotlin-stdlib"); isTransitive = false }
    implementation(fileTree(mapOf("dir" to "libs", "include" to listOf("*.jar"))))
    implementation(kotlin("stdlib"))
    "playImplementation"(project(":core:data-store", configuration = "default"))
    ksp("androidx.room:room-compiler:2.6.1")
    coreLibraryDesugaring("com.android.tools:desugar_jdk_libs:2.1.4")
    testImplementation(libs.junit)
    androidTestImplementation(testFixtures(project(":core:data-store")))
    debugImplementation(enforcedPlatform("org.example:bom:1.0"))
}
`)
  write('core/data-store/build.gradle.kts', `plugins {
    \`java-library\`
    id("org.jetbrains.kotlin.jvm")
}
java {
    sourceCompatibility = JavaVersion.VERSION_11
    targetCompatibility = JavaVersion.toVersion("11")
}
dependencies { api(libs.okhttp) }
`)
  const result = call()
  assert.equal(result.state, 'native', JSON.stringify(result.projects))
  assert.equal(result.summary, 'Read natively')
  assert.deepEqual([result.native, result.unread], [3, 0])
  const m = module(result, ':app')
  assert.deepEqual(m.reasons, [])
  assert.equal(m.dir, 'app')
  assert.equal(m.buildFile, 'app/build.gradle.kts')
  assert.deepEqual(m.plugins, ['com.android.application', 'com.google.devtools.ksp', 'org.jetbrains.kotlin.android', 'org.jetbrains.kotlin.plugin.serialization'])
  const a = m.android
  assert.deepEqual([a.namespace, a.compileSdk, a.minSdk, a.targetSdk, a.applicationId, a.versionCode, a.versionName],
    ['org.example.sample', '35', '23', '35', 'org.example.sample', 1002, '2.3'])
  assert.deepEqual(a.buildTypes, [
    { name: 'debug', debuggable: true, minifyEnabled: false, shrinkResources: false, applicationIdSuffix: '.debug', versionNameSuffix: null },
    { name: 'release', debuggable: false, minifyEnabled: true, shrinkResources: true, applicationIdSuffix: null, versionNameSuffix: null },
    { name: 'staging', debuggable: true, minifyEnabled: true, shrinkResources: true, applicationIdSuffix: null, versionNameSuffix: '-staging' },
  ])
  assert.deepEqual(a.flavorDimensions, ['store', 'tier'])
  assert.deepEqual(a.excludes, ['/META-INF/{AL2.0,LGPL2.1}'])
  assert.equal(a.pickFirsts, undefined)
  assert.deepEqual(a.productFlavors.map(f => [f.name, f.dimension, f.applicationIdSuffix, f.versionNameSuffix]),
    [['free', 'tier', null, '-free'], ['play', 'store', '.play', null]])
  assert.deepEqual(a.buildConfigFields, [
    { scope: 'defaultConfig', name: 'API', type: 'String', value: '"https://example.org/Sample"' },
    { scope: 'flavor:free', name: 'PAID', type: 'boolean', value: 'false' },
  ])
  assert.deepEqual(a.resValues, [{ scope: 'defaultConfig', name: 'app_label', type: 'string', value: 'Sample app' }])
  assert.deepEqual(a.buildFeatures, { buildConfig: true, compose: true })
  assert.deepEqual(a.compileOptions, { sourceCompatibility: '17', targetCompatibility: '17', coreLibraryDesugaringEnabled: true })
  assert.deepEqual(a.sourceSets, [
    { name: 'main', type: 'java', dirs: ['src/main/gen', 'src/main/java'] },
    { name: 'main', type: 'manifest', dirs: ['src/main/Manifest.xml'] },
    { name: 'main', type: 'res', dirs: ['src/main/res', 'src/main/res-extra'] },
  ])
  assert.deepEqual(m.kotlin, { jvmTarget: '17' })
  assert.equal(m.jvmToolchain, '17')
  const deps = Object.fromEntries(m.dependencies.map(d => [d.configuration + ' ' + (d.name || d.path || 'files'), d]))
  assert.equal(m.dependencies.length, 16)
  assert.deepEqual(deps['implementation :core:data-store'], { configuration: 'implementation', kind: 'project', path: ':core:data-store' })
  assert.deepEqual(deps['implementation compose-bom'], { configuration: 'implementation', kind: 'module', group: 'androidx.compose', name: 'compose-bom', version: '2025.01.00', platform: 'platform' })
  assert.equal(deps['implementation ui'].version, null)
  assert.equal(deps['implementation core-ktx'].version, '1.15.0')
  assert.deepEqual(m.dependencies.find(d => d.name === 'okhttp' && !d.excludes), { configuration: 'implementation', kind: 'module', group: 'com.squareup.okhttp3', name: 'okhttp', version: '4.12.0' })
  assert.deepEqual(deps['implementation tagged'], { configuration: 'implementation', kind: 'module', group: 'org.example', name: 'tagged', version: '1.0', classifier: 'sources', ext: 'jar' })
  assert.deepEqual(m.dependencies.find(d => d.excludes), { configuration: 'implementation', kind: 'module', group: 'com.squareup.okhttp3', name: 'okhttp', version: '4.12.0', excludes: ['org.jetbrains.kotlin:kotlin-stdlib'], transitive: false })
  assert.deepEqual(deps['implementation files'], { configuration: 'implementation', kind: 'files', files: ['app/libs/local.jar'] })
  assert.deepEqual(deps['implementation kotlin-stdlib'], { configuration: 'implementation', kind: 'module', group: 'org.jetbrains.kotlin', name: 'kotlin-stdlib', version: null })
  assert.deepEqual(deps['playImplementation :core:data-store'], { configuration: 'playImplementation', kind: 'project', path: ':core:data-store', targetConfiguration: 'default' })
  assert.deepEqual(deps['androidTestImplementation :core:data-store'], { configuration: 'androidTestImplementation', kind: 'project', path: ':core:data-store', testFixtures: true })
  assert.equal(deps['debugImplementation bom'].platform, 'enforcedPlatform')
  assert.equal(deps['ksp room-compiler'].version, '2.6.1')
  assert.equal(deps['testImplementation junit'].version, '4.13.2')
  const lib = module(result, ':core:data-store')
  assert.equal(lib.android, null)
  assert.deepEqual(lib.plugins, ['java', 'java-library', 'org.jetbrains.kotlin.jvm'])
  assert.deepEqual(lib.java, { sourceCompatibility: '11', targetCompatibility: '11' })
  assert.deepEqual(lib.kotlin, { jvmTarget: null })
  assert.equal(module(result, ':').android, null)
})

test('Groovy scripts, applied scripts, shared root values and old plugin syntax', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle', `rootProject.name = 'Legacy'
include ':app', ':lib'
include ':tools:lint-rules'
project(':tools:lint-rules').projectDir = new File(rootDir, 'support/lint')
`)
  write('build.gradle', `buildscript {
    ext.kotlin_version = '1.9.24'
    ext {
        minSdkLevel = 21
        versions = [appcompat: '1.7.0', material: "1.12.0"]
    }
    repositories { google() }
    dependencies { classpath 'com.android.tools.build:gradle:8.5.0' }
}
allprojects {
    repositories { google(); mavenCentral() }
}
subprojects {
    apply plugin: 'checkstyle'
    checkstyle { toolVersion = '10.12.0' }
}
task clean(type: Delete) { delete rootProject.buildDir }
`)
  write('common.gradle', `android {
    compileSdkVersion 34
    defaultConfig {
        minSdkVersion rootProject.ext.minSdkLevel
        targetSdkVersion 34
    }
    compileOptions {
        sourceCompatibility JavaVersion.VERSION_1_8
        targetCompatibility = '1.8'
    }
}
dependencies {
    implementation "androidx.appcompat:appcompat:$versions.appcompat"
}
`)
  write('app/build.gradle', `apply plugin: 'com.android.application'
apply plugin: 'kotlin-android'
apply plugin: 'kotlin-kapt'
apply from: '../common.gradle'

def suffix = 'dev'

android {
    namespace 'org.example.legacy'
    defaultConfig {
        applicationId "org.example.legacy"
        versionCode 7
        versionName "1.0-\${suffix}"
        resValue "string", "flavor", suffix
    }
    buildTypes {
        release {
            minifyEnabled true
            proguardFiles getDefaultProguardFile('proguard-android.txt'), 'proguard-rules.pro'
        }
        qa {
            initWith debug
            applicationIdSuffix '.qa'
        }
    }
    flavorDimensions "mode"
    productFlavors {
        demo { dimension "mode" }
        full { dimension "mode"; minSdkVersion 24 }
    }
    sourceSets {
        main.java.srcDirs += 'src/main/kotlin-gen'
        main { res.srcDirs = ['res'] }
    }
    viewBinding { enabled = true }
    dataBinding.enabled = true
    packagingOptions {
        exclude 'META-INF/DEPENDENCIES'
        pickFirst 'lib/x86/libc++_shared.so'
        resources {
            excludes += ["META-INF/CHANGES", "META-INF/README.md"]
            merges.add('META-INF/spring.*')
        }
        jniLibs { useLegacyPackaging true; excludes += '**/libunused.so' }
    }
    kotlinOptions { jvmTarget = '1.8' }
}

dependencies {
    implementation fileTree(dir: 'libs', include: ['*.jar'])
    implementation project(':lib')
    implementation "org.jetbrains.kotlin:kotlin-stdlib:$kotlin_version"
    implementation group: 'com.google.android.material', name: 'material', version: versions.material
    implementation('com.squareup.retrofit2:retrofit:2.11.0') {
        exclude group: 'com.squareup.okhttp3'
    }
    kapt 'com.google.dagger:dagger-compiler:2.51'
    lintChecks project(path: ':tools:lint-rules')
    debugImplementation 'com.squareup.leakcanary:leakcanary-android:2.14', 'org.example:two:2'
}
`)
  write('lib/build.gradle', `plugins {
    id 'com.android.library'
    id 'kotlin-parcelize' apply false
}
apply from: rootProject.file('common.gradle')
android { namespace 'org.example.lib' }
`)
  write('support/lint/build.gradle', `plugins { id 'java-library' }
java { toolchain { languageVersion = JavaLanguageVersion.of(17) } }
dependencies { compileOnly 'com.android.tools.lint:lint-api:31.5.0' }
`)
  const result = call()
  assert.equal(result.state, 'native', JSON.stringify(result.projects))
  assert.equal(result.native, 4)
  const m = module(result, ':app')
  assert.deepEqual(m.plugins, ['com.android.application', 'org.jetbrains.kotlin.android', 'org.jetbrains.kotlin.kapt'])
  const a = m.android
  assert.deepEqual([a.namespace, a.compileSdk, a.minSdk, a.targetSdk, a.versionCode, a.versionName], ['org.example.legacy', '34', '21', '34', 7, '1.0-dev'])
  assert.deepEqual(a.compileOptions, { sourceCompatibility: '1.8', targetCompatibility: '1.8', coreLibraryDesugaringEnabled: false })
  assert.deepEqual(a.buildTypes.map(b => [b.name, b.debuggable, b.minifyEnabled, b.applicationIdSuffix]),
    [['debug', true, false, null], ['qa', true, false, '.qa'], ['release', false, true, null]])
  assert.deepEqual(a.productFlavors.map(f => [f.name, f.dimension, f.minSdk]), [['demo', 'mode', null], ['full', 'mode', '24']])
  assert.deepEqual(a.resValues, [{ scope: 'defaultConfig', name: 'flavor', type: 'string', value: 'dev' }])
  assert.deepEqual(a.buildFeatures, { dataBinding: true, viewBinding: true })
  assert.deepEqual([a.excludes, a.pickFirsts, a.merges, a.jniExcludes, a.jniLegacyPackaging],
    [['META-INF/DEPENDENCIES', 'META-INF/CHANGES', 'META-INF/README.md'], ['lib/x86/libc++_shared.so'], ['META-INF/spring.*'], ['**/libunused.so'], true])
  assert.deepEqual(a.sourceSets, [
    { name: 'main', type: 'java', dirs: ['src/main/java', 'src/main/kotlin-gen'] },
    { name: 'main', type: 'res', dirs: ['res'] },
  ])
  assert.deepEqual(m.kotlin, { jvmTarget: '1.8' })
  const names = m.dependencies.map(d => d.configuration + ' ' + (d.name || d.path || 'files') + ' ' + (d.version ?? ''))
  assert.deepEqual(names, [
    'debugImplementation leakcanary-android 2.14', 'debugImplementation two 2', 'implementation appcompat 1.7.0',
    'implementation files ', 'implementation kotlin-stdlib 1.9.24', 'implementation material 1.12.0',
    'implementation :lib ', 'implementation retrofit 2.11.0', 'kapt dagger-compiler 2.51',
    // What the Android plugin adds by itself for view and data binding, at its own version.
    'annotationProcessor databinding-compiler 8.5.0', 'api databinding-adapters 8.5.0', 'api databinding-common 8.5.0',
    'api databinding-ktx 8.5.0', 'api databinding-runtime 8.5.0', 'api viewbinding 8.5.0',
  ].sort((x, y) => names.indexOf(x) - names.indexOf(y)))
  assert.deepEqual(m.dependencies.find(d => d.name === 'retrofit').excludes, ['com.squareup.okhttp3:'])
  assert.deepEqual(m.dependencies.find(d => d.kind === 'files').files, [])
  const lib = module(result, ':lib')
  assert.deepEqual(lib.plugins, ['com.android.library'])
  assert.equal(lib.android.minSdk, '21')
  const lint = module(result, ':tools:lint-rules')
  assert.equal(lint.dir, 'support/lint')
  assert.equal(lint.jvmToolchain, '17')
  assert.deepEqual(lint.dependencies, [{ configuration: 'compileOnly', kind: 'module', group: 'com.android.tools.lint', name: 'lint-api', version: '31.5.0' }])
})

test('root tooling setup seen in real samples stays native', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle.kts', settings([':app', ':lib']))
  write('gradle/libs.versions.toml', catalog + 'spotless = { id = "com.diffplug.spotless", version = "6.25.0" }\nversions-check = { id = "com.github.ben-manes.versions", version = "0.51.0" }\n')
  write('build.gradle.kts', `plugins {
    alias(libs.plugins.versions.check)
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.spotless) apply false
}
apply("\${project.rootDir}/buildscripts/updates.gradle")
subprojects {
    apply(plugin = "com.diffplug.spotless")
    configure<com.diffplug.gradle.spotless.SpotlessExtension> {
        kotlin { target("**/*.kt"); ktlint() }
    }
}
`)
  write('buildscripts/updates.gradle', `def isNonStable = { String version -> !(version ==~ /^[0-9,.v-]+(-r)?$/) }
tasks.named("dependencyUpdates").configure {
    resolutionStrategy { componentSelection { all { if (isNonStable(it.candidate.version)) { reject('Release candidate') } } } }
}
`)
  write('app/build.gradle.kts', `plugins { alias(libs.plugins.android.application) }
android {
    namespace = "org.example.app"
    compileSdk { version = release(36) { minorApiLevel = 1 } }
    buildFeatures { androidResources = true }
}
dependencies { implementation(files("$rootDir/libs/a.jar", "local/b.jar")) }
`)
  write('lib/build.gradle.kts', `plugins { alias(libs.plugins.android.library) }
android {
    namespace = "org.example.lib"
    compileSdk = 35
    buildFeatures { androidResources = false }
}
`)
  const result = call()
  assert.equal(result.state, 'native', JSON.stringify(result.projects))
  assert.deepEqual(module(result, ':').plugins, [])
  assert.deepEqual(module(result, ':app').plugins, ['com.android.application'])
  // Resources are on by default, so only switching them off is part of the model.
  assert.deepEqual(module(result, ':app').android.buildFeatures, {})
  assert.deepEqual(module(result, ':lib').android.buildFeatures, { androidResources: false })
  assert.deepEqual(module(result, ':app').dependencies, [{ configuration: 'implementation', kind: 'files', files: ['app/local/b.jar', 'libs/a.jar'] }])
  // The applied script is an input: changing it invalidates the cached model.
  write('buildscripts/updates.gradle', 'afterEvaluate { }\n')
  let changed = call()
  assert.equal(changed.cached, false)
  assert.equal(changed.state, 'native')
  write('buildscripts/updates.gradle', 'apply plugin: "org.example.unknown"\n')
  changed = call()
  assert.equal(changed.cached, false)
  assert.match(changed.reason, /^buildscripts\/updates\.gradle line 1: plugin 'org\.example\.unknown' is not supported: Bloodroid has no native build for it/)
})

test('logic the reader cannot follow is refused with its exact reason, never guessed', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle.kts', `pluginManagement { includeBuild("build-logic") }
${settings([':plain', ':convention', ':hooks', ':computed', ':tasks', ':native', ':unknown'])}`)
  write('gradle/libs.versions.toml', catalog)
  // The plugin is registered, but its class is not among the sources.
  write('build-logic/convention/build.gradle.kts', `plugins { \`kotlin-dsl\` }
gradlePlugin { plugins { register("lib") { id = libs.plugins.conventions.library.get().pluginId; implementationClass = "LibraryPlugin" } } }
`)
  const android = 'android { namespace = "org.example.m"; compileSdk = 35 }\n'
  write('plain/build.gradle.kts', 'plugins { id("com.android.library") }\n' + android)
  write('convention/build.gradle.kts', 'plugins {\n    alias(libs.plugins.conventions.library)\n}\n')
  write('hooks/build.gradle.kts', `plugins { id("com.android.library") }
${android}afterEvaluate { tasks.named("preBuild") { dependsOn("generate") } }
`)
  write('computed/build.gradle.kts', `plugins { id("com.android.application") }
fun count(): Int = Runtime.getRuntime().exec("make version").inputStream.reader().readText().trim().toInt()
android {
    namespace = "org.example.computed"
    compileSdk = 35
    defaultConfig { versionCode = count() }
}
dependencies { implementation(libs.missing.library) }
`)
  write('tasks/build.gradle.kts', `plugins { id("com.android.library") }
${android}tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompile>().configureEach { kotlinOptions.jvmTarget = "17" }
tasks.register("report") { doLast { println("x") } }
tasks.withType<Test> { useJUnitPlatform() }
`)
  write('native/build.gradle.kts', `plugins { id("com.android.library") }
android {
    namespace = "org.example.jni"
    compileSdk = 35
    externalNativeBuild { cmake { path = file("CMakeLists.txt") } }
}
`)
  write('unknown/build.gradle.kts', `plugins {
    id("com.android.library")
    id("org.example.codegen") version "1.2"
}
${android}codegen { schema = file("api.json") }
`)
  const result = call()
  assert.equal(result.state, 'partial')
  assert.deepEqual([result.native, result.unread], [4, 4])
  const reasons = name => module(result, name).reasons
  assert.deepEqual(reasons(':plain'), [])
  assert.equal(module(result, ':plain').status, 'native')
  // Tasks that only report, and compile task settings, do not stop a project.
  assert.equal(module(result, ':tasks').status, 'native')
  assert.equal(module(result, ':hooks').status, 'unread')
  assert.deepEqual(reasons(':convention'), [
    "convention/build.gradle.kts line 2: convention plugin 'sample.android.library' from build-logic has no source Bloodroid can read",
  ])
  assert.deepEqual(reasons(':hooks'), [
    'hooks/build.gradle.kts line 3: tasks of the build are made to run other code: `afterEvaluate { tasks.named("preBuild") { dependsOn("generate") } }`',
  ])
  assert.match(reasons(':computed')[0], /line 6: defaultConfig\.versionCode cannot be read: /)
  assert.ok(reasons(':computed').some(r => /line 8: .*the version catalog has no library 'missing\.library'/.test(r)), reasons(':computed').join('\n'))
  // Native code is described, and the builder compiles it.
  assert.deepEqual(reasons(':native'), [])
  const [cmake] = module(result, ':native').android.settings.filter(s => s.key === 'cmake.path')
  assert.match(cmake.value, /CMakeLists\.txt$/)
  // An unknown plugin is named. Its block is never skipped to produce some build.
  assert.equal(reasons(':unknown')[0], "unknown/build.gradle.kts line 3: plugin 'org.example.codegen' is not supported: Bloodroid has no native build for it")
  assert.match(result.summary, /^4 projects cannot be built\. :convention: convention\/build\.gradle\.kts line 2: convention plugin/)
  assert.deepEqual(result.projects.find(p => p.path === ':convention'), { path: ':convention', status: 'unread', reason: "convention/build.gradle.kts line 2: convention plugin 'sample.android.library' from build-logic has no source Bloodroid can read" })
})

test('native code, packaging and test settings in both languages', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle', "include ':a', ':b'\n")
  write('a/build.gradle', `plugins { id 'com.android.application' version '8.13.0' }
android {
  namespace 'org.example.a'
  compileSdk 35
  ndkVersion '27.0.12077973'
  defaultConfig {
    testInstrumentationRunner 'org.example.Runner'
    testInstrumentationRunnerArguments clearPackageData: 'true'
    testInstrumentationRunnerArgument 'shards', System.getenv('CI_SHARDS').trim()
    ndk { abiFilters 'arm64-v8a', 'x86_64' }
    externalNativeBuild { cmake { arguments '-DA=1', '-DB=2'; cppFlags '-Wall' } }
  }
  buildTypes { debug { ndk { abiFilters.clear(); abiFilters 'x86' } } }
  externalNativeBuild { ndkBuild { path 'jni/Android.mk' } }
  packagingOptions { jniLibs { useLegacyPackaging true; testOnly += ['**/libt.so']; pickFirsts += ['**/libc++_shared.so'] } }
  testOptions { unitTests { includeAndroidResources = true; returnDefaultValues true } }
  lint { disable 'HardcodedText', 'NewApi'; checkDependencies true }
}
`)
  write('b/build.gradle.kts', `plugins { id("com.android.library") }
android {
    namespace = "org.example.b"
    compileSdk = 35
    defaultConfig {
        testInstrumentationRunnerArguments["size"] = "small"
        ndk { abiFilters += listOf("arm64-v8a") }
    }
    externalNativeBuild { cmake { path = file("src/main/cpp/CMakeLists.txt"); version = "3.22.1" } }
    buildFeatures { prefabPublishing = true }
    prefab { create("b") { headers = "include" } }
    testOptions { unitTests.isReturnDefaultValues = true }
    lint { checkOnly += "NewApi"; checkDependencies = false }
}
`)
  const result = call()
  assert.equal(result.state, 'native', result.summary)
  const rows = name => module(result, name).android.settings.map(s => [s.scope, s.key, s.value].join(' ').trim()
    .replace(/ \/.*\/([ab]\/)/, ' $1')).sort()
  assert.deepEqual(rows(':a'), [
    'buildType:debug ndk.abiFilters x86',
    'defaultConfig cmake.arguments -DA=1', 'defaultConfig cmake.arguments -DB=2', 'defaultConfig cmake.cppFlags -Wall',
    'defaultConfig ndk.abiFilters arm64-v8a', 'defaultConfig ndk.abiFilters x86_64',
    'defaultConfig testArgument.clearPackageData true', 'defaultConfig testInstrumentationRunner org.example.Runner',
    'jniLibs.pickFirsts **/libc++_shared.so', 'jniLibs.testOnly **/libt.so', 'jniLibs.useLegacyPackaging true',
    'lint.checkDependencies true', 'lint.disable HardcodedText', 'lint.disable NewApi', 'ndkBuild.path jni/Android.mk', 'ndkVersion 27.0.12077973',
    // Only a test run needs this one, so only a test run is refused for it.
    'tests.unread a/build.gradle line 9: testInstrumentationRunnerArgument cannot be read: environment variables are not read',
    'unitTests.includeAndroidResources true', 'unitTests.returnDefaultValues true',
  ])
  assert.deepEqual(rows(':b'), [
    'cmake.path b/src/main/cpp/CMakeLists.txt', 'cmake.version 3.22.1',
    'defaultConfig ndk.abiFilters arm64-v8a', 'defaultConfig testArgument.size small',
    'lint.checkDependencies false', 'lint.checkOnly NewApi', 'prefab b', 'prefab:b.headers include', 'unitTests.returnDefaultValues true',
  ])
  assert.equal(module(result, ':a').android.agp, '8.13.0')
})

test('convention plugins, precompiled scripts and buildSrc are evaluated like Gradle does', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle.kts', `pluginManagement { includeBuild("build-logic") }
${settings([':app', ':feature:home', ':core:model'])}`)
  write('gradle/libs.versions.toml', catalog + `sample-application = { id = "sample.android.application" }
sample-feature = { id = "sample.android.feature" }
sample-jvm = { id = "sample.jvm.library" }
`)
  write('gradle.properties', 'sample.minSdk=24\n')
  write('buildSrc/src/main/kotlin/Versions.kt', 'object Versions {\n    const val gson = "2.11.0"\n    val target = 35\n}\n')
  write('build-logic/settings.gradle.kts', 'dependencyResolutionManagement { versionCatalogs { create("libs") { from(files("../gradle/libs.versions.toml")) } } }\ninclude(":convention")\n')
  write('build-logic/convention/build.gradle.kts', `plugins { \`kotlin-dsl\` }
gradlePlugin {
    plugins {
        register("androidApplication") { id = libs.plugins.sample.application.get().pluginId; implementationClass = "AndroidApplicationConventionPlugin" }
        register("androidFeature") { id = "sample.android.feature"; implementationClass = "org.example.buildlogic.AndroidFeatureConventionPlugin" }
    }
}
`)
  write('build-logic/convention/src/main/kotlin/org/example/buildlogic/KotlinAndroid.kt', `package org.example.buildlogic

import com.android.build.api.dsl.CommonExtension
import org.gradle.api.JavaVersion
import org.gradle.api.Project
import org.gradle.api.artifacts.VersionCatalog
import org.gradle.api.artifacts.VersionCatalogsExtension
import org.gradle.kotlin.dsl.getByType

val Project.libs: VersionCatalog
    get() = extensions.getByType<VersionCatalogsExtension>().named("libs")

enum class Tier(val suffix: String?) { demo(".demo"), prod(null) }

internal fun Project.configureKotlinAndroid(commonExtension: CommonExtension<*, *, *, *, *, *>) {
    commonExtension.apply {
        compileSdk = libs.findVersion("compileSdk").get().toString().toInt()
        defaultConfig {
            minSdk = providers.gradleProperty("sample.minSdk").get().toInt()
        }
        compileOptions {
            sourceCompatibility = JavaVersion.VERSION_17
            targetCompatibility = JavaVersion.VERSION_17
        }
    }
    dependencies {
        add("implementation", libs.findLibrary("androidx.core.ktx").get())
    }
}

internal fun Project.configureFlavors(commonExtension: CommonExtension<*, *, *, *, *, *>) {
    commonExtension.apply {
        flavorDimensions += "tier"
        productFlavors {
            Tier.values().forEach { tier ->
                register(tier.name) {
                    dimension = "tier"
                    if (this is com.android.build.api.dsl.ApplicationProductFlavor && tier.suffix != null) {
                        applicationIdSuffix = tier.suffix
                    }
                }
            }
        }
    }
}
`)
  write('build-logic/convention/src/main/kotlin/AndroidApplicationConventionPlugin.kt', `import com.android.build.api.dsl.ApplicationExtension
import com.android.build.api.dsl.Lint
import org.example.buildlogic.configureFlavors
import org.example.buildlogic.configureKotlinAndroid
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.apply
import org.gradle.kotlin.dsl.configure

private fun Lint.configure() { checkDependencies = true }

class AndroidApplicationConventionPlugin : Plugin<Project> {
    override fun apply(target: Project) {
        with(target) {
            apply(plugin = "com.android.application")
            apply(plugin = "org.jetbrains.kotlin.android")
            extensions.configure<ApplicationExtension> {
                configureKotlinAndroid(this)
                lint(Lint::configure)
                defaultConfig.targetSdk = Versions.target
                configureFlavors(this)
            }
        }
    }
}
`)
  write('build-logic/convention/src/main/kotlin/org/example/buildlogic/AndroidFeatureConventionPlugin.kt', `package org.example.buildlogic

import com.android.build.gradle.LibraryExtension
import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.configure
import org.gradle.kotlin.dsl.dependencies

class AndroidFeatureConventionPlugin : Plugin<Project> {
    override fun apply(target: Project) {
        with(target) {
            pluginManager.apply {
                apply("com.android.library")
                apply("org.jetbrains.kotlin.android")
            }
            extensions.configure<LibraryExtension> {
                configureKotlinAndroid(this)
                testOptions.animationsDisabled = true
            }
            dependencies {
                "implementation"(project(":core:model"))
                "testImplementation"(libs.findLibrary("junit").get())
            }
        }
    }
}
`)
  // A precompiled script plugin is named after its file.
  write('build-logic/convention/src/main/kotlin/sample.jvm.library.gradle.kts', `plugins {
    \`java-library\`
    id("org.jetbrains.kotlin.jvm")
}
java {
    sourceCompatibility = JavaVersion.VERSION_11
    targetCompatibility = JavaVersion.VERSION_11
}
dependencies { "api"("com.google.code.gson:gson:\${Versions.gson}") }
`)
  write('build.gradle.kts', 'plugins {\n    alias(libs.plugins.android.application) apply false\n    alias(libs.plugins.kotlin.android) apply false\n}\n')
  write('app/build.gradle.kts', `plugins { alias(libs.plugins.sample.application) }
android {
    namespace = "org.example.app"
    defaultConfig { applicationId = "org.example.app"; versionCode = 3 }
}
dependencies { implementation(projects.feature.home) }
`)
  write('feature/home/build.gradle.kts', 'plugins { alias(libs.plugins.sample.feature) }\nandroid { namespace = "org.example.home" }\n')
  write('core/model/build.gradle.kts', 'plugins { id("sample.jvm.library") }\n')
  write('settings.gradle.kts', `pluginManagement { includeBuild("build-logic") }
${settings([':app', ':feature:home', ':core:model'])}enableFeaturePreview("TYPESAFE_PROJECT_ACCESSORS")\n`)
  const result = call()
  assert.equal(result.state, 'native', JSON.stringify(result.projects, null, 1))
  const app = module(result, ':app')
  assert.deepEqual(app.plugins, ['com.android.application', 'org.jetbrains.kotlin.android'])
  assert.deepEqual([app.android.namespace, app.android.applicationId, app.android.compileSdk, app.android.minSdk, app.android.targetSdk, app.android.versionCode],
    ['org.example.app', 'org.example.app', '35', '24', '35', 3])
  assert.deepEqual(app.android.compileOptions, { sourceCompatibility: '17', targetCompatibility: '17', coreLibraryDesugaringEnabled: false })
  assert.equal(app.android.settings.find(s => s.key === 'lint.checkDependencies')?.value, 'true')
  assert.deepEqual(app.android.flavorDimensions, ['tier'])
  assert.deepEqual(app.android.productFlavors.map(f => [f.name, f.dimension, f.applicationIdSuffix]), [['demo', 'tier', '.demo'], ['prod', 'tier', null]])
  assert.deepEqual(app.dependencies.map(d => d.configuration + ' ' + (d.path || d.group + ':' + d.name + ':' + d.version)).sort(),
    ['implementation :feature:home', 'implementation androidx.core:core-ktx:1.15.0'])
  const home = module(result, ':feature:home')
  assert.deepEqual(home.plugins, ['com.android.library', 'org.jetbrains.kotlin.android'])
  assert.deepEqual([home.android.namespace, home.android.compileSdk, home.android.minSdk], ['org.example.home', '35', '24'])
  // A library has no application id, so the flavor's suffix branch is not taken and no flavors exist here.
  assert.deepEqual(home.android.productFlavors, [])
  assert.deepEqual(home.dependencies.map(d => d.configuration + ' ' + (d.path || d.name)).sort(),
    ['implementation :core:model', 'implementation core-ktx', 'testImplementation junit'])
  const model = module(result, ':core:model')
  assert.deepEqual(model.plugins, ['java', 'java-library', 'org.jetbrains.kotlin.jvm'])
  assert.deepEqual(model.java, { sourceCompatibility: '11', targetCompatibility: '11' })
  assert.deepEqual(model.dependencies, [{ configuration: 'api', kind: 'module', group: 'com.google.code.gson', name: 'gson', version: '2.11.0' }])
  // Build logic is an input like any build file.
  write('buildSrc/src/main/kotlin/Versions.kt', 'object Versions {\n    const val gson = "2.12.0"\n    val target = 36\n}\n')
  const next = call()
  assert.equal(next.cached, false)
  assert.equal(module(next, ':app').android.targetSdk, '36')
  assert.equal(module(next, ':core:model').dependencies[0].version, '2.12.0')
})

test('the popular plugins are built in and tools that do not shape the build are skipped', t => {
  const { write, call, module } = fixture(t)
  write('settings.gradle.kts', settings([':app', ':shared', ':checked']))
  const ids = ['com.android.application', 'org.jetbrains.kotlin.android', 'org.jetbrains.kotlin.kapt', 'com.google.devtools.ksp',
    'org.jetbrains.kotlin.plugin.compose', 'org.jetbrains.kotlin.plugin.serialization', 'org.jetbrains.kotlin.plugin.parcelize',
    'com.google.dagger.hilt.android', 'androidx.room', 'androidx.navigation.safeargs.kotlin', 'com.google.protobuf', 'com.squareup.wire',
    'com.google.gms.google-services', 'com.google.firebase.crashlytics', 'app.cash.sqldelight', 'com.apollographql.apollo', 'dev.zacsweers.moshix']
  write('app/build.gradle.kts', `plugins {
${ids.map(id => `    id("${id}")`).join('\n')}
    id("com.diffplug.spotless")
    id("io.gitlab.arturbosch.detekt")
    id("org.jlleitschuh.gradle.ktlint")
}
android {
    namespace = "org.example.all"
    compileSdk = 35
    buildFeatures { buildConfig = true }
    defaultConfig { buildConfigField("String", "FLAVOR_NAME", "\\"all\\"") }
}
room { schemaDirectory("$projectDir/schemas") }
protobuf { protoc { artifact = "com.google.protobuf:protoc:3.25.1" } }
wire { kotlin {} }
sqldelight { databases { create("Db") { packageName.set("org.example.db") } } }
apollo { service("api") { packageName.set("org.example.api") } }
spotless { kotlin { ktlint() } }
detekt { buildUponDefaultConfig = true }
ktlint { android.set(true) }
dependencies { detektPlugins("io.gitlab.arturbosch.detekt:detekt-formatting:1.23.6") }
`)
  write('shared/build.gradle.kts', `plugins {
    id("org.jetbrains.kotlin.multiplatform")
    id("com.android.library")
}
kotlin {
    androidTarget()
    sourceSets {
        commonMain.dependencies { implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.9.0") }
        androidMain.dependencies { implementation("androidx.core:core-ktx:1.15.0") }
    }
}
android { namespace = "org.example.shared"; compileSdk = 35 }
`)
  write('checked/build.gradle.kts', 'plugins {\n    id("com.android.test")\n    id("org.example.mystery")\n}\nandroid { namespace = "org.example.checked"; compileSdk = 35 }\n')
  const result = call()
  const app = module(result, ':app')
  assert.deepEqual(app.reasons, [])
  // Formatters and linters are understood, and never part of what is built.
  assert.deepEqual(app.plugins, [...ids].sort())
  assert.deepEqual(app.android.buildConfigFields, [{ scope: 'defaultConfig', name: 'FLAVOR_NAME', type: 'String', value: '"all"' }])
  assert.deepEqual(app.dependencies, [])
  const shared = module(result, ':shared')
  assert.deepEqual(shared.reasons, [])
  assert.deepEqual(shared.plugins, ['com.android.library', 'org.jetbrains.kotlin.multiplatform'])
  assert.ok(shared.dependencies.some(d => d.name === 'kotlinx-coroutines-core') && shared.dependencies.some(d => d.name === 'core-ktx'), JSON.stringify(shared.dependencies))
  assert.deepEqual(module(result, ':checked').reasons, ["checked/build.gradle.kts line 3: plugin 'org.example.mystery' is not supported: Bloodroid has no native build for it"])
  assert.equal(result.summary, ":checked cannot be built: checked/build.gradle.kts line 3: plugin 'org.example.mystery' is not supported: Bloodroid has no native build for it")
  const known = spawnSync(path.join(bin, 'model'), ['plugins'], { encoding: 'utf8' }).stdout.trim().split(' ')
  for (const id of [...ids, 'com.android.library', 'com.android.test', 'org.jetbrains.kotlin.jvm', 'org.jetbrains.kotlin.multiplatform']) assert.ok(known.includes(id), id)
})

test('what code generators are told is in the model: Protobuf, KSP, Room and tool versions', t => {
  const f = fixture(t)
  f.write('settings.gradle.kts', settings(['app', 'proto']))
  f.write('gradle/libs.versions.toml', `[versions]
protobuf = "4.29.2"
kotlin = "2.3.0"
[libraries]
protobuf-protoc = { group = "com.google.protobuf", name = "protoc", version.ref = "protobuf" }
protobuf-kotlin-lite = { group = "com.google.protobuf", name = "protobuf-kotlin-lite", version.ref = "protobuf" }
[plugins]
protobuf = { id = "com.google.protobuf", version = "0.9.6" }
kotlin-jvm = { id = "org.jetbrains.kotlin.jvm", version.ref = "kotlin" }
ksp = { id = "com.google.devtools.ksp", version = "2.3.4" }
`)
  f.write('build.gradle.kts', `plugins {
    id("com.android.application") version "9.3.2" apply false
    alias(libs.plugins.kotlin.jvm) apply false
    alias(libs.plugins.ksp) apply false
    alias(libs.plugins.protobuf) apply false
}
`)
  f.write('proto/build.gradle.kts', `plugins { alias(libs.plugins.kotlin.jvm); alias(libs.plugins.protobuf) }
protobuf {
    protoc { artifact = libs.protobuf.protoc.get().toString() }
    generateProtoTasks {
        all().configureEach {
            builtins {
                named("java") { option("lite") }
                register("kotlin") { option("lite") }
            }
        }
    }
}
dependencies { api(libs.protobuf.kotlin.lite) }
`)
  f.write('app/build.gradle.kts', `import com.android.build.api.variant.BuildConfigField
import java.io.StringReader
import java.util.Properties
plugins { id("com.android.application"); alias(libs.plugins.ksp); id("androidx.room") version "2.8.3"; id("org.jetbrains.kotlin.plugin.compose") version "2.3.0" }
android { namespace = "com.example.app"; compileSdk = 36 }
ksp { arg("room.incremental", "true") }
kotlin {
    compilerOptions {
        freeCompilerArgs.add("-Xconsistent-data-class-copy-visibility")
        freeCompilerArgs.addAll("-Xa", "-Xb")
        optIn.add("kotlin.ExperimentalStdlibApi")
        languageVersion = KotlinVersion.KOTLIN_2_1
        allWarningsAsErrors = true
    }
    compilerOptions.freeCompilerArgs.addAll(listOf("-Xc"))
}
composeCompiler {
    reportsDestination = layout.buildDirectory.dir("reports")
    stabilityConfigurationFiles.add(rootProject.layout.projectDirectory.file("stable.conf"))
    featureFlags = setOf(ComposeFeatureFlag.OptimizeNonSkippingGroups, ComposeFeatureFlag.StrongSkipping.disabled())
}
room { schemaDirectory("$projectDir/schemas"); generateKotlin = true }
dependencies { ksp("androidx.room:room-compiler:2.8.3") }
val backendUrl = providers.fileContents(isolated.rootProject.projectDirectory.file("local.properties")).asText.map { text ->
    val properties = Properties()
    properties.load(StringReader(text))
    properties["BACKEND_URL"]
}.orElse("http://example.com")
androidComponents {
    onVariants {
        it.buildConfigFields!!.put("BACKEND_URL", backendUrl.map { value ->
            BuildConfigField(type = "String", value = """"$value"""", comment = null)
        })
    }
}
`)
  f.write('local.properties', 'sdk.dir=/nowhere\n')
  const result = f.call()
  assert.equal(result.state, 'native', result.summary)
  const proto = f.module(result, ':proto')
  assert.deepEqual(proto.protobuf, { protoc: 'com.google.protobuf:protoc:4.29.2', languages: ['java:lite', 'kotlin:lite'] })
  assert.equal(proto.kotlinVersion, '2.3.0')
  const app = f.module(result, ':app')
  assert.equal(app.kspVersion, '2.3.4')
  assert.equal(app.agpVersion, '9.3.2')
  assert.deepEqual(app.kspArgs, ['room.incremental=true', 'room.generateKotlin=true'])
  assert.equal(app.roomSchemaDirectory, path.join(f.root, 'app/schemas'))
  // What decides the code the compilers write is never dropped.
  assert.deepEqual(app.compilerArgs, ['-Xconsistent-data-class-copy-visibility', '-Xa', '-Xb', '-Xc'])
  assert.deepEqual(app.optIn, ['kotlin.ExperimentalStdlibApi'])
  assert.deepEqual(app.compilerOptions, { languageVersion: '2.1' })
  assert.deepEqual(app.composeStability, [path.join(f.root, 'stable.conf')])
  assert.deepEqual(app.composeFlags, ['OptimizeNonSkippingGroups', '-StrongSkipping'])
  // A field a variant callback adds, with the default of a provider that has no value.
  assert.deepEqual(app.android.buildConfigFields, [{ scope: 'variants', name: 'BACKEND_URL', type: 'String', value: '"http://example.com"' }])

  // Fields for some variants only are not given to all of them.
  const script = fs.readFileSync(path.join(f.root, 'app/build.gradle.kts'), 'utf8')
  f.write('app/build.gradle.kts', script.replace('onVariants {', 'onVariants(selector().withBuildType("release")) {'))
  assert.match(f.module(f.call(), ':app').reasons.join(), /adds BuildConfig fields to some variants only/)
  f.write('app/build.gradle.kts', script)
  // A module can turn the Android plugin's own Kotlin support off.
  assert.equal(app.enableKotlin, undefined)
  const kotlinOff = fs.readFileSync(path.join(f.root, 'app/build.gradle.kts'), 'utf8')
  f.write('app/build.gradle.kts', kotlinOff + '\nandroid { enableKotlin = false }\n')
  const disabled = f.module(f.call(), ':app')
  assert.equal(disabled.enableKotlin, false)
  f.write('app/build.gradle.kts', kotlinOff + '\nandroid { enableKotlin = true }\n')
  const enabled = f.module(f.call(), ':app')
  assert.equal(enabled.enableKotlin, undefined)
  const { canonical, differences } = require('../perf/model.cjs')
  assert.deepEqual(differences(canonical(enabled), canonical(app, true)), [])
  assert.deepEqual(differences(canonical(disabled), canonical(enabled, true)).map(d => d[0]), ['.enableKotlin'])
  f.write('app/build.gradle.kts', kotlinOff)

  // Groovy options of the older plugin, and a value that cannot be followed.
  f.write('proto/build.gradle.kts', '')
  fs.rmSync(path.join(f.root, 'proto/build.gradle.kts'))
  const groovy = args => `plugins { id 'com.android.library' version '8.7.3'; id 'org.jetbrains.kotlin.android' version '2.1.0' }
android { namespace 'com.example.proto'; compileSdk 35
    kotlinOptions { freeCompilerArgs = ['-Xone']
        ${args} } }
`
  f.write('proto/build.gradle', groovy("freeCompilerArgs += ['-Xtwo']\n        freeCompilerArgs = freeCompilerArgs + ['-Xthree']"))
  assert.deepEqual(f.module(f.call(), ':proto').compilerArgs, ['-Xone', '-Xtwo', '-Xthree'])
  f.write('proto/build.gradle', groovy('freeCompilerArgs += new File("flags").readLines()'))
  assert.match(f.module(f.call(), ':proto').reasons.join(), /Kotlin freeCompilerArgs/)
  fs.rmSync(path.join(f.root, 'proto/build.gradle'))

  // A compiler plugin such as gRPC is reported, so that the build can refuse it by name.
  f.write('proto/build.gradle.kts', `plugins { alias(libs.plugins.kotlin.jvm); alias(libs.plugins.protobuf) }
protobuf {
    protoc { artifact = "com.google.protobuf:protoc:4.29.2" }
    plugins { id("grpc") { artifact = "io.grpc:protoc-gen-grpc-java:1.70.0" } }
    generateProtoTasks { all().forEach { task -> task.builtins { remove("java") } } }
}
`)
  const grpc = f.module(f.call(), ':proto').protobuf
  assert.deepEqual(grpc, { protoc: 'com.google.protobuf:protoc:4.29.2', languages: ['-java'], plugins: true })
})

test('multiplatform modules, included builds, and what build logic generates', t => {
  const f = fixture(t)
  f.write('settings.gradle.kts', `pluginManagement { includeBuild("build-logic"); repositories { google(); mavenCentral() } }
dependencyResolutionManagement { repositories { google(); mavenCentral() } }
rootProject.name = "Many"
includeBuild("parts") {
    dependencySubstitution { substitute(module("x.parts:kit")).using(project(":ui:kit")) }
}
include(":app", ":flags", ":rules")
`)
  f.write('gradle.properties', 'rules.on=true\n')
  f.write('gradle/libs.versions.toml', '[libraries]\npoet = { module = "com.squareup:kotlinpoet", version = "2.0.0" }\n')
  f.write('app/build.gradle.kts', `plugins { id("com.android.application") version "9.0.0"; id("sample.rules") }
android { namespace = "a.app"; compileSdk = 36; defaultConfig { minSdk = 26 } }
dependencies { implementation("x.parts:kit:1.0"); implementation(project(":flags")) }
`)
  f.write('parts/settings.gradle.kts', 'rootProject.name = "parts"\ninclude(":ui:kit", ":base")\n')
  f.write('parts/base/build.gradle.kts', 'plugins { id("org.jetbrains.kotlin.jvm") version "2.3.0" }\n')
  f.write('parts/ui/kit/build.gradle.kts', `plugins { id("org.jetbrains.kotlin.multiplatform"); id("com.android.kotlin.multiplatform.library") }
kotlin {
    android { namespace = "x.kit"; compileSdk = 36; minSdk = 26; androidResources.enable = true }
    jvm()
    sourceSets {
        val here = rootProject.name == "parts"
        commonMain.dependencies { if (here) api(project(":base")) else api("wrong:name:1") }
        androidMain.dependencies { implementation("androidx.core:core:1.15.0") }
        jvmMain.dependencies { implementation("only:desktop:1") }
        commonTest.dependencies { implementation("only:tests:1") }
    }
}
`)
  f.write('flags/build.gradle.kts', `plugins { id("org.jetbrains.kotlin.multiplatform"); id("com.android.kotlin.multiplatform.library"); id("sample.flags") }
kotlin { android { namespace = "a.flags"; compileSdk = 36; minSdk = 26 } }
`)
  f.write('rules/build.gradle.kts', `plugins { id("org.jetbrains.kotlin.jvm"); id("com.github.gmazzo.buildconfig") version "5.5.1" }
buildConfig {
    packageName("a.rules")
    val on = try { providers.gradleProperty("rules.on").get().toBooleanStrict() } catch (e: IllegalArgumentException) { throw GradleException("bad") }
    buildConfigField(name = "ON", value = on)
    buildConfigField(name = "NAME", value = "rules")
}
`)
  f.write('build-logic/settings.gradle.kts', `dependencyResolutionManagement { versionCatalogs { create("libs") { from(files("../gradle/libs.versions.toml")) } } }
include(":plugin")
`)
  f.write('build-logic/plugin/build.gradle.kts', `plugins { \`kotlin-dsl\` }
dependencies { implementation(libs.poet); implementation("g:n:1"); compileOnly("not:this:1"); testImplementation("nor:this:1") }
gradlePlugin { plugins {
    register("flags") { id = "sample.flags"; implementationClass = "logic.FlagsPlugin" }
    register("rules") { id = "sample.rules"; implementationClass = "logic.RulesPlugin" }
} }
`)
  f.write('build-logic/plugin/src/main/kotlin/logic/Write.kt', `package logic

import org.gradle.api.DefaultTask
import org.gradle.api.file.DirectoryProperty
import org.gradle.api.file.RegularFileProperty
import org.gradle.api.provider.Property
import org.gradle.api.tasks.*

abstract class WriteFlags : DefaultTask() {
    @get:Input abstract val label: Property<String>
    @get:InputFile abstract val list: RegularFileProperty
    @get:OutputDirectory abstract val into: DirectoryProperty
    @TaskAction fun write() {}
}
`)
  f.write('build-logic/plugin/src/main/kotlin/logic/FlagsPlugin.kt', `package logic

import org.gradle.api.Plugin
import org.gradle.api.Project
import org.gradle.kotlin.dsl.getByType
import org.gradle.kotlin.dsl.register
import org.jetbrains.kotlin.gradle.dsl.KotlinMultiplatformExtension

class FlagsPlugin : Plugin<Project> {
    override fun apply(target: Project) = with(target) {
        val owner = name
        val task = tasks.register<WriteFlags>("writeFlags") {
            label.set(owner)
            list.set(rootProject.layout.projectDirectory.file("flags.txt"))
            into.set(layout.buildDirectory.dir("generated/flags"))
        }
        extensions.getByType<KotlinMultiplatformExtension>().sourceSets.named("commonMain") {
            kotlin.srcDir(task.flatMap { it.into })
        }
    }
}
`)
  f.write('build-logic/plugin/src/main/kotlin/logic/RulesPlugin.kt', `package logic

import org.gradle.api.Project
import org.gradle.api.provider.Provider
import org.jetbrains.kotlin.gradle.plugin.*

class RulesPlugin : KotlinCompilerPluginSupportPlugin {
    override fun apply(target: Project) {
        target.configurations.configureEach {
            resolutionStrategy.dependencySubstitution { substitute(module("a:rules")).using(project(":rules")) }
        }
    }
    override fun getCompilerPluginId(): String = "a.rules"
    override fun getPluginArtifact(): SubpluginArtifact = SubpluginArtifact(groupId = "a", artifactId = "rules", version = "1")
    override fun isApplicable(kotlinCompilation: KotlinCompilation<*>): Boolean = true
    override fun applyToCompilation(kotlinCompilation: KotlinCompilation<*>): Provider<List<SubpluginOption>> =
        kotlinCompilation.target.project.provider { emptyList() }
}
`)
  const model = f.call()
  assert.deepEqual(model.modules.filter(m => m.reasons.length).map(m => [m.path, m.reasons]), [])
  const deps = m => m.dependencies.map(d => `${d.configuration} ${d.path || [d.group, d.name].join(':')}`).sort()
  const app = f.module(model, ':app')
  assert.deepEqual(deps(app), ['implementation :flags', 'implementation :parts:ui:kit'])
  assert.deepEqual(app.compilerPlugins, [{ project: ':rules' }])
  const kit = f.module(model, ':parts:ui:kit')
  assert.equal(kit.dir, 'parts/ui/kit')
  assert.equal(kit.android.namespace, 'x.kit')
  assert.equal(kit.multiplatform.target, 'android')
  assert.deepEqual(kit.multiplatform.sourceSets, ['commonMain', 'androidMain'])
  assert.ok(deps(kit).includes('commonMainApi :parts:base'), deps(kit).join())
  assert.ok(deps(kit).includes('androidMainImplementation androidx.core:core'))
  assert.ok(f.module(model, ':parts:base'))
  const [made] = f.module(model, ':flags').generated
  assert.equal(made.into, 'commonMain|kotlin')
  assert.equal(made.task, 'WriteFlags')
  assert.equal(made.output, 'into')
  assert.equal(made.file, 'build-logic/plugin/src/main/kotlin/logic/Write.kt')
  assert.deepEqual(made.libraries, ['com.squareup:kotlinpoet:2.0.0', 'g:n:1'])
  assert.equal(made.properties.label, 'flags')
  assert.equal(made.properties.list, path.join(f.root, 'flags.txt'))
  assert.deepEqual(f.module(model, ':rules').constants, { package: 'a.rules', class: null,
    fields: [{ type: 'Boolean', name: 'ON', value: 'true' }, { type: 'String', name: 'NAME', value: 'rules' }] })
  // What only looks supported is refused by name.
  f.write('flags/build.gradle.kts', `plugins { id("org.jetbrains.kotlin.multiplatform") }
kotlin { jvm(); sourceSets { val shared by creating { dependsOn(commonMain.get()) } } }
`)
  assert.notDeepEqual(f.module(f.call(), ':flags').reasons, [])
})

test('included project dependencies cross batches without pulling in unrelated siblings', t => {
  const f = fixture(t)
  f.write('settings.gradle.kts', settings([':app', ...Array.from({ length: 25 }, (_, i) => ':module' + i)]) + `
includeBuild("parts") {
    dependencySubstitution { substitute(module("x.parts:kit")).using(project(":kit")) }
}
`)
  f.write('app/build.gradle.kts', 'dependencies { implementation("x.parts:kit:1.0") }')
  f.write('parts/settings.gradle.kts', 'include(":kit", ":base", ":leaf", ":other")')
  f.write('parts/kit/build.gradle.kts', 'dependencies { api(project(":base")) }')
  f.write('parts/base/build.gradle.kts', 'dependencies { api(project(":leaf")) }')
  f.write('parts/leaf/build.gradle.kts', 'dependencies { api(project(":base")) }')
  f.write('parts/other/build.gradle.kts', 'plugins { id("unused.plugin") }')
  const model = f.call()
  assert.deepEqual(model.modules.filter(m => m.path.startsWith(':parts:')).map(m => m.path).sort(),
    [':parts:base', ':parts:kit', ':parts:leaf'])
  assert.equal(f.module(model, ':parts:base').dependencies[0].path, ':parts:leaf')
  assert.equal(f.call().cached, true)
  f.write('parts/base/build.gradle.kts', 'plugins { id("java") }')
  assert.equal(f.module(f.call(), ':parts:leaf'), undefined)
})

test('control flow, functions and properties in build scripts', t => {
  const { write, call, module, root } = fixture(t)
  write('settings.gradle.kts', `rootProject.name = "Flow"
val extra = listOf("a", "b")
for (name in extra) { include(":lib-$name") }
if (file("app").exists()) { include(":app") }
`)
  write('version.properties', 'major=2\nminor=5\n')
  write('build.gradle.kts', `allprojects { group = "org.example" }
subprojects {
    plugins.withId("com.android.library") {
        extensions.configure<com.android.build.gradle.LibraryExtension> { compileSdk = 34 }
    }
}
`)
  write('app/build.gradle.kts', `import java.util.Properties
plugins { id("com.android.application") }
val props = Properties().apply { rootProject.file("version.properties").inputStream().use { load(it) } }
val major = props.getProperty("major").toInt()
val minor = (props["minor"] as String).toInt()
fun code(major: Int, minor: Int): Int = major * 1000 + minor
val ci = System.getenv("FLOW_CI_FLAG_NOT_SET") != null
val abis = when (major) { 1 -> listOf("x86"); else -> listOf("arm64-v8a", "x86_64") }
android {
    namespace = "org.example.flow"
    compileSdk = 35
    defaultConfig {
        applicationId = "org.example.flow"
        versionCode = code(major, minor)
        versionName = "$major.$minor" + if (ci) "-ci" else ""
        buildConfigField("int", "ABIS", "\${abis.size}")
    }
    buildTypes {
        release { isMinifyEnabled = !ci }
        listOf("beta", "internal").forEach { name -> create(name) { initWith(getByName("debug")); applicationIdSuffix = ".$name" } }
    }
}
dependencies {
    listOf("a", "b").forEach { implementation(project(":lib-$it")) }
    if (major > 1) { implementation("org.example:modern:$major.0") } else { implementation("org.example:legacy:1.0") }
}
`)
  for (const name of ['a', 'b']) write(`lib-${name}/build.gradle.kts`, `plugins { id("com.android.library") }\nandroid { namespace = "org.example.lib${name}" }\n`)
  const result = call()
  assert.equal(result.state, 'native', JSON.stringify(result.projects, null, 1))
  assert.deepEqual(result.projects.map(p => p.path), [':', ':lib-a', ':lib-b', ':app'])
  const a = module(result, ':app').android
  assert.deepEqual([a.versionCode, a.versionName], [2005, '2.5'])
  assert.deepEqual(a.buildConfigFields, [{ scope: 'defaultConfig', name: 'ABIS', type: 'int', value: '2' }])
  assert.deepEqual(a.buildTypes.map(b => [b.name, b.debuggable, b.minifyEnabled, b.applicationIdSuffix]),
    [['beta', true, false, '.beta'], ['debug', true, false, null], ['internal', true, false, '.internal'], ['release', false, true, null]])
  assert.deepEqual(module(result, ':app').dependencies.map(d => d.path || d.name + ':' + d.version).sort(), [':lib-a', ':lib-b', 'modern:2.0'])
  assert.equal(module(result, ':lib-a').android.compileSdk, '34')
  // The properties file decides the model, so it is an input.
  fs.writeFileSync(path.join(root, 'version.properties'), 'major=1\nminor=0\n')
  const next = call()
  assert.equal(next.cached, false)
  assert.deepEqual(module(next, ':app').dependencies.map(d => d.path || d.name + ':' + d.version).sort(), [':lib-a', ':lib-b', 'legacy:1.0'])
  assert.equal(module(next, ':app').android.versionCode, 1000)
})

test('settings and root logic that reaches every project', t => {
  const { write, call } = fixture(t)
  write('settings.gradle.kts', `rootProject.name = "Dynamic"
include(":app")
rootDir.resolve("features").listFiles()?.forEach { include(":features:\${it.name}") }
`)
  write('app/build.gradle.kts', 'plugins { id("com.android.application") }\nandroid { namespace = "a.b"; compileSdk = 35 }\n')
  let result = call()
  assert.equal(result.state, 'unread')
  assert.match(result.reason, /settings\.gradle\.kts line 3: settings script is not declarative: `rootDir\.resolve\("features"\)/)
  assert.equal(result.projects.find(p => p.path === ':app').status, 'unread')

  write('settings.gradle.kts', 'include(":app")\n')
  assert.equal(call().state, 'native')
  // Root task logic stays in a root that builds nothing.
  write('build.gradle.kts', 'tasks.register("report") { doLast { println("done") } }\n')
  assert.equal(call().state, 'native')
  write('build.gradle.kts', 'subprojects { afterEvaluate { extensions.findByName("android") } }\n')
  assert.equal(call().state, 'native')
  // A plugin nobody knows, applied at the root, can change every project.
  write('build.gradle.kts', 'plugins { id("com.example.everything") version "1" }\n')
  result = call()
  assert.equal(result.state, 'unread')
  assert.match(result.projects.find(p => p.path === ':app').reason, /^build\.gradle\.kts line 1: plugin 'com\.example\.everything' is not supported/)
})

test('nothing of the project ever runs, and there is no Gradle import', t => {
  const f = fixture(t)
  const { write, call, root } = f
  const marker = path.join(root, 'executed')
  write('settings.gradle', `include ':app'
new File('${marker}').text = 'settings'
"touch ${marker}".execute()
`)
  write('app/build.gradle', `plugins { id 'com.android.application' }
android { namespace "a.b"; compileSdk 35; defaultConfig { versionName "touch ${marker}".execute().text } }
Runtime.runtime.exec('touch ${marker}')
`)
  // A wrapper that would leave a trace if anything started it.
  fs.writeFileSync(path.join(root, 'gradlew'), `#!/bin/sh\necho run >> '${marker}'\n`, { mode: 0o755 })
  assert.equal(call().state, 'unread')
  write('settings.gradle', "include ':app'\n")
  const result = call()
  assert.equal(result.state, 'partial')
  assert.match(result.projects[1].reason, /^app\/build\.gradle line 2: defaultConfig\.versionName cannot be read/)
  // The old import operation is gone: an unread project stays unread until its build files change.
  assert.deepEqual(call('import', { trust: true }), { error: 'Unknown model operation' })
  assert.equal(call().cached, true)
  assert.ok(!fs.existsSync(marker))
  assert.ok(!fs.existsSync(path.join(app, 'template/model.init.gradle')))
})

test('version control is read, never anything else', t => {
  const { write, call, module, root } = fixture(t)
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_AUTHOR_NAME: 'a', GIT_AUTHOR_EMAIL: 'a@example.org', GIT_COMMITTER_NAME: 'a', GIT_COMMITTER_EMAIL: 'a@example.org' } })
  if (git('init', '-q').status !== 0) return t.skip('git is not available')
  write('settings.gradle.kts', 'include(":app")\n')
  write('app/build.gradle.kts', `plugins { id("com.android.application") }
fun git(vararg args: String): String = providers.exec { commandLine("git", *args) }.standardOutput.asText.get().trim()
android {
    namespace = "a.b"
    compileSdk = 35
    defaultConfig {
        versionCode = git("rev-list", "--count", "HEAD").toInt()
        buildConfigField("String", "COMMIT", "\\"\${git("rev-parse", "--short", "HEAD")}\\"")
    }
}
`)
  git('add', '.'); git('commit', '-q', '-m', 'one')
  const head = git('rev-parse', '--short', 'HEAD').stdout.trim()
  const first = call()
  assert.equal(first.state, 'native', JSON.stringify(first.projects))
  assert.equal(module(first, ':app').android.versionCode, 1)
  assert.deepEqual(module(first, ':app').android.buildConfigFields, [{ scope: 'defaultConfig', name: 'COMMIT', type: 'String', value: `"${head}"` }])
  // A new commit moves HEAD, which is an input of the model.
  write('note.txt', 'x'); git('add', '.'); git('commit', '-q', '-m', 'two')
  const second = call()
  assert.equal(second.cached, false)
  assert.equal(module(second, ':app').android.versionCode, 2)
  // Any other program is refused by name.
  write('app/build.gradle.kts', 'plugins { id("com.android.application") }\nandroid { namespace = "a.b"; compileSdk = 35; defaultConfig { versionName = providers.exec { commandLine("sh", "-c", "touch ran") }.standardOutput.asText.get() } }\n')
  const third = call()
  assert.equal(third.state, 'partial')
  assert.ok(!fs.existsSync(path.join(root, 'ran')) && !fs.existsSync(path.join(root, 'app/ran')))
})

test('large builds are evaluated in process copies with the same result, and one bad project costs one row', t => {
  const { write, call, module } = fixture(t)
  const names = Array.from({ length: 40 }, (_, i) => 'lib' + String(i).padStart(2, '0'))
  write('settings.gradle.kts', settings([':app', ...names.map(n => ':' + n)]))
  write('gradle/libs.versions.toml', catalog)
  write('shared.properties', 'sdk=34\n')
  write('build.gradle.kts', 'subprojects { group = "org.example" }\n')
  write('app/build.gradle.kts', `plugins { alias(libs.plugins.android.application) }
android { namespace = "org.example.app"; compileSdk = 35 }
dependencies {
${names.map(n => `    implementation(project(":${n}"))`).join('\n')}
}
`)
  names.forEach((n, i) => write(n + '/build.gradle.kts', `plugins { alias(libs.plugins.android.library) }
val sdk = java.util.Properties().apply { rootProject.file("shared.properties").inputStream().use { load(it) } }.getProperty("sdk").toInt()
android { namespace = "org.example.${n}"; compileSdk = sdk; defaultConfig { minSdk = ${21 + i % 5} } }
dependencies { ${i > 0 ? `api(project(":${names[i - 1]}"))` : 'api(libs.okhttp)'} }
${i === 17 ? 'afterEvaluate { tasks.named("preBuild") { dependsOn("gen") } }' : ''}
`))
  const apart = call()
  assert.equal(apart.modules.length, 42)
  assert.deepEqual([apart.native, apart.unread], [41, 1])
  assert.deepEqual(apart.projects.map(p => p.path), [':', ':app', ...names.map(n => ':' + n)])
  assert.equal(module(apart, ':lib17').status, 'unread')
  assert.equal(module(apart, ':lib33').android.minSdk, String(21 + 33 % 5))
  assert.equal(module(apart, ':lib33').android.compileSdk, '34')
  // The same read inside one process gives the same model, byte for byte.
  const f2 = fixture(t)
  const inline = call('read', { full: true }, { BS_DATA: f2.data, BS_MODEL_INLINE: '1' })
  assert.equal(inline.cached, false)
  assert.deepEqual(inline.modules, apart.modules)
  assert.equal(inline.hash, apart.hash)
  // An input read only inside a copy still invalidates the cache.
  write('shared.properties', 'sdk=33\n')
  const changed = call()
  assert.equal(changed.cached, false)
  assert.equal(module(changed, ':lib33').android.compileSdk, '33')
  // A project that stops the reader is reported alone. Its neighbours are unaffected.
  const f3 = fixture(t)
  const hurt = call('read', { full: true }, { BS_DATA: f3.data, BS_MODEL_FAULT: ':lib20' })
  assert.deepEqual([hurt.native, hurt.unread], [40, 2])
  assert.deepEqual(module(hurt, ':lib20').reasons, ['its build file could not be evaluated: the reader stopped while running it'])
  assert.deepEqual(module(hurt, ':lib19'), module(changed, ':lib19'))
  assert.deepEqual(module(hurt, ':lib21'), module(changed, ':lib21'))
})

test('the model is cached by a hash of every build file', t => {
  const { write, call, data, root } = fixture(t)
  write('settings.gradle.kts', 'pluginManagement { includeBuild("build-logic") }\n' + settings([':app']))
  write('gradle/libs.versions.toml', catalog)
  write('build-logic/build.gradle.kts', 'plugins { `kotlin-dsl` }\n')
  write('build-logic/src/main/kotlin/Shared.kt', 'object Shared\n')
  write('app/build.gradle.kts', 'plugins { alias(libs.plugins.android.application) }\nandroid { namespace = "a.b"; compileSdk = 35 }\ndependencies { implementation(fileTree("libs") { include("*.jar") }) }\n')
  write('app/src/main/java/A.java', 'class A {}\n')
  const first = call()
  assert.equal(first.cached, false)
  assert.match(first.hash, /^[0-9a-f]{64}$/)
  const records = fs.readdirSync(path.join(data, 'project-model'))
  assert.equal(records.length, 1)
  const second = call()
  assert.equal(second.cached, true)
  assert.equal(second.hash, first.hash)
  assert.deepEqual(second.modules, first.modules)
  // Sources are not build files.
  write('app/src/main/java/A.java', 'class A { int x; }\n')
  assert.equal(call().cached, true)
  const changed = (name, text) => {
    write(name, text)
    const next = call()
    assert.equal(next.cached, false, name)
    assert.equal(call().cached, true, name)
    return next
  }
  let last = changed('app/build.gradle.kts', 'plugins { alias(libs.plugins.android.application) }\nandroid { namespace = "a.c"; compileSdk = 35 }\ndependencies { implementation(fileTree("libs") { include("*.jar") }) }\n')
  assert.notEqual(last.hash, first.hash)
  assert.equal(last.modules[1].android.namespace, 'a.c')
  changed('gradle/libs.versions.toml', catalog + '\n# edited\n')
  changed('gradle.properties', 'a=b\n')
  changed('settings.gradle.kts', 'pluginManagement { includeBuild("build-logic") }\n' + settings([':app']) + '// edited\n')
  changed('build-logic/src/main/kotlin/Shared.kt', 'object Shared { val x = 1 }\n')
  changed('build-logic/src/main/kotlin/New.kt', 'object New\n')
  last = changed('app/libs/added.jar', 'jar')
  assert.deepEqual(last.modules[1].dependencies[0].files, ['app/libs/added.jar'])
  changed('build.gradle.kts', '// a root script appears\n')
  fs.rmSync(path.join(root, 'build.gradle.kts'))
  assert.equal(call().cached, false)
  // A damaged record is rebuilt, not trusted.
  fs.writeFileSync(path.join(data, 'project-model', records[0]), '{"version":3')
  assert.equal(call().cached, false)
  assert.equal(call().cached, true)
})

test('router: reading needs no trust and there is nothing to import', t => {
  const { call, create, project, env } = session(t)
  create({ language: 'kotlin' })
  const model = call('model')
  assert.equal(model.ok, true)
  assert.equal(model.summary, 'Read natively')
  assert.deepEqual([model.native, model.unread], [2, 0])
  assert.deepEqual(model.projects, [{ path: ':', status: 'native', reason: '' }, { path: ':app', status: 'native', reason: '' }])
  assert.equal(model.modules, undefined)
  assert.equal(call('model').cached, true)
  fs.appendFileSync(path.join(project, 'app/build.gradle'), '\napply plugin: "org.example.mystery"\n')
  const changed = call('model')
  assert.equal(changed.state, 'partial')
  assert.match(changed.summary, /^:app cannot be built: app\/build\.gradle line \d+: plugin 'org\.example\.mystery' is not supported/)
  assert.ok(fs.readdirSync(path.join(env.BS_DATA, 'project-model')).length >= 1)
  // The import operation no longer exists anywhere: not in the router, the host or the page.
  for (const file of ['native/router.blood', 'native/model.blood', 'native/model_store.blood', 'electron/host.cjs', 'web/studio.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(app, file), 'utf8'), /importModel|model\.init\.gradle|needsImport/, file)
  }
})

test('the direct builder takes plugins and identity from the model', t => {
  const f = fixture(t)
  const run = (op, req) => {
    const out = spawnSync(path.join(bin, 'builder'), [op], { env: { ...f.env, BS_PROJECT: path.join(f.home, 'Timer') }, encoding: 'utf8', input: JSON.stringify(req), timeout: 120000 })
    assert.equal(out.status, 0, out.stderr)
    return JSON.parse(out.stdout)
  }
  const root = path.join(f.home, 'Timer')
  assert.equal(run('create', { root, name: 'Timer', package: 'org.example.timer', language: 'java' }).ok, true)
  const model = f.call('read', { full: true }, { BS_PROJECT: root })
  assert.equal(model.state, 'native')
  const m = model.modules[1]
  assert.deepEqual(m.plugins, ['com.android.application'])
  assert.deepEqual([m.android.namespace, m.android.applicationId, m.android.compileSdk, m.android.minSdk, m.android.targetSdk, m.android.versionCode, m.android.versionName],
    ['org.example.timer', 'org.example.timer', '35', '23', '35', 1, '1.0'])
  // Without Android tools the build stops after the model was read, never in Gradle.
  const built = run('build', { trust: true })
  if (!built.ok) assert.doesNotMatch(built.log, /Custom Android build requires Gradle/)
  else assert.match(built.log, /Project model read natively\./)
  // A supported non-template script reaches the module graph.
  fs.appendFileSync(path.join(root, 'app/build.gradle'), '\nandroid { buildFeatures { viewBinding true } }\n')
  assert.equal(f.call('read', {}, { BS_PROJECT: root }).state, 'native')
  fs.writeFileSync(path.join(root, 'gradlew'), 'touch ran-wrapper\nexit 7\n')
  const graph = run('build', { trust: true })
  assert.doesNotMatch(graph.log, /Provide gradlew|Gradle exited|requires Gradle/)
  assert.equal(fs.existsSync(path.join(root, 'ran-wrapper')), false)
})

test('real Gradle writes the model the reader produces', { skip: process.env.BS_MODEL_GRADLE ? false : 'set BS_MODEL_GRADLE=1 with BS_GRADLE or a gradlew in BS_MODEL_PROJECT' }, t => {
  // Only this developer check runs Gradle, through the parity tool in perf/.
  const run = spawnSync(process.execPath, [path.join(app, 'perf/model.cjs'), fs.realpathSync(process.env.BS_MODEL_PROJECT), '--gradle'],
    { env: { ...process.env, RUNS: '1' }, encoding: 'utf8', timeout: 1560000 })
  assert.equal(run.status, 0, run.stdout + run.stderr)
  assert.equal(JSON.parse(run.stdout.trim().split('\n').pop()).different, 0)
})

test('Firebase Performance options stay with the selected build type or flavor', t => {
  const {write, call, module} = fixture(t)
  write('settings.gradle', settings([':app', ':other']))
  write('app/build.gradle', `plugins {
    id 'com.android.application' version '8.7.3'
    id 'com.google.firebase.firebase-perf' version '2.0.2'
  }
  android {
    namespace 'example.app'
    compileSdk 35
    buildTypes { release { FirebasePerformance { instrumentationEnabled false } } }
  }`)
  write('other/build.gradle.kts', `import com.google.firebase.perf.plugin.FirebasePerfExtension
  plugins {
    id("com.android.application") version "8.7.3"
    id("com.google.firebase.firebase-perf") version "2.0.2"
  }
  android {
    namespace = "example.other"
    compileSdk = 35
    flavorDimensions += "mode"
    productFlavors { create("demo") {
      dimension = "mode"
      configure<FirebasePerfExtension> { setInstrumentationEnabled(false) }
    } }
    buildTypes { getByName("release") {
      extensions.configure<FirebasePerfExtension> { instrumentationEnabled = true }
    } }
  }`)
  const result = call()
  const options = name => {
    const m = module(result, name)
    assert.equal(m.status, 'native', JSON.stringify(m.reasons))
    return m.android.options.filter(o => o.name === 'FirebasePerformance.instrumentationEnabled' && o.op === '+')
      .map(o => [o.scope, o.value])
  }
  assert.deepEqual(options(':app'), [['buildType:release', 'false']])
  assert.deepEqual(options(':other'), [['flavor:demo', 'false'], ['buildType:release', 'true']])
})
