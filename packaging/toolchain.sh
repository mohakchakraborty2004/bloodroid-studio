#!/bin/sh
# The one compiler this project builds with: Anomaly Blood 0.0.30, the official
# release of https://github.com/anomalyco/blood. Every build and test entry
# point goes through this file. Anything else is refused: another version,
# another project's compiler, a changed file, an extra file.
#
#   toolchain.sh            print the verified compiler directory (fetch it once if absent)
#   toolchain.sh verify DIR check a directory and print it
#   toolchain.sh release    compare the pinned checksums with the official release
#   toolchain.sh stamp      print the line build.sh records next to its outputs
#
# ANOMALY_BLOOD_ROOT names an unpacked release to use instead of .tools.
# ANOMALY_BLOOD_ARCHIVE names an already downloaded release archive.
set -eu

version=0.0.30
origin=https://github.com/anomalyco/blood
commit=c28f09053cb2fdabfd3bd6ee6aa8222ad3614309

# Per host: SHA-256 of the release archive (as in the release's SHA256SUMS.txt),
# of the compiler, and of the listing of every file in the unpacked release.
case "$(uname -sm)" in
    "Linux x86_64")
        host=linux-x86_64
        archive_sum=634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab
        compiler_sum=40aa10632fa7fbcbbbd40fef9c830db6f9e4e7b67546ec5d76a7f82db5a077d4
        tree_sum=4f9c408f3f5928c2316d885f9a979ff98dedb921135589da4ea1698018a0467b ;;
    "Linux aarch64")
        host=linux-arm64
        archive_sum=db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387
        compiler_sum=6619fcfba4e84a667992238244ff1f5ee4976969926751c405ee6ff948d14f4e
        tree_sum=3c42d9bb4893bb549b27b47099b30f0b9dc5cd1712fe0aaaa3d5163a4ff772dd ;;
    "Darwin arm64")
        if [ "$(sw_vers -productVersion | cut -d. -f1)" -lt 15 ]; then
            echo "toolchain: Anomaly Blood $version requires macOS 15 or newer to compile. The packaged app targets macOS 13." >&2
            exit 1
        fi
        host=macos-arm64
        archive_sum=302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed
        compiler_sum=f2e9986967b3ada0822e812c0e2bb3642258170ad10f06b35ed996df7ad625c8
        tree_sum=6803fa0e6118c5e1b359700d8fef8594ec897bcf8992e3069764ed6944577fbc ;;
    *)
        echo "toolchain: Anomaly Blood $version has no release for $(uname -sm)" >&2
        exit 1 ;;
esac
archive=blood-$version-$host.tar.gz
url=$origin/releases/download/v$version

refuse() {
    echo "toolchain: $*" >&2
    echo "toolchain: only Anomaly Blood $version from $origin builds this project" >&2
    exit 1
}

if command -v sha256sum >/dev/null 2>&1; then sum() { sha256sum "$@"; }
else sum() { shasum -a 256 "$@"; }
fi
digest() { sum "$1" | cut -d' ' -f1; }
# One checksum over the checksums of every file, in byte order of the paths.
tree() {
    (
        cd "$1"
        find . -type f | LC_ALL=C sort | while IFS= read -r file; do sum "$file"; done
    ) | sum | cut -d' ' -f1
}

verify() (
    dir=$1
    [ -d "$dir" ] || refuse "$dir is not a directory"
    [ ! -L "$dir/blood" ] && [ -f "$dir/blood" ] && [ -x "$dir/blood" ] || refuse "$dir holds no Anomaly Blood compiler"
    [ -z "$(find "$dir" -type l | head -n 1)" ] || refuse "$dir contains links"
    got=$(digest "$dir/blood")
    [ "$got" = "$compiler_sum" ] || refuse "$dir/blood is not the $version compiler for $host (SHA-256 $got, expected $compiler_sum)"
    got=$(tree "$dir")
    [ "$got" = "$tree_sum" ] || refuse "$dir differs from the official $version release (files SHA-256 $got, expected $tree_sum)"
    got=$(env -u BLOOD_STD_STORE -u BLOOD_DB BLOOD_TOOLCHAIN=local BLOOD_OFFLINE=1 "$dir/blood" --version 2>/dev/null) || got=
    case "$got" in
        "blood $version ("*) ;;
        *) refuse "$dir/blood reports '$got', expected blood $version" ;;
    esac
)

fetch() {
    dir=$1
    mkdir -p "$(dirname "$dir")"
    tmp=$(mktemp -d "$dir.XXXXXX")
    trap 'chmod -R u+w "$tmp" 2>/dev/null; rm -rf "$tmp"' EXIT
    if [ -n "${ANOMALY_BLOOD_ARCHIVE:-}" ]; then
        cp "$ANOMALY_BLOOD_ARCHIVE" "$tmp/$archive"
    else
        curl -fsSL --retry 3 -o "$tmp/$archive" "$url/$archive"
    fi
    got=$(digest "$tmp/$archive")
    [ "$got" = "$archive_sum" ] || refuse "$archive is not the official release file (SHA-256 $got, expected $archive_sum)"
    mkdir "$tmp/root"
    tar -xzf "$tmp/$archive" -C "$tmp/root" 2>/dev/null || refuse "$archive cannot be unpacked"
    verify "$tmp/root"
    mv "$tmp/root" "$dir"
    rm -rf "$tmp"
    trap - EXIT
}

here=$(cd "$(dirname "$0")/.." && pwd)
[ -z "${BLOOD_ROOT:-}" ] || refuse "BLOOD_ROOT is set to $BLOOD_ROOT. Unset it; ANOMALY_BLOOD_ROOT names the compiler directory"

case "${1:-root}" in
    root)
        root=${ANOMALY_BLOOD_ROOT:-"$here/.tools/anomaly-blood-$version"}
        if [ ! -e "$root" ] && [ -z "${ANOMALY_BLOOD_ROOT:-}" ]; then fetch "$root"; fi
        verify "$root"
        (cd "$root" && pwd -P) ;;
    verify)
        [ "$#" -eq 2 ] || { echo "Usage: $0 verify DIR" >&2; exit 2; }
        verify "$2"
        echo "$2" ;;
    release)
        # The pinned archive checksums must be the ones the official release publishes.
        sums=$(curl -fsSL --retry 3 "$url/SHA256SUMS.txt") || refuse "cannot read $url/SHA256SUMS.txt"
        for pair in \
            "634709a5df3dcea0b6922ad6d48c426cfe92987f1457c4a13e678ab4915cf1ab  blood-$version-linux-x86_64.tar.gz" \
            "db755c912a1de54152ba1cb7bebcc0cf7266356416df4f29e650df3bae96a387  blood-$version-linux-arm64.tar.gz" \
            "302e8fa1c7cdf15822870f8c4577eb7fd1f4796f06beedba6f545f2ac55007ed  blood-$version-macos-arm64.tar.gz"; do
            printf '%s\n' "$sums" | grep -qxF "$pair" || refuse "the official release does not list $pair"
        done
        got=$(git ls-remote "$origin" "refs/tags/v$version" | cut -f1)
        [ "$got" = "$commit" ] || refuse "tag v$version of $origin is $got, expected $commit"
        echo "Anomaly Blood $version: pinned checksums match $url" ;;
    stamp)
        echo "anomaly-blood $version $host $compiler_sum $tree_sum" ;;
    *)
        echo "Usage: $0 [root | verify DIR | release | stamp]" >&2
        exit 2 ;;
esac
