# Logcat

Select **Logcat** in the bottom dock to read the log of a connected phone or
emulator as it is written. The panel replaces the Logcat window of Android
Studio and is built for a small laptop: it holds a fixed amount of memory, it
does nothing while the device is quiet, and nothing of it runs while the
panel is closed.

![A crash selected in the Logcat panel, with its full entry beside the rows](images/logcat/crash.png)

## Reading the log

Choose the device in the panel. It follows the toolbar selection at first;
each device has its own stream, and only the one on screen is read. New
entries appear at the bottom while **Follow** is on. Scrolling up stops
following, and **Follow** returns to the newest entry.

A crash is marked in red: an uncaught exception, a native fatal signal or an
ANR. **↑ Crash** and **↓ Crash** jump between them. In a stack trace, the
frames that belong to the open project are links. Selecting one opens the file
at that line in the editor. Select any row to read the whole entry beside the
list, including lines that were too long for a row.

**Pause** stops reading the device. **Resume** continues from the last entry
that was shown, so nothing is missed and nothing appears twice. **Clear**
empties the list. The device keeps its own log; cleared entries do not come
back when the panel is opened again.

When the device is unplugged the panel says so and waits. It continues by
itself when the device returns. A device that refuses three times in a row,
for example one that is not authorized, ends the stream with the message from
adb. **Resume** tries again.

## Filters

The filter box uses the query syntax of Android Studio. Terms are combined
with AND. Rows update as you type.

| Term | Matches |
| --- | --- |
| `package:mine` | Every process of the open project's app, across restarts |
| `package:com.example` | Processes whose package contains the text |
| `process:name` | The process name, including a `:service` suffix |
| `tag:Net` | The tag contains the text |
| `message:timeout` | The message contains the text |
| `line:text` or plain `text` | The tag, the message or the process name |
| `level:warn` | That level and above: verbose, debug, info, warn, error, assert |
| `age:5m` | Entries of the last seconds, minutes, hours or days (`s`, `m`, `h`, `d`) |
| `is:crash`, `is:stacktrace` | Crashes, or entries with a stack trace |

`-tag:Gms` excludes. `tag~:^Orbit(Net|Db)$` is a regular expression, and
`tag=:Orbit` must match exactly. Text matching ignores case. The same key
twice means either: `tag:A tag:B`. Use `|`, `&` and parentheses for anything
else, and quotes or `\ ` for a value with spaces: `message:"timed out"`.

`package:mine` is the application ID of the last build, or else the one the
project declares in `app/build.gradle`, `app/build.gradle.kts` or its manifest.
The panel shows which ID it used. Process names come from the device's process
list when the stream starts, from the system's own "Start proc" lines, and
from one more process list when an unknown process logs, at most every two
seconds. A restarted app is followed without any polling.

**Saved filters** keeps up to 32 named queries for all projects in
`logcat-filters.json` in the Studio data folder.

## Limits

- The worker keeps the newest 50,000 entries in at most 8 MiB of text. Older
  entries are dropped, and the panel says how many.
- A phone connected over the network starts with its newest 3,000 entries,
  because its whole log can take a slow connection many seconds. USB phones and
  emulators start with everything they still have.
- One entry holds up to 8 KiB. A row shows up to 2,048 bytes of a line; the
  entry view shows all that was kept.
- Bytes that are not text are shown as replacement characters. Control
  characters are shown as symbols and never interpreted.
- Device text is displayed as text only. It cannot run or format anything in
  Studio.

## How it works

`build/logcat` is a native worker written in Blood. Electron starts it through
the router when the panel is shown, and ends it when the panel is closed, the
window is hidden or minimized, the project changes or no device is selected.
The worker reads `adb logcat -v long`, which keeps a multi-line message in one
entry, into a ring that is allocated once. Filters are evaluated in the worker.
The panel asks for the rows that are on screen, at most 128, and draws only
those: a log of 50,000 entries is a few dozen elements.

A request that has nothing new is held by the worker until the list changes.
While the device is quiet the worker sleeps in `poll`, the panel has one
request pending and neither uses any CPU. While paused, `adb logcat` is not
running at all.

| Request | Purpose |
| --- | --- |
| `open` | Starts reading. Takes `query`, `paused` and `since`, the time of the last cleared entry |
| `poll` | Returns the status and up to `count` rows from `from`, or the newest with `tail`. With `wait` and the version already `seen`, it is answered when something changes |
| `filter` | Replaces the query. An invalid one is rejected with its position, and the previous filter stays |
| `pause`, `clear` | As the buttons |
| `crash` | The first row of the nearest crash before or after a row |
| `entry` | One whole entry |

Every reply is four length bytes followed by JSON. The router accepts the
stream only with the key of the open project and a serial that passes the same
checks as every other device request. `BS_LOGCAT_ENTRIES` and
`BS_LOGCAT_BYTES` change the size of the ring for tests.

## Checks

`tests/logcat-worker.test.cjs` runs the worker against a scripted adb: parsing
at every split of the stream, binary data, the filter syntax, PID tracking,
the bounds of the ring, memory after 200,000 entries, CPU while idle, pause,
resume, device loss and cleanup. `tests/logcat-bridge.test.cjs` runs the same
through the router and the Electron bridge. `tests/logcat-panel.test.cjs`
drives the panel in a browser. `tests/logcat-desktop.cjs` is an explicit run
of the packaged pieces against a real device:

```sh
BS_LOGCAT_SERIAL=emulator-5554 BS_SCREENSHOTS="$(mktemp -d)" node --test tests/logcat-desktop.cjs
```
