# Experimental Windows x64 verification

Run `./packaging/windows/probe.ps1` from the repo root in PowerShell 7 on a disposable Windows x64 machine. The Windows feasibility workflow runs this check on Windows Server 2025. It uses a fresh temporary directory, runs `npm ci` in the checkout and deletes the temporary files when it exits. It does not upload a package.

The check needs Node 22, LLVM with clang and lld-link, the Windows SDK and a JDK with `JAVA_HOME` set. Set `ANDROID_HOME` to an SDK with platform 35 and stable Android Build Tools. CI uses JDK 17 and Build Tools 37.0.0. An internet connection is needed to fetch the locked Electron dependencies and the official Anomaly Blood v0.0.30 Windows x64 archive. The script checks the archive SHA-256 before extraction and builds Studio workers offline.

## Scope

The script selects shared sources from `native/` and adds the Windows system layer from `router/` and `apk/` in a separate source directory. It builds five programs.

| Worker | Windows coverage |
| --- | --- |
| router | Session keys, file locks, concurrent requests and child process lifetimes |
| tools | Discovery of installed SDK and JDK tools |
| workspace | Local drive projects, file listing, UTF-8 edits, stale revision and linked path rejection |
| builder | Project creation and trusted direct Java template builds with debug signing |
| terminal | ConPTY, project confirmation, interactive cmd.exe and resizing |

The desktop test opens a project with spaces in its path, changes a Java timer value, saves it, accepts the trust dialog and builds a fresh APK. The packaging test stages the five workers, templates, Electron runtime, editor and notices. It extracts the ZIP under a new directory, launches the production executable with a clean profile and checks the project window and shutdown. The logged ZIP and extracted byte counts exclude the JDK, Android SDK and compiler. Electron working sets are summed across processes and may count shared pages more than once.

The Windows subset omits managed downloads, device and emulator workflows, Git, language services and debugging. Only the direct Java template build is tested. Gradle wrappers, Kotlin, incremental cache reuse, UNC paths and other Windows architectures are outside this check. Do not use the temporary test package as a release.
