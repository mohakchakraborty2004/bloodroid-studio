# Anomaly Blood pilot

A trial port of one worker, `native/diagnostics.blood`, to [Anomaly Blood](https://github.com/anomalyco/blood).
Nothing in the product build uses this folder.

The workers in `native/` are written in [another language called Blood](https://github.com/jkindrix/blood).
The two share a name and a file extension, but not syntax, standard library or runtime, so every file needs
a port. Neither compiler reads the other's sources.

## Pinned toolchain

- Blood 0.0.30, tag `v0.0.30`, commit `c28f09053cb2fdabfd3bd6ee6aa8222ad3614309`
- `blood-0.0.30-linux-x86_64.tar.gz`, SHA-256 `634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab`
- Clang 18, as for the other workers
- `BLOOD_CPU=generic`. The default needs AVX2 and would not start on older laptops.

## Build and compare

```sh
pilot/anomaly-blood/build.sh /tmp/pilot/build/diagnostics

# The existing tests, unchanged
BS_APP=/tmp/pilot node --test tests/p23-diagnostics.test.cjs

# Byte-for-byte comparison with the current worker
BS_LEGACY=$PWD/build/diagnostics BS_PORT=/tmp/pilot/build/diagnostics \
  node --test pilot/anomaly-blood/parity.test.cjs
```

The existing tests skip the real Kotlin compiler unless `BS_KOTLIN_CP` holds its class path and
`BS_KOTLIN_STDLIB` its standard library JAR.

## Differences from the current worker

- It stops a compiler as soon as its output passes the limit. The current worker reads on until the compiler
  exits. Both give the same answer, except that output over the limit from a compiler that then also runs out
  of time is reported as too large, not as a timeout.
- Scratch folders are removed through an open folder descriptor, not by path.

`std.sys.run_bytes` is not used on purpose: it moves a child with a time limit to its own process group, so
cancelling a check would leave the compiler running.
