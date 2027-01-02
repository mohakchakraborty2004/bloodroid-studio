# Bloodroid Studio for macOS

Choose **arm64** for Apple Silicon or **x64** for Intel. The preview targets macOS 13 or newer. Extract the matching archive and drag **Bloodroid Studio.app** to Applications. The application is signed ad hoc without an Apple Developer ID or notarization. Gatekeeper rejected both architectures in macOS 15.8.3 CI. Browser downloads may be blocked. Keep macOS protections enabled.

Use Studio setup to install Android tools. Managed data lives in `~/Library/Application Support/bloodroid-studio`. Connect a phone using the [USB setup instructions](../../docs/devices.md#connect-a-phone-over-usb). The disposable Android-x86 guest requires Linux.

## Cross-build on Linux x86-64

Use Node.js 22.12 or newer, npm, Clang and LLVM 18, awk, GNU tar, XZ, unzip, Zig 0.13.0 and [rcodesign 0.29.0](https://github.com/indygreg/apple-platform-rs/releases/tag/apple-codesign/0.29.0) on PATH. The build verifies [Anomaly Blood 0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30) before emitting LLVM IR.

Place the [Electron 45.8.3](https://github.com/electron/electron/releases/tag/v45.8.3) archive for each desired target in a cache outside the repository. Keep the upstream filenames `electron-v45.8.3-darwin-arm64.zip` and `electron-v45.8.3-darwin-x64.zip`. The packager checks their SHA-256 hashes before extraction.

```sh
npm run package:mac -- all /path/to/cache dist
```

Replace `all` with `arm64` or `x64` to build one architecture. The build emits LLVM IR for each target and links for macOS 13. Each bundle includes the desktop workers from [the manifest](../native.list), UI assets, project templates and license notices. The Linux-only `image`, `provision` and `runner` executables are omitted. The packager trims Electron locales to English, updates the app and helper names, and signs the assembled bundle. It writes `Bloodroid-Studio-<version>-<arch>.tar.xz` to the output directory.

## Native build and deployment target

The official compiler for Apple Silicon requires macOS 15. With Xcode command
line tools installed, run `sh build.sh` there to build the arm64 desktop workers.
Intel workers are cross-compiled. The packaged app still targets macOS 13.
Blood 0.0.30 cannot combine `--emit=ir` and `--opt=z`. The Mac build applies
the compiler's size attributes to function definitions before invoking Clang
with `-Oz`. Check these rules against `compiler/emit/cc/ir.blood` when updating
the compiler pin. Intel builds also align the thread-local data template to
16 bytes and check both TLS sections after linking.
The build replaces the runtime’s 32-bit address waits and wakes with
`__ulock_wait2` and `__ulock_wake` in the emitted IR. It rejects unexpected
`os_sync` calls and checks the deployment version and imports of every worker.
These private synchronization interfaces need runtime checks on both CPU
architectures and the oldest supported OS before distribution.

## Verification

Package CI links a separate probe against the debugger's transformed objects,
replacing only the entry point. Both native runners check a 50 ms matching-word
timeout with Darwin `ETIMEDOUT` and a wake from another thread before a 3 s
deadline. The probe has its own checksum and stays outside the app and release
archives. Passing on macOS 15 does not verify the macOS 13 deployment target.

Extract each archive into a separate empty directory. From the repository root, run the following with the extracted path and matching architecture.

```sh
node tests/installer-mac.cjs "/path/to/Bloodroid Studio.app" arm64
```

The Node check examines Mach-O architectures, ad-hoc CodeDirectory page hashes, sealed resource hashes, helper names, links and worker presence. For every signed Intel worker it checks TLS alignment using awk and either otool on macOS or llvm-objdump-18 on Linux. On macOS, also run `codesign --verify --deep --strict --verbose=2 "Bloodroid Studio.app"`, launch from Finder and exercise the Android tool setup and USB flow. Linux cross-build checks cannot establish Gatekeeper acceptance or native macOS runtime behavior.
