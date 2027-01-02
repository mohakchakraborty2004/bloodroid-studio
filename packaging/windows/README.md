# Experimental Windows x64 verification

Run `./packaging/windows/probe.ps1` from the repository root with PowerShell 7 on a disposable Windows x64 machine. The Windows feasibility workflow runs this script on Windows Server 2025. It runs `npm ci` in the checkout and creates a temporary workspace, including a portable ZIP and a new profile. It deletes the workspace when finished. Pull request runs do not upload packages.

## Prerequisites

- Node 22, LLVM with clang and lld-link, and the Windows SDK
- JDK 17 in `JAVA_HOME`
- An Android SDK in `ANDROID_HOME` with platform 35, stable Android Build Tools and Platform Tools. CI uses Build Tools 37.0.0.
- An internet connection for Electron, the official Anomaly Blood v0.0.30 Windows x64 archive, and Kotlin and R8 jars from Maven Central and Google Maven. The script verifies the compiler archive before extraction and builds the Studio workers offline. Kotlin setup requires network consent and checks the shared jar pins in `native/kotlin_jars.blood`.

## What the workflow verifies

The script copies shared sources named in `sources.list`, the resolver’s dependency report when present and the Windows adapters from `router/` and `apk/` to an isolated package. Blood compiles every staged worker with `--opt=z`. Compilation and Electron staging use the same worker list in `native.list`.

| Area | Windows check |
| --- | --- |
| Session and workspace | Concurrent requests, project keys, file locks, process timeout, UTF-8 editing, stale revisions and linked paths |
| Setup | Discover installed tools, reject incomplete folders, then use native folder dialogs to select a local JDK and SDK with environment hints removed. The desktop test supplies the dialog selections. |
| Java | Create a template and build a signed APK. Delete it, open the project in Electron, edit and save, then build through the IDE. |
| Kotlin | Refuse setup without consent, verify downloaded jars, detect a modified jar and build a signed Kotlin template APK. |
| Module graph | Read the project model, compile a Kotlin Android app and a JVM library, verify a cached rebuild, edit the library and inspect the new DEX files and asset. |
| Editor | Run the shared analysis suite and check unsaved Java and Kotlin errors and fixes with the installed compilers. |
| Devices | Select standalone Platform Tools before configuring a JDK, check adb.exe version and inventory, test wireless confirmation, local mDNS availability, the pairing stdin protocol and invalid profiler targets. A connected device is not required. |
| Terminal | Confirm trust, launch cmd.exe through ConPTY, exchange split and combined packets, resize and stop. |
| Packaging | Stage Electron, workers, templates, editor and notices. Extract to a new path, start the production executable and check the project window and clean shutdown. |

The desktop test loads the extracted manifest, Electron entry point, preload, editor and workers. The Kotlin build, module graph and diagnostics tests also use the extracted host and workers. CI also measures the production executable with one primer and three more fresh profiles. Historical comparisons are opt-in.

The script verifies APK alignment and signatures independently using Android Build Tools. It logs build and startup times, ZIP and extracted bytes, and summed Electron working sets. Shared pages can count more than once. The JDK, Android SDK, Kotlin jars and Blood compiler are outside the portable package.

## Retaining a local Windows candidate

On Windows x64, run `./packaging/windows/probe.ps1 -OutputDirectory ../windows-candidate` from a clean checkout of the intended commit. Use a new directory with an existing parent. The default probe deletes its temporary ZIP. With this option, a successful run retains the tested archive, `PROVENANCE.json` and `SHA256SUMS`. The probe hashes the ZIP before extraction and verifies the retained bytes after the build, launch, edit, signature and diagnostic checks. The output is a local unsigned Windows candidate. Nothing is uploaded, signed for Windows or released.

## Hosted Windows validation

The manual Windows feasibility workflow accepts an optional full `source_sha` for the integration checkout. Both jobs use the same commit. With no input they use the selected ref’s commit. The hosted Windows run retains the ZIP, `PROVENANCE.json` and `SHA256SUMS` together for three days after the checks pass. The inventory records the tested Git commit, tree, parent commits, committed lockfile digest, Electron version and compiler archive digest. Check the archive with `sha256sum -c SHA256SUMS` in the downloaded artifact directory. Integration builds are for validation only. A distribution candidate must be built separately from the tested main commit.

## Comparing packaged startup

Run `./packaging/windows/probe.ps1 -CompareStartup` on an otherwise idle Windows x64 host with Git and the Windows `PROCESS_MEMORY_COUNTERS_EX2` API. The same verified compiler and Electron runtime produce three disposable packages.

- `reference` rebuilds the migrated sources at `1fef5f9` from their pinned Git tree with the original compiler settings.
- `control` uses the current sources with the original settings.
- `current` uses the current sources with `--opt=z` and runs the full verification suite. Compare this with the control to isolate the compiler option.

The probe logs raw PE section sizes for builder and model. It starts each extracted executable once in round zero, starting with the current build. Add `-ReferenceFirst` to start with the reference on a second host. The summary excludes round zero and reports medians for eight rounds with balanced pairwise order, a fresh profile per launch and the same Orbit project. The timer starts at process launch and records the first visible window and the project title. A fresh profile does not flush the operating system file cache.

Every 50 ms the probe samples the combined working set of processes named Bloodroid Studio. Peak is the largest sample through four seconds after the title appears. The private portion at that instant is logged separately. Idle uses medians from seconds three to four for total resident, private resident, remaining resident and private committed bytes. Private commit can include paged-out memory. The remaining working set can count shared pages more than once. A final snapshot groups private resident bytes by Electron process type. Samples exclude separate native workers and may miss brief spikes.

## Isolating the renderer

Run `./packaging/windows/probe.ps1 -CompareRenderer` on the same type of host. The probe moves only the extracted `resources/app/web` directory between launches. All renderers use the same executable path, Electron installation, host code, optimized worker files and project. It checks the non-renderer files before and after the experiment and restores the original web directory. Historical renderers are diagnostic inputs only and are never distributed.

Alongside the earlier and current Windows renderers it compares the shared base and the Tests and lint branch with the diagnostics fix at `d11f2a4`. When Windows still has the original `web/intelligence.js` from `1ab9eb9`, the probe also measures that pre-fix branch and a copy of the Windows renderer with only that file replaced from `d11f2a4`. The checkout and ZIP stay unchanged. Each renderer gets one primer followed by 12 matched rounds with balanced order. The probe logs renderer private working set at the end of each launch alongside the same memory and startup counters used above. The functional suite uses the full current application.

The probe also starts a separate Electron process with the extracted app and another new profile for each Windows renderer. It records process time to the editor’s Ready status and times switching to Java, editing the timer and opening the Tests panel through two animation frames. It restores the edit without saving. The earlier renderer has no Tests panel. The Windows worker list excludes the native tester, so the panel check uses fixture responses for module discovery and a lint warning followed by a clean report. This measures UI behavior only. It does not run Android Lint or a device test.

## Limits

The probe produces an experimental unsigned portable ZIP. A hosted test
artifact does not establish that a release is available. Check the
[installation guide](../../docs/installer.md#windows) and release assets
before downloading. There is no signed Windows installer.

Use local drive paths. The Setup dialog can select an existing SDK and JDK or a standalone Android Platform Tools folder. It cannot download them. The graph check covers local project dependencies and the pinned Kotlin runtime. It excludes external Maven dependencies, Android library manifest merging and Gradle execution.

The test does not establish USB deployment, phone pairing, live profiler samples, emulator operation or physical desktop behavior. Git, debugging, Logcat streaming, screen streaming, the Linux virtual device and the warm build helper are unavailable. Other Windows architectures and UNC projects remain untested.
