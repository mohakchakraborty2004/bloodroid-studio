// Stage the same editor and Blood modules on every target.
const fs = require('node:fs')
const path = require('node:path')
const { name, productName, version, main } = require('../package.json')

const programs = fs.readFileSync(path.resolve(__dirname, '../packaging/native.list'), 'utf8').trim().split(/\s+/)
const assets = [
  main, 'electron/preload.cjs', 'electron/host.cjs', 'electron/platform.cjs', 'electron/icon.png',
  'web/index.html', 'web/studio.css', 'web/studio.js', 'web/setup.js',
  'web/preview.js', 'web/editor.js', 'web/icons.js', 'web/mark.svg',
  'electron/mirror.cjs', 'web/mirror.js', 'web/mirror.css',
  'web/tests.js', 'web/tests.css',
  'electron/logcat.cjs', 'web/logcat.js', 'web/logcat.css',
  'web/profiler.js', 'web/profiler.css', 'web/debugger.js', 'web/debugger.css', 'web/wireless.js', 'web/wireless.css',
  'electron/terminal.cjs', 'web/intelligence.js', 'web/terminal.js', 'web/terminal.css', 'web/vcs.js', 'web/vcs.css',
  // Sources of the build helper JVM. The builder compiles them with the user's JDK on first use.
  'forge/ForgeTest.java', 'forge/ForgeTestJUnit4.java', 'forge/ForgeTestPlatform.java', 'forge/ForgeMockable.java',
  'forge/ForgeHelper.java', 'forge/ForgeSign.java', 'forge/ForgeMerge.java',
  'forge/ForgeCompile.java', 'forge/ForgeKotlin.java', 'forge/ForgeD8.java', 'forge/ForgeTrain.java',
  // Release builds: R8 or D8 over the whole app, and App Bundles.
  'forge/ForgeShrink.java', 'forge/ForgeFirebase.java', 'forge/ForgeBundle.java', 'forge/ForgeSdk.java',
]

function stageApp(root, app, bin, platform = 'linux') {
  if (!['linux', 'darwin', 'win32'].includes(platform)) {
    throw new Error('Cannot stage native workers for ' + platform)
  }
  const templates = fs.readdirSync(path.join(root, 'template')).filter(file => /^[\w.-]+\.(xml|java|kt|gradle)$/.test(file))
  for (const file of ['MainActivity.java', 'MainActivity.kt', 'AndroidManifest.xml']) {
    if (!templates.includes(file)) throw new Error('Missing template/' + file)
  }
  function copy(source, file, executable = false) {
    const dest = path.join(app, file)
    if (!fs.lstatSync(source).isFile()) throw new Error('Expected a regular file: ' + source)
    if (executable) fs.accessSync(source, fs.constants.X_OK)
    fs.mkdirSync(path.dirname(dest), {recursive: true})
    fs.copyFileSync(source, dest)
    fs.chmodSync(dest, executable ? 0o755 : 0o644)
  }
  // The experimental Windows package has an explicit, CI-tested subset.
  const windows = platform === 'win32'
  const workers = windows
    ? fs.readFileSync(path.join(root, 'packaging/windows/native.list'), 'utf8').trim().split(/\s+/)
    : programs
  for (const program of workers) {
    if (platform !== 'linux' && ['image', 'provision', 'runner'].includes(program)) continue
    const tool = path.basename(program) + (windows ? '.exe' : '')
    copy(path.join(bin, tool), 'build/' + tool, true)
  }
  for (const file of [...assets, ...templates.map(file => 'template/' + file)]) {
    copy(path.join(root, file), file)
  }
  const manifest = { name, productName, version, main }
  if (platform === 'linux') manifest.desktopName = name + '.desktop'
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(manifest))
}

function bloodNotices(blood, dir) {
  fs.mkdirSync(dir, { recursive: true })
  for (const license of ['LICENSE', 'THIRD-PARTY-NOTICES.md', 'UNICODE-LICENSE.txt']) {
    fs.copyFileSync(path.join(blood, license), path.join(dir, 'Blood-' + license))
  }
}

// Our license and the notices for everything a package contains.
const projectFiles = { 'LICENSE': 'Bloodroid-Studio-LICENSE', 'NOTICE': 'Bloodroid-Studio-NOTICE', 'THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md' }

function projectNotices(root, dir) {
  fs.mkdirSync(dir, { recursive: true })
  for (const [file, name] of Object.entries(projectFiles)) {
    const source = path.join(root, file)
    if (!fs.lstatSync(source).isFile()) throw new Error('Expected a regular file: ' + source)
    fs.copyFileSync(source, path.join(dir, name))
    fs.chmodSync(path.join(dir, name), 0o644)
  }
}

module.exports = { stageApp, bloodNotices, projectNotices, projectFiles }
