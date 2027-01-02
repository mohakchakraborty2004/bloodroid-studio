# Native Android projects with bloodforge.toml

The native configuration is optional. Studio can read supported Gradle
scripts through the [project model](project-model.md). For a native project, put
`bloodforge.toml` in the project root alongside the `app/` directory.
Studio reads the declarations directly and uses the same module graph,
compilers, SDK tools, signing and APK cache.

Choose one source of build settings. Studio rejects a native configuration
alongside `settings.gradle`, `build.gradle` or their Kotlin DSL equivalents at
the root or in a declared module. This prevents a configuration from hiding
a script's plugins, task wiring or dependencies. An invalid native project
stops with a reason. Studio never runs a wrapper or plugin to complete it.

## A Java app

Keep the normal layout, including `app/src/main/AndroidManifest.xml`,
`app/src/main/java/` and `app/src/main/res/`. An app can start with this file.

```toml
[app]
namespace = "org.example.reader"
compileSdk = 35
minSdk = 23
targetSdk = 35
versionCode = 1
versionName = "1.0"
```

The namespace, compile SDK and minimum SDK are required for each module.
An app also requires a target SDK. SDK levels must be integers from 21 to
99 in ascending order, allowing equal values. The application ID defaults
to the namespace. Set `applicationId` in `[app]` to override it. Use
`kotlin = true` for a Kotlin module. The default is Java.

To try this with a generated Java timer, create it with application ID
`org.example.reader`. In a **new directory**, copy only the original
`app/src/` tree to `app/src/` and save the example as `bloodforge.toml`
beside `app/`. Keep the original project intact. Open the new directory
in Studio, check the model status and build the debug variant after reviewing
the project. Verify the APK and launch it before moving more settings.

## Replace custom generation with declarations

This example gives an app a network library and replaces two common build
steps. The network library reads a backend URL into a Java constant, and
the app generates a title resource. Both values come from the same file.
The debug build also overrides a default channel constant.

```toml
[app]
namespace = "org.example.reader"
compileSdk = 35
minSdk = 23
targetSdk = 35
implementation = [":network"]

[app.buildConfig]
CHANNEL = "stable"
REPORTING = false
MAX_RETRIES = 3

[app.debug.buildConfig]
CHANNEL = "development"

[app.strings]
welcome = "Welcome to Reader"

[app.stringsFrom]
app_name = "config/product.properties#title"

[library.network]
namespace = "org.example.reader.network"
compileSdk = 35
minSdk = 23
kotlin = true
api = ["com.squareup.okhttp3:okhttp:4.12.0"]

[library.network.buildConfigFrom]
BACKEND_URL = "config/product.properties#backend.url"
```

Create `config/product.properties` at the root.

```properties
title=Reader
backend.url=https://example.org/api
```

The app can now use `BuildConfig.CHANNEL` and `R.string.app_name`. The library
can use `org.example.reader.network.BuildConfig.BACKEND_URL`. Generated values
are public in the APK and may appear in the model and build cache. **Keep
secrets out of these inputs.**

* `[library.network]` declares `:network` in `network/`. Use a single directory
  name made of ASCII letters, digits, underscores and hyphens. Declare the
  module before its generation tables. One `[app]` is required.
* `implementation` and library `api` accept single-line arrays of double-quoted
  strings. Each entry names a declared library or a Maven dependency with
  a fixed `group:name:version`. Arbitrary processors and plugin IDs are
  unsupported.
* `buildConfig` accepts strings, booleans and signed 32-bit decimal integers.
  `strings` accepts literal strings. Use a valid identifier for each name.
  BloodForge quotes Java and Android literals and escapes XML. Do not put
  expressions or extra Java quotes in the value.
* `buildConfigFrom` and `stringsFrom` read individual strings using
  `"relative/path.properties#key"`. Use unescaped `key=value` lines.
  Surrounding whitespace is trimmed. Blank lines and lines starting with
  `#` or `!` are skipped. Missing or duplicate requested keys, backslash
  escapes, absolute paths, symlinks and parent traversal are errors.
* Insert `.debug` or `.release` before any generation table name to override
  the default for that build type. A name may have only one source per scope.
  All declared inputs must be valid, including those for other build types.

## Package a JSON catalog

Use `rawJson` for a task that copies a feature catalog into a generated
Android raw resource and gives it a valid resource name. For example, add
this table to the app and save the following UTF-8 document as
`config/feature-flags.catalog.json`.

```json
{"flags":["reader"]}
```

```toml
[app.rawJson]
feature_flags = "config/feature-flags.catalog.json"
```

The builder checks the JSON and packages the original text as
`res/raw/feature_flags.json`. Read it with
`resources.openRawResource(R.raw.feature_flags)`. Use a lowercase identifier
for the resource name. Library and build type tables follow the same rules
as generated strings. This operation copies a document. It does not generate
Kotlin enum classes, evaluate flags or run a schema processor.

## Limits and diagnosis

The reader accepts a small TOML subset. Use one declaration per line, bare
keys, double-quoted strings with `\\` and `\"` escapes, and `#` comments
outside strings. Each UTF-8 input is limited to 64 KiB, with at most 64
inputs including the configuration, 128 modules and 1,024 declarations.
Generated values across all modules are limited to 4 MiB in total.
Use forward slashes for project-relative input paths. Drive letters and
colons in paths are unsupported.
Unknown tables or keys, shell commands, arbitrary tasks, callback code and
binary plugins have no implicit equivalents. For example, `[app.tasks.exec]`
reports the table name and line and stops before building.

Saving `bloodforge.toml` in the editor refreshes the project model.
In a native project, saving a `.properties` or `.json` file also triggers a
refresh. Check the Build panel for any new errors.

The native reader checks the configuration and referenced files each time.
Their contents contribute to the model fingerprint. Editing a value can
invalidate an APK even when no source file changed. Existing projects
without this file continue to use the normal model cache.

Run `node --test tests/bloodforge.test.cjs` with the model and builder workers
built. With the [module build tools](module-builds.md) installed, set
`BS_GRAPH_APK=1` to verify a signed two-module APK and an incremental edit.
