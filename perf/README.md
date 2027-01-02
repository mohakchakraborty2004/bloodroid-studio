# Native performance

## v0.4.0

### Full project reads on Linux

The [`fd24374` integration build](https://github.com/mohakchakraborty2004/bloodroid-studio/tree/fd243743283d5e4755468c7a7f56dbd138b48b33)
read all modules in the three snapshots below. The table shows the median
wall time and the median of the worker's peak resident memory over nine
fresh processes after one warm-up per project. Each request returned the
full model with `ok: true` and `cached: false`. These measurements cover
reading project files only. They exclude Electron startup, dependency
downloads, compilation and running the app.

| Project and input revision | Modules | 4 vCPU, ms | Peak MiB | 2 vCPU, ms | Peak MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| [AntennaPod](https://github.com/AntennaPod/AntennaPod/tree/6ab1c20ccdea02c196f4aa0b65af4cf9487e52f0) | 38 | 22.175 | 4.520 | 21.908 | 4.457 |
| [Now in Android](https://github.com/android/nowinandroid/tree/2982e63cb691ad49cd009aab43dc206fee6699c2) | 36 | 23.623 | 3.824 | 23.293 | 3.824 |
| [Thunderbird](https://github.com/thunderbird/thunderbird-android/tree/fb74f0127de26d34b8ce0ea5897ed500ec32c389) | 154 | 117.663 | 7.449 | 117.285 | 7.449 |

Both profiles used the same Ubuntu 24.04 x86-64 VM with AMD EPYC 9V74
vCPUs. The four-CPU scope had no additional memory cap. The constrained
scope used CPUs 0 and 1, 4 GiB RAM and no swap. OS file caches stayed
warm. The measured runs alternated order with a reference worker whose
model output differed. Differences between the two profiles on this one
host are too small to infer a hardware advantage.

A second set of nine uncached reads after warm-up produced the following
medians, in the same project order. On four CPUs they were 22.133,
23.538 and 117.658 ms. On two CPUs they were 22.027, 23.362 and
117.006 ms. The READMEs use the four-CPU column of the table above.

### Repeat a full read

Use the [Linux build instructions](../docs/electron.md) at the revision
above with Anomaly Blood v0.0.30. The tested `build/model` SHA-256 was
`eda01fa96473cdeba2fd192489272115a9a9b7956dd8892ae49b3d0cfab4434f`.
Record your own digest with `sha256sum build/model`. Use a fresh copy of
each linked project without `gradlew`, `gradlew.bat` or the JAR and
properties in `gradle/wrapper/`. Leave the build scripts intact.

Save the following as `read-model.py` outside the checkout. Run it from
the Studio repository root with Python 3 and GNU time. This repeats the
candidate side of the experiment. The timer includes launching GNU time,
worker startup, pipe I/O and exit. Setup and JSON validation are outside
the timed region.

```python
import json, os, statistics, subprocess, sys, tempfile, time
from pathlib import Path

project = Path(sys.argv[1]).resolve(strict=True)
app = Path.cwd()
samples = []
with tempfile.TemporaryDirectory() as base:
    root = Path(base)
    for name in ("home", "tmp", "tools/bin"):
        (root / name).mkdir(parents=True)
    for trial in range(10):
        for kind in ("data", "session"):
            (root / kind / str(trial)).mkdir(mode=0o700, parents=True)
        env = dict(PATH="/usr/bin:/bin", LANG="en_US.UTF-8", HOME=root / "home",
                   JAVA_HOME=root / "tools", TMPDIR=root / "tmp", BS_OS="linux",
                   BS_ARCH="x64", BS_APP=app, BS_BIN=app / "build", BS_KEY="window",
                   BS_PROJECT=project, BS_SESSION=root / "session" / str(trial),
                   BS_DATA=root / "data" / str(trial))
        cmd = ["/usr/bin/time", "-f", "%M", "-o", root / "rss",
               app / "build/model", "read"]
        start = time.perf_counter_ns()
        run = subprocess.run(cmd, cwd=root, env=env, capture_output=True,
                             input=b'{"full":true}', timeout=25, check=True)
        ms = (time.perf_counter_ns() - start) / 1e6
        model = json.loads(run.stdout)
        assert model["ok"] and not model["cached"] and model["state"] == "native"
        if trial:
            samples.append((ms, int((root / "rss").read_text()) / 1024))
print(len(model["modules"]), "modules", samples)
print("Medians (ms, MiB)", *[statistics.median(col) for col in zip(*samples)])
```

On a systemd host with cgroup v2 and delegated CPU and memory controls,
substitute your script and project paths and repeat for each snapshot.

```sh
python3 /path/to/read-model.py /path/to/AntennaPod
systemd-run --user --scope -p MemoryMax=4G -p MemorySwapMax=0 -p AllowedCPUs=0,1 \
  taskset -c 0,1 python3 /path/to/read-model.py /path/to/AntennaPod
```

### Opening AntennaPod in the desktop app

In a separate headless Electron check at the same revision, the timer
started before creating the systemd scope and stopped when the editor
reported **Ready**. Each launch used a fresh copy of the AntennaPod
snapshot, a clean home, profile and Studio data directory, JDK 21 and
Android platform 36. No build ran. The harness attached through the
Chromium debugging protocol and disabled the sandbox in its isolated
test environment. Keep the sandbox enabled for normal use.

| Linux scope | Open times, ms | Idle PSS, KiB |
| --- | ---: | ---: |
| 4 vCPU, 7 GiB | 731, 735 | 260,572 and 261,535 |
| 2 vCPU, 4 GiB, no swap | 847, 867 | 259,823 and 259,404 |

After 20 seconds to settle, the harness took ten one-second readings.
The median anonymous plus shared memory in the cgroup was 171 MiB in
each run. That excludes file-backed pages. After 30 seconds it summed `Pss` from
`/proc/<pid>/smaps_rollup` for the scope's processes. This includes
each process's proportional share of shared pages. The two samples per
profile describe a development build with warm OS caches. They do not
establish packaged startup performance or a minimum RAM requirement.

### First source index

The same Linux host ran seven rounds per project and profile after one
warm-up, alternating execution order with saved 0.3.2 workers. Both
workers returned matching results after normalizing temporary paths,
identifiers and timing fields. The table reports median wall time in ms.

| Project | 4 vCPU, 0.3.2 | 4 vCPU, fd24374 | 2 vCPU, 0.3.2 | 2 vCPU, fd24374 |
| --- | ---: | ---: | ---: | ---: |
| AntennaPod | 330.2 | 156.6 | 330.1 | 156.3 |
| Thunderbird | 1,316.1 | 660.0 | 1,317.9 | 662.1 |

For each first index, start with empty `BS_SESSION` and `BS_DATA`
directories and the same project copies as for full reads. The harness
used JDK 21, the Android SDK and `BS_KEY=perf`. Send `{}` to
`build/analysis index` from the repository root. While the JSON response
has `pending` set, repeat that request with the same directories.
Sum the wall times of **all** processes in a round, including startup
and pipe I/O, then take the median across rounds. The candidate needed
one request for AntennaPod and three for Thunderbird. The OS file cache
was warm. The bundled [analysis harness](bench.cjs) uses a smaller fixture.

### Kotlin edits

On the two-CPU profile, a six-module fixture warmed up with one full
build per worker. Six alternating pairs of edits to a method body in
`MainActivity.kt` rebuilt just the app. Median wall time was 3,838.5 ms
at `fd24374` and 3,853.5 ms at `f285298`. The largest observed sum of
process RSS during those edits was 228 MiB and 336 MiB respectively.
Sampling every 25 ms covered the builder and its tools, excluded Studio
and could count shared pages more than once. The small time difference
does not establish a consistent speedup.

The run used JDK 17, platform 35, Build Tools 36.0.0, Kotlin 2.1.21 and
R8 8.7.18. The paired runner was local to the test host. For a related
reproducible workload, configure the [graph APK environment](../tests/README.md)
and run the [graph harness](forge/graph.cjs) on its bundled fixture.
It includes several edit types and uses a different project.

```sh
node perf/forge/graph.cjs "$(mktemp -d)" 6
```

### AntennaPod release build

One traced session on four vCPUs with a 7 GiB limit built a signed
`playRelease` APK, then an Android App Bundle using the same project
state. **Each row is one observation.** The APK needed an R8 retry.
Both outputs passed signature verification.

| Output | Wall seconds | CPU seconds | Peak anon + shmem, MiB | Peak sampled PSS, MiB | Studio bytes | Gradle reference bytes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| APK | 311.7 | 482.4 | 1,380 | 1,547.5 | 9,739,673 | 9,752,555 |
| AAB | 170.2 | 242.9 | 1,345 | 1,513.8 | 12,132,072 | 12,357,772 |

Use the AntennaPod revision above without build outputs, JDK 21,
platform 36 and Build Tools 36.0.0. Configure a disposable test key
using the [signing guide](../docs/release-builds.md). Prepopulate
Maven, AAR and manifest merger caches and allow network access. Select
`playRelease`, then choose **Build** and **Build App Bundle** in sequence.
Time each action through completion. The test sampled anonymous and
shared memory for the entire Studio cgroup every 150 ms. It sampled
proportional set size every second and at new memory peaks. File-backed
pages contribute to PSS. Neither metric sets a hardware requirement.

No Gradle launch was observed during the traced APK and bundle builds.
Studio used Android build tools and skipped `lintVital`. This run did
not test NDK compilation. The reference used a different SDK platform
(37 versus 36). The bundle was 1.826% smaller than the reference,
outside the [comparison tool's](forge/release-compare.cjs) default 1%
tolerance. These results do not establish equivalent artifacts.


### Short requests and regressions

A separate Linux check timed one short request to each of the 19 workers
on both profiles. It alternated the candidate and a saved reference,
discarded one warm-up per worker and took 15 samples per side. Each run
used empty session and data directories, a project containing only
`Example.java` with `class Example {}`, no SDK or JDK and a disabled adb.
The candidate's median wall time was higher for 16 of 19 workers and
median peak RSS was higher for 18 of 19 on **each** profile. For example,
`workspace info` with `{}` on four CPUs took 1.154 ms and 2,016 KiB,
compared with 1.119 ms and 1,680 KiB for the reference.

These probes include startup and some error paths. Several responses
differed and the tester used a separate reference binary. The totals
describe these samples only. They cannot predict a full build or an
interactive session.

### Other workloads

The following repository harnesses use different fixtures and sampling
rules from the project reads above.


#### Analysis worker

Use the [Linux source build instructions](../docs/electron.md). From the root
of the same checkout, build the analysis worker and run the bundled fixture.

```sh
sh packaging/toolchain.sh
sh build.sh analysis
sha256sum build/analysis
RUNS=31 node perf/bench.cjs build/analysis
```

The [harness](bench.cjs) creates temporary files. Each request starts a fresh
process and includes pipe I/O and exit. After three warmups per workload it
reports 31 samples in milliseconds, their median and nearest-rank p95. The
first index clears both session and persisted index state. The cached index
reuses it. The harness checks each workload and requires byte-identical
responses across rounds. Keep the JSON, worker digest and
`build/toolchain.txt` together when comparing runs.

#### Java starter

Use Linux x86-64, Node 22.12+, GNU time, JDK 17 and the Android tools.
For the Ubuntu 24.04 starter, use the API 23 platform, Debian build tools
(including `dx`), `aapt`, `apksigner` and `zipalign`. Start in the repository
root with [the native workers built](../docs/electron.md). Use a disposable
home so no personal signing keys or caches enter the test.

```sh
(
  set -eu
  scratch=$(mktemp -d)
  trap 'rm -rf "$scratch"' EXIT
  export HOME="$scratch" JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64
  export ANDROID_HOME=/usr/lib/android-sdk
  export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/debian:$PATH"
  export BS_APP="$PWD"
  printf '{"root":"%s/Orbit","name":"Orbit","package":"com.example.orbit","language":"java"}\n' "$scratch" |
    build/builder create
  RUNS=11 node perf/model.cjs "$scratch/Orbit"
  RUNS=3 node perf/builds.cjs build/builder "$scratch/Orbit"
)
```

[The reader benchmark](model.cjs) times a full read with a fresh data
directory and then a cached summary request in each round. It checks the
cache flags and reports median wall times and the highest first-read RSS.
OS caches remain warm. The two requests return different amounts of data.

[The APK benchmark](builds.cjs) checks the Orbit source hash, copies the
project and builds it three times per trial. The first step removes
`app/build` but retains the worker data directory across trials. The second
changes “Focus timer” to “Focus clock” and requires a DEX cache hit. The
last requires an APK cache hit. Outside the timer, the script checks the
signature, alignment, package ID and text in all nine APKs. Signing key
creation can affect the first trial.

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

These are the published means from five interleaved rounds on a shared Ubuntu 24.04 VM with four AMD EPYC 9V74 vCPUs and 31 GiB of RAM, measured on 2027-01-01. Each run had a 4 GiB memory cap. The workloads were Studio's generated Kotlin and Java sample apps. The 0.3.1 baseline includes apply-on-save and QR pairing. [Published release notes](https://github.com/mohakchakraborty2004/bloodroid-studio/releases/tag/v0.3.2).

### Four CPU cores

| Build | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin app: rebuild after a code edit | 5.43 s | 4.03 s |
| Kotlin app: clean build | 5.41 s | 4.32 s |
| Kotlin app: first build of a new project | 9.21 s | 8.39 s |
| Kotlin app: rebuild after an XML edit | 914 ms | 403 ms |
| Kotlin app: nothing changed | 99 ms | 13 ms |
| Java app: rebuild after a code edit | 1.37 s | 1.16 s |
| Java app: clean build | 1.41 s | 1.38 s |
| Java app: rebuild after an XML edit | 572 ms | 327 ms |
| Java app: nothing changed | 55 ms | 12 ms |
| Peak memory of the build tools, Kotlin edit | 270 MiB | 246 MiB |
| Peak memory of the build tools, Java edit | 99 MiB | 100 MiB |
| Build tools left in memory after a build | 0 MiB | 0 MiB |
| Idle memory of the app with a project open | 238.5 MiB | 238.7 MiB |

### Two CPU cores

| Build | 0.3.1 | 0.3.2 |
| --- | ---: | ---: |
| Kotlin app: rebuild after a code edit | 5.72 s | 4.03 s |
| Kotlin app: clean build | 5.78 s | 4.38 s |
| Kotlin app: first build of a new project | 10.40 s | 9.20 s |
| Kotlin app: rebuild after an XML edit | 904 ms | 405 ms |
| Kotlin app: nothing changed | 97 ms | 13 ms |
| Java app: rebuild after a code edit | 1.42 s | 1.23 s |
| Java app: clean build | 1.48 s | 1.46 s |
| Java app: rebuild after an XML edit | 576 ms | 326 ms |
| Java app: nothing changed | 55 ms | 12 ms |
| Peak memory of the build tools, Kotlin edit | 284 MiB | 245 MiB |
| Peak memory of the build tools, Java edit | 106 MiB | 106 MiB |
| Build tools left in memory after a build | 0 MiB | 0 MiB |
| Idle memory of the app with a project open | 238.9 MiB | 239.5 MiB |

### Kotlin compiler class archive

Setup prepares the archive after installing a component. This took about 18 s and 670 MiB once. Setup skips archive creation when less than 2 GiB is free. After an update to Studio, the JDK or Kotlin, the archive is unavailable until Setup installs another component. Builds continue to work during that interval.

| Kotlin app, four cores | 0.3.1 | 0.3.2 with the archive | 0.3.2 without it |
| --- | ---: | ---: | ---: |
| First build of a new project | 9.21 s | 8.39 s | **9.89 s** |
| Clean build | 5.41 s | 4.32 s | 5.38 s |
| Rebuild after a code edit | 5.43 s | 4.03 s | 4.93 s |

On two cores, the first build of a new Kotlin project without the archive took 10.59 s, compared with 10.40 s in 0.3.1. The delay affects the first build of each new project while the archive is unavailable.

Java build-tool peak memory stayed within run-to-run variation. Idle memory was measured over 13 alternating launches per version. The differences of 0.2 MiB on four cores and 0.6 MiB on two cores were within the roughly 3 MiB spread of individual launches. Startup to a ready window took 268 ms in 0.3.1 and 269 ms in 0.3.2. These measurements describe sample apps on one VM. [Release verification and limitations](../docs/verification.md#032).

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

On Linux x86-64, install Clang 18. The build verifies the official
[Anomaly Blood 0.0.30 release](https://github.com/anomalyco/blood/releases/tag/v0.0.30) and uses a generic CPU target.
Run from the repository root.

```sh
npm run check:native
sh build.sh analysis
RUNS=31 node perf/bench.cjs build/analysis
```

To reuse a local release, set `ANOMALY_BLOOD_ROOT` to its unpacked directory.
Record `build/toolchain.txt` alongside measurements to identify the compiler
and worker checksums.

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
