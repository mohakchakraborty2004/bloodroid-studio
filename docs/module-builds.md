# Module builds: apps with library modules, without Gradle

Studio uses the [project model](project-model.md) to build supported
single-app and multi-module projects directly. A project wrapper can stay
in place. The build log identifies the module graph.

Each module is one node of a graph. Sources, the generated `R` class and the
compile classpath go in. Classes, an ABI signature and one DEX archive come
out. Two more nodes hold the `R` classes of modules and libraries, and all
external libraries.

## What it builds

- One `com.android.application` module and the `com.android.library`,
  Kotlin JVM and Java library modules it reaches through `project(...)`
  dependencies. The app is `:app`, or the only application module.
- Java and Kotlin sources in `src/main/java`, `src/main/kotlin` and the
  `debug` source set, resources, manifests and assets of every module.
- Build types and flavor combinations from the project model. A library module follows the build type and flavors the app uses.
  The source sets, dependencies, `resValue`s, `BuildConfig` fields,
  placeholders and suffixes of each are taken. Release variants and App
  Bundles are described in [Release builds](release-builds.md).
- Java resources in `src/<set>/resources`.
- View binding. Each layout gets the class Gradle generates, with the same
  text: nullable fields for views missing from a configuration, `<include>`
  and `<merge>` layouts, and `tools:viewBindingIgnore`.
- Java annotation processors (`annotationProcessor`). They resolve apart
  from the app's classpath and run inside the same `javac` process as the
  module's compile. A dependency that only carries annotations starts no
  processing.
- Native code with CMake and `ndk-build`, prefab packages, ABI filters,
  prebuilt libraries and those of Android libraries. See [Native
  code](native-builds.md).
- Kotlin with the compiler version the project names, its compiler options
  (`freeCompilerArgs`, `optIn`, language version) and the Compose,
  serialization and parcelize compiler plugins. The Compose stability file
  and feature flags are followed.
- Symbol processors (`ksp`), such as Room, Moshi and Hilt. They run in KSP's
  own process with at most 1 GiB of heap, before the module compiles. With
  the Hilt plugin, each entry point then gets its generated base class, as
  Gradle's transform does.
- Core library desugaring. Each library is rewritten once and kept, and the
  desugared Java library is one more DEX file.
- Protobuf sources, Java and Kotlin, with the `protoc` version the project
  names. It is downloaded once from Maven Central and checked against the
  published checksum.
- The resources that the Google Services, Crashlytics and OSS licences
  plugins add to a debug build.
- Files in `src/main/resources`.
- Maven dependencies of every module, including Android libraries, through
  the [native resolver](dependencies.md). Resources and manifests go through
  [aapt2 and the manifest merger](android-resources.md).
- A minimum SDK of 21 or higher, and the Java level the
  build files ask for.

The same graph compiles the [tests](tests.md) of a module.

### When the graph cannot build a module

The graph handles AIDL with the SDK's `aidl` tool and supports
[release desugaring](release-builds.md#java-library-desugaring-and-licences).
The graph stops for custom source sets in the selected variant, data
binding, RenderScript, ML model binding, Compose without the Kotlin Compose
plugin, and Protobuf compiler plugins such as gRPC. It also rejects packaging
rules that merge files, file dependencies, and unsupported processors or
plugins. The [Kotlin compiler helper](kotlin-builds.md) accepts kapt inputs,
but the module graph rejects `kapt` dependencies. Check for unread modules
and for a Java language level newer than the configured JDK. Click the model
summary to see the affected modules in the Build panel.

The [build selection guide](android-build.md#how-studio-chooses-a-build)
explains the generated starter path. The builder reports unsupported
features without invoking Gradle. Setting `BS_FORGE_GRAPH=0` disables
the custom debug graph.

## What runs again

A node runs when its key changes. The key is text, not a hash of everything:

| Node | Key |
| --- | --- |
| Module | SHA-256 of each source file, the compile classpath, the Java level, the tools, the names in the `R` classes it can see, and the **ABI signature** of each module it compiles against |
| App | The same, and the resource IDs, because the app's `R` fields are constants |
| R classes | The generated `R` sources of modules and libraries |
| Libraries | The runtime classpath and the per-library DEX archives |

The ABI signature of a module is a SHA-256 over what a dependent can observe
in its classes: public and protected classes and members with their generic
signatures and Kotlin metadata (the [signature index](dependencies.md)),
compile-time constants, declared exceptions, package-visible members, and
every byte of a class from a Kotlin file that declares `inline` functions.
Method bodies are not part of it.

So an edit inside a method body compiles one module. The modules above it
find the same signature in their key and are not compiled: the log says
`:feature · not recompiled. The ABI of its dependencies is unchanged.` A
changed signature compiles the modules that can see it, and stops again at
the first one whose own signature stays the same.

`api` and `implementation` decide what a module can see. A module compiles
against its direct project dependencies and against what those export with
`api`. An `implementation` dependency of a dependency is not on its
classpath, so a change there never compiles it.

Library modules compile against `R` fields that are not constants, as in
Gradle. Their classes hold no resource ID, so a changed ID compiles only the
small `R` node and the app. A changed string value compiles nothing.

## Parallel work and memory

Nodes run in dependency order. Each runs in its own short-lived worker
process (`builder module`), which starts the Kotlin compiler, `javac` and D8
one after the other. The scheduler starts another node only when both hold:

- fewer nodes run than this process has cores (`taskset` and container
  limits count), and
- the jobs fit in the memory for jobs. A Kotlin module counts as 768 MiB,
  one with symbol processors as 1280 MiB, a Java module or the `R` classes as
  384 MiB, the libraries as 640 MiB.

The memory for jobs is what the system reports as available, inside every
cgroup limit that applies, less 512 MiB for the editor and the system. On a
machine with 8 GiB or less it is at most 1536 MiB, so two Kotlin modules
never compile at once there. One node always runs. The log reports what was
used: `at most 2 at once (2 cores, 1536 MiB for jobs)`.

`BS_FORGE_JOBS` sets the number of cores and `BS_FORGE_MEM_MB` the memory
for jobs. No process stays after the build except the [build
helper](build-helper.md), which signs the APK and exits when idle.

When a module fails to compile, nothing new starts, the nodes that are
running finish and keep their results, and the build returns that module's
compiler output. The last good APK stays in place.

### Compiler start

Every module starts its own kotlinc, javac and D8, and for a small module
most of that time is the JVM loading the tool. Setup leaves an archive of
each tool's classes (class data sharing) in `forge-graph/cds` in the Studio
data directory, and module builds map it: a small Kotlin module compiles in
about 0.9 s instead of 2 s and uses about 60 MiB less memory.

Writing the archives takes about 8 s and up to 650 MiB, far more than a
build, so a build never writes one. Setup does it when tools are installed
or updated, through `builder forge-archive`, and skips it when under 2 GiB of
memory is free. Without archives a build works the same, only slower. The
archives take about 115 MiB of disk and are named by the JDK and the tool's
JARs, so a changed tool is not mapped from an old archive.
`BS_FORGE_ARCHIVE=0` turns this off. It needs JDK 13 or newer.

## Packaging

Every module keeps its own compressed DEX archive. Packaging copies the
entries of those archives into the APK as `classes.dex`, `classes2.dex` and
so on: the app first, then modules, the `R` classes and the libraries. There
is no merge step, so an edit in one module rewrites only that module's DEX.
The libraries are merged into one archive once, from the per-library DEX
files the resolver keeps, until a dependency changes.

Files that Gradle packages as Java resources are included:
`kotlin_builtins`, version markers and `META-INF/services`, whose
entries are joined. Kotlin module files are left out, as in Gradle, and so
are the licence and notice files Gradle leaves out by default and the files
the app's `packaging { resources { excludes } }` names. Assets come from the app, then modules, then libraries,
and the first copy of a path wins.

## State

Everything is kept in `$BS_DATA/forge-graph/<project>`: the resolver's
answer per module, linked resources, and per module its classes, ABI
signature, key and DEX archive. Remove the directory to build from scratch.
An unchanged project returns the existing APK after comparing one digest of
every input (`APK cache hit`).

## Checks

```sh
node --test tests/forge-graph.test.cjs
BS_GRAPH_APK=1 node --test tests/forge-graph.test.cjs     # builds a real APK
node perf/forge/graph.cjs /path/to/scratch 3
node perf/forge/apk-compare.cjs OUR.apk GRADLE.apk
```

`graph.cjs` times a clean build, an unchanged build, a string edit, a body
edit in a leaf module, an edit in the app and an ABI change in a leaf module,
with the peak memory of the whole process tree. `apk-compare.cjs` compares
packaged files, classes, the merged manifest and the resource table with a
Gradle build of the same sources.

## Measured

The following development runs used the environments described for each
project. For measurements on a specific v0.4.0 revision, see the
[performance guide](../perf/README.md#v040).

A shared 4-core VM, JDK 17, Kotlin 2.1.21, every run under `MemoryMax=4G`,
the low-end runs also pinned to 2 cores. Medians of 3 rounds. Peak memory is
the resident memory of the builder and everything it started, summed; pages
of a class archive that two compilers map at once are counted twice.

Four modules (app and a Kotlin library in Kotlin, one Kotlin JVM library, one
Java Android library; 6 graph nodes):

| Build | 2 cores | 2 cores, no archives | 4 cores | Gradle 8.9, warm daemon, 2 cores |
| --- | --- | --- | --- | --- |
| Clean | 6.9 s, 430 MiB | 11.1 s, 359 MiB | 5.3 s, 392 MiB | 3.2 to 4.4 s |
| Unchanged | 10 ms | 10 ms | 10 ms | 1.1 to 1.6 s |
| String edit | 218 ms, 62 MiB | 216 ms, 61 MiB | 209 ms, 63 MiB | not measured |
| Body edit in a leaf module | 1.05 s, 95 MiB | 1.4 s, 111 MiB | 1.0 s, 98 MiB | 1.3 to 1.7 s |
| Body edit in the app | 2.5 s, 264 MiB | 4.1 s, 268 MiB | 2.3 s, 252 MiB | 1.7 to 2.0 s |
| ABI change in a leaf module | 5.0 s, 266 MiB | 9.4 s, 271 MiB | 4.5 s, 253 MiB | 2.5 to 2.7 s |

The Gradle daemon and its Kotlin daemon held 1.1 to 1.9 GiB between those
builds, and the first build that starts them took 27 s; a Gradle build
without a daemon took 46 s. The module graph keeps nothing in memory between
builds apart from the build helper (about 50 MiB, for two minutes). A warm
Gradle daemon still compiles faster, because every module here starts its
compilers cold.

An app over 24 Kotlin Android libraries of 12 classes each (27 graph nodes),
2 cores: clean 48.7 s with a peak of 588 MiB and 2 compilers at once;
unchanged 25 ms; a body edit in a bottom module 2.3 s (4 dependents kept by
their unchanged ABI); an ABI change there 10.5 s (5 nodes); a string edit
188 ms.

Setup's archive step took 7.5 s and peaked at 600 to 635 MiB.

On the 4-module sample and the same sample with AppCompat, Material and
okio, the APK has the classes, packaged files and resource table of Gradle's
APK for the same sources (1,414 and 6,792 classes). The differences: Gradle
adds `META-INF/com/android/build/gradle/app-metadata.properties`; DEX files
are per module instead of merged (6 against 4); and three `meta-data`
entries of the AndroidX startup provider come in another order. The second
APK installs and starts on an Android 9 emulator and shows text built from
all three library modules.

### A real app: AntennaPod

AntennaPod 3.13 (35 modules in Java, product flavors, view binding in every
Android module, Glide's annotation processor, 124 libraries) builds its
`freeDebug` variant with no Gradle run. Against Gradle 9.3.1 with AGP 9.0.1 on
the same sources, JDK 21, each command under `MemoryMax=4G` with no daemon
left behind. Peak memory here is the anonymous memory of the whole process
tree, sampled from the control group. Three rounds on 4 cores, one on 2.

| Build | Module graph, 4 cores | Gradle, 4 cores | Module graph, 2 cores | Gradle, 2 cores |
| --- | --- | --- | --- | --- |
| Clean | 58 to 85 s, 1.6 to 1.8 GiB | 94 to 164 s, 2.1 to 2.3 GiB | 90 s, 1.4 GiB | 89 s, 2.1 GiB |
| Unchanged | 1.4 to 2.1 s, 20 MiB | 28 to 48 s, 1.0 to 1.2 GiB | 1.0 s, 18 MiB | 20 s, 0.9 GiB |
| Body edit in a bottom module | 5.7 to 7.3 s, 0.13 GiB | 25 to 34 s, 1.1 GiB | 6.4 s, 0.14 GiB | 26 s, 1.0 GiB |
| Body edit in the app | 14 to 17 s, 0.34 GiB | 29 to 52 s, 1.2 to 1.3 GiB | 15 s, 0.36 GiB | 27 s, 1.1 GiB |

A clean build is no faster than Gradle's on 2 cores, because each of the 35
modules starts its own compiler and D8. Other work ran on the shared machine
during these rounds, so the spread is wide.

The APK against Gradle's (`perf/forge/apk-compare.cjs`): every class of
Gradle's 23,967 except one empty `R` of a library, the same resource table
(0 differences), the same packaged files except Gradle's
`app-metadata.properties`, and a merged manifest with the same 61 elements,
the ones from libraries in another order. All 117 view binding sources are
byte for byte Gradle's. With `android.nonTransitiveRClass=false`, as here,
module `R` classes carry the symbols of their own dependencies, as Gradle's
do. DEX files are per module (45 against 23). Both APKs install and
start on an Android 15 emulator and show the same first screen.

### A Kotlin and Compose app: Now in Android

Now in Android (Kotlin, Compose, Hilt, Room, Protobuf, serialization, KSP2,
core library desugaring, Google services, AGP 9 with its built-in Kotlin)
builds its `demoDebug` variant with no Gradle run: 29 build steps, 195
libraries.

| Build | Time | Conditions |
| --- | --- | --- |
| Clean, libraries already converted to DEX | 145 to 153 s | 4 cores, no memory cap |
| First ever, libraries included | 662 s, 342 s of it the one-time conversion of libraries | 5 GB cap, other work on the machine |

Gradle's own first build took 414 s in other conditions, so these numbers do
not compare the two. The slow first conversion starts one D8 process per
library.

The APK against Gradle's: no class that Gradle lacks, and 4 missing, all of
them the empty `R` of one library. Resources have 0 differences, the manifest
has the same 52 elements with the ones from libraries in another order, and
only `app-metadata.properties` and two JaCoCo files are missing. All 36,094
shared classes have the same superclass. Members differ by name in 12 library
classes, and Gradle has 234 more static initializers. Not compared: 170 classes
of the JaCoCo agent, 827 platform stubs and 80 desugaring helpers. Gradle's APK
carries coverage instrumentation, which is most of why it is larger (36.0 MB
against 24.4 MB).

Both APKs start on an Android 15 emulator without a crash and show the same
"For you" and "Interests" screens. The median of three cold starts is 2.2 s
here and 2.4 s for Gradle's.

![Now in Android, For you and Interests, each built here (left) and by Gradle (right)](images/nowinandroid-native-build.png)

## Limits

- Compiler reuse depends on the build path. See [helper lifetime](build-helper.md#lifetime).
- A package that spans two modules and uses package-private members is
  covered by the ABI signature, but not common.
- Every class of a Kotlin file with `inline` functions counts in full, so a
  body edit in such a file compiles the modules above it.
- D8 runs per module without a merge. A class that D8 synthesizes for the
  whole program, such as a `java.lang.Record` stub below API 34, can appear
  in two DEX files.
- When the app applies `com.google.firebase.firebase-perf`, whole-app
  builds (release, minified or bundled) route direct `okhttp3.Call.execute()`
  and `enqueue(Callback)` interface calls in app and library classes through
  the Firebase Performance SDK. The SDK must be on the runtime classpath.
  Set `firebasePerformanceInstrumentationEnabled=false` in the project's
  `gradle.properties` to disable this across variants. The project flag
  overrides `FirebasePerformance.instrumentationEnabled` on build types
  and flavors. The builder leaves SDK collection settings unchanged.
  Per-module debug builds skip the transform. Calls on concrete subtypes,
  URLConnection, Apache HTTP and `@AddTrace` are unsupported.
- Debug builds skip the JaCoCo agent of `enableAndroidTestCoverage`.
- The Room plugin's schema files are not written to the project.
- `allWarningsAsErrors` is not applied: warnings never stop a build here.
- The graph stops when the reachable module count exceeds 400.
- Libraries are merged into the manifest in the order the resolver lists
  them, which is not always Gradle's order. The elements are the same.
- A Kotlin Multiplatform library whose Android part is an empty "anchor"
  archive contributes no empty `R` class.
