#!/usr/bin/env bash
# Link the debugger's already transformed objects with a test main. Blood's
# runtime functions use LLVM fastcc, so call them through a C ABI adapter.
set -euo pipefail
ir=$1 zig=$2 triple=$3 output=$4
symbol() {
    awk -v prefix="@blood\$std.rt.$1\$" '
        /^define hidden fastcc i8 / && index($5, prefix) == 1 {
            sub(/\(.*/, "", $5)
            print $5
            n++
        }
        END { if (n != 1) { print "Expected one definition of " prefix > "/dev/stderr"; exit 1 } }
    ' "$ir"/*.ll
}
park=$(symbol park_u32_timeout)
wake=$(symbol wake_one_u32)
grep -Eq 'call i32 @__ulock_wait2\(i32 1, ptr %[^,]+, i64 %[^,]+, i64 %[^,]+, i64 0\)' "$ir"/*.ll
clang-18 -target "$triple-apple-macosx13.0" -Oz -Wno-override-module -x ir -c - -o "$ir/bridge.o" <<EOF
declare hidden fastcc i8 $park(i64, i32, i64, i64)
declare hidden fastcc i8 $wake(i64)
define void @park(i64 %addr, i32 %value, i64 %ns) {
  call fastcc i8 $park(i64 %addr, i32 %value, i64 %ns, i64 0)
  ret void
}
define void @wake(i64 %addr) {
  call fastcc i8 $wake(i64 %addr)
  ret void
}
EOF
objects=()
for obj in "$ir"/*.ll.o; do
    case "$obj" in *-entry.ll.o) continue ;; esac
    objects+=("$obj")
done
zig cc -target "$zig-macos.13.0" -Os -Wl,-dead_strip -Wl,-headerpad,0x1000 \
    tests/macos-wait.c "$ir/bridge.o" "${objects[@]}" -o "$output"
llvm-nm-18 -u "$output" > "$ir/probe-imports"
grep -q '___ulock_wait2$' "$ir/probe-imports"
grep -q '___ulock_wake$' "$ir/probe-imports"
