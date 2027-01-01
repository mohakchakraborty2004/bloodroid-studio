#!/bin/sh
# Build the pilot worker with the pinned Anomaly Blood release. Linux x86-64 only.
# Usage: pilot/anomaly-blood/build.sh output
# ANOMALY_BLOOD_ROOT may name an unpacked release of the same version.
set -eu
[ "$#" -eq 1 ] || { echo "Usage: $0 output" >&2; exit 2; }
version=0.0.30
sha256=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab
case "$1" in /*) output=$1 ;; *) output=$PWD/$1 ;; esac
cd "$(dirname "$0")"
root=${ANOMALY_BLOOD_ROOT:-"$PWD/../../.tools/anomaly-blood-$version"}
if [ ! -x "$root/blood" ]; then
    mkdir -p "$(dirname "$root")"
    tmp=$(mktemp -d "$root.XXXXXX")
    trap 'chmod -R u+w "$tmp"; rm -rf "$tmp"' EXIT
    archive=blood-$version-linux-x86_64.tar.gz
    curl -fsSL -o "$tmp/$archive" "https://github.com/anomalyco/blood/releases/download/v$version/$archive"
    echo "$sha256  $tmp/$archive" | sha256sum -c - >/dev/null
    mkdir "$tmp/root"
    tar -xzf "$tmp/$archive" -C "$tmp/root"
    mv "$tmp/root" "$root"
fi
# This exact compiler, no downloads, and no AVX2: older laptops cannot run the default build.
# The C compiler is pinned too, because the output depends on it.
export BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 BLOOD_CPU=generic BLOOD_CC=clang-18
[ "$("$root/blood" --version | cut -d' ' -f2)" = "$version" ] || { echo "Need Blood $version" >&2; exit 1; }
mkdir -p "$(dirname "$output")"
cd diagnostics
"$root/blood" build diagnostics.main -o "$output"
