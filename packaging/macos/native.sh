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
            bash packaging/macos/ir.sh "$arch" "$source" > "$ir/$(basename "$source")"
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
        if [ "$arch" = x64 ] && ! awk -f packaging/macos/tls.awk "$ir/headers"; then
            echo "native.sh: $binary requires 16-byte aligned thread-local storage" >&2
            exit 1
        fi
        if ! grep -Eq 'minos +13[.]0([.]0)?$' "$ir/headers" || grep -q os_sync_ "$ir/imports"; then
            echo "native.sh: $binary failed macOS 13 deployment checks" >&2
            exit 1
        fi
        if [ "$worker" = debugger ] && [ -n "${MAC_WAIT_PROBE:-}" ]; then
            bash tests/macos-wait.sh "$ir" "$zig" "$triple" "$MAC_WAIT_PROBE"
        fi
        rm -rf "$ir"
    done
done
