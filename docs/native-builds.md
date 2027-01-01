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

`:hello-jniCallback` of ndk-samples on 2 cores with 4 GB, 1 January 2027. Time and peak memory of the whole process tree. Studio ran three rounds and Gradle two, on a shared machine, so the ranges are wide.

| | Studio | Gradle, no daemon | Gradle, warm daemon |
| --- | --- | --- | --- |
| Clean, all ABIs | 16.6–67.0 s, 429 MiB | 42.1–78.5 s, 1,928 MiB | not measured |
| After an edit of one file | 1.6–5.5 s, 45 MiB | 21.9–35.2 s, 793 MiB | 4.5–5.6 s, holds 0.7–1.1 GiB afterwards |
| Unchanged | 0.1–0.3 s | not measured | not measured |

## Checks

```sh
node --test tests/native-build.test.cjs
BS_GRAPH_APK=1 node --test tests/native-build.test.cjs    # builds with CMake and ndk-build
```
