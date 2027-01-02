const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { prepare } = require('../electron/package-deb.cjs')

test('Ubuntu package installs the desktop app, compiler tools and guest executables', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-deb-'))
  t.after(() => fs.rmSync(root, { recursive: true }))
  const target = path.join(root, 'package')
  const app = path.join(target, 'opt/bloodroid-studio')
  const payload = path.join(app, 'resources/app')
  const files = [
    'build/diagnostics', 'build/profiler', 'build/terminal', 'build/vcs',
    'build/analysis', 'build/device', 'build/model', 'build/logcat', 'build/tester', 'build/debugger',
    'build/guest', 'build/tools', 'build/workspace', 'build/builder', 'build/deps', 'build/router',
    'build/runner', 'build/provision', 'build/image',
    'web/index.html', 'web/studio.css', 'web/studio.js', 'web/setup.js', 'web/editor.js',
    'web/icons.js', 'web/intelligence.js', 'web/profiler.js', 'web/profiler.css', 'web/debugger.js', 'web/debugger.css',
    'electron/platform.cjs',
    'web/terminal.js', 'web/terminal.css', 'web/vcs.js', 'web/vcs.css',
    'web/wireless.js', 'web/wireless.css',
    'web/logcat.js', 'web/logcat.css', 'web/tests.js', 'web/tests.css',
    'web/mirror.js', 'web/mirror.css', 'web/preview.js', 'web/mark.svg', 'template/MainActivity.kt',
    'template/MainActivity.java', 'template/AndroidManifest.xml', 'electron/main.cjs',
    'forge/ForgeTest.java', 'forge/ForgeTestJUnit4.java', 'forge/ForgeTestPlatform.java', 'forge/ForgeMockable.java',
    'forge/ForgeHelper.java', 'forge/ForgeSign.java', 'forge/ForgeMerge.java',
    'forge/ForgeCompile.java', 'forge/ForgeKotlin.java', 'forge/ForgeD8.java', 'forge/ForgeTrain.java', 'forge/ForgeShrink.java', 'forge/ForgeFirebase.java', 'forge/ForgeBundle.java', 'forge/ForgeSdk.java',
    'electron/preload.cjs', 'electron/host.cjs', 'electron/mirror.cjs', 'electron/logcat.cjs', 'electron/terminal.cjs', 'electron/icon.png'
  ]
  for (const file of [...files, 'runtime/electron', 'runtime/chrome-sandbox',
    'runtime/resources/default_app.asar', 'runtime/locales/en-US.pak', 'runtime/locales/de.pak',
    'UNICODE-LICENSE.txt', 'THIRD-PARTY-NOTICES.md', 'LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md', 'setup/cache.zip', 'build/runner_tests', 'guest/image.blood']) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    fs.writeFileSync(path.join(root, file), 'test', { mode: 0o775 })
  }
  prepare(root, path.join(root, 'runtime'), target, root)
  const control = fs.readFileSync(path.join(target, 'DEBIAN/control'), 'utf8')
  assert.match(control, /^Architecture: amd64$/m)
  const field = name => control.split(`\n${name}: `)[1].split('\n')[0].split(', ')
  const deps = field('Depends')
  for (const dep of ['android-sdk-build-tools', 'adb', 'qemu-system-x86',
    'e2fsprogs', 'curl', 'unzip', 'ca-certificates']) assert.ok(deps.includes(dep), dep)
  // Debian 12 has no t64 library names and Debian 13 has no OpenJDK 17.
  for (const dep of ['openjdk-17-jdk-headless | default-jdk-headless', 'openjdk-17-jre | default-jre',
    'libgtk-3-0t64 | libgtk-3-0', 'libasound2t64 | libasound2', 'libcups2t64 | libcups2',
    'libatspi2.0-0t64 | libatspi2.0-0']) assert.ok(deps.includes(dep), dep)
  for (const dep of deps) assert.ok(!/t64$/.test(dep), dep)
  // These exist only in Ubuntu, so they must not block installation on Debian.
  assert.deepEqual(field('Recommends'), ['android-sdk-platform-23', 'dalvik-exchange'])

  assert.ok(fs.existsSync(path.join(app, 'resources/Notices/Blood-LICENSE')))
  assert.deepEqual(fs.readdirSync(path.join(app, 'resources/Notices')).sort(),
    ['Blood-LICENSE', 'Blood-THIRD-PARTY-NOTICES.md', 'Blood-UNICODE-LICENSE.txt', 'Bloodroid-Studio-LICENSE', 'Bloodroid-Studio-NOTICE', 'THIRD_PARTY_NOTICES.md'])
  assert.ok(fs.existsSync(path.join(app, 'locales/en-US.pak')))
  for (const file of ['resources/default_app.asar', 'locales/de.pak', 'electron']) {
    assert.ok(!fs.existsSync(path.join(app, file)), file)
  }
  assert.deepEqual(fs.readdirSync(payload).sort(), ['build','electron','forge','package.json','template','web'])
  assert.equal(JSON.parse(fs.readFileSync(path.join(payload, 'package.json'))).devDependencies, undefined)
  const mac = path.join(root, 'mac')
  require('../electron/package-app.cjs').stageApp(root, mac, path.join(root, 'build'), 'darwin')
  assert.deepEqual(fs.readdirSync(path.join(mac, 'build')).sort(),
    ['analysis','builder','debugger','deps','device','diagnostics','guest','logcat','model','profiler','router','terminal','tester','tools','vcs','workspace'])
  const entry = fs.readFileSync(path.join(target, 'usr/share/applications/bloodroid-studio.desktop'), 'utf8')
  const executable = fs.readlinkSync(path.join(target, 'usr/bin/bloodroid-studio'))
  assert.ok(entry.includes('Exec=' + executable + '\n'))
  assert.match(entry, /^Icon=bloodroid-studio$/m)
  assert.doesNotMatch(entry, /--no-sandbox|--disable-setuid-sandbox/)
  fs.accessSync(path.join(target, executable), fs.constants.X_OK)
  fs.accessSync(path.join(target, 'usr/share/icons/hicolor/256x256/apps/bloodroid-studio.png'))
  assert.equal(fs.statSync(path.join(app, 'chrome-sandbox')).mode & 0o7777, 0o4755)
  for (const file of files) assert.equal(fs.statSync(path.join(payload, file)).mode & 0o022, 0, file)
  for (const file of ['setup/cache.zip', 'build/runner_tests', 'guest/image.blood']) {
    assert.ok(!fs.existsSync(path.join(payload, file)), file)
  }
  fs.unlinkSync(path.join(root, 'build/router'))
  assert.throws(() => prepare(root, path.join(root, 'runtime'), target, root), /router/)
})

test('Mac packager rejects unchecked runtimes and names renderer helpers', async t => {
  const { customize, checkArchive } = require('../packaging/macos/package.cjs')
  const { version } = require('../package.json')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-mac-'))
  t.after(() => fs.rmSync(root, {recursive:true}))
  const old = 'Electron Helper (Renderer)'
  const folder = path.join(root, old + '.app')
  const contents = path.join(folder, 'Contents')
  fs.mkdirSync(path.join(contents, 'MacOS'), {recursive:true})
  const binary = path.join(contents, 'MacOS', old)
  fs.writeFileSync(binary, 'sample')
  await assert.rejects(checkArchive(binary, 'arm64'), /Checksum mismatch/)
  fs.writeFileSync(path.join(contents, 'Info.plist'), `<dict>
    <key>CFBundleName</key><string>${old}</string>
    <key>CFBundleIdentifier</key><string>old</string>
    <key>ElectronAsarIntegrity</key><dict><key>default</key><dict></dict></dict>
  </dict>`)
  customize(folder, true)
  const name = 'Bloodroid Studio Helper (Renderer)'
  const result = path.join(root, name + '.app', 'Contents')
  assert.equal(fs.readFileSync(path.join(result, 'MacOS', name), 'utf8'), 'sample')
  const xml = fs.readFileSync(path.join(result, 'Info.plist'), 'utf8')
  assert.match(xml, /bloodroidstudio\.helper\.renderer/)
  assert.ok(xml.includes('<key>CFBundleVersion</key><string>' + version + '</string>'))
  assert.doesNotMatch(xml, /Electron|old/)
})
