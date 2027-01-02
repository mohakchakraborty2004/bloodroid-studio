# Install or upgrade Bloodroid Studio

These instructions cover the v0.4.0 source tree. Open [GitHub Releases](https://github.com/mohakchakraborty2004/bloodroid-studio/releases)
and expand **Assets** for the version you want. Check the [platform matrix](support.md)
before choosing a package. If a release has no package for your system,
choose an earlier published preview and follow its release notes. An older
package has the features of that version.

Download the package and its checksum file from **the same release**. Compare
the entire SHA-256 digest against the line for that filename. If the digest
differs, stop and download both files again. Packaged apps include Electron
and the native workers. Only [source builds](electron.md) need the compiler.

### Identifying v0.4.0 files

Use these names to identify the build outputs **if listed** under Assets.
A build target does not guarantee publication. Check the source commit
in `PROVENANCE.json` when supplied and verify the package with `SHA256SUMS`.

| Target | Candidate filename |
| --- | --- |
| Ubuntu or Debian x86-64 | `bloodroid-studio_0.4.0_amd64.deb` |
| Fedora x86-64 | `bloodroid-studio-0.4.0-1.x86_64.rpm` |
| Portable Linux x86-64 | `bloodroid-studio-0.4.0-linux-x64.tar.xz` |
| Apple Silicon, [Gatekeeper warning](#macos) | `Bloodroid-Studio-0.4.0-arm64.tar.xz` |
| Intel Mac, [Gatekeeper warning](#macos) | `Bloodroid-Studio-0.4.0-x64.tar.xz` |
| [Experimental Windows x64](#windows), unsigned | `bloodroid-studio-0.4.0-windows-x64.zip` |
| [Source](electron.md) | `bloodroid-studio-0.4.0-source.tar.gz` |

## Linux

The v0.4.0 Linux package target is x86-64 with glibc 2.36 or later.
Check the architecture with `uname -m` and the library version with
`getconf GNU_LIBC_VERSION`. Portable builds need a working Chromium sandbox
with unprivileged user namespaces. Prefer the system package on Ubuntu,
Debian or Fedora.

Put the downloaded file and `SHA256SUMS` in a new folder. Open a
terminal there with only one Studio package present.

```sh
sha256sum --check --ignore-missing SHA256SUMS
```

Look for the exact filename followed by `OK`. Use the instructions for
the format you downloaded. Availability varies by release.

### Ubuntu and Debian

Install the `.deb` with APT to resolve missing dependencies.

```sh
sudo apt install ./bloodroid-studio_*_amd64.deb
```

Launch **Bloodroid Studio** from Applications or run `bloodroid-studio` as
your normal user. On Ubuntu 24.04, APT normally installs the recommended
Android 23 platform and DEX compiler for the Java starter. On Debian or if
you skipped recommendations, open **Manage tools** and check **Java & XML**
before building. Newer APIs require a suitable Android SDK platform.

### Fedora

Install the x86-64 RPM with DNF. Launch `bloodroid-studio` as an ordinary
user and check your JDK and Android SDK in **Manage tools**.

```sh
sudo dnf install ./bloodroid-studio-*.x86_64.rpm
rpm -V bloodroid-studio
```

### Portable Linux archive

For a Linux tarball, extract into an empty directory and keep all files
together. Run the launcher from the extracted folder.

```sh
tar -xf bloodroid-studio-*-linux-x64.tar.xz
./bloodroid-studio-linux-x64/bloodroid-studio
```

If your system blocks the Chromium sandbox, use a system package.
Keep the sandbox enabled.

## macOS

**Check the signing status in the release notes first.** Gatekeeper
[rejected both ad hoc test bundles](verification.md#macos-package-checks)
on macOS 15.8.3. They lack Apple notarization. A downloaded app
may be blocked even if its checksum matches. Keep Gatekeeper enabled.

If a compatible archive is available, choose `arm64` for Apple Silicon or
`x64` for Intel. In the download folder, calculate its digest and compare
it with the checksum file.

```sh
shasum -a 256 Bloodroid-Studio-*.tar.xz
```

Extract the archive and drag **Bloodroid Studio.app** to Applications.
See the [Mac packaging notes](../packaging/macos/README.md) for the
deployment target and source build options.

## Windows

Windows x64 is [experimental](../packaging/windows/README.md#limits).
The ZIP is unsigned. If listed for your release, compare the following
digest with the matching entry in `SHA256SUMS`.

```powershell
Get-FileHash .\bloodroid-studio-0.4.0-windows-x64.zip -Algorithm SHA256
```

Extract the whole ZIP to a new local directory. Start `Bloodroid Studio.exe`
if Windows permits it. Keep system protections enabled. Use local drive
paths for projects. In Setup, select an existing JDK 17 and Android SDK.
[Windows verification](verification.md#experimental-windows-checks) used
platform 35, Build Tools 37.0.0 and Platform Tools. Allow network access
for Kotlin setup if needed. Try the Java starter before opening projects
with libraries. External Maven dependencies are unavailable on Windows.

### Earlier portable preview

For the
[0.2.0 portable preview](https://github.com/mohakchakraborty2004/bloodroid-studio/releases/tag/v0.2.0),
compare the PowerShell result with its `SHA256SUMS` file.

```powershell
Get-FileHash .\Bloodroid-Studio-0.2.0-windows-x64.7z -Algorithm SHA256
```

That archive is unsigned and was tested under Wine. Extract the whole archive
to a short local ASCII path such as `C:\Bloodroid`. Use ASCII project paths
and start `Bloodroid Studio.exe`. See [verification](verification.md) for
the scope of the tests.

## Upgrade and verify

1. Save your work, close Studio and back up projects and signing keys.
   Keep them outside the application folder. Preserve Gradle scripts,
   wrappers and caches for any [tasks you run separately](support.md#when-a-project-needs-gradle).
2. Verify the new package. For a system package, repeat the APT or DNF command
   with the new file. On macOS, replace the entire app in Applications.
   For a portable build, extract the new archive into a fresh folder.
3. Keep the [managed tools directory](setup.md#storage-and-recovery).
   Reopen Studio and check **Manage tools**. Review missing components and
   any SDK terms before starting a download. A compiler update can invalidate
   cached build state, so the first build may take longer.
4. Choose **New project**, select Java and XML, and create a timer in an
   empty directory. Choose **Build** and review the trust prompt. Confirm
   that the Build panel reports a successful signed APK at
   `app/build/outputs/apk/debug/app-debug.apk`. Then reopen your own project,
   check the selected variant and [build it](android-build.md).

## For package maintainers

Start with the [Linux build prerequisites](electron.md) and install dpkg.
From the repository root on Linux x86-64, run as an ordinary user.

```sh
npm ci
npm run build:native
npm run test:electron
npm run package:deb
```

The package command rebuilds the workers and writes the archive under
`dist/`. It installs the app under `/opt/bloodroid-studio`, a command
symlink in `/usr/bin`, the desktop entry, icon and root-owned mode 4755
Chromium sandbox helper.

Test installation on a fresh system. Check dependencies separately with
recommendations disabled. To test the offline Java starter, install **with**
recommendations on Ubuntu 24.04 and run `sh tests/installer-smoke.sh` as an
ordinary user from the checkout. This uses a temporary home, checks the
installed router, creates a Java project and verifies the APK signature.

## Earlier preview downloads

These packages are for the versions shown. Use the checksum file for the
matching version. The [0.3.2 Mac previews](verification.md#032) are
signed ad hoc without notarization. Gatekeeper may block them.

| Platform | Version | Package |
| --- | --- | --- |
| Ubuntu 24.04 / Debian 12, 13 · amd64 | **0.3.2** | [`bloodroid-studio_0.3.2_amd64.deb`][ubuntu]<br>96.3 MiB |
| macOS 13+ · Apple Silicon | **0.3.2** | [`Bloodroid-Studio-0.3.2-arm64.tar.xz`][mac-arm]<br>80.9 MiB |
| macOS 13+ · Intel | **0.3.2** | [`Bloodroid-Studio-0.3.2-x64.tar.xz`][mac-intel]<br>89.6 MiB |
| Windows · x64 · Portable | **0.2.0** | [`Bloodroid-Studio-0.2.0-windows-x64.7z`][windows]<br>97.7 MiB |

[SHA256SUMS · 0.3.2][checksums] · [SHA256SUMS · Windows 0.2.0][win-checksums] · [Source code (0.3.2 tar.gz)][source]

[ubuntu]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/bloodroid-studio_0.3.2_amd64.deb
[mac-arm]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/Bloodroid-Studio-0.3.2-arm64.tar.xz
[mac-intel]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/Bloodroid-Studio-0.3.2-x64.tar.xz
[windows]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.2.0/Bloodroid-Studio-0.2.0-windows-x64.7z
[checksums]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/SHA256SUMS
[source]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/bloodroid-studio-0.3.2-source.tar.gz
[win-checksums]: https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.2.0/SHA256SUMS
