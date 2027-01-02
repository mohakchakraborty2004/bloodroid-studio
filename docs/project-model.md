# Project model: build files and build logic, read without Gradle

For projects without build scripts, see [native bloodforge.toml projects](bloodforge.md).

Studio reads `settings.gradle(.kts)`, every `build.gradle(.kts)`, the version
catalogs and the project's own build logic (`buildSrc`, `build-logic` and
other included builds) itself and keeps one model per Gradle project. The
reader is written in Blood. It never runs Gradle, starts no JVM and executes
nothing of the project. There is no import step and no fallback: a project
either is read, or is reported with the reason it cannot be built.

| Status | Meaning |
| --- | --- |
| Read natively | Every project was read. |
| *:path* cannot be built: *reason* | That project uses something Bloodroid has no native build for. The others are read. |
| *n* projects cannot be built. *:path*: *reason* | The same for several projects. Click the status for the list. |

The tooltip and the Build panel list each project with its own reason, for
example `app/build.gradle.kts line 3: plugin 'org.example.codegen' is not
supported: Bloodroid has no native build for it`. A reason always names the
file, the line and the plugin, block or expression. Nothing is skipped to
produce some build.

## What is read

- Settings: `include` (also inside `if`, `for` and `forEach` over known
  lists), `includeBuild` with dependency substitutions, `rootProject.name`,
  custom `projectDir`, `versionCatalogs` and feature previews.
- Version catalogs: versions (plain, `ref`, rich), libraries, bundles and
  plugins, through `libs.x.y` accessors and through
  `libs.findVersion/findLibrary/findPlugin/findBundle` in build logic.
- Plugins: `plugins {}` with `id`, `kotlin()`, `alias(libs.plugins.x)`,
  back-ticked names, `apply false`, `apply plugin:`, `apply(plugin = ...)`,
  `pluginManager.apply`, `plugins.withId` and `pluginManager.withPlugin`.
- Android: namespace, compile, minimum and target SDK, application ID,
  version code and name, build types including `initWith`, flavor dimensions
  and product flavors, `buildConfigField`, `resValue`, build features,
  compile options and source sets, and what `androidComponents` callbacks set
  on those.
- Kotlin and Java: `jvmTarget` on the extension and on compile tasks,
  `jvmToolchain`, source and target compatibility, and the Android target,
  source sets and dependencies of Kotlin Multiplatform projects.
- Dependencies in every configuration: coordinates as strings, maps or named
  arguments, catalog libraries and bundles, `platform`, `enforcedPlatform`,
  `testFixtures`, `project(":x")`, type-safe `projects.x`, `files` and
  `fileTree`, with `exclude` and `isTransitive`; and the ones the Android
  plugin adds itself for view binding, data binding and baseline profiles.
- Root `allprojects {}` and `subprojects {}` blocks, applied to the projects
  they name.

## Build logic

Convention plugins are evaluated, not guessed:

- Plugin classes (`class X : Plugin<Project>`) registered in `gradlePlugin {}`
  or through `META-INF/gradle-plugins`, and precompiled script plugins named
  after their file (`sample.android.library.gradle.kts`).
- Top-level and extension functions, objects with constants, enums, classes
  with properties, and top-level values of the build logic sources.
- `extensions.configure<T> {}`, `extensions.getByType<T>()` and
  `configure<T> {}` for the Android, Kotlin, Java and version catalog extensions.
- Control flow and values: `if`, `when`, `for`, `forEach`, `?:`, `?.`, string
  templates, lists, maps and pairs, arithmetic and comparisons, `vararg` and
  default arguments, `apply`/`with`/`run`/`let`/`also`.
- `gradle.properties`, `providers.gradleProperty`, `extra`/`ext`, and
  `.properties` files of the project loaded with `java.util.Properties`.
- `afterEvaluate`, `finalizeDsl` and `withPlugin` blocks run in Gradle's
  order, with the variables they captured.

The reader runs nothing outside itself with one exception: read-only `git`
queries (`rev-parse`, `rev-list`, `describe`, `log`, `show`, `tag`, `branch`)
that build scripts use for version codes and commit hashes. `.git/HEAD` is
then an input of the model. Any other program is refused by name.

A condition on something the reader cannot know, such as an environment
variable of a CI server, is followed only when both outcomes give the same
model. Otherwise the project is reported.

## Built-in plugins

These are understood without any plugin code being run, and appear in the
model so the build can act on them:

| Area | Plugins |
| --- | --- |
| Android | `com.android.application`, `com.android.library`, `com.android.test`, `com.android.dynamic-feature`, `com.android.lint`, `com.android.kotlin.multiplatform.library`, `androidx.baselineprofile` |
| Kotlin and Java | `org.jetbrains.kotlin.android`, `.jvm`, `.multiplatform` (Android target), `.kapt`, `.plugin.compose`, `.plugin.serialization`, `.plugin.parcelize`, `.plugin.allopen`, `.plugin.noarg`, `java`, `java-library`, `java-test-fixtures`, `application`, `org.jetbrains.compose` |
| Processors and injection | `com.google.devtools.ksp`, `com.google.dagger.hilt.android`, `androidx.room`, `dev.zacsweers.moshix` |
| Code generators | `androidx.navigation.safeargs` (and `.kotlin`), `com.google.protobuf`, `com.squareup.wire`, `app.cash.sqldelight`, `com.squareup.sqldelight`, `com.apollographql.apollo` (and `apollo3`), `com.github.gmazzo.buildconfig` |
| Services | `com.google.gms.google-services`, `com.google.firebase.crashlytics`, `com.google.firebase.firebase-perf`, `com.google.android.gms.oss-licenses-plugin`, the Maps secrets plugin |

Tools that do not change what is compiled are accepted and left out of the
model: Spotless, detekt, ktlint, checkstyle, dependency analysis and update
checkers, publishing, signing, Dokka, Kover, JaCoCo and similar.

Being in the model means the reader understands the plugin's configuration.
Whether a given build can be produced natively is decided by the build graph
(see [Module builds](module-builds.md)), which refuses by name what it
cannot build yet.

## What is refused

A project is `unread`, with file, line and cause, when it has:

- a plugin that is not in the tables above, or a convention plugin whose
  source is not in the project (a published binary plugin)
- a Kotlin compiler plugin the project builds itself
- tasks wired into the build (`preBuild.dependsOn(...)`, `doFirst`/`doLast`
  on build tasks) or sources that a custom task generates
- values that come from running a program other than `git`, from the
  network, or from code the reader cannot follow
- a settings script that computes the project list from the file system

A value that only a test run or Android Lint uses never makes a project
`unread`. It is kept with its reason, and the test run goes to Gradle.

An unknown plugin at the root can change every project, so all of them are
refused. A root project that builds nothing and only registers its own tasks
stays native.

## Memory

The reader never frees memory. Builds with more than 24 projects are
therefore evaluated four projects at a time in short-lived copies of the
reader process (`fork`), which send back only the finished model, its reasons
and the inputs they read. The parent keeps the parsed build logic and the
results. A copy that stops costs one project a reason, not the whole read.
Thunderbird's 152 projects peak at about 19 MiB.

## Cache

One record per project root is stored in `$BS_DATA/project-model`. Its key is
a SHA-256 over every input the reader used: settings and build scripts,
applied scripts, version catalogs, `gradle.properties`, the wrapper
properties, files of included builds and `buildSrc`, the listings of
directories named by `fileTree`, and markers for files that were looked for
and absent. A later read with the same hash returns the saved record. A
record that cannot be parsed is rebuilt.

## Model

`build/model read` takes `{"full":true}` and returns the summary and one
entry per project. Values are the declared ones; an undeclared value is
`null`.

```json
{"status":"native","reasons":[],"path":":app","dir":"app","buildFile":"app/build.gradle.kts",
 "plugins":["com.android.application","org.jetbrains.kotlin.android"],
 "android":{"namespace":"org.example.app","compileSdk":"35","minSdk":"23","targetSdk":"35",
  "applicationId":"org.example.app","versionCode":1,"versionName":"1.0",
  "buildTypes":[{"name":"debug","debuggable":true,"minifyEnabled":false,"shrinkResources":false,
   "applicationIdSuffix":null,"versionNameSuffix":null}],
  "flavorDimensions":[],"productFlavors":[],"buildConfigFields":[],"resValues":[],
  "buildFeatures":{"compose":true},
  "compileOptions":{"sourceCompatibility":"17","targetCompatibility":"17","coreLibraryDesugaringEnabled":false},
  "sourceSets":[]},
 "java":null,"kotlin":{"jvmTarget":"17"},"jvmToolchain":null,
 "dependencies":[{"configuration":"implementation","kind":"module","group":"androidx.core","name":"core-ktx","version":"1.15.0"},
  {"configuration":"implementation","kind":"project","path":":core:data"}]}
```

`status` is `native` or `unread`. The summary has `state` (`native`,
`partial` when some projects are unread, `unread` when none could be read),
the counts `native` and `unread`, and the first reason. Source sets list
only directories that differ from the defaults. A Kotlin project whose compile
tasks set their own target also has `kotlin.compileTaskJvmTarget`.

`android.agp` is the version of the Android plugin. `android.options` lists
what release builds need beyond these values, in the order the build files
set them: rule files, placeholders, fallbacks, resource configurations and
the signing configuration a build type or flavor names. Each entry has a
`scope` (`defaultConfig`, `flavor:free`, `buildType:release`, `variants`), a
`name`, an `op` (`=` starts over, `+` adds, `?` could not be read), a `key`
for maps and a `value`. An entry that could not be read stops only the builds that need it.

The answer has `variants`: the app module, its default variant and each
variant with its build type, flavors, and whether it is debuggable and
minified. See [Release builds](release-builds.md).

Signing settings are not in the model or its cache, because they can hold
passwords. The builder asks for them with `build/model signing` when it
signs. That reads the build files again and answers over a pipe. The router
does not offer the operation.

Router operation: `model` returns the summary and per-project status. It runs
nothing of the project and needs no trust.

## Checks

```sh
node --test tests/project-model.test.cjs
node perf/model.cjs /path/to/project                       # read time, peak memory, counts
node perf/model.cjs /path/to/project --gradle              # developer check: run Gradle once and diff every project
node perf/model.cjs /path/to/project --reference out.json  # diff against an export saved with --save
```

Studio never runs Gradle to obtain a model. The `--gradle` form is a
developer tool: it runs the project's own Gradle with `perf/model.init.gradle`
(not part of the installed app) and exits with 1 when a natively read project
differs from what Gradle reports.
