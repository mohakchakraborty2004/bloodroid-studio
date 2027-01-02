// Build the same desktop installation as the deb. Keep Electron and the
// checked workers byte-for-byte intact (no distro-specific stripping).
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { installTree } = require('./package-deb.cjs')
const { name, version } = require('../package.json')

function spec() {
  return `Name: ${name}
Version: ${version}
Release: 1
Summary: Android development environment with native Blood tooling
License: Apache-2.0 AND MIT AND BSD-3-Clause AND LGPL-2.1-or-later
URL: https://github.com/mohakchakraborty2004/bloodroid-studio
ExclusiveArch: x86_64
Requires: glibc >= 2.36, gtk3, nss, alsa-lib, cups-libs, libxkbcommon, mesa-libgbm
Requires: curl, unzip, ca-certificates, coreutils, e2fsprogs
AutoProv: no
# Electron resolves this private library relative to its executable.
%global __requires_exclude ^libffmpeg[.]so[(]
%global __os_install_post %{nil}
%global _build_id_links none
%global _binary_payload w3.xzdio

%description
Edit Java, Kotlin and XML projects, preview layouts, build APKs and run apps
on Android devices. Use Studio Setup to install Android development tools.

%install
cp -a "%{_topdir}/payload/." "%{buildroot}/"

%files
%defattr(-,root,root,-)
/opt/${name}
/usr/bin/${name}
/usr/share/applications/${name}.desktop
/usr/share/icons/hicolor/256x256/apps/${name}.png
`
}

function verifyRpm(archive) {
  const files = execFileSync('rpm', ['-qp', '--qf',
    '[%{FILENAMES} %{FILEMODES:octal} %{FILEUSERNAME} %{FILEGROUPNAME}\\n]', archive], {encoding:'utf8'})
  if (!files.split('\n').includes(`/opt/${name}/chrome-sandbox 104755 root root`)) {
    throw new Error('Invalid RPM sandbox permissions')
  }
}

if (require.main === module) {
  process.umask(0o022)
  const root = path.resolve(__dirname, '..')
  const dist = path.join(root, 'dist')
  fs.mkdirSync(dist, { recursive: true })
  const work = fs.mkdtempSync(path.join(dist, '.rpm-'))
  try {
    installTree(root, path.dirname(require('electron')), path.join(work, 'payload'))
    const file = path.join(work, name + '.spec')
    fs.writeFileSync(file, spec())
    execFileSync('rpmbuild', ['-bb', '--define', '_topdir ' + work, file], {stdio:'inherit'})
    const archive = `${name}-${version}-1.x86_64.rpm`
    const filePath = path.join(work, 'RPMS/x86_64', archive)
    verifyRpm(filePath)
    fs.renameSync(filePath, path.join(dist, archive))
    console.log(archive, fs.statSync(path.join(dist, archive)).size, 'bytes')
  } finally {
    fs.rmSync(work, { recursive:true, force:true })
  }
}

module.exports = { spec, verifyRpm }
