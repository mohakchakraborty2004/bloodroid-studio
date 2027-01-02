// Native package for Ubuntu 24.04 and Debian 12 or later. No npm dependencies or install-time scripts.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { stage } = require('./package-linux.cjs')
const { name, version } = require('../package.json')

// Hard dependencies are limited to what every supported release can install.
// Debian 12 still uses the pre-t64 library names and Debian 13 has no
// OpenJDK 17, so those entries list an alternative.
const depends = [
  // apksigner needs a full JRE. Select 17 before Ubuntu adds a second JVM.
  'openjdk-17-jdk-headless | default-jdk-headless', 'openjdk-17-jre | default-jre',
  'libc6 (>= 2.36)', 'android-sdk-build-tools', 'adb', 'qemu-system-x86',
  'e2fsprogs', 'coreutils', 'curl', 'unzip', 'ca-certificates',
  'libgtk-3-0t64 | libgtk-3-0', 'libnss3', 'libgbm1', 'libasound2t64 | libasound2',
  'libcups2t64 | libcups2', 'libxkbcommon0', 'libatspi2.0-0t64 | libatspi2.0-0',
  'libx11-6', 'libxcomposite1', 'libxdamage1',
  'libxfixes3', 'libxrandr2', 'libxext6', 'libxcb1', 'libudev1', 'fonts-dejavu-core'
]
// Ubuntu-only packages for offline Java starter builds. apt installs them by
// default on Ubuntu and skips them on Debian, where Setup provides the tools.
const recommends = ['android-sdk-platform-23', 'dalvik-exchange']

function installTree(root, runtime, target, blood) {
  const app = path.join(target, 'opt', name)
  stage(root, runtime, app, blood)
  // dpkg-deb records root ownership. Keep the helper and all its parents
  // unwritable by other users even if the build tree used a shared umask.
  for (const file of ['', ...fs.readdirSync(app, { recursive: true })]) {
    const dest = path.join(app, file)
    const info = fs.lstatSync(dest)
    if (info.isSymbolicLink()) throw new Error(`Unexpected link in runtime: ${file}`)
    fs.chmodSync(dest, info.isDirectory() || (info.mode & 0o111) ? 0o755 : 0o644)
  }
  fs.chmodSync(path.join(app, 'chrome-sandbox'), 0o4755)
  const desktop = path.join(target, 'usr/share/applications')
  const icons = path.join(target, 'usr/share/icons/hicolor/256x256/apps')
  const bin = path.join(target, 'usr/bin')
  for (const dir of [desktop, icons, bin]) fs.mkdirSync(dir, { recursive: true })
  fs.copyFileSync(path.join(__dirname, name + '.desktop'), path.join(desktop, name + '.desktop'))
  fs.copyFileSync(path.join(app, 'resources/app/electron/icon.png'), path.join(icons, name + '.png'))
  fs.chmodSync(path.join(desktop, name + '.desktop'), 0o644)
  fs.symlinkSync(`/opt/${name}/${name}`, path.join(bin, name))
}

function prepare(root, runtime, target, blood) {
  installTree(root, runtime, target, blood)
  const size = execFileSync('du', ['-sk', target], { encoding: 'utf8' }).split(/\s/)[0]
  fs.mkdirSync(path.join(target, 'DEBIAN'))
  fs.writeFileSync(path.join(target, 'DEBIAN/control'), `Package: ${name}
Version: ${version}
Architecture: amd64
Section: devel
Priority: optional
Maintainer: Bloodroid Studio contributors <mohakchakraborty2004@users.noreply.github.com>
Homepage: https://github.com/mohakchakraborty2004/bloodroid-studio
Installed-Size: ${size}
Depends: ${depends.join(', ')}
Recommends: ${recommends.join(', ')}
Description: Android development environment with native Blood tooling
 Edit Java, Kotlin and XML projects, preview layouts, build debug APKs
 and run apps on Android devices.
`)
}

if (require.main === module) {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error('Build this Ubuntu package on Linux x86-64')
  }
  process.umask(0o022)
  const root = path.resolve(__dirname, '..')
  const dist = path.join(root, 'dist')
  fs.mkdirSync(dist, { recursive: true })
  const work = fs.mkdtempSync(path.join(dist, '.deb-'))
  const target = path.join(work, 'root')
  const archive = path.join(work, 'package.deb')
  const output = path.join(dist, `${name}_${version}_amd64.deb`)
  try {
    prepare(root, path.dirname(require('electron')), target)
    execFileSync('dpkg-deb', ['--root-owner-group', '-Zxz', '-z3', '--threads-max=2',
      '--build', target, archive], { stdio: 'inherit' })
    fs.renameSync(archive, output)
    console.log(`${output} (${(fs.statSync(output).size / 1048576).toFixed(1)} MiB)`)
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

module.exports = { prepare, installTree, depends, recommends }
