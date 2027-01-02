# Resources and manifests

The direct build compiles resources with `aapt2` and merges manifests with
Google's manifest merger. The generated single-app project uses both through
`builder build`. Projects with modules and libraries use the same engine
through `builder resources`, which takes a resource model.

## Compile and link

Each file under a resource directory compiles to one `.flat` file. The cache
key is the file's SHA-256, its path inside the resource directory, the `aapt2`
binary and the compile flags. A build compiles only files without a cache
entry, through one `aapt2 daemon` process. A library (AAR) compiles once into
a single archive, keyed by the model's `key` for that library.

The link step receives every set as an overlay, lowest priority first:
libraries in dependency order, then modules, then the app. Inside a set,
later directories win, as `main` then the build type do in Gradle. PNG files
are not crunched for debug builds unless the model sets `crunch`.

The platform's resource table is copied once from `android.jar` into a small
archive, so linking does not read the whole platform JAR.

Compiled files live in `$BS_DATA/forge-res/<project>`. Entries that the
current model no longer uses are removed after a successful link.

## R classes

The link writes one resource table and `R.txt`. Each namespace then gets an
`R` class holding only the symbols its own set declares, with the final IDs
from the table. Set `transitiveR` for projects that keep
`android.nonTransitiveRClass=false`. The app then sees all symbols, and a
module its own and those of the sets it `uses`, or all without that list. A
library keeps the symbols listed in its own `R.txt`.

`resValues` become a generated `values/gradleResValues.xml` for their set.
`buildConfig` produces `BuildConfig.java` in the set's namespace, with the
standard fields and the listed custom fields.

## Manifest merging

The app manifest, its overlays and the manifests of modules and libraries
merge through manifest merger 31.7.3, including `tools:node`,
`tools:replace` and `${placeholders}`. `applicationId`, version and SDK
levels from the model override the manifest. The merged file is cached by
the digest of every input and option. A build with unchanged manifests does
not start the merger.

The merger runs in the [build helper](build-helper.md) JVM. It listens on a private socket in
the session directory, serves one request per connection and exits after two
minutes without work (`BS_FORGE_IDLE_MS`), when its socket is removed, or
when a newer Studio replaces it. Its heap is capped at 96 MiB (`BS_FORGE_HEAP_MB`).

The merger and its dependencies are nine JARs with pinned SHA-256 digests.
Studio finds them in `BS_MERGER_DIR`, in `$BS_DATA/manifest-merger/31.7.3`
or in the Gradle caches that an Android Gradle Plugin build fills. When they
are nowhere, a build of the [module graph](module-builds.md) downloads them
once from Google's Maven repository and Maven Central into that directory.
A model with a single manifest and no placeholders links without the merger.

## Resource model

`builder resources` reads `{"trust":true,"model":{...},"out":"/abs/dir"}`.
The [module graph](module-builds.md) prepares the resource inputs from
the [project model](project-model.md). Paths are absolute.

| Field | Meaning |
| --- | --- |
| `namespace`, `applicationId` | App namespace for `R` and the installed ID |
| `minSdk`, `targetSdk`, `versionCode`, `versionName`, `debuggable` | Manifest overrides |
| `platform` | `android.jar` to link against. Defaults to `BS_ANDROID_JAR` |
| `transitiveR` | Give the app every symbol, and modules those of their dependencies (`uses` of the set) |
| `placeholders` | Manifest placeholder values |
| `resConfigs`, `noCompress`, `crunch` | Link configuration filters, stored extensions, PNG crunching |
| `linkOptions` | Extra `aapt2 link` flags from a fixed allow-list |
| `manifestFeatures` | Manifest merger features to enable |
| `extractNativeLibs` | Value Gradle writes for `android:extractNativeLibs`. Omit to leave the manifest as it is |
| `sets` | Resource sets, lowest priority first |

Each set has these fields.

| Field | Meaning |
| --- | --- |
| `name`, `kind` | Display name and `aar`, `module` or `app` |
| `namespace` | Package of the set's `R` and `BuildConfig` |
| `res` | Resource directories, lowest priority first |
| `manifest`, `manifestOverlays` | Main manifest and, for the app, build type or flavor manifests |
| `minSdk` | A module's minimum SDK. Defaults to the app's |
| `symbols` | A library's `R.txt` |
| `key` | Immutable identity of a library, such as its coordinates and digest |
| `resValues` | `{type, name, value}` entries |
| `buildConfig` | `{buildType, flavor, fields:[{type, name, value}]}` |

The worker writes these files under `out`.

| File | Content |
| --- | --- |
| `resources.ap_` | Linked resources and binary manifest |
| `R.txt` | Final symbol table |
| `AndroidManifest.xml` | Merged manifest |
| `gen/<namespace>/R.java`, `BuildConfig.java` | Generated sources |

## Checking against Gradle

`perf/forge` holds the tools used to compare with Gradle's output.
`dump.init.gradle` records a project's resource inputs from a Gradle build,
`model.cjs` turns that record into a model, and `compare.cjs` compares the
linked table, packaged files, `R.txt`, `R` classes and the merged manifest.

```sh
node perf/forge/compare.cjs OUR_OUT GRADLE_OUT
```

## Limits

- The first merge on a new computer needs the network, or the merger's JARs
  in `BS_MERGER_DIR`.
- Paths with spaces are not supported in resource stores.
- Data binding, view binding and resource shrinking are not part of this
  step.
- Manifest placeholders are read for the app only. A module that sets its
  own placeholder values is merged with the app's.
- Gradle compiles resources with its own compiler, and two results differ
  from aapt2: a space at the end of an `<xliff:g>` element is kept by
  Gradle and dropped here, and enum or flag entries of an attribute come in
  another order with the same names and values.
