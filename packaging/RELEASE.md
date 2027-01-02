# Bloodroid Studio 0.4.0 release checks

The package workflow has read-only repository access. It creates short-lived
test artifacts. It has no release step. Keep the release on hold until the
migration, optimization and platform changes are merged, the exact main commit
has passed testing, and the release owner explicitly supplies that tested SHA.
Any change to that commit or to a candidate file invalidates the corresponding
test result. Never promote an untested rebuild. The intended downloads are
the Linux deb, RPM and tarball, both Mac archives, the experimental unsigned
Windows x64 ZIP, source archive, PROVENANCE.json and SHA256SUMS.

For the final hosted Linux run, dispatch Test installed packages on main
with `source_sha` set to the full tested commit. Leave `run_macos` off.
The job checks the selected ref against the input before building. Confirm
that Ubuntu and all three downstream distro jobs pass at that commit.
Compare the downloaded inventory against the candidate checksums and keep
the tested binary files unchanged. The artifact expires after three days.

## Linux x86-64

Start in a clean checkout with Node 22.12+, npm, Ubuntu Clang 18, LLD 18.1.3, binutils, GNU tar,
XZ, dpkg, rpm (including rpmbuild), squashfs-tools and curl. Use the verified
Anomaly Blood 0.0.30 release. From the project root, run the following.

```sh
export ANOMALY_BLOOD_ROOT=/workspace/ab-pin/0.0.30
packaging/toolchain.sh
packaging/toolchain.sh release
npm ci
BLOOD_CC="$PWD/packaging/linux/clang-lld.sh" sh build.sh
node --test tests/toolchain.test.cjs tests/installer.test.cjs tests/release-packages.test.cjs
npm test
node electron/package-linux.cjs
node electron/package-deb.cjs
node electron/package-rpm.cjs
export APPIMAGE_RUNTIME="$PWD/dist/runtime-x86_64"
bash packaging/linux/check-runtime.sh "$APPIMAGE_RUNTIME"
node electron/package-appimage.cjs
```

The Ubuntu 24.04 workflow logs the Clang and LLD packages. Inventory preparation
checks the linker marker in every worker extracted from the deb and records the
linker in PROVENANCE.json. Compare the regular file and worker totals under
`/opt/bloodroid-studio` before and after the APT upgrade using
`bash packaging/linux/installed-size.sh VERSION`. The Debian Installed-Size
field counts allocated space in KiB and can differ from file lengths.

Only copy the versioned deb, RPM and portable tarball into the Linux candidate
directory. The last three commands are for isolated AppImage tests with GnuPG
and gpgv. [AppImage distribution is on hold](linux/AppImage.md) pending source,
relinking and license review. Keep a record of the build machine,
compiler stamp, worker hashes, Electron version, package contents and sizes.
Check the packaged project LICENSE and NOTICE, Anomaly Blood MIT, Unicode and
third-party texts, and Electron LICENSE and LICENSES.chromium.html.

Inspect every ELF in the payload with `readelf -V` and check `ldd` on each
target. The Ubuntu 24.04 build uses GLIBC_ABI_DT_RELR. Use glibc 2.36 or newer
as the conservative floor and raise it if a payload needs newer symbols.
The statically linked AppImage loader does not make Electron or the workers
compatible with musl. No native Alpine, Linux ARM or 32-bit package is planned.

On Ubuntu 24.04, Debian 12 and Debian 13, test both a fresh install and an
upgrade from the checksum-verified 0.3.2 deb. Use APT to resolve dependencies.
On Fedora, use DNF to install the RPM and check the installed files with
`rpm -V bloodroid-studio`. Test the desktop entry and /usr/bin link. Check that
the sandbox helper in /opt/bloodroid-studio is owned by root with mode 4755.
Use an ordinary user, an isolated profile and a display (Xvfb is fine).
With JDK 17 and Android SDK tools including apksigner and zipalign on PATH,
run the following from the checkout.

```sh
node tests/installed-desktop.cjs /usr/bin/bloodroid-studio /opt/bloodroid-studio/resources
```

Also extract the tarball into a user-writable directory, run its
`bloodroid-studio` with its own resources directory, and test the AppImage
directly and with `--appimage-extract`. The portable formats need working
unprivileged user namespaces for Chromium. Direct AppImage execution also
requires FUSE. If host policy prevents sandbox startup, use a system package.
Never pass a flag to disable the sandbox. Verify that saved projects and user
settings survive the upgrade. CI seeds a synthetic project from the installed
0.3.2 templates, a prior Java edit and a saved Logcat filter before replacement.
It compares all ten files before opening and after shutdown, allowing only the
intended editor change, and reads the filter through the upgraded app. This
does not cover every preference or a real user profile. No prior RPM, AppImage
or Linux tarball was published for 0.3.2.

## macOS

See [the Mac build notes](macos/README.md). Mac CI is opt-in and paused for
this release. Cross-build both archives locally with the verified Linux
compiler. Extract each into its own fresh directory and run
`node tests/installer-mac.cjs "PATH/Bloodroid Studio.app" ARCH` with
`arm64` or `x64`. Record the archive checksums and runtime limits. When
native testing resumes, check the architecture, deployment target, ad-hoc
signature, bundle replacement, editor save, and APK contents. A passed
cross-build alone does not establish launch or Gatekeeper behavior. Record
the actual OS versions tested. CI logs `spctl --status` and assesses the
bundle with `spctl --assess --type execute --verbose=4` without changing policy.
Inspect the assessment separately from the test exit status. A rejection or
disabled policy precludes claiming Gatekeeper acceptance. Verify the oldest advertised macOS version
and the browser-downloaded app separately before making support claims.

## Inventory and verification

Use a clean checkout of the exact tested main commit on Linux. Set
`SHA` to its full Git ID. Verify the origin, commit and artifact identity
of each run. Keep three separate input directories outside the checkout.

- `LINUX` contains the verified candidate-linux artifact. CI already ran
  `node packaging/release.cjs prepare "$LINUX" "$SHA"` on the staging
  directory containing the deb, RPM and portable tarball to add the source
  archive, PROVENANCE.json and SHA256SUMS. Preserve these exact files.
- `MAC` contains just the two locally built and inspected tarballs. Record
  their checksums on the build host immediately after inspection.
- `WINDOWS` contains the tested `bloodroid-studio-0.4.0-windows-x64.zip`,
  SHA256SUMS and PROVENANCE.json from the [Windows workflow](windows/README.md).
  Use the tested main commit as `source_sha`. Never substitute a ZIP from
  a pull request or a different version.

Use a new path for `CANDIDATES`. The following commands record the Mac
archive checksums and combine the three inputs into nine files. The source
archive and binary assets are copied byte for byte. Keep the original
inventories with the run evidence.

```sh
node packaging/release.cjs mac "$MAC" "$SHA"
node packaging/release.cjs combine "$CANDIDATES" "$SHA" "$LINUX" "$MAC" "$WINDOWS"
(cd "$CANDIDATES" && sha256sum -c SHA256SUMS)
```

Review [the draft notes](v0.4.0.md), the exact asset list, sizes versus
0.3.2, checksums, license notices and platform evidence with the release
owner. This checklist ends before any tag or publication. After an authorized
stable release, verify the latest release, resolved tag commit, asset list
and all downloaded bytes against the retained candidates.

```sh
node packaging/release.cjs verify "$CANDIDATES" "$SHA"
```

Check each download link from the translated READMEs, install fresh downloads
on the tested systems and repeat the launch, edit, build and upgrade checks.
Escalate discrepancies to the release owner before replacing any files.
