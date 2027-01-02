# Android debug builds

![Kotlin activity and live XML preview in Electron](kotlin.png)

## Create and build an app

Choose Java or Kotlin, an app name, an application ID such as
`org.example.clock` and a new or empty project folder. Studio creates a timer
activity, XML layout, strings, drawables, manifest and single-module Gradle
project. Creation works offline. Use the setup panel to install any missing
tools. Kotlin compilation requires the Kotlin tools. Review the SDK license
before installing Android SDK components.

Only build projects you trust. Compiler plugins, processors, generators,
CMake and tests can run code with your permissions. Dependency resolution can contact Google Maven
and Maven Central. The signed debug APK for the starter is
`app/build/outputs/apk/debug/app-debug.apk`.

## How Studio chooses a build

For the generated project, Studio uses a native Blood worker and the Android
tools directly. The generated scripts specify Android Gradle Plugin 8.7.3, compile and target SDK 35, minimum SDK 23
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

For custom scripts and projects with library modules, Studio reads the
[project model](project-model.md) without starting Gradle. When the
[module graph](module-builds.md) covers the requested build, it compiles
the modules directly, even if a wrapper exists. This includes a custom
single-module app and a generated app with a Maven AAR dependency.
Choose **Build variant** for flavors or release APKs and **Build App
Bundle** for an AAB. See
[variants and signing](release-builds.md), [C and C++](native-builds.md)
and [tests and Android Lint](tests.md).

### When native support ends

If the builder cannot represent a custom task or plugin, it reports the
reason and stops. It never launches the project's wrapper or a managed
Gradle executable. Review the [support matrix](support.md#when-a-project-needs-gradle)
and run any required Gradle tasks separately. Do not deploy an older
artifact left on disk after a failed build.

## Native configuration preview

[PR #69](https://github.com/mohakchakraborty2004/bloodroid-studio/pull/69)
proposes a project-root `bloodforge.toml`. The reader in the measured
`fd24374` build requires the original Gradle project files. Keep those
files in place. Use a **separate copy** to try the proposal on a branch
that includes the native reader.

For a Java app with its sources under `app/src/main/`, the preview uses
this configuration beside `app/`. Do not mix it with Gradle build or
settings files in the same project.

```toml
[app]
namespace = "org.example.reader"
compileSdk = 35
minSdk = 23
targetSdk = 35
versionCode = 1
versionName = "1.0"
```

The [preview guide](https://github.com/mohakchakraborty2004/bloodroid-studio/blob/26c7b6fed24e02df53e9f6c45f51e5718a1f85af/docs/bloodforge.md)
covers library modules, generated constants, string resources and JSON
catalogs. Use project-relative input paths with forward slashes and no
colons. Keep secrets out of generated APK resources and fields.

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
hashed once and checked again by size, timestamps and inode.

## Native worker and verification

The router launches `build/builder create` or `build/builder build` with one
UTF-8 JSON object on stdin. Creation accepts `root`, `name`, `package` and
`language` (`java` or `kotlin`). A build requires `{"trust":true}` and uses the
router's absolute `BS_PROJECT` and tool environment. The worker returns
`ok`, `log`, `apk`, `package` and `activity`. Successful APK paths are absolute.
Activities are fully qualified or empty when no launcher is declared.
Failures return empty artifact fields. Individual tools have separate time limits. Diagnostics retain bounded tails of stdout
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
