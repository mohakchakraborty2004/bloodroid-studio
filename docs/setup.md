# Studio setup

Open **Manage tools** on the welcome screen or **Studio setup** in the editor.
Studio checks the tools already on your computer. The check works offline.
Choose **Set up** next to the feature you want. Review the missing components
and estimated download before continuing.

On [experimental Windows x64](installer.md#windows), select an existing
JDK, Android SDK or standalone Platform Tools folder on a local drive.
Setup cannot download those tools on Windows. Kotlin setup requires
consent to download its pinned libraries.

## Choose a build path

- **Java & XML** builds simple Android apps directly. The Ubuntu 24.04 x86_64
  package recommends the Android platform and DEX tools for the starter.
  On Debian, check for missing components after [installation](installer.md). On macOS, Studio looks
  for an installed JDK and Android SDK, including Android Studio and standard
  Java installations. If needed, Studio downloads Temurin JDK 17 for Apple
  Silicon or Intel, Android API 35 and Build Tools 34.0.0.
- **Kotlin & XML** shares Java's tools. It adds Kotlin 2.1.21 and the compiler
  dependencies, including D8 8.7.18, about 84 MB in total. The older D8 shipped
  with Build Tools 34 has trouble reading Kotlin 2.1 metadata. When at least
  2 GiB of memory is free, Setup then prepares the compiler for faster builds,
  which takes about 11 s and 105 MB of disk. See
  [Kotlin and Java compilation](kotlin-builds.md#memory).
- **Annotation processing** adds KSP and kapt tools for the installed Kotlin
  compiler. The [module graph](module-builds.md) supports selected processor
  configurations. A module with `kapt` dependencies requires a separate build.
- For a project with Gradle scripts, check the [project reader](project-model.md)
  and [build limits](support.md#when-a-project-needs-gradle). Installing
  Gradle separately does not add native support for custom plugins or tasks.
  Setup no longer downloads Gradle. The router preserves your own
  `GRADLE_USER_HOME` setting.
- **Native code** is optional. It installs the NDK and the CMake version that
  the open project asks for, or the defaults of its Android plugin, and
  nothing else. An NDK is a download of about 700 MB and takes 3 GB of disk
  space. See [Native code](native-builds.md).

**Android Platform Tools** provides ADB for device access. Studio can detect
ADB separately from the build SDK. If you already have it, Java and Kotlin
setup leave it in place. If you only need a USB connection, Platform
Tools is a separate download of about 10 MB on Linux or 17 MB on macOS.
The optional Android 9 virtual device is available on Linux.

## Review and installation

When Google SDK packages are needed, Studio fetches the full
[download agreement](https://developer.android.com/studio/terms?hl=en) and
[SDK package agreement](https://dl.google.com/android/repository/repository2-3.xml)
for review. Standalone ADB setup shows the
[Platform Tools agreement](https://developer.android.com/tools/releases/platform-tools).
Only proceed if you agree. Each review applies to one component and expires
after 15 minutes. A failed or changed review requires a fresh confirmation.

Studio verifies SHA-256 checksums before installing packages from Google,
Maven Central and GitHub.
Direct SDK setup extracts the selected packages without downloading or launching
the Android command-line tools. It never answers license prompts or adds
license records to another SDK.

## Storage and recovery

Studio keeps managed tools in your account. On Linux the folder is
`$XDG_DATA_HOME/bloodroid-studio` or `~/.local/share/bloodroid-studio`.
On macOS the default is `~/Library/Application Support/bloodroid-studio`.
Studio passes paths to each build or device operation without changing shell
startup files. Expand **Installation details** to see detected paths.

Use **Cancel download** to stop an installation. After a connection or disk
space error, read the log and use **Retry**. Studio reuses complete components
and verified Kotlin files. Replaced private tool directories are preserved
with a `.previous-` suffix. If Google changes an agreement and Studio cannot
verify it, check for a Studio update.
