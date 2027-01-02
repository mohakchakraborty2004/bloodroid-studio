# Build variants, release APKs and App Bundles, without Gradle

Choose a variant from the [project model](project-model.md) to build a
release APK or App Bundle. The [module graph](module-builds.md) can apply
R8 when shrinking is enabled and sign when a key is configured. Check
the [limits](#unsupported-release-builds) before distributing an artifact.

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
them the build stops with the reason.

## Shrinking

With `minifyEnabled`, R8 runs once over the whole app. It is the R8 inside
the Android Gradle plugin version the project names, downloaded from
Google's Maven repository and verified by the [dependency
resolver](dependencies.md). Compare the output with the project's Gradle
build before relying on it for distribution. It runs in full mode unless `gradle.properties` has
`android.enableR8.fullMode=false`. Its rules are:

- `proguardFiles`, with the plugin's own default files
- `consumerProguardFiles` of library modules
- the rules in AARs and JARs, including those for a range of R8 versions
  under `META-INF/com.android.tools`
- the rules `aapt2` writes for classes named in the manifest and layouts.
  With optimized resource shrinking, the default since plugin 9.0, R8 reads
  both itself

With optimized resource shrinking, both the app and its libraries compile
against nonfinal `R` fields. This keeps Java and Kotlin from inlining numeric
resource IDs before R8 traces their uses. The builder compiles the linked
values separately and passes them to R8 with the app classes.

With `shrinkResources`, R8 also removes unused resources and honours
`tools:keep`, `tools:discard` and `tools:shrinkMode` in `res/raw`. Resource
paths are shortened as the plugin does. Baseline profiles of the app and its
libraries follow the renamed classes into `assets/dexopt`, and
`startup-prof.txt` orders the DEX files. For each active source set the
builder reads `baselineProfiles/` and the AndroidX plugin's checked-in
`generated/baselineProfiles/` directory.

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

An APK gets v2 and, below minimum SDK 24, v1. The build file can override
these defaults with `enableV1Signing` through `enableV4Signing`. For injected
keys, set `android.injected.signing.v1-enabled` through
`android.injected.signing.v4-enabled` in `local.properties`. If v2 is disabled,
the builder keeps v1 by default unless v3 covers all supported devices
(minimum SDK 28 or newer). With v4 the signature is beside the APK as
`.apk.idsig`. Every signature is checked before the APK replaces the last
one. A bundle has a JAR signature.

Without a signing configuration the APK is complete but unsigned and named
`app-release-unsigned.apk`, as in Gradle. Android does not install it.

## Package metadata

Releases include app metadata and, for a project with its own Git checkout,
the current revision. The path in the revision record is the literal
`$PROJECT_DIR`. Set `android { vcsInfo { include = false } }` to omit it.
Changing HEAD invalidates the cached package when the revision is included.

The resolver records Maven coordinates, artifact digests, repositories and
edges of the selected runtime graph. A release bundle carries the report in
`BUNDLE-METADATA/com.android.tools.build.libraries/dependencies.pb`. A release
APK signed with v2 or v3 carries a compressed copy encrypted for Google Play
using Tink in the APK signing block. Studio does not upload the report.
Unsigned and v1-only APKs omit the block. To omit either report, set the
corresponding switch in the app's Android configuration.

```kotlin
android {
    dependenciesInfo {
        includeInApk = false
        includeInBundle = false
    }
}
```

The builder also applies `beforeVariants` dependency switches and
`onVariants` resource exclude additions for the selected variant. A minified
bundle includes R8's own `r8.json` next to the other bundle metadata.

## Java library desugaring and licences

For a release with `coreLibraryDesugaringEnabled`, declare the
`coreLibraryDesugaring` dependency. Studio resolves it separately from the
app, passes its rules to D8 or R8, and uses L8 to package the library code
the app needs. For release variants using `com.google.android.gms.oss-licenses-plugin`,
Studio generates `third_party_licenses` and `third_party_license_metadata`
from the runtime libraries and their POMs.

## Memory and time

R8 holds the whole app in memory, so it is the largest step of a build. The
release step starts after every compiler has exited, runs R8 on two threads
and chooses an initial heap based on the size of the libraries. The heap
starts between 512 and 1,000 MiB for APKs and up to 1,088 MiB for minified
bundles. For minified builds with at least 96 MiB of runtime libraries,
the initial limit rises to 1,120 MiB when enough memory is free.
If R8 runs out of heap and memory is available, Studio logs the
retry and raises the heap by up to 25 percent. Automatic retries stop at
1,120 MiB to leave room for the editor, builder and native JVM allocations.
If a larger project needs more memory, setting `BS_R8_HEAP_MB` to a value
of at least 256 fixes the heap in MiB and disables retries. These limits
apply to the JVM heap alone.

Each variant keeps its own build state. After a build finishes, all workers
exit. An unchanged variant reuses its recorded output.

To compare a native build with Gradle, build the same variant with the same
test key and use `perf/forge/release-compare.cjs`. It compares the package,
DEX files, class and method counts, and resources. ZIP alignment can make
up a large fraction of a small APK that contains uncompressed native libraries.
In bundles, Studio omits paths to the original resource files. See the
[measured AntennaPod APK and bundle differences](../perf/README.md#antennapod-release-build)
for an example where the bundle size fell outside the default tolerance.

![AntennaPod's release build, made without Gradle, on Android 15](images/release-antennapod.png)

## Unsupported release builds

The [limits of the module graph](module-builds.md) apply to every variant.
With unsupported features such as kapt in the graph or data binding, Studio
stops before publishing an APK or App Bundle. Run the project's own Gradle
build outside Studio when these features are required.

Gradle's `assembleRelease` runs `lintVital`. Studio skips this lint check
and mentions it in the build log.

`splits`, dynamic feature modules, asset packs, `generateLocaleConfig`,
pseudo locales and the `optimization { }` block are also unsupported. Check the reason in the log.

## Checks

```sh
node --test tests/release.test.cjs
BS_RELEASE_APK=1 node --test tests/release.test.cjs    # builds and inspects real outputs
node perf/forge/release-compare.cjs OURS.apk GRADLE.apk
node perf/forge/r8-replay.cjs DUMP AGP_VERSION GRADLE.apk OUT.apk
```

`release-compare.cjs` compares size, DEX files, classes, methods and
resources and fails above 1 percent. `r8-replay.cjs` runs the release step
on the R8 inputs of a Gradle build. This is an isolated control only. It cannot
verify a native build or measure the memory used by the full application.
