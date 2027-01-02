# Native code: CMake, ndk-build and prefab, without Gradle

Studio compiles the C and C++ code of an app and its library modules itself.
The [module graph](module-builds.md) runs the project's own `CMakeLists.txt`
or `Android.mk` with the NDK the project asks for, and puts the libraries in
the APK as the Android plugin does. Gradle does not run.

The NDK and CMake are large, so Studio never downloads them by itself. When a
build needs one that is missing it stops and says which. Open **Setup** and
install **Native code (NDK and CMake)**: it offers the exact versions the
open project asks for, or the defaults of its Android plugin.

![Setup offers the NDK and CMake versions of the open project](images/setup/native-code.png)

## What it reads

| Setting | Effect |
| --- | --- |
| `externalNativeBuild { cmake { path, version } }` | Builds with CMake and Ninja |
| `externalNativeBuild { ndkBuild { path } }` | Builds with `ndk-build` |
| `arguments`, `cFlags`, `cppFlags`, `targets` | In `defaultConfig`, the flavor and the build type, in that order |
| `ndkVersion`, `ndkPath` | The NDK. Without one, the default of the project's Android plugin |
| `ndk { abiFilters }`, `externalNativeBuild { … { abiFilters } }` | The ABIs that are built and packed |
| `buildFeatures { prefab }` | Native libraries of AARs and of other modules, for `find_package` and `import-module` |
| `buildFeatures { prefabPublishing }`, `prefab { }` | What a library module offers to the modules above it |
| `packaging { jniLibs { … } }` | `useLegacyPackaging`, `pickFirsts`, `excludes`, `keepDebugSymbols` |
| `src/*/jniLibs`, `src/main/shaders` | Prebuilt libraries, and GLSL compiled to SPIR-V assets |

A run or a device test builds only the ABI that device would use: the first of
its list that the app offers. **Build** builds all of them.

## What runs again

CMake configures once per module and ABI. Ninja decides what to compile after
that, so an edit in one source file compiles that file and links once. CMake
runs again only when its arguments, the toolchain or a prefab package
changes, or when Ninja finds that a `CMakeLists.txt` changed. A build with no
native change reads the saved file list and starts no tool at all.

Ninja and `make` get the number of cores this process may use (`taskset` and
container limits count), and one ABI is built after the other, because Ninja
already uses every core. CMake, Ninja and the compilers are children of the
build and end with it. Nothing stays in memory.

Compile errors are shown with their file, line and column, and the last good
APK stays in place.

## Packaging

Libraries are stripped of debug information with the NDK's `llvm-strip`.
With a minimum SDK of 23 or higher they are stored without compression on
16 KB pages, so Android maps them from the APK. Below 23, or with
`useLegacyPackaging`, they are compressed and unpacked at install. Two
different files for one path stop the build with both origins, unless
`pickFirsts` names the path. `libc++_shared.so` is added when something in the
APK links it.

State is kept in the Studio data directory under
`forge-graph/<project>/<module>/cxx`, and nothing is written to `.cxx` or
`build` in the project apart from the APK.

## Measured

These development measurements predate the v0.4.0 candidate. See
[performance](../perf/README.md#v040) for the candidate measurements.

`:hello-jniCallback` of ndk-samples on 2 cores with 4 GB, 1 January 2027. Time and peak memory of the whole process tree. Studio ran three rounds and Gradle two, on a shared machine, so the ranges are wide.

| | Studio | Gradle, no daemon | Gradle, warm daemon |
| --- | --- | --- | --- |
| Clean, all ABIs | 16.6–67.0 s, 429 MiB | 42.1–78.5 s, 1,928 MiB | not measured |
| After an edit of one file | 1.6–5.5 s, 45 MiB | 21.9–35.2 s, 793 MiB | 4.5–5.6 s, holds 0.7–1.1 GiB afterwards |
| Unchanged | 0.1–0.3 s | not measured | not measured |

### NDK worker comparison on 2 January 2027

The earlier PR workers and the Anomaly Blood 0.0.30 workers built
`:hello-jniCallback:app` for five ABIs. Each clean run started with an empty
app build directory in the Studio cache and prepared dependency DEX files.
All four signed APKs had the same SHA-256 digest. Cached rows give the
median time and maximum process-tree RSS of three runs after a warm-up.

| Build | Earlier workers | Anomaly Blood 0.0.30 |
| --- | ---: | ---: |
| Clean, 4 cores | 11,593 ms, 476.2 MiB | 11,659 ms, 424.9 MiB |
| Clean, 2 cores and 4 GiB | 12,582 ms, 499.5 MiB | 12,201 ms, 472.1 MiB |
| Cached, 4 cores | 50 ms, 10.7 MiB | 42 ms, 7.9 MiB |
| Cached, 2 cores and 4 GiB | 49 ms, 10.4 MiB | 42 ms, 7.9 MiB |

Dependency preparation can dominate the first build. Before both caches
were warm, one four-core run of the new worker took 40.9 s, including
29.6 s in dependency resolution. That run peaked at 580 MiB.

### Module graph comparison on 2 January 2027

The four-module fixture in `perf/forge/graph.cjs` used the same inputs on
main (`f285298`) and the Anomaly Blood 0.0.30 build (`3348924`). Each
cell shows elapsed time in milliseconds and peak process-tree RSS in MiB.
The unchanged build ended before the first 25 ms memory sample.

| Build | Main, 4 cores | PR, 4 cores | Main, 2 cores and 4 GiB | PR, 2 cores and 4 GiB |
| --- | ---: | ---: | ---: | ---: |
| Clean | 9,351 / 461 | 9,462 / 440 | 10,669 / 325 | 10,555 / 336 |
| Unchanged | 11 / — | 6 / — | 10 / — | 5 / — |
| String edit | 507 / 56 | 389 / 55 | 425 / 56 | 412 / 55 |
| Leaf method edit | 1,193 / 110 | 1,158 / 110 | 1,328 / 111 | 1,369 / 110 |
| App method edit | 3,560 / 313 | 3,634 / 314 | 3,920 / 278 | 4,016 / 304 |
| Leaf ABI change | 8,454 / 313 | 8,488 / 325 | 8,883 / 254 | 8,974 / 248 |

Each profile ran once after warming dependencies. The two-core app edit
was repeated three more times because the initial peak differed by 38 MiB.
Its cells show the median time and maximum peak over those four edits.
Both versions rebuilt one node per edit. The PR took 96 ms longer at the
median and used 26 MiB more at peak on this workload.

Six more alternating pairs narrowed the difference to 3.5 ms faster and
3 MiB more at peak. The Kotlin compiler accounted for most of the memory
at every peak. When Linux CPU affinity confirms one or two available CPUs,
the Kotlin JVM starts with a 32 MiB heap, uses serial garbage collection
and compiles hot methods sooner. The maximum heap stays at 512 MiB.
If affinity is unavailable, Kotlin keeps its usual JVM settings.
`BS_FORGE_JOBS` and the two-job fallback affect scheduling only.

After warming each build separately, six alternating pairs of app edits
gave these results on two cores with 4 GiB. Every edit rebuilt one of
six nodes and the benchmark verified each APK's reported SHA-256 digest.

| App method edit | Main | Updated PR |
| --- | ---: | ---: |
| Median wall time | 3,864 ms | 3,802 ms |
| Median Kotlin compile | 2,597 ms | 2,533 ms |
| Maximum process-tree RSS | 302 MiB | 227 MiB |

## Checks

```sh
node --test tests/native-build.test.cjs
BS_GRAPH_APK=1 node --test tests/native-build.test.cjs    # builds with CMake and ndk-build
```

The ndk-samples comparison used Gradle-built APKs for `endless-tunnel`,
`native-audio`, `teapots:classic-teapot` and `unit-test`. The library paths
and ABIs matched. All 19 libraries matched byte for byte after removing
symbols and build IDs with the NDK's `llvm-objcopy`.
