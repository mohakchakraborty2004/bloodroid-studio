#!/usr/bin/env bash
# Check a test-only AppImage loader against the key at the release commit.
set -euo pipefail
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
commit=dd6cebedcbddde9c82f89b011e8e1d40b6e43868
url=https://github.com/AppImage/type2-runtime/releases/download/20251108
curl -fsSL --retry 3 "$url/runtime-x86_64" -o "$dir/runtime"
curl -fsSL --retry 3 "$url/runtime-x86_64.sig" -o "$dir/runtime.sig"
curl -fsSL --retry 3 "https://raw.githubusercontent.com/AppImage/type2-runtime/$commit/signing-pubkey.asc" -o "$dir/key.asc"
echo "db8b615eb5bbf5e8418d52906b4a492960926370e2c5041ad6acaccda56ef0c6  $dir/key.asc" | sha256sum -c -
gpg --homedir "$dir" --batch --dearmor < "$dir/key.asc" > "$dir/key.gpg"
gpgv --keyring "$dir/key.gpg" "$dir/runtime.sig" "$dir/runtime"
node -e 'require("./electron/package-appimage.cjs").checkedRuntime(process.argv[1])' "$dir/runtime"
install -m 755 "$dir/runtime" "$1"
