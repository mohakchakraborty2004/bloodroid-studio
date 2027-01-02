#!/bin/sh
# Build the native workers into build/ with the pinned Anomaly Blood release.
# Usage: build.sh [worker...]   Without names, all of packaging/native.list.
# packaging/toolchain.sh refuses every other compiler. BLOOD_CC names the C
# compiler Blood links with.
set -eu
cd "$(dirname "$0")"
root=$(packaging/toolchain.sh)
host=$(uname -s)
if [ "$host" = Linux ]; then cc=clang-18; else cc=cc; fi
# This exact compiler, no downloads, no AVX2: older laptops cannot run the
# compiler's default x86-64-v3 output.
unset BLOOD_DB BLOOD_STD_STORE BLOOD_PKG_CACHE BLOOD_TOOLCHAIN_REPO
export BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 BLOOD_CPU=generic BLOOD_CC="${BLOOD_CC:-$cc}"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$PWD/.tools/cache}"
[ "$#" -gt 0 ] || set -- $(cat packaging/native.list)
for worker; do
    case "$worker" in *[!a-z]*|'') echo "build.sh: invalid worker" >&2; exit 2 ;; esac
    grep -Fxq "$worker" packaging/native.list || { echo "build.sh: unknown worker $worker" >&2; exit 2; }
done
mkdir -p build "$XDG_CACHE_HOME"
out=$PWD/build
# build/toolchain.txt records the compiler and the checksum of each worker.
# tests/toolchain.test.cjs refuses workers that are not in it.
record=$out/toolchain.txt
stamp=$(packaging/toolchain.sh stamp)
if [ "$(head -n 1 "$record" 2>/dev/null)" != "$stamp" ]; then echo "$stamp" > "$record"; fi
if [ "$host" = Darwin ]; then
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    MAC_WORKERS="$*" sh packaging/macos/native.sh "$work" arm64
fi
for worker; do
    if [ "$host" = Darwin ]; then
        case "$worker" in image|provision|runner) continue ;; esac
        mv "$work/arm64/$worker" "$out/$worker"
    else
        (cd native && "$root/blood" build "bs.$worker.main" --opt=z -o "$out/$worker")
    fi
    if command -v sha256sum >/dev/null 2>&1; then sum=$(sha256sum "$out/$worker"); else sum=$(shasum -a 256 "$out/$worker"); fi
    grep -v "^$worker " "$record" > "$record.new" || :
    echo "$worker ${sum%% *}" >> "$record.new"
    mv "$record.new" "$record"
done
