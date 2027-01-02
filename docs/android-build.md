# Android debug builds

![Kotlin activity and live XML preview in Electron](kotlin.png)

## Create and build an app

Choose Java or Kotlin, an app name, an application ID such as
`org.example.clock` and a new or empty project folder. Studio creates a timer
activity, XML layout, strings, drawables, manifest and single-module Gradle
project. Creation works offline. Use the setup panel to install any missing
tools. Kotlin compilation requires the Kotlin tools. Review the SDK license
before installing Android SDK components.

Only build projects you trust. A Gradle build can execute project code and
download dependencies. A direct build with declared Maven dependencies may
contact Google Maven and Maven Central. After a successful build, Studio can deploy the signed
APK from `app/build/outputs/apk/debug/app-debug.apk`.

## How Studio chooses a build

For the generated project, Studio uses a native Blood worker and the Android
tools directly, even when managed Gradle is installed. The generated scripts
specify Android Gradle Plugin 8.7.3, compile and target SDK 35, minimum SDK 23
and, for Kotlin, plugin 2.1.21. The direct build uses the platform JAR supplied
by Studio. Ubuntu's packaged Android 23 platform supports the bundled timer.
Newer Android APIs require an appropriate platform.

The direct path supports one app, Java and Kotlin under `app/src/main/java` or
`app/src/main/kotlin`, resources under `res` and files under `assets`. Keep
the generated Gradle scripts unchanged except for an optional dependency
block appended to `app/build.gradle`. Either declare [supported Maven class
JARs](dependencies.md) or put class-only JARs directly in `app/libs` and add
this exact line.

```groovy
dependencies { implementation fileTree(dir: 'libs', include: ['*.jar']) }
```

A wrapper added to an unchanged Studio template takes precedence. For other
projects Studio tries the module graph, including for a single app. If the
graph cannot build a project, Studio uses the wrapper or
the managed Gradle launcher. It requests `:app:assembleDebug` and expects the
standard debug output path. If Gradle is unavailable, install it in Studio
or supply a compatible project wrapper. A failed build returns the error
without trying another build system. Projects with renamed APK outputs
require their own Gradle workflow.

Other variants of a project, release APKs and App Bundles are built by the
module graph as well, with the project's own version of R8 and its signing
key. See [Build variants, release APKs and App Bundles](release-builds.md).

Studio reads the Gradle build files of every project without running Gradle
and shows the result in the status bar. See [Project model](project-model.md).
The direct build takes the namespace and the Kotlin plugin from that model.

An app with library modules builds without Gradle when the model describes
all of it, even when the project has a wrapper. Each module compiles on its
own, in parallel within the cores and memory of the machine, and only again
when its sources or the ABI of a module below it change. See [Module
builds](module-builds.md). When the project uses something that build does
not cover, Studio runs Gradle and the log starts with the reason.

C and C++ code is part of the same build: see [Native code](native-builds.md).
Unit tests, device tests and Android Lint run from the **Tests** panel: see
[Tests and Android Lint](tests.md).

## Direct compilation and reuse

1. The worker stages a private manifest and compiles resources with `aapt2`.
   Each resource file compiles on its own and is cached by content, so an
   edit recompiles only the files that changed. The link step writes the
   resource table and `R.java`. Project sources stay intact. See [resources
   and manifests](android-resources.md).
2. The Kotlin compiler reads Java declarations. Then `javac` reads the Kotlin
   classes. Both target Java 8 bytecode. Libraries go on the compiler
   classpath and into DEX. Studio uses D8 from the verified R8 distribution
   or Android build tools, with Ubuntu's `dx` available for Java. The
   compilers and D8 run inside the build helper and repeat only what an edit
   changed. See [Kotlin and Java compilation](kotlin-builds.md).
3. Studio joins the linked resources and the compressed DEX files into one
   aligned archive and signs it with `~/.android/debug.keystore`. On first
   use it creates this debug key outside the project. Keep signing keys out
   of version control. This key is for development only. [Release
   builds](release-builds.md) sign with the key the project names.
4. The worker verifies the signature and reads the application ID and launcher
   from the APK before replacing the previous direct build. A failed build
   may leave an older APK on disk. Deploy only the latest successful result.

Compilation, DEX, signing and signature verification run in a small helper
JVM. It signs with the same `apksig` library as `apksigner` and produces the
same bytes. A build starts it when it has work for it and stops it once the
APK is signed, so nothing stays in memory after a build. A build that runs
the command-line compilers also stops it before they run. While the helper
is unavailable, the worker runs `kotlinc`, `javac`, D8 and `apksigner`
itself. Set `BS_FORGE_HELPER=0` to always use the command-line tools, or
`BS_FORGE_CODE=0` to keep only compilation and DEX out of the helper.
Without `aapt2`, or with
`BS_FORGE_AAPT=1`, the resource step uses `aapt`.

Studio checks SHA-256 digests of the direct inputs, including source paths and
contents, resources, assets, scripts, libraries, tool files and the signing
key. An **APK cache hit** also requires the signed file to match the verified
output digest. A **DEX cache hit** reuses a single DEX when the code,
compiler inputs, generated resource IDs and cached DEX still match. Changing
a label can reuse DEX while changing a resource ID triggers recompilation.
A clean build can be forced by removing the project's generated `app/build`
directory. Cache records are stored under `$BS_DATA/build-cache`, compiled
resources under `$BS_DATA/forge-res` and compiled classes with the
compilers' incremental state under `$BS_DATA/forge-code`. Tool files outside the project are
hashed once and checked again by size, timestamps and inode. Gradle manages
its own incremental work.

## Native worker and verification

The router launches `build/builder create` or `build/builder build` with one
UTF-8 JSON object on stdin. Creation accepts `root`, `name`, `package` and
`language` (`java` or `kotlin`). A build requires `{"trust":true}` and uses the
router's absolute `BS_PROJECT` and tool environment. The worker returns
`ok`, `log`, `apk`, `package` and `activity`. Successful APK paths are absolute.
Activities are fully qualified or empty when no launcher is declared.
Failures return empty artifact fields. Gradle gets ten minutes and individual
build tools get up to two minutes. Diagnostics retain bounded tails of stdout
and stderr.

From a complete checkout, compile the workers and run the focused tests.

```sh
./build.sh
node --test native/builder.test.cjs
BS_FORGE_APK=1 node --test tests/forge-res.test.cjs tests/forge-code.test.cjs
```

Tests use temporary projects and signing keys. The Java APK checks require a
JDK, Android tools, `unzip` and a platform JAR. Set `BS_ANDROID_JAR` when using
a platform outside the Ubuntu default. For Kotlin coverage, use the verified
`BS_KOTLIN_CP`, `BS_KOTLIN_STDLIB` and `BS_R8` paths from Studio's tools worker.
