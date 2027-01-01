# Native performance

## Orbit on Linux

The 0.2.0 Linux package opened the Java editor in **252 ms warm** and used **252 MiB idle PSS**. The three warm starts took 507, 252 and 246 ms. All three are included. Compared with 0.1.0, warm startup and idle memory improved, while cold startup, installed size and the resource index regressed. Idle CPU rose by 0.167 percentage points of one core, about 20 ms extra CPU time over 12 seconds.

We measured the packaged Linux x64 app from revision dfb81d6 (SHA-256 08aed9a6536c274a62a8ed51cdc0d06cb6c1d935444b746a9badbfa7fb8658f3 for the .deb) and Android Studio Rabbit 3, 2026.2.3 Patch 1 (AI-262.10968.63.2623.17261753) sequentially on the same VM. The earlier Bloodroid 0.1.0 comparison used the same machine and Orbit sources. Each desktop timing and usage measurement is a median of three trials. Columns on the right show signed changes in 0.2.0, with each reference as the denominator.

| Metric | Android Studio | 0.1.0 | 0.2.0 | vs Studio | vs 0.1.0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Archive bytes | 1,575,850,090 | 99,689,060 | 99,995,324 | -93.65% | +0.31% |
| Unpacked bytes | 3,748,084,007 | 278,376,302 | 279,489,462 | -92.54% | +0.40% |
| Warm profile bytes | 370,478,525 | 697,244 | 697,279 | -99.81% | +0.01% |
| Cache bytes within profile | 357,284,806 | 45,952 | 45,952 | -99.99% | 0.00% |
| Cold editor, ms | 6,802.78 | 290.24 | 304.60 | -95.52% | +4.95% |
| Warm editor, ms | 5,263.68 | 286.74 | 251.59 | -95.22% | -12.26% |
| Idle PSS, MiB | 1,967.23 | 261.34 | 252.15 | -87.18% | -3.52% |
| Idle CPU, % of one core | 3.832 | 0.417 | 0.583 | -84.78% | +40.01% |
| Active CPU, % of one core | 64.577 | 5.665 | 5.416 | -91.61% | -4.40% |
| Cold indexing, ms (different scopes) | 14,070.96 | 9.10 | 23.80 | -99.83% | +161.54% |
| Warm indexing, ms (different scopes) | 304.88 | 9.50 | 24.10 | -92.10% | +153.68% |
| Gradle clean, ms | 1,018.78 | 1,031.62 | 1,018.43 | -0.03% | -1.28% |
| Gradle edit, ms | 804.20 | 804.33 | 788.60 | -1.94% | -1.95% |

**Scope matters.** Android Studio scanned 27,540 files in its first cold scan, including libraries. Bloodroid times the Android resource index request. The scope difference rules out treating the percentage as a comparison of equivalent indexing throughput. Likewise, the Gradle rows measure the same external build with each editor open. These small samples cannot establish a general IDE speed advantage.

### Direct builder

The separate 0.2.0 worker produced a signed APK from the same sources using the standard Java scaffold. It ran with the editor closed, without the custom Gradle tasks. These results include process startup. The full build took **947.82 ms**, the resource edit with DEX reuse **446.76 ms**, and an unchanged APK cache hit **19.20 ms**. Compared with the 0.2.0 external Gradle rows, the first two durations were 6.93% and 43.35% lower. This comparison changes both the build pipeline and the editor state. Every APK passed signature, alignment, package and string checks.

### Packaged analysis worker

The 11 standalone Blood executables totaled 1,440,848 bytes. The 219,896-byte analysis worker ran 31 timed rounds after three warmups on CPU 2, independently of the GUI. Times include process startup and pipe I/O.

| Workload | Median ms | p95 ms |
| --- | ---: | ---: |
| Empty Java | 1.18 | 1.75 |
| Java, 128 methods | 3.03 | 3.13 |
| XML, 96 views | 3.26 | 3.30 |
| 256 KiB comment | 2.15 | 2.21 |
| Project search, 56 hits | 8.11 | 8.20 |
| 128 layouts, new index session | 13.38 | 13.53 |
| Same index, cached session | 2.11 | 6.00 |

## Builds in 0.3.2

Measured on 2027-01-01 on one shared Ubuntu 24.04 VM (four AMD EPYC 9V74 vCPUs, 31.3 GiB RAM), comparing the code of 0.3.1 (main at bfd1709, which also has apply on save and Wi-Fi pairing) with 0.3.2 (main at 1903178). Both checkouts were driven through the router the way the app drives a build, on Studio's generated Kotlin and Java sample apps. The two sides alternated round by round, one run at a time, each inside a 4 GiB memory cgroup with swap off. A warm-up round was discarded and five rounds were kept. Cells show the mean, the range over the five rounds, and the mean peak memory of the build tools (the summed PSS of all build processes, sampled every 100 ms). No run was killed for memory.

Four cores, 4 GiB memory limit:

| Build | 0.3.1 | 0.3.2 | 0.3.2 without the class archive |
| --- | ---: | ---: | ---: |
| Kotlin: rebuild after a code edit | 5.43 s (5.35 s–5.51 s), 270 MiB | 4.03 s (3.95 s–4.24 s), 246 MiB | 4.93 s (4.91 s–4.95 s), 236 MiB |
| Kotlin: clean build (outputs deleted, library DEX kept) | 5.41 s (5.38 s–5.42 s), 267 MiB | 4.32 s (4.28 s–4.35 s), 248 MiB | 5.38 s (5.33 s–5.51 s), 254 MiB |
| Kotlin: first build of a new project | 9.21 s (9.19 s–9.25 s), 294 MiB | 8.39 s (8.36 s–8.47 s), 270 MiB | 9.89 s (9.69 s–10.09 s), 278 MiB |
| Kotlin: rebuild after an XML edit | 914 ms (903 ms–950 ms), 56 MiB | 403 ms (401 ms–407 ms), 45 MiB | 402 ms (401 ms–403 ms), 45 MiB |
| Kotlin: nothing changed | 99 ms (98 ms–99 ms) | 13 ms (13 ms–14 ms) | 13 ms (13 ms–13 ms) |
| Java: rebuild after a code edit | 1.37 s (1.35 s–1.41 s), 99 MiB | 1.16 s (1.16 s–1.17 s), 100 MiB | 1.19 s (1.17 s–1.21 s), 100 MiB |
| Java: clean build | 1.41 s (1.40 s–1.41 s), 100 MiB | 1.38 s (1.38 s–1.39 s), 100 MiB | 1.39 s (1.37 s–1.40 s), 100 MiB |
| Java: first build of a new project | 1.41 s (1.40 s–1.41 s), 101 MiB | 1.39 s (1.38 s–1.41 s), 101 MiB | 1.39 s (1.39 s–1.40 s), 99 MiB |
| Java: rebuild after an XML edit | 572 ms (568 ms–578 ms), 51 MiB | 327 ms (327 ms–329 ms), 44 MiB | 328 ms (327 ms–329 ms), 43 MiB |
| Java: nothing changed | 55 ms (54 ms–56 ms) | 12 ms (12 ms–13 ms) | 12 ms (12 ms–13 ms) |
| Highest build-tool memory in a session | 294 MiB | 269 MiB | 276 MiB |
| Build tools in memory 1 s after a build | 0 MiB | 0 MiB | 0 MiB |

Two cores (`taskset -c 0,1`), 4 GiB memory limit:

| Build | 0.3.1 | 0.3.2 | 0.3.2 without the class archive |
| --- | ---: | ---: | ---: |
| Kotlin: rebuild after a code edit | 5.72 s (5.70 s–5.73 s), 284 MiB | 4.03 s (4.00 s–4.06 s), 245 MiB | 4.97 s (4.95 s–4.99 s), 236 MiB |
| Kotlin: clean build (outputs deleted, library DEX kept) | 5.78 s (5.75 s–5.81 s), 284 MiB | 4.38 s (4.36 s–4.40 s), 247 MiB | 5.42 s (5.39 s–5.45 s), 252 MiB |
| Kotlin: first build of a new project | 10.40 s (10.33 s–10.47 s), 317 MiB | 9.20 s (9.12 s–9.27 s), 268 MiB | 10.59 s (10.36 s–10.81 s), 277 MiB |
| Kotlin: rebuild after an XML edit | 904 ms (899 ms–912 ms), 52 MiB | 405 ms (401 ms–408 ms), 45 MiB | 408 ms (405 ms–410 ms), 45 MiB |
| Kotlin: nothing changed | 97 ms (97 ms–98 ms) | 13 ms (13 ms–13 ms) | 13 ms (13 ms–13 ms) |
| Java: rebuild after a code edit | 1.42 s (1.41 s–1.43 s), 106 MiB | 1.23 s (1.23 s–1.24 s), 106 MiB | 1.23 s (1.23 s–1.23 s), 108 MiB |
| Java: clean build | 1.48 s (1.47 s–1.50 s), 102 MiB | 1.46 s (1.45 s–1.47 s), 105 MiB | 1.46 s (1.45 s–1.47 s), 102 MiB |
| Java: first build of a new project | 1.48 s (1.47 s–1.49 s), 107 MiB | 1.47 s (1.46 s–1.49 s), 107 MiB | 1.46 s (1.46 s–1.48 s), 111 MiB |
| Java: rebuild after an XML edit | 576 ms (572 ms–580 ms), 48 MiB | 326 ms (320 ms–330 ms), 43 MiB | 326 ms (320 ms–331 ms), 44 MiB |
| Java: nothing changed | 55 ms (54 ms–55 ms) | 12 ms (12 ms–13 ms) | 12 ms (12 ms–12 ms) |
| Highest build-tool memory in a session | 306 MiB | 269 MiB | 277 MiB |
| Build tools in memory 1 s after a build | 0 MiB | 0 MiB | 0 MiB |

**Reading the table.**

- The last column is 0.3.2 without the class archive of the Kotlin compiler (`BS_FORGE_ARCHIVE=0`). Setup writes that archive once, which took 17.9 to 19.3 s and 669 to 677 MiB here. It is skipped when less than 2 GiB of memory is free, and it is out of date after a JDK or Kotlin update until Setup runs again. A build never writes it.
- **The first build of a new Kotlin project without the archive is slower than 0.3.1**: 9.89 s against 9.21 s on four cores and 10.59 s against 10.40 s on two. It happens once per project. Every later build without the archive is faster than 0.3.1.
- The 0.3.2 build helper exits when the build ends. One second after every build in every round, no build process was left and the memory of build tools was 0 MiB, as in 0.3.1.
- Java peak memory did not change. The differences of 1 to 3 MiB are inside the range of the five rounds on both sides.
- An opt-in mode (`BS_FORGE_WARM=1`) keeps the helper alive between builds. In two rounds it rebuilt after a Kotlin edit in 0.91 s and kept about 286 MiB resident until Studio closed. It is off by default and is not part of the comparison.

Idle memory is the proportional set size (PSS) of the whole Electron process tree, 22 s after the window reports Ready with the Kotlin sample open. Start-up is the time from process start to that Ready status. Both alternate between the two checkouts.

| Whole app | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Idle memory, four cores, 13 launches each | 238.5 MiB (237.0–240.2) | 238.7 MiB (235.8–240.4) |
| Idle memory, two cores, 13 launches each | 238.9 MiB (237.3–240.2) | 239.5 MiB (238.2–240.7) |
| Start to Ready, four cores, 10 launches each | 268 ms (230–366) | 269 ms (235–375) |

The idle means differ by 0.2 and 0.6 MiB, less than 0.3%, while single launches of either version range over about 3 MiB. The private memory of each process was also compared: it matches within 0.1 MiB per process once the Logcat bridge is loaded on first use rather than at start-up, which this release does.

On an Android 15 (API 35) x86-64 emulator, 0.3.2 built the Kotlin sample, installed and launched it, rebuilt after a code edit and showed the changed text. No physical phone was used.

## Large projects

`perf/large.cjs` creates a synthetic Android project and times the requests Studio sends when it opens one: the listing, a cold index pass, a second pass with nothing changed and a pass after one edit. It reports the peak resident memory of any single worker process.

```sh
FILES=100000 node perf/large.cjs build /path/to/scratch
```

On the four-core VM described below a 100,000-file project (414 MB) listed in 30 ms and indexed in 37 s over 402 steps with a 104 MiB worker peak. A pass with nothing changed took 0.43 s with a 13 MiB peak, a pass after one edit 0.76 s with 31 MiB, and a search of every file 1.3 s with 39 MiB.

## Dependency resolution

`build/deps graph` resolves a whole project without Gradle. To compare it with Gradle on a real project, dump what the project declares and what Gradle resolves, turn the dump into a request and compare the two results:

```sh
./gradlew -I perf/deps-dump.init.gradle bsDump -PbsApp=:app -PbsVariant=debug -PbsOut=/tmp/dump   # reference only
node perf/deps-request.cjs /tmp/dump/model.json '{"unpack":true}' > request.json
BS_DATA=/tmp/cache BS_PROJECT=/tmp/project build/deps graph < request.json > result.json
node perf/deps-compare.cjs result.json /tmp/dump/runtime.txt /tmp/dump/compile.txt
```

Measured on the shared four-core VM, one run at a time, each inside a 4 GiB memory cgroup. Components are external libraries on the debug runtime and compile classpaths. All three graphs are identical to Gradle's: no missing, extra or differently versioned component.

| Project | Runtime / compile components | Differences from Gradle |
|---|---:|---:|
| AntennaPod | 203 / 125 | 0 |
| Now in Android | 259 / 194 | 0 |
| Thunderbird | 448 / 193 | 0 |

Thunderbird uses one library that only JitPack hosts (`com.github.ByteHamster:SearchPreference`). JitPack is not one of the two fixed repositories, so its three files were placed in the cache by hand for this run.

Time is wall time of the whole `deps` process. Memory is the resolver's peak RSS, and in brackets the peak of the whole cgroup including curl, unzip, sha256sum, D8 and page cache.

| Step | AntennaPod | Now in Android | Thunderbird |
|---|---:|---:|---:|
| Gradle resolving both classpaths, empty Gradle cache | 79.7 s | 125.2 s | 105.6 s |
| Cold metadata (empty cache) | 27.9 s, 43 MiB (61) | 36.8 s, 60 MiB (85) | 32.9 s, 91 MiB (130) |
| Files downloaded for metadata | 542 | 803 | 1,214 |
| Cold artifacts and AAR unpack | 2.6 s, 68 MiB (232) | 3.1 s, 58 MiB (283) | 3.2 s, 101 MiB (377) |
| Offline straight after the cold run | 115 ms | 167 ms | 219 ms |
| Warm, metadata only | 63 ms, 13 MiB | 83 ms, 18 MiB | 126 ms, 28 MiB |
| Warm, artifacts checked and unpacked | 123 ms, 23 MiB | 166 ms, 29 MiB | 219 ms, 43 MiB |
| Cold signature index | 1.3 s (77) | 5.1 s (293) | 3.3 s (265) |
| Cold pre-dex, two D8 processes of 512 MiB heap | 110 s (614) | 126 s (951) | 248 s (1,173) |
| Warm pre-dex | 158 ms | 224 ms | 275 ms |

Cold time is network time: metadata arrives in waves, one `curl --parallel` process per wave. Pre-dex runs once per library version and D8 build and is shared by every project.

The same runs on two cores (`taskset -c 0,1`):

| Step | Now in Android | Thunderbird |
|---|---:|---:|
| Cold metadata | 36.8 s, 59 MiB (85) | 33.6 s, 91 MiB (129) |
| Cold artifacts and AAR unpack | 3.3 s, 58 MiB (283) | 4.1 s, 101 MiB (378) |
| Warm, artifacts checked and unpacked | 180 ms, 29 MiB | 230 ms, 43 MiB |
| Cold pre-dex | 197 s (1,075) | 301 s (1,269) |

The older `deps resolve` operation, which a build with a `dependencies` block calls, against the previous resolver on one Hamcrest dependency:

| `deps resolve` | Before | After |
|---|---:|---:|
| Cold | 1.11 s | 0.67 s |
| Warm, median of 15 | 17.1 ms | 10.9 ms |
| Peak RSS | 3.8 MB | 3.8 MB |

## Building and measuring the native engine

The standalone build uses the [pinned Blood seed](https://github.com/jkindrix/blood/tree/3ceccbd2d0a57d43bf6d45a197fdc90d553eddf2) and its runtime sources on Linux x86-64. Set BLOOD_ROOT to that checkout and install LLVM and Clang 18. Run the following from the repository root.

```sh
perf/native.test.sh
perf/native.sh "$BLOOD_ROOT" native/analysis.blood build/analysis
RUNS=31 node perf/bench.cjs build/analysis
```

The helper builds the runtime IR once per output directory. The key covers the seed, runtime sources, and local ABI adapters. The adapters remove duplicate declarations and the runtime entry point, supply missing intrinsics and restore variadic POSIX signatures for Darwin arm64. One adapter, `locals.awk`, turns the tracked heap cell the seed emits for every local whose address is taken into a plain allocation and reads slice lengths inline. LLVM then removes the cells that never leave their frame, which is most of them. LLVM internalizes everything except main, removes unused code and runs O2 across modules. Clang links dispatch support from the upstream archive and strips unused sections and symbols. Use BS_EMIT_BC=1 or a .bc destination to stop before linking. Package only executables. The minimal seed release fallback lacks the FFI normalization required by multi-module workers.

Use Node 22 or newer for the measurements. Each analysis sample includes process creation, request and response pipes and exit. The fixture includes Java and XML editing, a 256 KiB comment, UTF-16 and malformed input checks, a 56-hit search, unsaved edits and 128 layout files. Three warmups precede each timed series. Pass additional executables to rotate their order each round. Every response must match the first executable byte for byte and pass a workload-specific check. The output includes file lengths, raw milliseconds, medians and nearest-rank p95. Pin to an available CPU with taskset for less scheduler noise.

## Direct Android builds

```sh
RUNS=3 node perf/builds.cjs build/builder /path/to/standard/Orbit
```

Use the standard Java Orbit project (com.example.orbit, Focus timer) with no custom tasks. Set JAVA_HOME, ANDROID_HOME and PATH for the Android toolchain. Use trusted fixtures only. The harness copies sources and Gradle descriptors to a disposable directory, runs the builder with an empty app/build, edits Focus timer to Focus clock for DEX reuse, then repeats the identical build for APK reuse. It checks cache messages, verifies signatures and alignment and inspects package identity and resources outside the timer. Each sample covers a complete native builder request. The first run can include signing key creation. These are separate from external Gradle timings.

## Packaged Linux comparison

`orbit.json` contains measured baselines from three launches per condition on one Ubuntu 24.04 x86-64 VM (four AMD EPYC 9V74 vCPUs, 31.3 GiB RAM). The studio series is the fresh rerun following the 0.2.0 measurements. The earlierStudio series preserves the original comparison with 0.1.0. For 0.1.0, warm startup comes from dedicated, frame-confirmed trials. Fresh launches measure startup and activity in the same trial. Each unpacked app size is a single observation. The desktop script compares against these saved runs. On different hardware, use the raw samples and remeasure local baselines before drawing comparisons.

Create the Java Orbit template with package `com.example.orbit`. Keep a standard copy for direct builds. For the matched Gradle comparison, use another copy with the same six files in `app/src` (5,575 bytes). The driver checks a combined source hash before running. The Gradle fixture uses Ubuntu's SDK 23, Build Tools 29.0.3 and OpenJDK 17 at the paths in `orbit.gradle`. Install the required tools independently. This is a small offline build without the Android Gradle Plugin. Use a separate debug-only keystore and an already available Gradle 8.9 installation and distribution zip.

```sh
export JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
export ANDROID_HOME=/usr/lib/android-sdk ANDROID_SDK_ROOT=/usr/lib/android-sdk
export PATH="$JAVA_HOME/bin:$PATH"
export GRADLE_USER_HOME=/path/to/benchmark-gradle-home
# Set ORBIT to a disposable Gradle fixture and ZIP to the local Gradle 8.9 bin zip.
cp perf/orbit.gradle "$ORBIT/app/build.gradle"
(
  cd "$ORBIT" || exit 1
  printf "rootProject.name = 'Orbit'\\ninclude ':app'\\n" > settings.gradle
  echo "plugins { id 'base' }" > build.gradle
  echo "sdk.dir=$ANDROID_HOME" > local.properties
  cat > gradle.properties <<PROPERTIES
org.gradle.java.home=$JAVA_HOME
org.gradle.jvmargs=-Xmx768m -Dfile.encoding=UTF-8
org.gradle.workers.max=2
org.gradle.caching=false
org.gradle.daemon=true
PROPERTIES
  gradle --offline wrapper --gradle-distribution-url "file://$ZIP" \
    --gradle-distribution-sha256-sum d725d707bfabd4dfdc958c624003b3c80accc03f7037b5122c4b1d0ef15cecab
  keytool -genkeypair -keystore ../debug.keystore -alias androiddebugkey -storepass android \
    -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname 'CN=Android Debug'
)
```

Use a private display with Xvfb, xdotool and Node 22. Export DEB with the Linux package path to also record archive size. The reference archive lengths are from the Google Linux tar.gz response (2026.2.3.7) and the 0.1.0 .deb on disk. Their compression and packaging formats differ. The initial pilot calibrates the package-line pixels using the fixed window size and fonts. Review the compressed XWD frames if changing fonts or display geometry. The baseline VM required `NO_SANDBOX=1` for the test launches. Only use that option for a trusted package and fixture in an isolated test environment.

```sh
node --test perf/bench.test.cjs
work=$(mktemp -d)
dpkg-deb -x "$DEB" "$work/app"
export DISPLAY=:139
Xvfb "$DISPLAY" -screen 0 1440x960x24 -nolisten tcp -noreset -fbdir "$work" &
server=$!
trap 'kill "$server"' EXIT
sleep 1
RUNS=3 node perf/desktop.cjs "$work/app" "$ORBIT" "$work/Xvfb_screen0" "$work/results"
```

- The driver warms Gradle, then launches a new process for every trial. Cold clears the IDE profile. Warm reuses it. OS file caches and Gradle stay warm. Studio retained first-run setup and cleared its IDE cache.
- Startup ends at the first detected Java package line after selecting MainActivity.java. Five matching rows, a second frame at least 40 ms later and editor text confirm the result. Screen polling is approximately every 15 ms. The original 0.1.0 cold runs used a saved frame check. Small differences can fall within polling noise.
- Indexing times cover different work. Bloodroid measures its initial Android resource index request including IPC. The 0.1.0 baseline used its local HTTP request. Studio diagnostics span the first scan start through the last index activity, including library work (27,540 files scanned cold). Timings can overlap startup.
- Warm trials settle for 20 s, focus the editor and rest for 2 s. Each 12 s measurement samples process-tree PSS once per second and divides CPU seconds by elapsed seconds (100% is one core). The activity window uses 120 arrow presses at 10 Hz and must end at Java line 41 in Bloodroid. Studio folds imports, so check actual movement in the screenshots. Shared services outside the tree are excluded.
- With the IDE still open, the driver runs `./gradlew --offline --console=plain clean :app:assembleDebug`, edits the string, then runs the same command without clean. It verifies both APKs outside the timer. The direct builder and Gradle execute different pipelines and are reported separately.
- Installed bytes come from `du -sb` of the extracted distribution, excluding the SDK, project and Gradle. Profile bytes include the cache subdirectory. The results directory contains raw records, frames and a summary. The signed percentage is 100 × (new median / baseline median − 1). A negative value means a reduction. With only three runs, p95 is the maximum.

### Repeating the Studio half

Use the official Linux distribution with SHA-256 f2f7667e61226e0550d41f3382cd3da68774464b99146d5daa2e744bfda9cad9. Extract it and keep active profiles on the same filesystem as the other IDE. Use the same display dimensions and an identical disposable Gradle Orbit copy. Place the standalone profile in a fresh HOME with XDG_CACHE_HOME, XDG_CONFIG_HOME and XDG_DATA_HOME under it. Copy bin/studio64.vmoptions to STUDIO_VM_OPTIONS, append -Duser.home with that HOME, and set the project's Gradle JVM to the same OpenJDK 17. Complete first-run configuration and Gradle sync outside the timer.

Launch bin/studio with the absolute project directory and MainActivity.java as its two arguments. Capture Date.now() and a monotonic start immediately before spawn. The Studio run used the same display.cjs helpers, with screen.calibrate(660,116) at the first Java line following a successful pilot. Move the disposable profile's cache aside before each cold run. Wait 32 s after the editor appears to capture late index activities. Retain the final cache for warm launches. Apply the warm protocol above, using x=882 and y=322 for editor focus. Save frames before and after activity to check cursor movement. The matched Gradle task runs from the same external environment in both cases.

Run the following on the per-project diagnostic folder below the profile's AndroidStudio2026.2.3 log directory. Supply the epoch milliseconds recorded at launch. Check idea.log for successful cold sync and scan counts. Save diagnostic snapshots before clearing any cache.


```sh
node perf/studio.cjs "$LOG_DIR/indexing-diagnostic/orbit.ID" "$LAUNCH_EPOCH_MS"
```

## Deployment

`perf/deploy.cjs` times real deployments through the router, the way the app drives them. It needs compiled workers in `build/`, and adb, a JDK and Android build tools on PATH. Use a disposable emulator or test phone only: every round uninstalls and reinstalls the benchmark package.

```sh
RUNS=5 node perf/deploy.cjs . /tmp/deploy-bench emulator-5554
```

Each round covers a first install, an unchanged Apply and Run, a code-only and a resource-only Apply, and a Run and Apply after a simulated Studio restart (a new session directory with the same data directory). The output separates build time from deployment time and reports the install and launch times, the number of installs and adb calls, the workers' peak memory and the app's PSS on the device. `BIG=100` adds a 100 MiB asset, and `LANGUAGE=kotlin KOTLIN=<toolchain dir>` measures the Kotlin starter.

Deployment time depends on what else the machine and the device are doing. To compare two checkouts, alternate them round by round rather than running one after the other, and compare the paired medians.

Medians on an Android 15 (API 35) x86-64 emulator with adb 37.0.3, Java starter (17 KB APK), 10 alternating pairs on a shared 4-core VM. Deployment is the total minus the build.

| Scenario | Deployment before | Deployment after | Installs | adb calls |
| --- | ---: | ---: | ---: | ---: |
| First install (Run) | 2,202 ms | 1,909 ms | 1 → 1 | 6 → 4 |
| Unchanged, app running (Apply) | 678 ms | 552 ms | 0 → 0 | 5 → 2 |
| Unchanged (Run) | 206 ms | 183 ms | 0 → 0 | 5 → 3 |
| Code-only change (Apply) | 3,064 ms | 2,726 ms | 2 → 1 | 11 → 4 |
| Resource-only change (Apply) | 2,927 ms | 2,721 ms | 2 → 1 | 11 → 4 |
| First Run after a Studio restart, unchanged | 2,917 ms | 348 ms | 1 → 0 | 6 → 3 |
| First Apply after a Studio restart, unchanged | 783 ms | 131 ms | 0 → 0 | 5 → 2 |
