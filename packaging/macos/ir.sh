#!/bin/bash
# The timed and untimed waits can share a shard. Only one declaration
# carries nounwind, so compare the symbol independently of its attributes.
set -euo pipefail
arch=$1
shift
# Mach-O thread offsets are relative to the start of __thread_data. Align
# the initialized counters like the 16-byte runtime block in __thread_bss
# so Intel aligned vector loads stay aligned after the loader copies TLS.
case "$arch" in
    arm64) ;;
    x64) set -- -e '/^@__blood_.* = hidden thread_local(initialexec) global i64 -1, align 8$/s/align 8$/align 16/' "$@" ;;
    *) exit 2 ;;
esac
sed -f packaging/macos/macos13.sed -f packaging/macos/size.sed "$@" |
    awk -F '[(]' '/^declare i32 @__ulock_/ && seen[$1]++ { next } { print }'
