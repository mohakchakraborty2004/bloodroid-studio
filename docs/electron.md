# Bloodroid Studio desktop

For an installed build, see [Ubuntu installation](installer.md) or [macOS packaging](../packaging/macos/README.md).

## Run from source on Linux x64

Use Node.js 22.12 or later, npm, LLVM and Clang 18, GNU coreutils, awk and a graphical session with Electron's system libraries and Chromium sandbox support. The build downloads [Anomaly Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30). The installer verifies the archive, compiler binary and complete unpacked release against pinned SHA-256 values. Set `ANOMALY_BLOOD_ROOT` to an unpacked official release or `ANOMALY_BLOOD_ARCHIVE` to a local release tarball for offline installation. Run `packaging/toolchain.sh release` to check the pinned tag and checksums against upstream. CI also verifies the signed release with `gh release verify v0.0.30 --repo anomalyco/blood`. To check a local archive against that attestation, use `gh release verify-asset v0.0.30 ARCHIVE --repo anomalyco/blood`. The first Electron launch or package build downloads the runtime.

```sh
npm ci
npm run build:native
npm start
```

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

The portable package command runs the native build, creates `dist/bloodroid-studio-linux-x64/` and compresses it with GNU tar and xz. Keep the executable beside its libraries and resources. The directory includes Electron with English locales, the editor, project templates, licenses and the executables from `packaging/native.list`. Portable builds rely on local Android tools and a working Chromium sandbox. Use the Debian installer for automatic system dependencies and sandbox helper permissions.
