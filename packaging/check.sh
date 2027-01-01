#!/bin/sh
# Type-check the native sources and run their unit tests with the pinned compiler.
set -eu
cd "$(dirname "$0")/.."
root=$(packaging/toolchain.sh)
unset BLOOD_DB BLOOD_STD_STORE BLOOD_PKG_CACHE BLOOD_TOOLCHAIN_REPO
if [ "$(uname -s)" = Linux ]; then cc=clang-18; else cc=cc; fi
export BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 BLOOD_CPU=generic BLOOD_CC="${BLOOD_CC:-$cc}"
export XDG_CACHE_HOME="${XDG_CACHE_HOME:-$PWD/.tools/cache}"
mkdir -p "$XDG_CACHE_HOME"
cd native
"$root/blood" check
"$root/blood" test
