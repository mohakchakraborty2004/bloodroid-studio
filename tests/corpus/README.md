# Android app compatibility

[Tracker](TRACKER.md) · [Source pins](apps.json) · [Worker receipts and results](results.json) · [117 refusals by cause](REFUSALS.md)

This suite measures the native Studio workers against 200 F-Droid source releases. The sample favors small apps and broad category coverage. Its success rates describe these releases under cold, offline conditions. They do not estimate compatibility across the Play Store. Large integration projects have their own tests and are excluded from these totals.

## Findings

On [Studio 6b97398](https://github.com/mohakchakraborty2004/bloodroid-studio/commit/6b973980e657e1e679bf32efc0f80bd5fa6b75d9), 105 projects imported natively. Of those, seven produced verified debug APKs, 42 hit unsupported build features, 36 needed missing offline dependencies, four required a newer JDK and 16 were excluded for safety. Of the remaining 95 projects, 82 had partial models and 13 were unread. Across the full corpus we requested 164 builds and excluded 34 projects with compiler plugins or processors and two with external native scripts.

Three recurring first diagnostics give maintainers small reproduction cases. Missing namespaces affected 27 apps including `co.garmax.materialflashlight`. Legacy `compile` dependencies affected ten including `com.android.adbkeyboard`. Six apps including `com.nemesis.droidcrypt` had a minimum SDK below 21. Resolving the first diagnostic may reveal other blockers.

Four APKs stayed in the foreground with a live process and no matching crash after six seconds. Screenshots show [World Cup fixtures](evidence/com.dasp.worldcup2026.png), [Box Breathing](evidence/dev.cosmoslab.boxbreathing.png), [Six Shooter](evidence/dk.dustytales.sixshooter.png) with the system fullscreen hint, and [Scribe4](evidence/eu.veldsoft.scribe4.png). The other three launch checks had distinct outcomes.

- `com.documentsui.shortcut` handed off to Android Files. A shortcut can work as intended without keeping its own activity in the foreground.
- `fir.tube` resumed its activity. Its manifest uses private processes including `:transaction`, so an exact package-name lookup could not confirm a PID. The result is inconclusive.
- `com.angrydoughnuts.android.alarmclock` timed out during `am start -W`. Android Settings was in the foreground during the wait. The timeout stopped the first emulator run. We recorded the observation, added per-app timeout handling and resumed the remaining six on a fresh AVD. We classified the handoff and inconclusive result from the recorded ADB output.

### Alarm follow-up

A [separate check](alarm.json) with the same signed APK confirmed a permission handoff. On a fresh API 35 AVD we stopped Settings, verified that it had no process, and started the app without waiting for its own window. After eight seconds the app process was alive, the crash log had no matching entry, and [Settings showed Alarm Klock’s Alarms & reminders screen with access off](evidence/com.angrydoughnuts.android.alarmclock.png). The task history also contained a battery optimization permission request. No permissions were granted. The original timeout stays in the baseline.

## Inputs

The [F-Droid v2 index](https://f-droid.org/repo/index-v2.json) snapshot had timestamp `1798779729419` and SHA-256 `1c01f8040c8e35631c157d41b0c7b1895a55baf1408d28577a6a082948d31b87`. We took the first listed release per package, requiring a source archive of at most 500,000 bytes, a license, category and repository on GitHub, Codeberg or GitLab. We sorted by SHA-256 of the package ID, deduplicated repositories, and cycled through first-listed categories in order of appearance. We skipped archives lacking an Android manifest or Java/Kotlin source. The resulting 200 distinct IDs, repositories and source hashes span 97 categories and total 51,487,291 bytes.

`apps.json` freezes the selection. Each record gives the version code, license reported by F-Droid, upstream repository, archive size, SHA-256 and optional project subdirectory. The source URL is `https://f-droid.org/repo/{id}_{code}_src.tar.gz`. Keep a verified copy of the archives for reruns in case the mirror retires a release. Never replace a missing archive with a moving branch tip. No upstream source or APK is checked in.

## Reading results

- **Import** runs `model read` with full output. Native requires native module statuses and a recognized Android application. Partial and unread preserve the worker's first diagnostic. Unresolved means the worker returned native but could not select an app. A model read does not prove build fidelity.
- **Build** requests the default debug APK from `builder build`, naming the app module when known. The suite excludes builds that declare project compiler plugins, annotation processors or external native scripts in the model. Unsupported means the native graph explicitly rejected the project or requested Gradle. Offline means it reported unavailable cached inputs. Toolchain means a newer JDK was required. Other errors are recorded separately. Signed requires a fresh APK with matching worker digest, valid signature, manifest, DEX and matching package ID (allowing a debug suffix).
- **Runtime** launches verified outputs on a fresh API 35 x86_64 emulator, uninstalls each app after the check and discards the AVD. Launched requires a successful install and cold start, a live process and resumed activity after six seconds, no package crash in the crash buffer and a screenshot. It covers startup only. Untested gives no evidence of runtime compatibility.

## Reproduce on Linux

Use Python 3.11+, systemd, noninteractive sudo for isolated services, an OpenJDK 17 installation at `/usr/lib/jvm/java-17-openjdk-amd64`, Android platform 35 revision 2 and build-tools 36.0.0. The measured JDK was 17.0.21.1. Supply a trusted Kotlin compiler classpath directory with Kotlin 2.1.21 (compiler embeddable, build tools API and implementation, compiler runner, daemon client and embeddable daemon, script runtime and standard library), Kotlin reflect 1.6.10, coroutines core JVM 1.8.0, annotations 13.0, trove4j 1.0.20200330 and R8 8.7.18. Use a separate empty results directory for each run. The trusted Studio tree must contain the migrated workers and matching Forge helper sources. The exact Studio commit and executable SHA-256s for this measurement are in `results.json`.

From the repository root, set `STUDIO` to a clean checkout of the linked Studio revision, `SDK` and `KOTLIN` to the tool directories, and `WORK` to a private scratch directory outside the checkout. On the shared host, give integration priority and reuse existing verified workers. If workers are absent, build them once in the trusted Studio checkout with the pinned toolchain.

```sh
export ANOMALY_BLOOD_ROOT=/workspace/ab-pin/0.0.30
export BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 BLOOD_CPU=generic BLOOD_CC=clang-18
export XDG_CACHE_HOME="$WORK/compiler-cache"
(cd "$STUDIO" && flock /tmp/bloodroid-bench.lock sh build.sh model builder deps)
```

Use only trusted tool directories and a clean host without Gradle. The fetch command reads at most 64 MiB of pinned payloads and rejects redirects. The runner verifies receipts and rechecks every source digest before exposing one archive to each new service. Services use an empty root, private network, read-only tool mounts, no inherited worker environment, 384 MiB non-executable scratch, a 2 GiB memory limit and a 150 second deadline. The worker can read Gradle inputs as data. Staging ignores links and removes wrappers, caches, prebuilt code, shell scripts, local settings and keys. This can affect builds that need those files. No F-Droid recipe, project script, wrapper or repository plugin is executed. The dependency resolver runs offline with a fresh home. APK output is limited to 128 MiB in aggregate.

```sh
python3 -B tests/corpus/run.py fetch "$WORK/archives"
python3 -B tests/corpus/run.py measure "$WORK/archives" "$STUDIO" "$SDK" "$KOTLIN" \
  "$WORK/out" "$(git -C "$STUDIO" rev-parse HEAD)"
```

For launch checks use KVM and a trusted SDK with emulator 37.3.10, platform-tools 37.0.3 and the default Android 35 x86_64 system image revision 2. The following creates a private network namespace and drops privileges before running the emulator. Only loopback is available. Both measurement commands take the shared benchmark lock. The source runner now yields after every 50 apps. The launch command also takes the emulator lock.

```sh
sudo -n unshare --net sh -ec '
  ip link set lo up
  exec setpriv --reuid="$1" --regid="$2" --groups="$2,$3" \
    /usr/bin/python3 -B tests/corpus/emulator.py "$4" "$5"
' sh "$(id -u)" "$(id -g)" "$(getent group kvm | cut -d: -f3)" "$WORK/out" "$SDK"
python3 -B tests/corpus/tracker.py "$WORK/out" "$WORK/report"
```

To reproduce the separate alarm check, put only the original verified APK in a fresh output directory, using its package ID as the filename stem. Invoke `alarm.py` in place of `emulator.py` in the same namespace, pointing to that directory. The check refuses a different APK digest. For an independent run with a new signing key, pass its generated results file via `--baseline`.

Inspect the generated report and screenshots before committing. The commands resume completed rows in the same output directory. Debug keys, APK hashes, process IDs, screenshots and timing can change between runs. Compare stage outcomes and diagnostic reasons. Run the offline regression checks with `python3 -B -m unittest discover -s tests/corpus` and `node --test tests/corpus.test.cjs`.

## Retrying unavailable dependencies

An interrupted [follow-up](retries.json) saved 11 of 36 outcomes. Six builders exceeded the 90-second deadline. Two projects required JitPack and two requested alternate Kotlin compilers, both blocked by the transport policy. One repository checksum was unavailable. The other 25 have no saved retry result. None of these outcomes proves a native incompatibility. There is no measured comparison with earlier Studio releases.

The opt-in command below selects only the 36 offline misses. It requires the original Studio workers and a fresh output directory. Optional `--fixture` arguments each point to a trusted native `maven-v2` directory. The measured run reused native artifacts from AntennaPod, Thunderbird and Now in Android.

```sh
python3 -B tests/corpus/retry.py "$WORK/archives" "$STUDIO" "$SDK" "$KOTLIN" \
  "$WORK/resolved" --fixture "$AP" --fixture "$TB" --fixture "$NIA"
```

Each group of 12 projects releases the benchmark lock before the next group. The native resolver selects dependencies and verifies artifact checksums as usual. A Unix socket transport takes the place of curl inside each sandbox. It serves matching origin records with valid SHA-256 pins, or requests artifacts and sidecars from Google Maven and Maven Central over HTTPS. It rejects redirects, other repositories including JitPack, compiler plugin downloads and alternate Kotlin compilers. The run allows 1,800 outbound requests and reserves at most 128 MiB of payload with a 32 MiB per-file limit. Requests without an acceptable Content-Length are refused. The transport keeps per-app request receipts in the output directory. Repository availability and versions selected by dynamic dependency declarations may change.
