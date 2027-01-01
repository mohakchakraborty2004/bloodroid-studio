# Devices and debugging

The Ubuntu package supplies ADB and QEMU. Use **Devices → Start virtual device** for a local Android 9 session. Review the [image download](../guest/IMAGE.md) and start the device after installation. When the [Blood runner](../guest/RUN.md) reports ready, choose **Android 9 · Studio**. The host uses a private ADB socket for this target and preserves the system ADB server for other devices.

Choose **View screen** from Devices or Build for the selected target. Studio displays [live H.264 video](mirror-ui.md) when supported and falls back to periodic screenshots. Click the image to tap or drag to swipe. Back, Home and Wake send Android key events. Close the panel to end capture. No screenshots are written to disk by this feature. Use **Stop virtual device** to discard guest changes. Use disposable data on a trusted computer because other local processes can reach the loopback device port.

See [Test an app on Android](device-workflow.md) for wireless pairing, personal AVDs, Apply and the app profiler.

## Connect a phone over USB

1. Connect an unlocked phone with a USB data cable. Enable **USB debugging** in Developer options.
2. Open **Devices**. Studio scans every few seconds while this panel is visible. Click **Refresh devices** for an immediate scan. If Studio cannot find ADB, click **Install Platform Tools**. You can also use **Studio setup → Android Platform Tools**.
3. Click **Fetch terms** to review [Google’s Platform Tools terms](https://developer.android.com/tools/releases/platform-tools). If you agree, check the box and confirm. Studio downloads the pinned 37.0.3 archive from Google, verifies its size and SHA-256, restores execute permission on ADB and runs `adb version` before moving the tools into place.
4. Studio refreshes after installation. On the phone, allow USB debugging only for a computer you trust. Choose the phone in the toolbar. You can inspect its screen without installing a JDK or Gradle. Building an APK still requires Android build tools.

![Devices offers a standalone Platform Tools download when ADB is missing](usb-setup.png)

![Review the installation scope before fetching the terms](usb-review.png)

| What Devices shows | Next step |
|---|---|
| ADB missing | Choose **Install Platform Tools**. Switching USB modes cannot install ADB on the computer. |
| ADB cannot run | Check the reported path or use the standalone install to replace Studio’s own copy. |
| No phone detected | Ensure USB debugging is enabled. Try a data cable, another port, or File Transfer if the phone asks for USB mode. Wait a few seconds after reconnecting. |
| Unauthorized | Unlock the phone and approve the debugging prompt for this computer. |
| Offline | Reconnect the phone and toggle USB debugging. Studio rechecks offline and unauthorized phones while Devices is visible. |
| No permissions | On Linux, check user access and Android udev rules. |

## Developer setup for external Android tools

Devices and Studio setup use the same ADB lookup on each refresh. Studio checks its own standalone Platform Tools and managed SDK, then SDKs from `ANDROID_HOME` and `ANDROID_SDK_ROOT`, standard per-user SDK folders, `~/platform-tools` and absolute entries in `PATH`. Finder launches also check `~/Library/Android/sdk`, Homebrew locations under `/opt/homebrew` and `/usr/local`, and the managed folder under `~/Library/Application Support/bloodroid-studio`. An ADB-only installation works without the rest of the SDK. The optional emulator is discovered separately.

The Ubuntu package includes ADB. The [Mac preview](../packaging/macos/README.md) uses the same USB workflow. Screenshots show that renderer on Linux with an isolated search path. Actual USB access on macOS still needs a phone test. The private Android 9 guest described above is specific to Linux.

## Choose a target

For USB, enable USB debugging and approve the host on the device. For an
emulator, select an existing AVD and start it, then refresh after boot.

Studio shows every ADB transport, including offline and unauthorized devices. When several online devices share a model, the selector adds each serial. Select a target explicitly if more than one device is ready or the selected device disconnects. Each action checks for exactly one online match before sending `adb -s SERIAL`. Studio never selects a replacement phone after a disconnection.

To use an existing virtual device, choose its name in Devices. Studio verifies the name against `emulator -list-avds` before starting it. A successful start reports a process ID. Wait for Android to finish booting before deploying.

## Running and debugging

- **Run** builds the app, [checks the installed APK](deploy.md), installs when needed and starts the launcher with `am start -W`. If launch fails, the APK stays installed.
- **Stop** force-stops the selected package for the current Android user.
- **Logcat** streams the device log into a virtualized, filterable list. See [Logcat](logcat.md).
- **Debug** deploys and launches a debuggable build with the [debugger](debugger.md) in place. It does not wait for Android to confirm the launch, because a breakpoint or a slow connection can hold the app before it draws: the attached debugger shows that it started. Set breakpoints beside line numbers in Kotlin or Java files, then step, inspect variables and evaluate expressions in the Debug panel. **Attach to running app** joins an app without restarting it.

The debugger is a native JDWP client. It needs no JDK. It reuses an existing matching TCP forward when possible. Otherwise it requests an unused port with `forward --no-rebind tcp:0 jdwp:PID` and removes only a forward it created, and only while the serial, port and process still match.

Device discovery normally allows five seconds per SDK command. Installation allows 120 seconds and launch allows 30 seconds. The Linux guest has longer limits of 480 and 90 seconds respectively. A timeout ends the local command. Check the device before retrying because Android may still finish the operation.

## Native worker

For live video the router hands off to `build/device mirror SERIAL`, which emits framed binary H.264. The app profiler uses a separate `build/profiler profileSample` worker. For other requests the router calls `build/device OP` with a single JSON object on stdin. The worker returns a single JSON object on stdout. The router supplies a private `BS_SESSION`, absolute binary and data directories (`BS_BIN` and `BS_DATA`), and tool locations from the native tools worker. SDK executables run directly with individual arguments.

| Operation | Request and response |
|---|---|
| `devices` | Returns `devices` with serial, state and model, plus `avds`, `adbPath`, optional `adbError`, and `errors`. The router adds guest state. |
| `execute` | Takes `action` and `serial` for run, apply, stop, logcat, debug and attach. The worker reads APK metadata from the router's `artifact.json`. Emulator startup takes `action` equal to `emulator` and an `avd` name. Results include `ok` and `log`. |
| `screen` | Takes a serial and `capture`, `tap` with integer x and y, `swipe` with endpoints and duration, `key` with an allowed `keyCode`, `back`, `home` or `wakeup` as the action. Capture returns a base64 PNG in `image`. |
| `wireless` | Requires explicit trust. `pair`, `connect` and `disconnect` take one private IPv4 endpoint, and `pair` also takes a six-digit code. `qr` takes a one-time `service` name and `secret` and returns the QR code as `rows` of 0 and 1. `scan` takes the same two values, pairs only with a phone advertising that name, and returns its `serial` or the reason `waiting`. |
| `debug` | Served by the `debugger` worker. See [Debugger](debugger.md) for its commands. |

The Linux guest uses the private socket in `BS_DATA/guest` and the serial `127.0.0.1:15555` internally. Requests for `@studio` fail if that socket is missing.

## Verification

After building the native workers, run the device fixtures from the repository root.

```sh
node --test tests/native-device.test.cjs
```

The tests use temporary files and local ADB and emulator fixtures. With a JDK installed, `native-debugger.test.cjs` attaches the debugger to a short-lived Java process on loopback and checks breakpoints, conditions, exceptions, variables, stepping, evaluation and exit. The suite needs no physical phone or SDK download.
