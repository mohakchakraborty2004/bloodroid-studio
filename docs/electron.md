# Bloodroid Studio desktop

For packaged builds, follow [installation and upgrades](installer.md).

## Run from source on Linux x64

Use Git, Node.js 22.12 or newer, npm, Clang 18, a linker, standard C build
tools, curl, tar, gzip, GNU coreutils and awk. Launching Studio needs a
graphical session, Electron system libraries and Chromium sandbox support.
Android builds additionally need the tools in [Studio setup](setup.md).
The first Electron launch or package build can download the runtime.

From the repository root, run these commands in order.

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm start
```

The verifier prints the directory of the official
[Anomaly Blood v0.0.30 release](https://github.com/anomalyco/blood/releases/tag/v0.0.30).
It downloads the host archive on first use, checks its SHA-256 digest and
checks the compiler and complete extracted tree against the pins in
[`packaging/toolchain.sh`](../packaging/toolchain.sh). Each native build
verifies the toolchain again and records worker hashes in `build/toolchain.txt`.
The Linux build uses `--opt=z` and a generic CPU target. Use the same build
settings when [comparing measurements](../perf/README.md#v040).

For local compiler setup, set **one** of these before running the commands.

- `ANOMALY_BLOOD_ROOT` points to an unmodified extracted release directory
  containing the executable and its supporting files.
- `ANOMALY_BLOOD_ARCHIVE` points to a matching release tarball, used to
  populate the default compiler directory when absent.

Keep caches and build output outside the release tree. If verification
fails, check the host architecture and restore an intact official release.
Run `sh packaging/toolchain.sh release` to compare the pinned tag and
checksums with upstream. The [CI workflow](../.github/workflows/blood.yml)
also checks the upstream release signature. See the [Mac build guide](../packaging/macos/README.md)
for cross-compilation and Apple Silicon host requirements. On Windows x64
follow the [experimental Windows build and probe](../packaging/windows/README.md)
with PowerShell 7, LLVM, the Windows SDK, JDK 17 and Android SDK.

A launch without arguments opens the welcome screen. To begin with an existing project, use `npm start -- "/absolute/path/to/Android project"`. The packaged application also accepts a positional path or `--project /path`. Open another folder from the project menu. Closing with unsaved edits offers **Keep Editing** and **Discard Changes**.

## Runtime boundary

The window loads its editor from `app://studio/index.html` in a nonpersistent session. The protocol handler only serves packaged HTML, styles, scripts and SVG files from the web directory. Requests to other origins, popups, frame navigation, downloads and permission requests are blocked. The renderer runs sandboxed with context isolation and Node integration disabled.

The preload exposes `window.bloodroid.platform`, `chooseDirectory()` and `request(operation, object)`. Only the main frame of the Studio window can use its IPC handlers. The folder picker resolves to an absolute path or `null`. The renderer passes selected paths to the native project API.

For each allowed operation, Electron starts `build/router` directly, passes one JSON request via standard input, and returns its JSON response. The first `info` can include the startup path as a separate argument. The Blood router owns the project, access checks and dispatch. No HTTP service or listening port is required. Each launch has a private temporary session. On exit Electron cancels pending requests and invokes the private native shutdown operation before removing the session directory.

On Linux without a detected GPU render node the launcher avoids software OpenGL overhead. Pass `--enable-gpu` to let Chromium choose acceleration on a nonstandard GPU setup.

## Test and package

```sh
npm run test:electron
xvfb-run -a -s '-screen 0 1600x1000x24' npm run test:desktop
npm run package:linux
```

The first command checks router transport, cancellation and package contents. The second opens a real Electron window with scripted dialog responses and a test executable. It checks the native bridge, isolation, blocked requests, another window's IPC and session cleanup. It can also run without Xvfb on a graphical desktop.

The portable package command runs the native build, creates `dist/bloodroid-studio-linux-x64/` and compresses it with GNU tar and xz. Keep the executable beside its libraries and resources. The directory includes Electron with English locales, the editor, project templates, licenses and the executables from `packaging/native.list`. Portable Linux builds require x86-64, glibc 2.36 or newer, local Android tools for APK builds and working user namespaces for the Chromium sandbox. Use the Debian installer for automatic system dependencies and sandbox helper permissions.
