# Tests and Android Lint

Select **Tests** in the bottom dock. The panel runs the local tests and the
device tests of a module, shows each result as it arrives, and checks a
module with Android Lint. Nothing of it runs while no test is running.

![The Tests panel after a run with a failed test](images/tests/panel.png)

## Running tests

Choose **Unit tests** or **Device tests**, then the module. The list shows the
test files, their classes and their methods, read from the sources without a
build. Select the play button of a file, a class or a method to run only
that, or **Run all** for the module. **Rerun failed** runs the methods that
failed last time. **Stop** ends the run and everything it started.

Select a test to read its error and its output. Frames of a stack trace that
belong to the project are links to the line in the editor.

Files with unsaved changes are saved before a run. Like a build, a run
executes code of the project, so the project must be trusted first.

### Unit tests

![The tests of an AntennaPod module, compiled and run without Gradle](images/tests/antennapod.png)

JUnit 3 and 4, JUnit 5 and other engines of the JUnit platform, and
Robolectric work for Android and JVM modules. Studio compiles the module, its
tests and the modules below it through the [module graph](module-builds.md):
what has not changed is not compiled again. The tests then run in one JVM that
ends with the run:

- at most 512 MiB of heap and 512 MiB of class metadata, the limit Gradle
  uses by default. `BS_TEST_HEAP_MB` changes the heap.
- the JDK Studio builds with, and the module's folder as working directory.
- `android.jar` with methods that throw "not mocked", or return defaults with
  `unitTests.returnDefaultValues`. It is prepared once per platform.
- merged resources, assets and manifest for Robolectric with
  `unitTests.includeAndroidResources`.
- test dependencies before those of the app, in Gradle's order.
- resource folders the build file adds to a test source set. Added folders
  of test code are unsupported.

If the project uses JUnit 5 without the platform launcher, Studio adds the
launcher of the same version, as Gradle does.

### Device tests

Studio builds the app and its `androidTest` APK, installs both on the selected
device and runs `am instrument` with the runner and the arguments of the
build file. Results are read while the tests run. Only the test APK is
removed and installed again when its signature does not fit. The app is never
uninstalled, because that deletes its data: the panel says so and stops.

### Unsupported test builds

Studio never starts Gradle or the project wrapper for unit or device tests.
If the native builder cannot compile the selected module, the panel shows
the reason and stops before running tests or installing APKs. Examples
include test-specific Kotlin annotation processors such as `kspTest`,
test fixtures, custom test source folders and minified device test variants.
Ordinary module-level KSP and Kotlin Compose plugins are separate from
test-specific processors.

## Android Lint

![Android Lint findings in the editor and under Problems](images/tests/lint.png)

**Run Android Lint** checks the selected module with the lint version that
belongs to its Android plugin. The first run downloads lint through the
[native resolver](dependencies.md) (about 110 MB). Lint runs in one JVM with
at most 1 GiB of heap and ends with the run. Gradle does not run.

Findings are marked in the editor and listed under **Problems** with their
issue ID and an explanation. They stay until the file is edited or lint runs
again. Lint never runs by itself.

Studio reads `disable`, `enable`, `checkOnly`, `baseline`, `lintConfig` and
`checkDependencies` from the `lint` block. With `checkDependencies` enabled,
the results include source and resource findings from project dependencies.
Each dependency keeps its own `disable` and `checkOnly` filters.
An internal lint error or incomplete report leaves existing diagnostics in place.

Differences from `gradlew lintDebug`:

- Build files are not checked, so there is no `GradleDependency` or
  `AndroidGradlePluginVersion`. Findings about the target SDK are shown in the
  manifest.
- Test sources are not checked.
- The selected module and its dependencies share a source analysis session.
  Library manifests and resources keep their own module settings. The standalone
  project description does not include asset folders.

## How it works

`build/tester` is a native worker. `testRun` starts one detached job that
compiles through `builder tests`, runs the JVM or `am instrument` and writes
one JSON line per event to the private session folder. The panel reads new
events every 300 ms while a job runs and holds no timer otherwise. One job
runs at a time. Closing the project or the window ends it.

| Request | Purpose |
| --- | --- |
| `testList` | The test files, classes and methods of every module |
| `testRun` | Starts a job: `set` is `test`, `androidTest` or `lint`, with `module`, and optionally `classes`, `methods` and `serial` |
| `testState` | Events after the offset `from`, and whether the job is running |
| `testStop` | Ends the job and every process it started |

## Measured

These development measurements predate the v0.4.0 candidate. See
[performance](../perf/README.md#v040) for the candidate measurements.

AntennaPod's `:parser:feed` (34 tests) on 2 cores with 4 GB, 1 January 2027. Time and peak memory of the whole process tree. Studio ran three rounds and Gradle two, on a shared machine, so the ranges are wide.

| | Studio | Gradle, no daemon | Gradle, warm daemon |
| --- | --- | --- | --- |
| Clean | 7.6–15.7 s, 229 MiB | 35.9–55.9 s, 1,249 MiB | not measured |
| After an edit | 3.8–7.1 s, 228 MiB | 20.7–23.7 s, 915 MiB | 2.2–3.0 s, holds 0.9–1.3 GiB afterwards |
| One method, nothing changed | 2.2–3.4 s, 214 MiB | not measured | not measured |
| Android Lint | 4.3–6.3 s, 237 MiB | 42.2–43.8 s, 961 MiB | not measured |

### Worker comparison on 2 January 2027

The same AntennaPod module ran on the earlier PR workers and the Anomaly
Blood 0.0.30 workers. Each cell gives median wall time and maximum sampled
process-tree RSS over three runs after a warm-up. Both versions ran all 34
tests and reported zero lint findings, matching Gradle. Six seconds after
the runs, both had zero worker processes left.

| Workload | Earlier workers | Anomaly Blood 0.0.30 |
| --- | ---: | ---: |
| Unit tests, 4 cores | 2,599 ms, 353.1 MiB | 2,593 ms, 352.7 MiB |
| Unit tests, 2 cores and 4 GiB | 2,602 ms, 255.1 MiB | 2,578 ms, 254.9 MiB |
| Lint, 4 cores | 3,115 ms, 356.6 MiB | 3,141 ms, 356.1 MiB |
| Lint, 2 cores and 4 GiB | 3,184 ms, 251.6 MiB | 3,242 ms, 251.5 MiB |

In the first comparison lint took 26 ms and 58 ms longer at the median.
Six more alternating pairs showed a smaller difference of 11 ms faster
on four cores and 0.5 ms slower on two.

The lint JVM now starts with a 32 MiB heap and compiles hot methods sooner.
The heap can still grow to 1 GiB. Four alternating pairs after a warm-up
on the same module gave these medians and maximum process-tree RSS values.
Every run reported zero findings, matching Gradle.

| Lint | Earlier workers | Updated worker |
| --- | ---: | ---: |
| 4 cores | 3,115 ms, 356.9 MiB | 2,941 ms, 252.4 MiB |
| 2 cores and 4 GiB | 3,201.5 ms, 251.7 MiB | 3,103.5 ms, 249.9 MiB |

## Limits

- The debug variant only, with the flavor a build uses.
- Tests run one after the other in one JVM. `maxParallelForks`, `forkEvery`,
  sharding and the Android Test Orchestrator are not used.
- Test options set on Gradle tasks, such as `tasks.withType<Test>`, are not
  read.
- There is no code coverage, and tests cannot be debugged from the panel.

## Checks

`tests/tester.test.cjs` covers the worker, and `tests/tests-panel.test.cjs`
drives the panel in a browser with a scripted worker.

The reference runs compared individual outcomes against Gradle XML. All
67 AntennaPod tests in `:parser:feed` and `:ui:chapters` matched. With the
combined Compose and KSP support, both `:app-wearos` tests and 41 Now in
Android tests across `:core:common`, `:core:domain`, `:core:data` and
`:lint` matched without a Gradle fallback. All 16 fixture outcomes matched
after mapping JUnit 5 display names to method names and invocation numbers.

Standalone lint matched Gradle by issue ID, file name and line for
Now in Android's `:core:data` (3) and `:core:notifications` (2), and
AntennaPod's `:parser:feed`, `:ui:common` and `:net:common` (0 each).
The emulator ran the ndk-samples native test and a fixture with one pass,
one deliberate failure and one skip.
