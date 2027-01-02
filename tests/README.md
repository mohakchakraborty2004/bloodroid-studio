# Studio regression checks

Follow the [source build guide](../docs/electron.md) first. With the
verified Anomaly Blood v0.0.30 toolchain, `npm run build:native` builds the
workers and `npm run check:native` runs compiler checks, native unit tests
and guest fixtures. Run `npm test` for Node suites including the toolchain,
worker and benchmark checks. Use `npm run test:desktop` in a graphical session.

Check each skip reason before reporting coverage. Real APK tests need
a JDK, Android SDK and signing tools. After reviewing the prerequisites in
the test files, run the relevant suites from the repository root.

```sh
node --test tests/project-model.test.cjs tests/forge-graph.test.cjs
BS_GRAPH_APK=1 node --test tests/forge-graph.test.cjs tests/native-build.test.cjs
BS_RELEASE_APK=1 node --test tests/release.test.cjs
```

For graph APKs, configure JDK 17, `BS_ANDROID_JAR`, SDK build tools on
`PATH`, `BS_KOTLIN_CP`, `BS_KOTLIN_STDLIB`, `BS_R8` and the manifest merger
JARs. Check the prerequisites in [the graph suite](forge-graph.test.cjs)
and [the release suite](release.test.cjs) before enabling network access.
The native code tests also need the NDK and CMake. For Android app tests
inside Studio, see the [Tests panel](../docs/tests.md).

## Coverage

| Behavior | Main checks |
| --- | --- |
| Editor navigation, undo, completion, clipboard, viewport, large documents | `editor.test.cjs` |
| Android layout geometry, widgets, resources, invalid XML and inert markup | `preview.test.cjs`, `preview/` |
| Token offsets, diagnostics, unsaved search, resource symbols and links | `native-router.test.cjs`, `native-index.test.cjs`, `../native/analysis.test.cjs` |
| Workspace boundaries, revision conflicts, project changes and independent sessions | `workspace.test.cjs`, `workspace-ui.test.cjs`, `session-boundary.test.cjs`, `electron.test.cjs` |
| Welcome, USB, guest controls, setup, cancellation, review and retry | `onboarding.test.cjs`, `native-setup.test.cjs`, `terms.test.cjs`, `sdk-paths.test.cjs`, `../native/tools.test.cjs` |
| Java and Kotlin templates, explicit build trust, signing, caching, failures and dependency handling | `native-deploy.test.cjs`, `native-setup.test.cjs`, `deps.test.cjs`, `../native/builder.test.cjs` |
| Native reading of Gradle scripts, convention plugins, unread modules and model caching | `project-model.test.cjs` |
| Dependency graphs: versions, platforms, exclusions, module metadata, catalogs, Android libraries, pre-dexing | `deps-graph.test.cjs`, `../native/deps_tests.blood` |
| Module builds: unsupported features, parallel nodes, ABI-based skipping, per-module DEX, memory bound | `forge-graph.test.cjs` |
| Native project declarations, generated fields and resources | `bloodforge.test.cjs` |
| README translations, release links and performance tables | `readme.test.cjs` |
| Build variants, release signing, shrinking and bundles | `release.test.cjs` |
| Native code: CMake, ndk-build, prefab modules, ABI filters, packaging, Ninja after an edit | `native-build.test.cjs` |
| Unit tests, device tests and Android Lint: worker, unsupported test builds, Tests panel | `tester.test.cjs`, `tests-panel.test.cjs` |
| Device selection, screen input, PID filtering, AVDs and cleanup | `native-device.test.cjs`, `native-deploy.test.cjs` |
| Debugger: JDWP client on a live JVM, breakpoints, conditions, exceptions, stepping, variables, evaluation | `native-debugger.test.cjs` (set `BS_TEST_ANDROID_JAR` and `BS_TEST_R8` to include compiled expressions) |
| Debug panel: gutter breakpoints, waiting instead of polling, lazy trees | `p3-debug.test.cjs` |
| Deployment records across restarts, device verification, single regular install, failed installs and launches | `p23-deploy.test.cjs` |
| Live Logcat: parsing, filter syntax, PID tracking, fixed memory, idle CPU, pause, device loss, virtualized panel | `logcat-worker.test.cjs`, `logcat-bridge.test.cjs`, `logcat-panel.test.cjs`, `logcat-desktop.cjs` |
| Packaged launch, preload isolation, actual editor to disk, import and build | `acceptance.cjs`, `electron-smoke.cjs`, `installer.test.cjs` |

The desktop boundary is now IPC. The router suites launch native executables with scoped temporary projects and session directories. Browser-only tests intercept requests locally. Onboarding and workspace UI tests supply simulated replies to control races and failure states. Device tests use fixture transports and can run JDB against a local Java process.

## Optional offline checks

Set `PLAYWRIGHT_CORE` to an absolute path to an existing `playwright-core` module with matching Chromium, or make it resolvable by Node. The Linux terms fixtures use the same verified Anomaly Blood release as `sh build.sh`. Run `npm run check:native` for the Blood unit and offline guest tests.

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

## Open-source Android compatibility

The [200-app tracker](corpus/TRACKER.md) separates native imports, offline debug builds and emulator launches. Run `node --test tests/corpus.test.cjs` to check the committed data offline. The [corpus guide](corpus/README.md) covers the pinned source archives, isolated measurements and runtime checks.
