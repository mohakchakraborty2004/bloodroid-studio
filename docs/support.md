# Bloodroid Studio v0.4.0 support matrix

Start with [installation and upgrades](installer.md) or [build Studio from source](electron.md).
Check [verification](verification.md) for the version and environment behind each
result.

## Desktop platforms

Linux packages target x86-64 systems with glibc 2.36 or newer. A musl-based
distribution such as Alpine or an ARM64 host needs a different build.
Portable Linux packages need unprivileged user namespaces for the Chromium
sandbox. See [Linux installation tests](verification.md#linux-package-checks) for the
package formats and upgrade paths exercised.

| Platform | Package or build target | What to check |
| --- | --- | --- |
| Ubuntu 24.04 amd64 | Debian package | Install recommendations for the offline Java starter. Use Setup for Kotlin or a newer SDK. |
| Debian 12 and 13 amd64 | Same Debian package | Check the JDK, platform and build tools in Setup. Ubuntu's recommended Android packages may be unavailable. |
| Fedora 43 x86-64 | RPM | Install with DNF. Review JDK and Android tools in Setup. |
| Portable Linux x86-64 | Tar archive | Check shared libraries and sandbox support. Prefer a system package if user namespaces are blocked. |
| macOS Apple Silicon and Intel | Separate build targets | See the [macOS 15.8.3 results and Gatekeeper rejection](verification.md#macos-package-checks). macOS 13 is an unverified deployment target. [Compiling on Apple Silicon](../packaging/macos/README.md#native-build-and-deployment-target) requires macOS 15. |
| Windows x64 | [Experimental unsigned ZIP](installer.md#windows) | The [Windows Server 2025 checks](verification.md#experimental-windows-checks) cover selected Java and Kotlin builds. Use local SDK and JDK folders. Check the [Windows limits](../packaging/windows/README.md#limits) before choosing a project. |

On Windows, use local module dependencies. External Maven downloads
for projects, Android library manifest merging, Git integration, debugging, Logcat and screen streaming,
the native tester and the warm build helper are unavailable. Phone
pairing, USB deployment, emulators, SmartScreen and UNC paths remain
unverified there.

The [terminal](terminal.md) launches Bash on Linux and macOS and
`cmd.exe` through ConPTY on Windows. The [Android-x86 guest](../guest/RUN.md)
requires Linux. For other device options, see [USB and wireless debugging](devices.md)
and [Android virtual devices](avd.md).

## Android projects

| Goal | Native path | Limits and next steps |
| --- | --- | --- |
| Edit or inspect a project | [Editor](editor.md), [diagnostics](diagnostics.md), [layout preview](preview.md) | Preview is approximate. Check behavior on a device. |
| Open an existing Gradle project | [Project model](project-model.md) reads supported Groovy, Kotlin DSL, catalogs and local convention plugins | Check unread modules in the Build panel. Reading plugin settings does not imply support for all plugin tasks. |
| Start without Gradle scripts | [`bloodforge.toml`](bloodforge.md) describes the app, libraries, generated values and JSON resources | Choose a single configuration format. Mixed native and Gradle build settings are rejected. |
| Build a generated timer | [Direct builder](android-build.md) for Java or Kotlin, XML, assets and class JARs | Review the [dependency rules](dependencies.md) before changing scripts. |
| Build an app with libraries | [Module graph](module-builds.md) for supported Android and JVM modules, AARs, view binding, AIDL, Java processors and KSP | Minimum SDK 21. Check the graph limits for custom source sets, kapt, data binding and file dependencies. |
| Choose a variant or produce a bundle | [Build variant and Build App Bundle](release-builds.md) with flavors, R8 and signing | An unsigned release APK needs signing. A bundle cannot be installed directly. Check splits and dynamic features separately. |
| Compile C or C++ | [NDK, CMake, ndk-build and prefab](native-builds.md) | Install the requested tools in Setup. Device runs can select one ABI. |
| Run checks | [Tests and Android Lint](tests.md) for a module | Debug variant only. See the [tested modules](verification.md#native-test-runs). Lint omits build scripts and test sources. Device tests need an authorized target. |
| Run or debug | [Deployment](deploy.md), [Logcat](logcat.md) and [Java and Kotlin debugger](debugger.md) | Check the selected device and use a debuggable APK for breakpoints. |

The [200-app tracker](../tests/corpus/TRACKER.md) separates project reads,
offline builds and API 35 launches. Its [method and exclusions](../tests/corpus/README.md)
cover a selected set of small apps at `6b97398`. Of 200 projects, 105
read natively, 82 read partially and 13 were unread. Of 164 offline
build attempts, seven produced signed APKs and four reached the foreground
in the launch check. These counts cannot predict compatibility for other
projects.

## When a project needs Gradle

1. Click the project model summary in the status bar to open the Build
   panel. Read the reason for each affected module. Even after a successful
   read, some tasks may require Gradle. Unknown binary plugins, arbitrary programs and custom
   source generation can prevent a native build.
2. Check the specific dependency, build type or plugin named by the
   diagnostic. Review the project before trusting it. Processors, native
   build scripts and tests can run code with your permissions.
3. If the build requires an unsupported task, the builder stops without
   launching Gradle or producing a new artifact. An older APK may still
   be on disk. Use the project's documented Gradle workflow outside Studio
   for those tasks. Keep the original scripts and wrapper when comparing
   outputs. Verify release checks separately, including `lintVital`.
