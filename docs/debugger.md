# Debugger

Bloodroid Studio talks to the app's Android runtime itself. There is no `jdb`, no JDK process and no polling. The client is written in Blood and speaks JDWP over the port ADB forwards to the app.

![Paused at a breakpoint with frames, variables, watches and the console](images/debugger-paused.png)

## Using it

- **Debug** (the bug button, or Shift+F5) builds, installs and starts the app with the debugger in place, so a breakpoint in `onCreate` is hit. **Attach to running app** in the Debug panel joins an app that is already running and leaves it running.
- Click left of a line number in a Kotlin or Java file to set a breakpoint. Click again to remove it. Right-click it, or choose **Add condition** in the panel, to give it a condition or switch it off. Breakpoints follow their lines while you edit and are remembered per project.
- A hollow grey marker means the line's class is not loaded yet, or the line holds no code. It turns solid when the class loads.
- Breakpoints work inside lambdas and inside the body of a Kotlin `inline` function. An inlined line stops in the function that called it. Frames marked `(inline)` come from the Kotlin source map.
- **Uncaught exceptions** stops where an exception nothing catches is thrown. **Caught exceptions** also stops for those your own code catches. Exceptions thrown and caught inside Android and library code are left alone.
- Resume (F9), Pause, Step over (F8), Step into (F7), Step out (Shift+F8) and Stop. Stop detaches and the app keeps running. Step into skips Android, Java and Kotlin library code.
- Choose a thread, then a frame, to see its locals and the line it is on. Objects, arrays, lists and maps open one level per click, 100 entries at a time.
- **Watches** are evaluated again each time the app pauses. **Evaluate expression** answers once.

![Stopped at a caught exception with a conditional breakpoint](images/debugger-exception.png)

## Expressions

The built-in evaluator answers most expressions in a few milliseconds without any compiler: locals, fields (private ones too), array and list items, method calls with overloads, Kotlin properties, `?.`, `?:`, arithmetic, comparisons, string joins and `a ? b : c`. Conditions on breakpoints use it too. A condition that cannot be checked stops the app and says why in the console.

For anything else, such as a lambda, `when` or a collection pipeline, the result row offers **Compile and evaluate**. Only that click starts a compiler. It runs once with a 256 MiB heap on one core, then D8 with the same cap, and both exit. A Kotlin expression takes about 3 to 7 seconds on a desktop and a Java one about 1 second. Nothing is kept running and nothing is cached.

The build keeps no class files, so the compiler is shown source stubs of the classes the expression can reach, read from the running app. That sets these limits:

- Android 8 or newer on the device.
- Locals, `this` and fields named on their own are passed in by value. Assigning to them does not change the app. Call a setter instead.
- Kotlin extension functions, top-level functions, named and default arguments declared in your own code are not visible. Members, properties, constructors and everything in the Kotlin standard library are.
- A local whose element type the runtime does not record is seen as `List<*>`. Cast it, for example `(words as List<String>)`.
- In a Java frame write `this.method()` to call an instance method.
- Classes reached more than two steps away through library types are seen without members.

While an expression runs, only the paused thread runs. A breakpoint inside a method the expression calls does not stop it.

## What stays resident

| | RAM | CPU |
|---|---|---|
| Not debugging | nothing | none |
| Debugging, app running or paused | one monitor process, about 2.5 MiB, and one parked request | none |
| One request or stop | a child of the monitor that lives for 20 to 400 ms | one short burst |
| Compile and evaluate | one compiler capped at 256 MiB, then D8, for a few seconds | one core |

The monitor owns the JDWP socket and sleeps in `poll`. Every request and every event from the app runs in a forked child that exits, so class and method tables never accumulate. The Blood runtime does not return memory, so after every 128 wake-ups the monitor starts itself again over the same sockets. Over 600 requests and 150 stops it stayed between 2.4 and 2.9 MiB.

The Debug panel's own code is loaded the first time you set a breakpoint, open the panel or start debugging, and at startup only for a project that has saved breakpoints. The editor does not poll. One request waits in the monitor until the session's state changes and returns at once when it does.

## Internals

| File | Role |
|---|---|
| `native/jdwp.blood` | Packets, ID sizes, values, the control socket |
| `native/debug_monitor.blood` | The resident process, its children and the worker's side of the socket |
| `native/debug_session.blood` | Attach, events, stepping rules, the state snapshot and the request table |
| `native/debug_break.blood` | Line, conditional and exception breakpoints, classes that load later |
| `native/debug_smap.blood` | Kotlin source maps for inline functions |
| `native/debug_inspect.blood` | Threads, frames, locals and paged children |
| `native/debug_eval.blood` | The built-in expression evaluator |
| `native/debug_snippet.blood` | Compiled expressions |
| `web/debugger.js` | The panel, breakpoints and the waiting request |

Session files live in the Studio session directory and go with it: `debug.json` (state), `debug.breakpoints`, `debug.log` (the latest 64 KiB), `debug.sock`, `debug.port` and `debug.lock`.

The `debug` request takes a `command`:

| Command | Fields | Answer |
|---|---|---|
| `breakpoints` | `list` with `breakpoints` (`path`, `line`, `classes`, `inline`, `enabled`, `condition`), `caught`, `uncaught` | state |
| `state`, `wait` | `seq` for `wait` | state: `active`, `seq`, `status`, `reason`, `thread`, `at`, `exception`, `breakpoints`, `log` |
| `resume`, `pause`, `step`, `exit` | `kind` of `over`, `into` or `out` for `step` | state |
| `threads` | | `threads` with `id`, `name`, `status`, `suspended` |
| `frames` | `thread`, `start`, `count` | `total`, `frames` with `file`, `dir`, `line`, `class`, `method`, `inlined` |
| `locals` | `thread`, `frame` | `vars` with `name`, `type`, `value`, `kind`, `ref`, `count` |
| `children` | `ref`, `start`, `count` | `total`, `vars` |
| `eval` | `expression`, `thread`, `frame`, `compile` | one variable row, or `failed` and optionally `complex` |

The debugger reuses an existing ADB forward to the app when there is one. Otherwise it asks for an unused port with `forward --no-rebind tcp:0 jdwp:PID`, and removes only that forward, and only while it still points at the same process.

## Known limits

- Attach needs an app that Studio built or ran in this session, so it knows the package.
- Changing a local's value, hot swap and watchpoints are not implemented.
- Debug builds now pass `-g` to `javac` so Java locals have names. Kotlin already kept them.
