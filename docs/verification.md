# Bloodroid Studio verification

## 0.4.0

See the [support matrix](support.md), [test prerequisites](../tests/README.md)
and [reproducible measurements](../perf/README.md#v040). The package sizes,
checksums and test counts below apply only to the releases named.

### Linux integration checks

[Integration #74](https://github.com/mohakchakraborty2004/bloodroid-studio/pull/74)
records 19 workers built, 157 native tests passed and 414 distinct Node
tests passed at `fd24374`, including one separate Gradle reference check.
The only difference at `3dd2dc8` was the CI workflow. See the
[release build measurements](../perf/README.md#antennapod-release-build)
for the scope of the AntennaPod trace.

### Linux package checks

At [`a4e4ff8`](https://github.com/mohakchakraborty2004/bloodroid-studio/actions/runs/53281103778),
the Ubuntu, Debian 12 and 13 and Fedora 43 package jobs passed. The macOS
and cross-build jobs in that run were cancelled. The results below
identify earlier builds separately.

[Package CI at `308564b`](https://github.com/mohakchakraborty2004/bloodroid-studio/actions/runs/53236243647)
tested development packages on x86-64. The Debian package passed fresh
installation and upgrade from 0.3.2 on Ubuntu 24.04, Debian 12 and Debian
13. Studio reopened a sample project and read its saved Logcat filter
after the upgrade. Fedora 43 covered a fresh RPM installation. Debian 12
also exercised the portable tar archive. The checks opened the editor,
saved an edit and verified the signed, aligned APK and changed DEX.
The Debian and Fedora tests used isolated distribution roots with a
virtual display.

### macOS package checks

The macOS 15.8.3 jobs at `308564b` tested development packages on
[Apple Silicon](https://github.com/mohakchakraborty2004/bloodroid-studio/actions/runs/53236243647/job/164861678860)
and [Intel](https://github.com/mohakchakraborty2004/bloodroid-studio/actions/runs/53236243647/job/164861678844).
Both passed strict code signature checks, preserved a sample project and
saved Logcat filter during a simulated 0.3.2 upgrade, and completed three
fresh launches, editor saves, signed APK builds and clean exits. The
checks verified APK alignment and the edited DEX. The Intel runner logged
GPU initialization errors. macOS 13 was untested.

**Gatekeeper rejected both ad hoc bundles** with assessments enabled
(`spctl` exit 3). The app lacks Apple notarization. CI launch tests do
not establish that macOS will open an app downloaded in a browser.

A [later macOS check at `ef55151`](https://github.com/mohakchakraborty2004/bloodroid-studio/actions/runs/53239205482)
also exercised debugger timeouts and early wakeups in a separate test
program, and tested the packaged debugger against a live JVM. Gatekeeper
still rejected both apps.

### Experimental Windows checks

[Windows Server 2025 x64 at `53493a9`](https://github.com/mohakchakraborty2004/bloodroid-studio/actions/runs/53290997447/job/165035362689)
tested 11 workers and an extracted experimental ZIP. The checks selected
local SDK and JDK folders, saved an edit and verified signed Java and
Kotlin APKs. They also covered a Kotlin app with a local JVM library,
a cached rebuild, diagnostics and the ConPTY terminal. No physical phone
was required. See the [Windows probe and limits](../packaging/windows/README.md).

After one primer, three clean profiles took 448, 393 and 389 ms to
reach the project title (median 393 ms). The ZIP occupied 166,335,250
bytes and extracted to 382,002,003 bytes. These numbers describe that
CI build only. A fresh profile can still use the OS file cache.

### Native test runs

With two CPU cores and a 4 GiB memory limit, the
[`2dd4786` integration build](https://github.com/mohakchakraborty2004/bloodroid-studio/tree/2dd47862c15ab9a060c561b1a1bc07e66183355f)
matched all 110 individual outcomes in the Gradle XML reports. All 69
AntennaPod and 41 Now in Android tests passed. Lint matched all three
findings by location in Now in Android’s `:core:data` and found none in
AntennaPod’s `:net:common`. Linux process traces (`execve` and `execveat`)
showed no Gradle or wrapper launches during those seven module test runs
and two lint runs. See the [module list and reference checks](tests.md#checks).

## 0.3.2

The packaged source is [842b175](https://github.com/mohakchakraborty2004/bloodroid-studio/tree/842b1751dd5667eb93a59111c715a7027095c11d), which is main at f285298 with the version set. Everything below was run on 2027-01-01 on one shared Ubuntu 24.04 VM (four AMD EPYC 9V74 vCPUs, 31.3 GiB RAM).

| Package | Bytes | SHA-256 |
| --- | ---: | --- |
| `bloodroid-studio_0.3.2_amd64.deb` | 101,004,200 | `bbabf60a005635befced82c4b12366d1d971cdee9aeae8194999bde3f2d88718` |
| `Bloodroid-Studio-0.3.2-arm64.tar.xz` | 84,824,836 | `362b1afe258487d4ce1374c7d8857ce9a8cdda04af22c4bad6793537d481d764` |
| `Bloodroid-Studio-0.3.2-x64.tar.xz` | 93,959,312 | `739da86723a9ca85a970589491738792c455f6f7521fe27b3839caae4b0c505c` |
| `bloodroid-studio-0.3.2-source.tar.gz` | 6,754,989 | `f1ce7b8f670887b62999715997ef52cf7c9804f0ac2c632c459ca8179bf34e6e` |

All four files and `SHA256SUMS` were downloaded from the release page without credentials after publishing and matched these hashes.

- **Tests.** The [test suites](../tests/README.md) ran 338 checks on the release code: 335 passed, none failed and three were skipped (they need the SDK command-line tools, a Gradle model import fixture and a stalled wireless client).
- **Linux package.** The unpacked `.deb` was compared file by file with the release sources: 64 application files, 18 native workers, the Electron runtime, the desktop entry and the notices, which now include `Bloodroid-Studio-LICENSE`, `Bloodroid-Studio-NOTICE` and `THIRD_PARTY_NOTICES.md`. The unpacked application occupies 283,060,805 bytes.
- **Packaged app.** The extracted app ran under Xvfb. An edit typed in Electron reached a signed, aligned debug APK, DEX inspection showed the changed string, and text typed during the build stayed unsaved.
- **Ubuntu and Debian.** The package was installed with apt into fresh Ubuntu 24.04, Debian 12 and Debian 13 root filesystems and started as an ordinary user with the Chromium sandbox on. The Studio window loaded on all three and no library was unresolved. Ubuntu installed OpenJDK 17 and the two recommended Android packages. Debian 12 used OpenJDK 17 and Debian 13 its default JDK. These were chroots, not full installations with a desktop session.
- **Mac packages.** Both archives passed the [Mac installer checks](../packaging/macos/README.md#verification) on Linux, with 61 application files each and the same notices. They are signed ad hoc, not notarized, and were not run on a Mac.
- **Emulator.** On an Android 15 (API 35) x86-64 emulator Studio built the Kotlin sample, installed and launched it, rebuilt after a code edit and showed the changed text, with no crash. No physical phone was used.
- **Windows.** There is no 0.3.2 Windows build. The workers added since 0.2.0 call POSIX process and socket functions that have no Windows port.

### Speed and memory against 0.3.1

The [benchmark report](../perf/README.md#builds-in-032) has the method and the two-core table. Means of five interleaved rounds, each run inside a 4 GiB memory limit:

| Measurement | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin app: rebuild after a code edit | 5.43 s | 4.03 s |
| Kotlin app: clean build | 5.41 s | 4.32 s |
| Kotlin app: first build | 9.21 s | 8.39 s |
| Kotlin app: first build without the compiler class archive | 9.21 s | 9.89 s |
| Java app: rebuild after a code edit | 1.37 s | 1.16 s |
| Kotlin app: rebuild after an XML edit | 914 ms | 403 ms |
| Kotlin app with nothing changed | 99 ms | 13 ms |
| Peak memory of the build tools (Kotlin edit) | 270 MiB | 246 MiB |
| Idle memory with a project open | 238.5 MiB | 238.7 MiB |
| Build tools left in memory after a build | 0 MiB | 0 MiB |

**The first Kotlin build can be slower without the class archive.** Setup writes a class archive of the Kotlin compiler after it installs a component. It is missing when less than 2 GiB of memory was free then, and after Studio, the JDK or Kotlin is updated until Setup next installs something. Without it the first build of a new Kotlin project took 9.89 s against 9.21 s in 0.3.1 (10.59 s against 10.40 s on two cores). That happens once per project. Rebuilds without the archive took 4.93 s after a code edit, still faster than 0.3.1.

Idle memory and start-up did not change measurably: the idle means differ by 0.2 MiB on four cores and 0.6 MiB on two, inside the 3 MiB range of single launches, and start-up to a ready window took 268 ms and 269 ms. Java peak memory is the same within the range of the rounds.

On this VM the build results apply to generated sample apps. Projects with custom build logic may still need Gradle. The debugger, Logcat and new build stages were tested on Linux. [Published release notes](https://github.com/mohakchakraborty2004/bloodroid-studio/releases/tag/v0.3.2).

## 0.2.0, the earlier Windows-capable release

The packaged source is [dfb81d6](https://github.com/mohakchakraborty2004/bloodroid-studio/tree/dfb81d64363808f6ba2aebcb3a9200707b388f6a). The checks below distinguish desktop behavior, real builds, fixture-based device tests and platform-specific gaps.

## Linux desktop and build checks

The Ubuntu 24.04 amd64 package was 99,995,324 bytes (95.4 MiB), SHA-256 `08aed9a6536c274a62a8ed51cdc0d06cb6c1d935444b746a9badbfa7fb8658f3`. The application under `/opt/bloodroid-studio` occupied 279,481,199 bytes. The whole unpacked installer payload, including the desktop entry, launcher and icon, measured 279,489,462 bytes by `du -sb`. These figures exclude Ubuntu dependencies. The container can vary with timestamps. A separate clean build of the same source reproduced all 11 packaged Blood executables byte for byte. The 31 application files were checked against the build and tracked sources.

The [test suites](../tests/README.md) passed 125 checks with zero failures and zero skips before the Studio comparison. The updated three-test benchmark suite then passed separately, including the new indexing timeline test. Run the standard checks with `npm test` after building. To reproduce the expanded run, supply the pinned Blood source checkout, an installed Android SDK and JDK, matching Playwright Core and Chromium, and the verified Kotlin cache and SDK command-line tools described in the test guide. Set `BS_KOTLIN_CP`, `BS_KOTLIN_STDLIB` and `BS_R8` as described in [Android builds](android-build.md). The network options fetch test dependencies from Maven Central and public license texts.

```sh
BS_APK=1 BS_LIVE_TERMS=1 BS_DEPS_NETWORK=1 BS_DEPS_APK=1 \
  node --test --test-concurrency=2 native/*.test.cjs perf/*.test.cjs tests/*.test.cjs
```

The [Electron smoke test](electron.md) passed. The [desktop acceptance test](../tests/README.md#live-electron) launched the actual application extracted from the package under Xvfb. It created both starter projects, edited XML and string resources, searched unsaved buffers, saved and reopened the project, checked diagnostics, imported a folder, cancelled a trust prompt and built a signed Java APK. The headless development harness ran with sandbox restrictions relaxed for testing. The packaged launcher retains its sandbox settings.

A separate clean Ubuntu 24.04 minimal installation used APT with recommendations disabled. The complete install including dependencies fetched 360 MB and added 1,080 MB on that image. The desktop entry launched as an ordinary user with Chromium sandboxing enabled, Java 17 and ADB ready and no system Node installation. The editor highlighted source, opened the trust prompt and built the Java app offline. The signed APK passed v1/v2/v3 checks. The separate installer smoke test and package audit passed.

![Live layout editing in the Ubuntu package](workspace.png)

![Completed direct build in the Ubuntu package](debug-build.png)

## Tool installation and compilation

- Direct Java and mixed Kotlin/Java APKs passed signing checks. The mixed build included the Kotlin runtime in DEX. Tests covered APK and DEX reuse, resource ID changes, a mid-build edit, cache tampering and stale output after failed builds.
- Real Maven Central dependencies compiled and ran in Java. Online and offline APK checks found both a declared library and its transitive dependency in DEX. Local class JAR changes invalidated the cache.
- Linux tests exercised Gradle 8.9 with a custom task, an up-to-date rerun, a failing wrapper and a long diagnostic tail. These tests do not establish compatibility with arbitrary Gradle plugins or project layouts.
- SDK Manager 12 and 19 returned version information from paths containing spaces on Linux. The controlled Mac layout used `Library/Application Support`. Separate checks exercised Kotlin 2.1.21, API 35, Build Tools 34, D8 8.7.18, alignment and v1/v2/v3 signature verification.
- Setup reads existing tools before offering downloads. Live Google agreement retrieval passed. Acceptance, expiry, changed text, damaged archives, interrupted installs and retries were exercised with fixtures. **No Google SDK license was accepted during verification.**

![Independent setup choices in the Linux application](setup.png)

## Android run and debug

The native JSON, system and guest tests and `build/runner --self-test` passed. Fixture transports covered device selection, unauthorized and offline states, screen images and taps, Logcat filtering, debugger launch failures and cleanup of owned forwards. A real JDB session reached a breakpoint, inspected locals and stepped through a local Java process.

The Linux guest worker started a real Android-x86 9.0-r2 session. Cold boot took 809 seconds with QEMU software emulation under concurrent load. The first activity launch reported an Android timeout during a System UI stall. The retry succeeded. This test used the native device worker and the [Orbit benchmark project](../perf/README.md) with its modified “Focus clock” label.

- Installed and launched the signed APK. Its SHA-256 was 5e0a918b9e7593075629e648d19ff95b6cd389884cc0dd9e03c811c423957ac9.
- Attached JDB, inspected threads, tapped Start and hit a breakpoint at MainActivity.java line 43. The stack showed the click handler. Continued execution and detached. The debugger removed its ADB forward.
- Captured the screen through the guest's private ADB connection, observed the timer count down from 25:00 to 24:53 and read PID-filtered Logcat output.
- Ran the app again, stopped it and verified that the app process had exited. Closing the guest left no QEMU process or private socket.

![Orbit running on the Android 9 guest after a Start tap](orbit-android.png)

## Mac package checks

Each archive passed the [Mac installer checks](../packaging/macos/README.md#verification) on Linux. Each app included eight native Blood workers, 36 signed Mach-O binaries and 63 sealed resources. Both payloads had 28 application files. The checks covered architecture, signing page digests, sealed resources and packaged source assets.

| Mac | Archive bytes | SHA-256 |
| --- | ---: | --- |
| Apple Silicon | 83,737,540 | b383e8a832eb2f23805960b636f8d643de3e89813c0195df4bb40ad87c24fcb5 |
| Intel | 92,868,156 | 1f59dcf7522b5ec4243c3d28dd3b7c5eb18647dcb3ad8fbbbff251371b749fd1 |

The [Mac previews](../packaging/macos/README.md) use ad-hoc signing. No physical Mac or USB phone was available. Linux path tests and cross-linking cannot establish Gatekeeper behavior, Finder launch, device authorization or runtime performance on macOS. The disposable Android-x86 guest is Linux only.

## Coverage limits

The editor uses lexical and structural checks. Compiler diagnostics and on-device results remain necessary. Layout preview is approximate, and the direct builder has a [defined project subset](android-build.md#how-studio-chooses-a-build).

## Fresh Linux comparison

The [benchmark report](../perf/README.md) and [trial data](../perf/orbit.json) cover the same Orbit sources on one VM. Three cold and three warm launches per editor gave median warm startup times of 252 ms for Bloodroid and 5,264 ms for Android Studio. External Gradle clean builds were within 1 ms of each other at about 1.02 seconds. Indexing covers different scopes. All 21 benchmark APK checks passed, including the separate direct builder trials.
