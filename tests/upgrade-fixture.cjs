// Seed a disposable home from the installed 0.3.2 templates without running
// any old code. Match v0.3.2 native/{builder,scaffold,logcat_store}.blood.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const filters = [{name:'Saved 0.3.2', query:'package:demo.editor level:WARN'}]
const project = 'Smoke Project'
const activity = 'app/src/main/java/demo/editor/MainActivity.java'

function seed(resources) {
  const app = path.join(resources, 'app')
  assert.equal(JSON.parse(fs.readFileSync(path.join(app, 'package.json'))).version, '0.3.2')
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-upgrade-'))
  const data = process.platform === 'darwin' ? 'Library/Application Support' : 'data'
  const files = {
    [data + '/bloodroid-studio/logcat-filters.json']:JSON.stringify({filters}),
    [project + '/settings.gradle']:`pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = 'AndroidApp'
include ':app'
`,
    [project + '/app/build.gradle']:`plugins {
    id 'com.android.application' version '8.7.3'
}

android {
    namespace 'demo.editor'
    compileSdk 35

    defaultConfig {
        applicationId 'demo.editor'
        minSdk 23
        targetSdk 35
        versionCode 1
        versionName '1.0'
    }
}
`,
    [project + '/.gitignore']:'.gradle/\nbuild/\nlocal.properties\n*.keystore\n*.jks\n'
  }
  for (const file of ['AndroidManifest.xml', 'java/demo/editor/MainActivity.java', 'res/layout/activity_main.xml',
    'res/values/strings.xml', 'res/drawable/button.xml', 'res/drawable/panel.xml']) {
    files[project + '/app/src/main/' + file] = fs.readFileSync(path.join(app, 'template', path.basename(file)), 'utf8')
      .replaceAll('{package}', 'demo.editor').replaceAll('{name}', 'Saved 0.3.2')
  }
  files[project + '/' + activity] += '\n// Existing user edit from 0.3.2\n'
  for (const [name, text] of Object.entries(files)) {
    const file = path.join(home, name)
    fs.mkdirSync(path.dirname(file), {recursive:true})
    fs.writeFileSync(file, text, {flag:'wx'})
  }
  fs.writeFileSync(path.join(home, 'before.json'), JSON.stringify(files))
  return home
}

function verify(home, edited = false) {
  const files = JSON.parse(fs.readFileSync(path.join(home, 'before.json')))
  assert.equal(Object.keys(files).length, 10)
  for (const [name, text] of Object.entries(files)) {
    const expected = edited && name === project + '/' + activity ? text.replace('"Resume"', '"Studio edit verified"') : text
    assert.equal(fs.readFileSync(path.join(home, name), 'utf8'), expected, name)
  }
}

if (require.main === module) console.log(seed(process.argv[2]))
module.exports = {seed, verify, filters}
