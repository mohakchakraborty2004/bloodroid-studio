// C and C++ code in the module graph: CMake, ndk-build, ABI filters, shared
// headers between modules and what runs again after an edit. The first test
// needs only the workers. The other builds APKs: set BS_GRAPH_APK=1 as for
// forge-graph.test.cjs, with an NDK and CMake in ANDROID_HOME.
const assert = require('node:assert/strict')
const {execFileSync, spawnSync} = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')

const app = path.resolve(__dirname, '..')
const bin = process.env.BS_BIN || path.join(app, 'build')
const sdk = process.env.ANDROID_HOME || ''
const installed = tool => { try { return fs.readdirSync(path.join(sdk, tool)).sort() } catch { return [] } }
const ndks = installed('ndk'), cmakes = installed('cmake')
const real = {skip:process.env.BS_GRAPH_APK !== '1' ? 'Set BS_GRAPH_APK=1 with Android tools' : !(ndks.length && cmakes.length) && 'Install an NDK and CMake in ANDROID_HOME'}

const gradle = (plugin, space, body = '', more = '') => `plugins { id '${plugin}' }
android {
  namespace '${space}'
  compileSdk 35
  ndkVersion '${ndks.at(-1) || '27.0.12077973'}'
  defaultConfig {
    minSdk 24
    ${body}
  }
  ${more}
}
`
const files = {
  'settings.gradle': "include ':app', ':words'\n",
  'build.gradle': "plugins { id 'com.android.application' version '8.13.0' apply false }\n",
  'app/build.gradle': gradle('com.android.application', 'fx.app',
    "applicationId 'fx.app'\n targetSdk 35\n versionCode 1\n versionName '1'\n    ndk { abiFilters 'arm64-v8a', 'x86_64' }\n externalNativeBuild { cmake { cppFlags '-DSCALE=3' } }",
    `externalNativeBuild { cmake { path 'src/main/cpp/CMakeLists.txt'\n version '${cmakes.at(-1) || '3.22.1'}' } }\n  buildFeatures { prefab true }`) + "dependencies { implementation project(':words') }\n",
  'app/src/main/AndroidManifest.xml': '<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application android:label="fx"><activity android:name="fx.app.Main" android:exported="true"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity></application></manifest>\n',
  'app/src/main/java/fx/app/Main.java': 'package fx.app;\npublic class Main extends android.app.Activity { static { System.loadLibrary("sum"); } native int sum(int a); }\n',
  'app/src/main/cpp/CMakeLists.txt': 'cmake_minimum_required(VERSION 3.18)\nproject(sum CXX)\nfind_package(words REQUIRED CONFIG)\nadd_library(sum SHARED sum.cpp other.cpp)\ntarget_link_libraries(sum PRIVATE words::words)\n',
  'app/src/main/cpp/sum.cpp': '#include <jni.h>\n#include "words.h"\nint other();\nextern "C" JNIEXPORT jint JNICALL Java_fx_app_Main_sum(JNIEnv*, jobject, jint a) { return a * SCALE + words() + other(); }\n',
  'app/src/main/cpp/other.cpp': 'int other() { return 4; }\n',
  'words/build.gradle': gradle('com.android.library', 'fx.words', "externalNativeBuild { ndkBuild { cFlags '-DWORDS=7' } }",
    "externalNativeBuild { ndkBuild { path 'src/main/jni/Android.mk' } }\n  buildFeatures { prefabPublishing true }\n  prefab { words { headers 'src/main/jni/include' } }"),
  'words/src/main/AndroidManifest.xml': '<manifest/>\n',
  'words/src/main/jni/Android.mk': 'LOCAL_PATH := $(call my-dir)\ninclude $(CLEAR_VARS)\nLOCAL_MODULE := words\nLOCAL_SRC_FILES := words.c\nLOCAL_C_INCLUDES := $(LOCAL_PATH)/include\ninclude $(BUILD_SHARED_LIBRARY)\n',
  'words/src/main/jni/words.c': '#include "words.h"\nint words(void) { return WORDS; }\n',
  'words/src/main/jni/include/words.h': '#ifdef __cplusplus\nextern "C"\n#endif\nint words(void);\n',
}

function project(t, home = sdk) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-native-')))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  const root = path.join(dir, 'project')
  const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(root, name)), {recursive:true}); fs.writeFileSync(path.join(root, name), text) }
  for (const [name, text] of Object.entries(files)) write(name, text)
  fs.mkdirSync(path.join(dir, 'session'), {mode:0o700})
  const env = {...process.env, HOME:dir, ANDROID_HOME:home, ANDROID_SDK_ROOT:home, BS_SESSION:path.join(dir, 'session'), BS_APP:app, BS_BIN:bin,
    BS_DATA:path.join(dir, 'data'), BS_PROJECT:root, BS_KEY:'native'}
  const build = (request = {}) => {
    const child = spawnSync(path.join(bin, 'builder'), ['build'], {input:JSON.stringify({trust:true, ...request}), env, encoding:'utf8', timeout:600000, maxBuffer:32 << 20})
    assert.ifError(child.error)
    return JSON.parse(child.stdout)
  }
  return {dir, root, env, build, write}
}

// Name, compression and the offset of the data of every native library.
function libraries(apk) {
  const names = execFileSync('unzip', ['-Z1', apk], {encoding:'utf8'}).split('\n').filter(n => n.startsWith('lib/'))
  const raw = fs.readFileSync(apk)
  return Object.fromEntries(names.sort().map(name => {
    let at = -1
    do at = raw.indexOf(name, at + 1); while (raw.readUInt32LE(at - 30) !== 0x04034b50)
    return [name, {method:raw.readUInt16LE(at - 22), offset:(at + name.length + raw.readUInt16LE(at - 2)) % 16384}]
  }))
}

test('native code is described by the model, and a missing NDK names the one to install', t => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'bloodroid-sdk-'))
  t.after(() => fs.rmSync(empty, {recursive:true, force:true}))
  const {env, build} = project(t, empty)
  const child = spawnSync(path.join(bin, 'model'), ['read'], {input:'{"full":true}', env, encoding:'utf8'})
  const model = JSON.parse(child.stdout)
  assert.equal(model.state, 'native', model.summary)
  const settings = name => Object.fromEntries(Object.entries(Object.groupBy(
    model.modules.find(m => m.path === name).android.settings, s => s.key)).map(([k, rows]) => [k, rows.map(r => r.value)]))
  const main = settings(':app')
  assert.deepEqual(main['ndk.abiFilters'], ['arm64-v8a', 'x86_64'])
  assert.deepEqual(main['cmake.cppFlags'], ['-DSCALE=3'])
  assert.match(main['cmake.path'][0], /src\/main\/cpp\/CMakeLists\.txt$/)
  const words = settings(':words')
  assert.deepEqual(words['ndkBuild.cFlags'], ['-DWORDS=7'])
  assert.deepEqual(words.prefab, ['words'])
  if (real.skip) return
  const {ok, log} = build()
  assert.equal(ok, false)
  assert.match(log, /NDK .*Setup/)
})

test('CMake and ndk-build libraries are compiled, packed and only rebuilt after an edit', real, t => {
  const {dir, env, build, write} = project(t)
  const first = build()
  assert.equal(first.ok, true, first.log)
  const packed = libraries(first.apk)
  assert.deepEqual(Object.keys(packed), ['lib/arm64-v8a/libsum.so', 'lib/arm64-v8a/libwords.so', 'lib/x86_64/libsum.so', 'lib/x86_64/libwords.so'])
  // Android 6 and later maps them from the APK: stored, on a 16 KB page.
  for (const [name, {method, offset}] of Object.entries(packed)) assert.deepEqual([name, method, offset], [name, 0, 0])
  const sums = apk => execFileSync('unzip', ['-v', apk, 'lib/*'], {encoding:'utf8'}).split('\n').filter(l => l.includes('.so')).map(l => l.split(/\s+/).at(-2))
  const before = sums(first.apk)

  const again = build()
  assert.match(again.log, /APK cache hit/)

  write('app/src/main/cpp/other.cpp', 'int other() { return 5; }\n')
  const edited = build()
  assert.equal(edited.ok, true, edited.log)
  const after = sums(edited.apk)
  assert.notEqual(after[0], before[0])
  assert.equal(after[1], before[1])

  write('app/src/main/cpp/other.cpp', 'int other() { return missing; }\n')
  const broken = build()
  assert.equal(broken.ok, false)
  assert.match(broken.log, /other\.cpp:1:\d+: error: .*missing/)

  // Running on one device builds only what that device runs.
  write('app/src/main/cpp/other.cpp', files['app/src/main/cpp/other.cpp'])
  const one = build({abi:'x86_64'})
  assert.equal(one.ok, true, one.log)
  assert.deepEqual(Object.keys(libraries(one.apk)), ['lib/x86_64/libsum.so', 'lib/x86_64/libwords.so'])

  // The device is asked for its ABIs, and the first one the app offers counts.
  const adb = path.join(dir, 'adb')
  fs.writeFileSync(adb, '#!/bin/sh\ncase "$1" in devices) printf "List of devices attached\\nphone device\\n" ;; *) echo riscv64,arm64-v8a,x86_64 ;; esac\n', {mode:0o755})
  env.BS_ADB = adb
  const phone = build({action:'run', serial:'phone'})
  assert.equal(phone.ok, true, phone.log)
  assert.deepEqual(Object.keys(libraries(phone.apk)), ['lib/arm64-v8a/libsum.so', 'lib/arm64-v8a/libwords.so'])
  const seven = sums(phone.apk).at(-1)

  // A renamed target, another flag and a second ndk-build module, then without it.
  const lists = 'app/src/main/cpp/CMakeLists.txt', mk = 'words/src/main/jni/Android.mk'
  write(lists, files[lists].replace('add_library(sum', 'add_library(total').replace('libraries(sum', 'libraries(total'))
  write('words/build.gradle', files['words/build.gradle'].replace('WORDS=7', 'WORDS=8'))
  write(mk, files[mk] + 'include $(CLEAR_VARS)\nLOCAL_MODULE := more\nLOCAL_SRC_FILES := words.c\nLOCAL_C_INCLUDES := $(LOCAL_PATH)/include\ninclude $(BUILD_SHARED_LIBRARY)\n')
  const renamed = build({abi:'arm64-v8a'})
  assert.equal(renamed.ok, true, renamed.log)
  assert.deepEqual(Object.keys(libraries(renamed.apk)), ['lib/arm64-v8a/libmore.so', 'lib/arm64-v8a/libtotal.so', 'lib/arm64-v8a/libwords.so'])
  assert.notEqual(sums(renamed.apk).at(-1), seven)
  write(mk, files[mk])
  const fewer = build({abi:'arm64-v8a'})
  assert.equal(fewer.ok, true, fewer.log)
  assert.deepEqual(Object.keys(libraries(fewer.apk)), ['lib/arm64-v8a/libtotal.so', 'lib/arm64-v8a/libwords.so'])
})
