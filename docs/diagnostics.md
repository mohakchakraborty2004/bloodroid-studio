# Java and Kotlin compiler checks

After you trust the current project, Studio can check the active Java or Kotlin
buffer when editing pauses. The checker uses the in-memory text even when the
file has unsaved changes. Ordinary editor and resource checks remain available
without trust. Compiler consent alone never authorizes a project build.
Switching projects clears trust. During a build the automatic check waits, so
only one compiler runs at a time, and it starts when the build finishes.

The check covers **one file**. It uses the local JDK, Studio's verified Kotlin
compiler for `.kt`, and the Android platform jar when configured. Without the
platform jar it uses JDK types. Other source files, generated classes such as
`R`, Gradle dependencies and compiler plugins are outside its classpath. Some
references may therefore resolve only during a full build. Missing tools cause
a setup message. Checks never download tools or invoke build scripts.

Review each suggested edit before applying it. Supported fixes include missing
Java semicolons and qualifying common types such as `java.util.Date` and
`android.widget.TextView`. A suggestion can be inappropriate if a project
defines its own type of the same name. Applying an edit changes the editor
buffer. Use the usual Save action to write it to disk.

## Native contract

The router validates the project key and trust before configuring local tools
and forwarding `diagnostics` to the standalone Blood worker. The request carries
`key`, `trust: true`, an existing project-relative `path`, LF-normalized `text`
(up to 512 KiB UTF-8) and a numeric editor `revision` from 0 through 2147483647.
This revision identifies the editor snapshot independently of the workspace
save digest.

A successful response includes `ok`, `path`, `revision`, `compiler` and
`diagnostics`. Each diagnostic names the active path, severity, message,
one-based line and UTF-16 column, plus zero-based UTF-16 offsets `start` and
`end` (exclusive). A range can be empty. Each fix has a title and a list of
changes carrying `path`, `start`, `end`, `before` and replacement `text`.
Only use results for the same trusted project, tab, revision and exact text.
Check the original text again before applying edits. A response with `error`
indicates that the check could not complete.

One nonblocking session lock limits checks to a single compiler per window.
Sources and class files stay under a private session directory. A check has
a 15-second timeout, a 256 MiB Java heap limit, a 256 KiB capture limit per
stream and a 100-diagnostic cap. The compiler shares the router's process
group so the host can cancel it on superseding edits and project changes.
Normal completion and errors remove scratch immediately. A forced cancellation
can leave scratch until the next check or session cleanup.

## Focused tests

Use the [verified Anomaly Blood v0.0.30 release](electron.md) and installed
Java tools. Run the following commands from the repository root.

```sh
sh build.sh diagnostics
node --test tests/p23-diagnostics.test.cjs
```

The real compiler tests use `JAVA_HOME` or system javac. To include Kotlin,
set `BS_KOTLIN_CP` and `BS_KOTLIN_STDLIB` to Studio's locally verified compiler
classpath and standard library. Set `BS_ANDROID_JAR` to a local Android platform
jar to exercise Android mode. The suite also runs failure and isolation tests
with local tool stubs.
