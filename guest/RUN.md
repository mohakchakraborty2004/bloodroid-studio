# Run Android apps on the Studio guest

Use the IDE's virtual device setup to [provision Android-x86](IMAGE.md).
Start the guest and wait for it to be ready. Select **Android 9 · Studio** (private ADB target `127.0.0.1:15555`)
for Run, Debug, Logcat and Stop. The IDE can deploy any signed APK
compatible with the guest's Android 9 (API 28) and x86 architecture.
The runner leaves the welcome screen and all consent choices alone.
Stopping the app keeps the guest running. Stopping the guest discards
the session's disk writes, including app installations.

This old OS is for isolated testing with disposable data. Use a trusted
local account and machine. The ADB endpoint is loopback-only, so other
processes on that machine can reach it. The guest gets no outside
network access, physical USB devices, host mounts or shared clipboard.

## Native Studio integration

The Electron host supplies private `BS_SESSION` and `BS_DATA` directories,
`BS_BIN` for the compiled workers and `BS_OS` for the host platform. The
router invokes the Blood `guest` executable with one JSON request on stdin.
The tools worker manages the optional [guest download](IMAGE.md).

* `guest status` accepts `{}`. The response includes `state`, `component`,
  `active`, `ok` and up to 32 KiB of runner output in `log`.
* `guest virtual` accepts an `action` of `start`, `stop` or `status`. A start
  requires Linux, an idle installer, the provisioned image and QEMU. A
  private monitor keeps the foreground runner alive between requests.
  The router lists `@studio` only when the runner reports `ready`.
* `guest close` ends the session's monitor and runner. The monitor also
  stops its own child if the session directory disappears. Its stop request,
  progress, PID and completion files are scoped to the Studio session.

The runner owns the guest lock and the isolated ADB server. The device
worker uses that server only for explicit Studio guest actions. macOS
builds support physical devices and report this Linux guest as stopped.

## Host interface

Use the compiled `build/runner` as a normal user with the private working
directory `$XDG_DATA_HOME/bloodroid-studio/guest` or
`~/.local/share/bloodroid-studio/guest`. Protect this directory with mode
0700. The verified `kernel`, `initrd.img` and `android.img` belong here.
The runner creates its own ADB key, Unix socket, lock and logs in this
directory. Keep it separate from source trees and untrusted files.

- `runner --start` stays in the foreground. Launch it asynchronously,
  drain or redirect both output streams and retain the process handle.
  A second launch in the same directory fails. It never chooses an APK.
- `runner --status` prints `stopped`, `starting` or `ready`. Readiness
  requires `sys.boot_completed=1` on the runner's own transport.
  Capture startup errors from the long-running process.
- `runner --stop` requests shutdown. Wait for the start process to exit
  before restarting. For cancellation, the host may terminate its dedicated
  process group. Linux parent-death signals protect against orphaned
  children. A stale readiness file alone cannot report a running guest.

Scope `ADB_SERVER_SOCKET=localfilesystem:<absolute guest directory>/guest-adb.sock`
to ADB clients targeting the ready guest. Always pass `-s 127.0.0.1:15555`
for device actions. Retain the normal ADB environment for physical devices.
ADB Unix socket paths must fit Linux's 107-byte pathname limit. Do not run
`adb kill-server` against the shared host server.

On Ubuntu 24.04 x86-64 the runtime needs Android Platform Tools and
QEMU system x86 with SeaBIOS, its TCG module and user-mode networking.
Tested with ADB 34.0.4 and QEMU 8.2.2. KVM is preferred when accessible.
Otherwise QEMU uses software emulation. Allow 4 GiB guest RAM, additional
host RAM for emulation and temporary disk space for the snapshot. The
runner uses four virtual CPUs, a 1024×768 framebuffer and Ethernet
(`VIRT_WIFI=0`) on a restricted QEMU user network.

Cold software boots can take minutes. A four-CPU test host reached
Android in about 251 seconds. A first installation took about 140
seconds while Android optimized system packages. An ADB client timeout
can precede successful installation. Check the guest before retrying.
The runner allows 20 minutes for boot. Check `serial.log`, `connect.log`,
`boot.log` and stderr for startup failures.

## Maintainer verification

Run `npm run check:native` from the repository root. The offline tests
check binary process I/O, timeouts, cancellation, file operations, guest
status and rejected startup requests without downloading or starting
Android. To run just the UI self-test on Linux x86-64, use

```sh
sh build.sh runner
build/runner --self-test
```

The self-test checks UI state and bounds parsing offline. For a real
smoke test, prepare a separate private working directory containing the
three provisioned files and a signed Studio Java timer APK named
`orbit.apk` with package `com.example.orbit`. Symlinks to trusted input
files work. Use the absolute path to `build/runner --verify` from there.
The app and guest OS are external inputs. The test uses its own loopback
port 15556, installs Orbit on a new snapshot and launches `.MainActivity`.
It checks 25:00, taps Start, captures the running screen, pauses to let
UIAutomator become idle, verifies a decreased timer and Resume, then
taps Reset and checks 25:00 and Start session again.

A successful run returns 0 and prints `Orbit launch, countdown and reset
verified.` Review the current run's `orbit-{start,running,paused,reset}.png`,
the three idle XML hierarchies and `android.log`, `install.log`,
`launch.log` and `activity.log`. The guest closes after verification.
Exit codes 1–8 cover arguments, prerequisites, lifecycle and boot failures.
Codes 10–13 cover fingerprint, installation, wake and launch. Codes 14–16
identify the initial, paused and reset stages. Code 17 indicates a log
capture failure.
