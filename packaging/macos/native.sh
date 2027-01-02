#!/bin/sh
# Build the macOS workers on Linux or Apple Silicon, for macOS 13 and newer.
# Usage: packaging/macos/native.sh WORK_DIR arm64|x64...
#
# The pinned compiler emits LLVM IR for each target. Clang and the system linker
# (Zig on Linux) finish the build. The Mac compiler targets macOS 15.0 and
# its runtime locks wait with os_sync_wait_on_address. macOS 13 has the same wait as
# __ulock_wait2 in the same library, so the calls are switched in the IR. The
# build stops if any other os_sync call is left.
set -eu
cd "$(dirname "$0")/../.."
work=$1
shift
root=$(packaging/toolchain.sh)
unset BLOOD_DB BLOOD_STD_STORE BLOOD_PKG_CACHE BLOOD_TOOLCHAIN_REPO
export BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 BLOOD_CPU=generic BLOOD_CC="${BLOOD_CC:-clang-18}"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$PWD/.tools/cache}"
case "$(uname -s)" in
    Darwin) clang=clang; nm=nm ;;
    Linux) clang=clang-18; nm=llvm-nm-18 ;;
    *) echo "native.sh: unsupported build host" >&2; exit 2 ;;
esac
jobs=${JOBS:-2}
mkdir -p "$work" "$XDG_CACHE_HOME"
work=$(cd "$work" && pwd)

# op 1 compares 32 bits and waits. 0x100 wakes every waiter.
# std.rt.futex passes a numeric address and relative nanoseconds (clock 32).
# Preserve the return value and errno for its timeout and interruption checks.
# See xnu/bsd/sys/ulock.h and xnu/bsd/kern/sys_ulock.c.
cat > "$work/macos13.sed" <<'SED'
# Blood 0.0.30 rejects --opt=z with --emit=ir. Match the size attributes
# from compiler/emit/cc/ir.blood here. Clang -Oz expects them in LLVM input.
/^attributes #[06] = { / {
    /optnone/! {
        / minsize /!s/= { /= { minsize /
        / optsize /!s/= { /= { optsize /
    }
}
/^define / {
    /optnone/! {
        s/ align 64 #/ #/
        / #[06] {$/ {
            s/ inlinehint / /
            s/ alwaysinline / /
        }
    }
}
/ call fastcc /s/) alwaysinline/)/
s/\(%[a-z0-9_]*\) = call i32 (i64, i64, i64, i32, i32, i64) @os_sync_wait_on_address_with_timeout(i64 \(%[a-z0-9_]*\), i64 \(%[a-z0-9_]*\), i64 4, i32 0, i32 32, i64 \(%[a-z0-9_]*\))/\1_addr = inttoptr i64 \2 to ptr\
  \1 = call i32 @__ulock_wait2(i32 1, ptr \1_addr, i64 \3, i64 \4, i64 0)/
s/^declare i32 @os_sync_wait_on_address_with_timeout(i64, i64, i64, i32, i32, i64)/declare i32 @__ulock_wait2(i32, ptr, i64, i64, i64)/
s/call i32 @os_sync_wait_on_address(ptr \(%[a-z0-9_]*\), i64 \(%[a-z0-9_]*\), i64 4, i32 0)/call i32 @__ulock_wait2(i32 1, ptr \1, i64 \2, i64 0, i64 0)/
s/call i32 @os_sync_wake_by_address_all(ptr \(%[a-z0-9_]*\), i64 4, i32 0)/call i32 @__ulock_wake(i32 257, ptr \1, i64 0)/
s/call i32 @os_sync_wake_by_address_any(ptr \(%[a-z0-9_]*\), i64 4, i32 0)/call i32 @__ulock_wake(i32 1, ptr \1, i64 0)/
s/^declare i32 @os_sync_wait_on_address(.*)/declare i32 @__ulock_wait2(i32, ptr, i64, i64, i64)/
s/^declare i32 @os_sync_wake_by_address_[a-z]*(.*)/declare i32 @__ulock_wake(i32, ptr, i64)/
SED

for arch do
    case "$arch" in
        arm64) triple=arm64 zig=aarch64 ;;
        x64) triple=x86_64 zig=x86_64 ;;
        *) echo "native.sh: unknown architecture $arch" >&2; exit 2 ;;
    esac
    mkdir -p "$work/$arch"
    for worker in ${MAC_WORKERS:-$(cat packaging/native.list)}; do
        grep -Fxq -- "$worker" packaging/native.list || exit 2
        case "$worker" in image|provision|runner) continue ;; esac
        ir=$work/ir/$arch/$worker
        rm -rf "$ir"
        mkdir -p "$ir"
        (cd native && "$root/blood" build "bs.$worker.main" --emit=ir --target="macos-$arch" -o "$ir/src")
        for source in "$ir"/src/*.ll; do
            # Both waits and both wakes can share a declaration in each shard.
            sed -f "$work/macos13.sed" "$source" |
                awk '/^declare i32 @__ulock_/ && seen[$0]++ { next } { print }' > "$ir/$(basename "$source")"
        done
        if grep -n @os_sync_ "$ir"/*.ll >&2; then
            echo "native.sh: $worker needs a call that macOS 13 does not have" >&2
            exit 1
        fi
        printf '%s\0' "$ir"/*.ll | xargs -0 -P "$jobs" -I {} "$clang" -target "$triple-apple-macosx13.0" \
            -Oz -ffp-contract=off -ffunction-sections -fdata-sections -Wno-override-module -c {} -o {}.o
        binary=$work/$arch/$worker
        if [ "$clang" = clang ]; then
            clang -target "$triple-apple-macosx13.0" -Wl,-dead_strip,-x "$ir"/*.o -o "$binary"
            otool -l "$binary" > "$ir/headers"
        else
            zig cc -target "$zig-macos.13.0" -Os -Wl,-dead_strip -Wl,-headerpad,0x1000 "$ir"/*.o -o "$binary"
            # Drop private symbols before package.cjs signs the bundle.
            llvm-strip-18 -x "$binary"
            llvm-objdump-18 --macho --private-headers "$binary" > "$ir/headers"
        fi
        "$nm" -u "$binary" > "$ir/imports"
        if ! grep -Eq 'minos +13[.]0([.]0)?$' "$ir/headers" || grep -q os_sync_ "$ir/imports"; then
            echo "native.sh: $binary failed macOS 13 deployment checks" >&2
            exit 1
        fi
        rm -rf "$ir"
    done
done
