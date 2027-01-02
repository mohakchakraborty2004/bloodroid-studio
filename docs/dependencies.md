# Native dependency resolution

`build/deps` resolves Maven dependencies without Gradle. It reads Google Maven and Maven Central, plus optional JitPack and Mozilla Maven, understands Gradle module metadata and POMs, selects versions the way Gradle does, and prepares what a build needs from each library: class JARs, unpacked Android libraries and, on request, one dex archive per library.

It has three operations.

| Operation | Used by | What it does |
| --- | --- | --- |
| `graph` | The BloodForge build pipeline | Resolves a whole multi-module project from a JSON request and returns classpaths, unpacked AARs and dex archives |
| `resolve` | Direct starter build | Resolves the literal `dependencies` block of a generated single-app project into class JARs |
| `local` | Direct starter build | Validates the JARs in `app/libs` |

## Declaring dependencies in a generated app

Append one block to the generated `app/build.gradle`. Keep the generated settings and the rest of the script unchanged.

```groovy
dependencies {
    implementation platform("com.squareup.okio:okio-bom:3.9.0")
    implementation "com.squareup.okio:okio"
    implementation "org.hamcrest:hamcrest-library:1.3"
    runtimeOnly "org.slf4j:slf4j-api:2.0.13"
}
```

- Declarations use `implementation`, `api` or `runtimeOnly` with one literal `group:artifact:version`. A `platform("group:artifact:version")` supplies versions, and a library it manages can then be written as `group:artifact`. Single or double quotes, parentheses, line comments, newlines and semicolons work.
- The whole graph is resolved as described below: transitive dependencies, version conflicts, BOMs, exclusions and module metadata all work, with no limit on the number of JARs.
- The direct builder compiles and dexes class JARs. The [module graph](module-builds.md)
  handles Android libraries (AARs). A dependency the builder cannot use
  stops the build with a reason. Check the [project model](project-model.md)
  for scripts that go beyond literal dependencies.
- For custom or unsupported resolution logic, run the original project
  build separately. Studio's builder does not launch Gradle.

## What the resolver supports

- **Repositories.** The two default fixed HTTPS origins are `dl.google.com/dl/android/maven2/` and `repo.maven.apache.org/maven2/`. Google-published groups (`androidx.*`, `com.android.*`, `com.google.android.*`, `com.google.firebase`, and similar) start at Google Maven; other groups start at Central. JitPack (`https://jitpack.io/`) and Mozilla Maven (`https://maven.mozilla.org/maven2/`) are optional fixed origins when declared in the project's Gradle repository configuration. The resolver tries the default repositories first, then enabled optional origins. Arbitrary repository URLs from projects, POMs or module metadata are never used.
- **Gradle module metadata first, POM fallback.** A `.module` file is preferred. Variants are chosen by Gradle's attributes for an Android consumer: usage (runtime or API), category, Kotlin platform type, JVM environment, build type, bundling and library elements. `available-at` redirects (Kotlin Multiplatform) and files stored under a sibling version (Guava's `-android` JAR) are followed. The SHA-256 that the metadata records for a file must match the downloaded file.
- **POMs.** Parent chains, properties, `dependencyManagement`, imported BOMs, scopes, optional dependencies, exclusions and relocation. Profiles, plugins and repositories in a POM are ignored.
- **Platforms.** `platform()` and `enforcedPlatform()` on BOM POMs and on Gradle-published platforms, including platforms that a library brings in itself.
- **Version selection.** The highest requested version wins, using Gradle's version ordering. Strict versions (`strictly`, `[1.2]`) override that, enforced platforms and forced versions override everything. Constraints apply only to libraries that are in the graph. Ranges, prefixes (`1.+`) and `latest.release` are answered from the repository's `maven-metadata.xml`. Snapshots are not supported.
- **Exclusions.** Per dependency, per module (`configurations.all { exclude }`), in POMs and in module metadata, and `transitive = false`. As in Gradle, a library is left out only when every path to it excludes it.
- **api and implementation.** The runtime graph follows everything. The compile graph follows what the root module declares, then only what each dependency exports: `api` dependencies of projects, the API variant of module metadata, and compile-scope dependencies of POMs. Android Gradle Plugin versions before 9.0 raise compile versions to the runtime ones; set `consistentResolution` to `false` to match 9.0 and later, which resolve the two independently.
- **Version catalogs.** `[versions]`, `[libraries]` and `[bundles]` of a TOML catalog, including `version.ref` and rich versions.
- **Android libraries.** Each AAR is unpacked once into a directory named by the SHA-256 of the archive. `classes.jar` and `libs/*.jar` go on the classpaths. `AndroidManifest.xml`, `res/`, `R.txt`, `proguard.txt`, `jni/` and `assets/` are reported by path for the later resource, manifest and packaging steps.
- **Pre-dexing.** With `predex`, D8 runs once per library JAR and the result is cached by content.
- **Signature index.** With `signatures`, each library JAR gets one text index of its public classes, members, generic signatures and Kotlin metadata, built once per JAR and shared by every project. The editor's type-aware completion reads it instead of opening JARs.

Not supported: custom or authenticated repositories, snapshots, classifiers and artifact types other than JAR and AAR, capability conflicts, and dependency substitution and resolution rules written as code. A request that needs one of these fails with a reason, and nothing is half-resolved. A library that an included build provides is given in the request as a project dependency.

## The graph request

The request describes the project instead of the resolver reading build scripts. The module graph prepares the request from the [project model](project-model.md). For comparison runs, `perf/deps-request.cjs` converts a Gradle model dump. The resolver reads the request from stdin, the absolute project root from `BS_PROJECT` and the Studio data directory from `BS_DATA`.

```json
{
  "schema": 1,
  "root": ":app",
  "variant": { "buildType": "debug", "flavors": ["demo"] },
  "catalog": "gradle/libs.versions.toml",
  "kotlin": true,
  "consistentResolution": false,
  "force": ["com.google.guava:guava:33.0.0-android"],
  "predex": true,
  "minSdk": 24,
  "modules": {
    ":app": {
      "exclude": [{ "group": "org.unwanted", "module": "legacy" }],
      "dependencies": [
        { "configuration": "implementation", "project": ":core" },
        { "configuration": "implementation", "catalog": "libs.androidx.core.ktx" },
        { "configuration": "implementation", "catalog": "libs.bundles.network" },
        { "configuration": "implementation", "module": "com.squareup.okhttp3:okhttp-bom:4.12.0", "platform": true },
        { "configuration": "demoDebugImplementation", "module": "com.squareup.okhttp3:okhttp",
          "exclude": [{ "group": "com.squareup.okio", "module": "okio" }] },
        { "configuration": "compileOnly", "module": "org.jetbrains:annotations:24.1.0", "transitive": false }
      ]
    },
    ":core": { "dependencies": [{ "scope": "api", "module": "androidx.annotation:annotation:1.8.0" }] }
  }
}
```

| Field | Meaning |
| --- | --- |
| `root` | The module being built. Only modules reachable from it are resolved |
| `variant` | Selects which variant configurations apply (`debugImplementation`, `demoApi`, `demoDebugRuntimeOnly`). Test and annotation-processor configurations are ignored |
| `catalog` | Path of a version catalog inside the project. `catalog` entries in dependencies refer to it |
| `kotlin` | Whether the consumer applies a Kotlin plugin (default true). Without one, Gradle does not ask for a Kotlin platform, which changes variant selection for multiplatform libraries |
| `consistentResolution` | Raise compile versions to runtime versions (default true) |
| `force` | Versions that override every other request |
| `offline` | No network for this request. `BS_DEPS_OFFLINE=1` does the same |
| `jitpack`, `mozilla` | Enable the fixed optional origins; inferred from supported repository declarations in native project builds (default false) |
| `metadataOnly` | Resolve the graph and stop before downloading JARs and AARs |
| `unpack` | Unpack AARs (default true) |
| `predex`, `minSdk` | Dex each library once for this minimum API level (default off, 24) |
| `signatures` | Write the signature index of each library JAR (default off) |
| `configuration` or `scope` | A Gradle configuration name, or directly `implementation`, `api`, `compileOnly`, `compileOnlyApi`, `runtimeOnly` |
| `module`, `project`, `catalog` | The dependency: `group:name[:version]`, a project path, or a catalog alias or bundle |
| `platform` | `true` for `platform()`, `"enforced"` for `enforcedPlatform()` |
| `strictly`, `transitive`, `exclude`, `constraint` | Rich version, no transitives, exclusions, and a `constraints { }` entry |

## The graph response

```json
{
  "ok": true,
  "components": [
    { "id": "androidx.core:core:1.13.0", "kind": "aar", "runtime": true, "compile": true,
      "metadata": "module", "variant": "releaseRuntimeElements-published",
      "file": "…/maven-v2/androidx/core/core/1.13.0/core-1.13.0.aar", "sha256": "…", "repository": "google",
      "aar": { "dir": "…/aar-v1/<sha256>", "manifest": "…/AndroidManifest.xml", "res": "…/res", "rtxt": "…/R.txt",
               "proguard": "…/proguard.txt", "jni": "…/jni", "assets": "…/assets", "jars": ["…/classes.jar"] } }
  ],
  "projects": [{ "path": ":app", "runtime": true, "compile": true }],
  "runtime": ["…/classes.jar", "…/okhttp-4.12.0.jar"],
  "compile": ["…/classes.jar"],
  "dex": [{ "jar": "…/classes.jar", "dex": "…/predex-v1/<key>/<name>.zip" }],
  "signatures": [{ "jar": "…/classes.jar", "index": "…/sig-v1/<sha256>-0.sig" }],
  "stats": { "components": 259, "downloaded": 0, "cached": 801, "passes": 19,
             "resolveMs": 180, "artifactMs": 95, "unpackMs": 4, "dexMs": 0, "signatureMs": 0, "ms": 290, "peakRssMiB": 29 },
  "log": "…"
}
```

`runtime` and `compile` are the classpaths in graph order, with the JARs of unpacked AARs already expanded. Components of `kind` `none` are platforms, relocations and metadata-only modules. Parts of an AAR that the archive does not contain are absent from `aar`. A failure is `{"ok": false, "error": "…", "log": "…"}` and never carries a partial classpath.

## Caches, integrity and offline operation

The resolver runs only as part of a trusted build. It never evaluates Gradle, POM or module code. Downloads use the system curl with fixed HTTPS origins and no curl configuration file. A redirect is followed only for a file whose checksum the repository itself published, as Maven Central does for the Kotlin compiler. All metadata a pass needs is fetched by one curl process with parallel transfers, and the files and their checksums travel together.

Each downloaded file is checked against the repository's SHA-256 sidecar, or the SHA-1 sidecar when there is no SHA-256. These come from the same HTTPS repository: they detect damaged downloads and do not authenticate the publisher independently. A file named by module metadata must also match the SHA-256 recorded there.

For public JitPack dependencies such as `com.github.User:Repo:Tag`, declare
`maven { url "https://jitpack.io" }` (Groovy) or
`maven { url = uri("https://jitpack.io") }` (Kotlin) in the project's
repository configuration. [JitPack can build artifacts when first requested](https://docs.jitpack.io/);
downloads use the existing bounded curl timeout and retry policy. A failed
build may later be rebuilt, so misses for enabled `com.github.*` coordinates
are not persisted as permanent negatives (old negative markers are ignored).
Retry an online build after the artifact becomes available. Missing optional
`.module` metadata beside a pinned POM is still cached, keeping successful
POM-backed warm and offline builds network-free. Private JitPack repositories and
snapshots are not supported.

| Directory under `$BS_DATA` | Contents |
| --- | --- |
| `maven-v2/<group path>/<name>/<version>/` | Metadata, JARs and AARs in repository layout. Each file has a `.sha256` pin written before publication and a `.origin` note. An `.absent*` marker remembers a miss for the selected repositories, except retriable JitPack misses |
| `aar-v1/<sha256 of the AAR>/` | One unpacked Android library. Extraction happens in a temporary directory that is renamed into place, and an archive containing a link is refused |
| `predex-v1/<D8>-<platform>-min<N>[-cp<classpath>]/` | One dex archive per library JAR, named by the JAR's SHA-256. Below API 24, desugaring depends on the other libraries, so the key then includes the classpath |

| `sig-v1/<sha256 of the JAR>[-<n>].sig` | The signature index of one library JAR. `-<n>` numbers the JARs inside an AAR |

A signature index is a tab-separated text file. Strings escape tab, newline, carriage return and backslash, and other control bytes as `\xHH`.

```
bloodroid-signatures 1
C <access> <class> <superclass> <interfaces,> <generic signature>
K <field> <values…>
F <access> <name> <descriptor> <generic signature>
M <access> <name> <descriptor> <generic signature>
```

`C` starts a public class. `K` lines carry its `kotlin.Metadata` fields (`k`, `mv`, `d1`, `d2`, `xi`, `xs`, `pn`) unchanged, so a reader can decode Kotlin declarations, nullability and extension receivers. `F` and `M` list public and protected fields and methods. Compiler-generated members and `META-INF` classes are left out. Each library is indexed by a short-lived helper process that streams its classes through a sliding window, four libraries at a time, so memory grows with neither the size nor the number of libraries. A JAR that cannot be read gets no index, and the resolution still succeeds.

Every resolution reads metadata through its pin, and every JAR and AAR that reaches a classpath is verified against its pin again. A changed, unpinned or linked cache entry is a failure, not a silent re-download. To repair a damaged file, close Studio, remove the file, keep its `.sha256` pin and rebuild online. Investigate a persistent pin mismatch before trusting replacement content. The caches assume the same trusted local account as Studio.

Set `BS_DEPS_OFFLINE=1`, or `"offline": true` in a graph request, to prevent network requests. A missing file then fails with its repository path. This setting applies only to this resolver. Gradle has its own networking and cache policy. A resolve that downloaded anything repeats version selection until one whole round needs no download, so the cache left by a successful online run is complete for a later offline run.

## Bounds

Memory is bounded by the metadata, not by the artifacts: coordinates are interned once, metadata files are read one at a time into a reused buffer, and JARs and AARs are streamed by curl, `sha256sum` and `unzip` without being loaded. There is no limit on the number of libraries. Now in Android's 259 runtime components resolve with a peak of about 60 MiB cold and 29 MiB warm (see the numbers in `perf/README.md`).

Other limits: metadata files up to 8 MiB, artifacts up to 256 MiB each, build scripts below 64 KiB, 24 parent POMs per library, 48 parallel transfers, four parallel checksum, unzip and signature processes, two D8 processes with serial collection and heaps of at most 512 MiB each, 80 seconds for `resolve` and 20 minutes for `graph`.

## Local JARs

To use only local libraries, append this exact line to the generated `app/build.gradle`.

```groovy
dependencies { implementation fileTree(dir: 'libs', include: ['*.jar']) }
```

Place regular JAR files directly under `app/libs`. The builder calls `build/deps local`, which sorts the paths and applies the class-only checks without contacting a repository. Missing or empty directories give an empty classpath. Symlinks, nested directories, other files and mixed local and Maven declarations are outside this direct build path. The project owner supplies and trusts local files. The builder includes their contents in its cache key.

## Developer checks

```sh
sh build.sh deps
npm run check:native
printf '{}\n' | BS_PROJECT="$PWD/example" BS_DATA="$HOME/.local/share/bloodroid-studio" build/deps resolve
BS_PROJECT="$PWD/example" BS_DATA="$HOME/.local/share/bloodroid-studio" build/deps graph < request.json
node --test tests/deps.test.cjs tests/deps-graph.test.cjs tests/deps-jitpack.test.cjs
BS_DEPS_JITPACK_NETWORK=1 node --test tests/deps-graph.test.cjs
BS_DEPS_NETWORK=1 BS_DEPS_D8=1 BS_DEPS_APK=1 node --test tests/deps.test.cjs tests/deps-graph.test.cjs
```

The default tests resolve offline from fixture caches and need the JDK `jar` tool, `unzip` and `python3`. `BS_DEPS_NETWORK=1` downloads real artifacts from both default repositories. `BS_DEPS_JITPACK_NETWORK=1` checks the public JitPack sample online, warm and offline. `BS_DEPS_D8=1` needs `d8` on `PATH` (or `BS_R8`) and `BS_ANDROID_JAR`. `BS_DEPS_APK=1` additionally needs the compiled builder, Android platform and build tools.

To compare a resolution with Gradle's on a real project, dump Gradle's answer with `perf/deps-dump.init.gradle`, convert it with `perf/deps-request.cjs` and compare with `perf/deps-compare.cjs`. Each script documents its arguments.
