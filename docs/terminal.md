# Local terminal

In an open project, select **Terminal** in the bottom dock, then **Open terminal**.
Check the project directory in the native confirmation dialog. Only approve if
you trust that project. Each launch requires fresh approval. Commands run with
your own account permissions and can affect files outside the project.

Type in the console. Enter submits a line, arrows move through history or
edit a command, Tab completes and Ctrl+C interrupts. On Linux and macOS,
Shift+Tab and printable Alt-key combinations are sent to the terminal; F6
moves focus to **Close terminal** without closing the session. On Windows,
Shift+Tab still leaves the console. Paste stays disabled. Resizing the panel
updates the PTY size. **Close terminal** ends the session. Moving to another dock tab preserves it. Switching projects,
closing the window or quitting Studio ends it. A program that deliberately
detaches into another OS session can outlive the terminal.

The console is a lightweight text transcript with bounded scrollback.
[Windows x64](../packaging/windows/README.md) uses `cmd.exe` through
ConPTY. Linux and macOS use interactive Bash with TERM=dumb, no profile or rc files, no saved
history and no automatic commands. Full-screen terminal emulation, clickable
links, clipboard escape sequences, paste and drag-and-drop input are
unsupported. Open a system terminal for those workflows.

## Implementation and tests

Electron restricts terminal IPC to the Studio main frame, confirms the
active project and assigns an opaque ID to each session. The separate Blood
worker reads one bounded JSON line containing the project key and explicit
trust. It checks the active project under the router's lock, enters the
canonical directory and creates the PTY. The worker rechecks the project
snapshot on input and while idle. Only the worker starts the shell.

Each input packet contains a one-byte length followed by 1–32 bytes.
Length zero carries two unsigned big-endian 16-bit dimensions, columns
then rows. Output is raw PTY data. Closing stdin signals shutdown.
The worker hangs up the shell, cleans up its PTY jobs and reaps the child.

After building the native workers, run the focused tests in the integrated
checkout. Set PLAYWRIGHT_CORE to the local Playwright module to include
browser input, rendering and transport tests. The desktop smoke test uses
Electron and a real PTY when the worker is installed.

```sh
node --test tests/p23-terminal.test.cjs
npm run test:desktop
```
