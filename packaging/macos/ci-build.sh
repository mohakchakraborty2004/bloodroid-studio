#!/usr/bin/env bash
# Cross-build one archive on a clean Ubuntu x86-64 runner.
set -euo pipefail
arch=$1
case "$arch" in arm64|x64) ;; *) exit 2 ;; esac
cache=$(mktemp -d)
trap 'rm -rf "$cache"' EXIT
fetch() {
    curl -fsSL --retry 3 -o "$cache/${1##*/}" "$1"
    echo "$2  $cache/${1##*/}" | sha256sum -c -
    tar -xf "$cache/${1##*/}" -C "$cache"
}
fetch https://ziglang.org/download/0.13.0/zig-linux-x86_64-0.13.0.tar.xz \
    d45312e61ebcc48032b77bc4cf7fd6915c11fa16e4aad116b66c9468211230ea
fetch https://github.com/indygreg/apple-platform-rs/releases/download/apple-codesign/0.29.0/apple-codesign-0.29.0-x86_64-unknown-linux-musl.tar.gz \
    dbe85cedd8ee4217b64e9a0e4c2aef92ab8bcaaa41f20bde99781ff02e600002
export PATH="$cache/zig-linux-x86_64-0.13.0:$cache/apple-codesign-0.29.0-x86_64-unknown-linux-musl:$PATH"
electron=$(node -p "require('./package.json').devDependencies.electron")
file=electron-v$electron-darwin-$arch.zip
# package.cjs verifies the Electron SHA-256 before unpacking.
curl -fsSL --retry 3 -o "$cache/$file" "https://github.com/electron/electron/releases/download/v$electron/$file"
mkdir -p dist/tests
MAC_WAIT_PROBE="$PWD/dist/tests/wait" node packaging/macos/package.cjs "$arch" "$cache"
rcodesign sign --config-file /dev/null dist/tests/wait
(cd dist/tests && sha256sum wait > SHA256SUMS)
(cd dist && sha256sum *-"$arch".tar.xz > SHA256SUMS)
