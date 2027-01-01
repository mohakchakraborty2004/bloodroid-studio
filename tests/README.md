# Studio regression checks

Build the Blood workers from the repository root first. Run `npm test` for the Node suites, including the worker and benchmark checks. Read the skip reasons for prerequisites that are missing on this machine. The separate desktop run needs a graphical session.

## Coverage

| Behavior carried forward from 0.1.2 | Main checks |
| --- | --- |
| Editor navigation, undo, completion, clipboard, viewport, large documents | `editor.test.cjs` |
| Android layout geometry, widgets, resources, invalid XML and inert markup | `preview.test.cjs`, `preview/` |
| Token offsets, diagnostics, unsaved search, resource symbols and links | `native-router.test.cjs`, `native-index.test.cjs`, `../native/analysis.test.cjs` |
| Workspace boundaries, revision conflicts, project changes and independent sessions | `workspace.test.cjs`, `workspace-ui.test.cjs`, `session-boundary.test.cjs`, `electron.test.cjs` |
| Welcome, USB, guest controls, setup, cancellation, review and retry | `onboarding.test.cjs`, `native-setup.test.cjs`, `terms.test.cjs`, `sdk-paths.test.cjs`, `../native/tools.test.cjs` |
| Java and Kotlin templates, explicit build trust, signing, caching, failures and dependency handling | `native-deploy.test.cjs`, `native-setup.test.cjs`, `deps.test.cjs`, `../native/builder.test.cjs` |
| Gradle build files read without Gradle, import reasons, model cache and the one-time Gradle import | `project-model.test.cjs` |
| Dependency graphs: versions, platforms, exclusions, module metadata, catalogs, Android libraries, pre-dexing | `deps-graph.test.cjs`, `../native/deps_tests.blood` |
| Module builds: fallback reasons, parallel nodes, ABI-based skipping, per-module DEX, memory bound | `forge-graph.test.cjs` |
| Device selection, screen input, PID filtering, AVDs and cleanup | `native-device.test.cjs`, `native-deploy.test.cjs` |
| Debugger: JDWP client on a live JVM, breakpoints, conditions, exceptions, stepping, variables, evaluation | `native-debugger.test.cjs` (set `BS_TEST_ANDROID_JAR` and `BS_TEST_R8` to include compiled expressions) |
| Debug panel: gutter breakpoints, waiting instead of polling, lazy trees | `p3-debug.test.cjs` |
| Deployment records across restarts, device verification, single regular install, failed installs and launches | `p23-deploy.test.cjs` |
| Live Logcat: parsing, filter syntax, PID tracking, fixed memory, idle CPU, pause, device loss, virtualized panel | `logcat-worker.test.cjs`, `logcat-bridge.test.cjs`, `logcat-panel.test.cjs`, `logcat-desktop.cjs` |
| Packaged launch, preload isolation, actual editor to disk, import and build | `acceptance.cjs`, `electron-smoke.cjs`, `installer.test.cjs` |

The desktop boundary is now IPC. The router suites launch native executables with scoped temporary projects and session directories. Browser-only tests intercept requests locally. Onboarding and workspace UI tests supply simulated replies to control races and failure states. Device tests use fixture transports and can run JDB against a local Java process.

## Optional offline checks

Set `PLAYWRIGHT_CORE` to an absolute path to an existing `playwright-core` module with matching Chromium, or make it resolvable by Node. Set `BLOOD_ROOT` to the pinned Blood source checkout for the terms fixtures.

For a Linux development machine with a local JDK and Android SDK, including aapt, zipalign and apksigner, run the following from the repository root. Adjust the example paths to match existing installations.

```sh
export BS_CMDLINE_TOOLS="$HOME/Android/Sdk/cmdline-tools/latest"
export BS_KOTLIN_CACHE="$HOME/.local/share/bloodroid-studio/kotlin"
export BS_APK=1
node --test tests/sdk-paths.test.cjs tests/native-setup.test.cjs tests/native-deploy.test.cjs
```

The SDK Manager check uses the real Java classpath with spaces in the SDK, tools and JDK paths. It asks for the version only. The Kotlin check copies the cached 2.1.21 JARs into a disposable home, changes one byte in the copy, forces a failed transfer through a loopback proxy, restores the copy and retries. With `BS_APK=1` it verifies the mixed-language APK and inspects classes.dex. The Java check installs to a recording ADB fixture and checks that a failed rebuild cannot deploy an old artifact.

## Live Electron

Use the installed executable or the executable inside an unpacked Linux package. The test launches Electron twice with a temporary profile and a debugging endpoint on an ephemeral port. Keep that endpoint local.

```sh
export BS_SCREENSHOTS="$(mktemp -d)"
echo "$BS_SCREENSHOTS"
BLOODROID_APP="$PWD/dist/bloodroid-studio-linux-x64/bloodroid-studio" \
BS_APK=1 node --test tests/acceptance.cjs
```

For a development run, omit `BLOODROID_APP`. Use `BLOODROID_ELECTRON` for an external Electron executable and `BS_APP` to target a separate built checkout. Omit `BS_APK` to stop after checking the cancelled trust prompt. On headless Linux, prepend `xvfb-run -a` to the Node command. The test uses a local ADB fixture, requires no connected phone and never accepts SDK agreements. It exercises the actual preload, IPC, Blood workers, file system and rendered UI. Host-specific installer behavior, real USB access and booting a virtual device need separate platform checks.

## GitHub Actions CI

`.github/workflows/ci.yml` runs `sh build.sh` (using Clang/LLVM 18 on `ubuntu-24.04`) and `npm test` on every pull request and push to `main`, caching npm, `.tools/blood`, and `build/`.

- **Run automatically in `test`:** all `tests/*.test.cjs`, `native/*.test.cjs`, and `perf/*.test.cjs`. Electron helper suites (`electron.test.cjs`, `installer.test.cjs`, `mirror-electron.test.cjs`, `p2-electron.test.cjs`) run in Node with stubbed fixtures and need no display.
- **Self-skipped without optional tools or env vars:** Android SDK/JDK/Kotlin/R8/Gradle checks (`BS_APK`, `BS_FORGE_APK`, `BS_GRAPH_APK`, `BS_DEPS_APK`, `BS_DEPS_D8`, `BS_KOTLIN_CACHE`, `BS_KOTLIN_CP`, `BS_KOTLIN_STDLIB`, `BS_CMDLINE_TOOLS`, `BS_TEST_ANDROID_JAR`, `BS_TEST_R8`, `BS_MODEL_GRADLE`, `native/builder.test.cjs`, `p23-diagnostics.test.cjs`), `BLOOD_ROOT` checks (`terms.test.cjs`, `native/tools.test.cjs`), Playwright (`PLAYWRIGHT_CORE` in `apply-on-save.test.cjs`), and network/ADB/slow checks (`BS_DEPS_NETWORK`, `BS_LIVE_TERMS`, `BS_TEST_ADB`, `BS_WIRELESS_SLOW`).
- **Optional `desktop` job (`workflow_dispatch`):** runs `xvfb-run -a npm run test:desktop` (`electron-smoke.cjs`). Other display/device scripts (`mirror-desktop.cjs`, `editor-desktop.cjs`, `logcat-desktop.cjs`, `acceptance.cjs`) are left outside default CI.
