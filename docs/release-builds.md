# Build variants, release APKs and App Bundles, without Gradle

Studio builds any variant of an app the [module graph](module-builds.md)
covers: a release APK or an App Bundle, shrunk by R8, signed with the
project's own key and written where Gradle would write it.

## Choosing a variant

The **Build variant** list in the toolbar shows the variants of the app. It
stays hidden when there is only one. Build, Run and Apply use the chosen
variant, and Studio remembers it for each project. **Build App Bundle** in
the Build panel writes an `.aab`. A variant that is not debuggable can be
built, installed and run, but not debugged. A bundle cannot be installed on
a device.

![A release variant chosen in the toolbar and built without Gradle](images/release-variant-picker.png)

The variants come from the [project model](project-model.md):

- every build type with every combination of one flavor per dimension, in
  the order `flavorDimensions` gives, named as Gradle names them
  (`freePlayRelease`)
- without the ones that `androidComponents { beforeVariants { ... } }` or
  `variantFilter` turns off

The default is the debuggable build type with the first flavor of each
dimension, or the ones marked `isDefault`.

## What a variant takes

| Part | Order, the last one wins |
| --- | --- |
| Sources, Java resources, assets, `res`, manifests | `main`, flavors from the last dimension to the first, the flavor combination (`src/freePlay`), the build type, the variant (`src/freePlayRelease`) |
| `buildConfigField`, `resValue`, `manifestPlaceholders` | default config, flavors from the last dimension to the first, the build type |
| Dependencies | `implementation`, `freeImplementation`, `releaseImplementation`, `freePlayImplementation`, `freePlayReleaseImplementation` and the `api`, `compileOnly` and `runtimeOnly` forms |
| `applicationIdSuffix`, `versionNameSuffix` | joined: flavors from the first dimension to the last, then the build type |

A library module follows the app's build type and flavors. Where it has no
match, `matchingFallbacks` and `missingDimensionStrategy` decide, and without
them the build goes to Gradle with the reason.

## Shrinking

With `minifyEnabled`, R8 runs once over the whole app. It is the R8 inside
the Android Gradle plugin version the project names, downloaded from
Google's Maven repository and verified by the [dependency
resolver](dependencies.md), so the result matches the project's Gradle
build. It runs in full mode unless `gradle.properties` has
`android.enableR8.fullMode=false`. Its rules are:

- `proguardFiles`, with the plugin's own default files
- `consumerProguardFiles` of library modules
- the rules in AARs and JARs, including those for a range of R8 versions
  under `META-INF/com.android.tools`
- the rules `aapt2` writes for classes named in the manifest and layouts.
  With optimized resource shrinking, the default since plugin 9.0, R8 reads
  both itself

With `shrinkResources`, R8 also removes unused resources and honours
`tools:keep`, `tools:discard` and `tools:shrinkMode` in `res/raw`. Resource
paths are shortened as the plugin does. Baseline profiles of the app and its
libraries follow the renamed classes into `assets/dexopt`, and
`startup-prof.txt` orders the DEX files.

`mapping.txt`, `usage.txt`, `seeds.txt` and `configuration.txt` are in
`app/build/outputs/mapping/<variant>`. Keep `mapping.txt` of every release:
without it a stack trace cannot be read. A bundle carries it as metadata.

A build type without `minifyEnabled` goes through D8 in release mode.

## Signing

The key is the `signingConfig` of the build type or flavor. Studio reads it
from the build files when it signs, including values the scripts take from
`local.properties`, `gradle.properties` or the environment. To sign without
changing the build files, use either of these. They win over the build
files.

| `local.properties` | Environment |
| --- | --- |
| `android.injected.signing.store.file` | `BS_SIGNING_STORE_FILE` |
| `android.injected.signing.store.password` | `BS_SIGNING_STORE_PASSWORD` |
| `android.injected.signing.key.alias` | `BS_SIGNING_KEY_ALIAS` |
| `android.injected.signing.key.password` | `BS_SIGNING_KEY_PASSWORD` |

Keep `local.properties` and keystores out of version control. Passwords go
from the reader to the signer through pipes. Studio never writes them to its
data directory, the log or a command line.

An APK gets the v1 scheme when the minimum SDK is below 24, and v2. The
`enableV1Signing` to `enableV4Signing` options change that. With v4 the
signature is beside the APK as `.apk.idsig`. Every signature is checked
before the APK replaces the last one. A bundle has a JAR signature.

Without a signing configuration the APK is complete but unsigned and named
`app-release-unsigned.apk`, as in Gradle. Android does not install it.

## Memory and time

R8 holds the whole app in memory, so it is the largest step of a build. The
release step starts after every compiler has exited, runs R8 on two threads
and sizes its heap by the libraries of the app, 512 to 1200 MiB at first.
At 1200 MiB the process takes about 1.4 GiB. If that is not enough it tries
again with more, as long as the memory is free, and says so in the log. `BS_R8_HEAP_MB` sets the heap yourself. Every
process ends with the build. An unchanged variant answers from the record of
the last one, and each variant keeps its own state, so switching back and
forth compiles nothing again.

Against Gradle's output for the same sources and key
(`perf/forge/release-compare.cjs`), on 4 cores of a shared machine:

| App | Android plugin | APK size | DEX bytes | Classes | Methods |
| --- | --- | --- | --- | --- | --- |
| AntennaPod `playRelease`, 36 modules | 9.0.1 | -0.26 % | +0.03 % | -0.01 % | 0.00 % |
| AntennaPod `freeRelease` | 9.0.1 | -0.07 % | +0.04 % | 0.00 % | 0.00 % |
| AntennaPod `playRelease`, App Bundle | 9.0.1 | -1.99 % | +0.03 % | 0.00 % | 0.00 % |
| Kotlin sample with coroutines and AppCompat | 8.7.3 | -0.64 % | equal | equal | equal |
| Variant sample, three minified variants | 8.7.3 | see below | equal | equal | equal |
| Now in Android `demoRelease`, R8 step only | 9.3.2 | -0.13 % | equal | equal | equal |
| Thunderbird `fossRelease`, R8 step only | 9.5.3 | +0.01 % packed | equal | equal | equal |

The bundle is smaller because Gradle's resource table also names the source
file and line of every resource. Studio leaves those out. The tables are
otherwise equal, down to one Hindi string in which Gradle replaces a thin
space by a normal one.

The variant sample is a 70 KB file. Its content is within 1 percent and its
`mapping.txt` is Gradle's byte for byte, but padding before the native
library differs by up to 10 KB either way. Of Now in Android and Thunderbird
only the release step was run, on the inputs Gradle gave R8
(`perf/forge/r8-replay.cjs`), because their modules still need Gradle.

| R8 step | Heap | Time | Peak of the R8 process |
| --- | --- | --- | --- |
| AntennaPod | 1200 MiB | 143 s | 1359 MiB |
| Now in Android | 1200 MiB | 98 s | 1238 MiB |
| Thunderbird | 1200 MiB | 229 s | 1384 MiB |

A clean AntennaPod release took 174 s and 1660 MiB at most for all build
processes together, and 207 s and 1896 MiB when limited to 2 cores and 4 GB.
R8 alone stays below 1.5 GB. Together with the Studio window, at about 250
MiB, an app of this size does not.

Installed on an Android 15 emulator, the release APK and the APK made from
the bundle start for AntennaPod and for the variant sample.

![AntennaPod's release build, made without Gradle, on Android 15](images/release-antennapod.png)

## When Gradle still builds

The [limits of the module graph](module-builds.md) hold for every variant.
kapt, data binding and Kotlin Multiplatform modules need Gradle, and in a
release or an App Bundle also core library desugaring and the licence list
of the OSS licences plugin. Studio then runs `assemble<Variant>` or
`bundle<Variant>` and the log starts with the reason.

Left out of the outputs, without effect on the app:

- `META-INF/com/android/build/gradle/app-metadata.properties` and
  `META-INF/version-control-info.textproto`
- the dependency list for the Play Console and `r8.json` in a bundle
- lint. Gradle's `assembleRelease` runs `lintVital`, Studio does not. The
  build log says so.

`splits`, dynamic feature modules, asset packs, `generateLocaleConfig`,
pseudo locales and the `optimization { }` block also go to Gradle, with the
reason in the log.

## Checks

```sh
node --test tests/release.test.cjs
BS_RELEASE_APK=1 node --test tests/release.test.cjs    # builds and inspects real outputs
node perf/forge/release-compare.cjs OURS.apk GRADLE.apk
node perf/forge/r8-replay.cjs DUMP AGP_VERSION GRADLE.apk OUT.apk
```

`release-compare.cjs` compares size, DEX files, classes, methods and
resources and fails above 1 percent. `r8-replay.cjs` runs the release step
on the R8 inputs of a Gradle build, for apps the graph cannot compile.
