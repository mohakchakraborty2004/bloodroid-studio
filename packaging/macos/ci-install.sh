#!/usr/bin/env bash
# Install into a fresh Applications directory. Keep the older bundle out of PATH.
set -euo pipefail
arch=$1
case "$(uname -sm)/$arch" in
    'Darwin arm64/arm64') old=362b1afe258487d4ce1374c7d8857ce9a8cdda04af22c4bad6793537d481d764 ;;
    'Darwin x86_64/x64') old=739da86723a9ca85a970589491738792c455f6f7521fe27b3839caae4b0c505c ;;
    *) echo 'Runner architecture mismatch' >&2; exit 1 ;;
esac
test "$(node -p process.arch)" = "$arch"
sw_vers
(
    cd dist/tests
    shasum -a 256 -c SHA256SUMS
    chmod +x wait
    codesign --verify --strict --verbose=2 wait
    ./wait
)
# Report display capabilities only. Avoid hardware serials and device IDs.
system_profiler SPDisplaysDataType | grep -E 'Chipset Model:|Metal (Support|Family):|Resolution:|Vendor:' || true
swift -e 'import Metal; print("Metal devices", MTLCopyAllDevices().map { $0.name })'
version=$(node -p "require('./package.json').version")
(cd dist && shasum -a 256 -c SHA256SUMS)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/Applications" "$work/download"
app="$work/Applications/Bloodroid Studio.app"
file=Bloodroid-Studio-0.3.2-$arch.tar.xz
curl -fsSL --retry 3 -o "$work/$file" "https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/$file"
echo "$old  $work/$file" | shasum -a 256 -c -
tar xf "$work/$file" -C "$work/Applications"
test "$(plutil -extract CFBundleShortVersionString raw "$app/Contents/Info.plist")" = 0.3.2
home=$(node tests/upgrade-fixture.cjs "$app/Contents/Resources")
tar xf "dist/Bloodroid-Studio-$version-$arch.tar.xz" -C "$work/download"
mv "$app" "$work/old.app"
mv "$work/download/Bloodroid Studio.app" "$app"
node tests/installer-mac.cjs "$app" "$arch"
codesign --verify --deep --strict --verbose=2 "$app"
# Assess the actual bundle. Never change runner policy or remove quarantine.
spctl --status
if spctl --assess --type execute --verbose=4 "$app"; then
    echo 'Gatekeeper assessment accepted the bundle'
else
    result=$?
    echo "::warning::Gatekeeper assessment failed (exit $result). Hold browser download support."
fi
export PATH="$ANDROID_HOME/build-tools/35.0.0:$PATH"
node - "$work/old.app" "$app" <<'NODE'
const fs = require('node:fs')
const path = require('node:path')
for (const folder of process.argv.slice(2)) {
  const bin = path.join(folder, 'Contents/Resources/app/build')
  let installed = 0, native = 0
  // Frameworks contain aliases to versioned directories. Count regular
  // files once, without descending into symlinked directories.
  function measure(dir) {
    for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) measure(file)
      if (!entry.isFile()) continue
      const bytes = fs.statSync(file).size
      installed += bytes
      if (dir === bin) {
        native += bytes
        console.log(entry.name, bytes)
      }
    }
  }
  measure(folder)
  console.log(folder, 'native bytes', native, 'installed bytes', installed)
}
NODE

# Exercise each worker affected by the Intel TLS regression in the signed
# installation. The fixtures use isolated sessions and simulated devices.
payload="$app/Contents/Resources/app"
bash tests/installed-workers.sh node "$payload"
nm -u "$payload/build/debugger" > "$work/imports"
if grep os_sync_ "$work/imports"; then exit 1; fi
grep -E '__ulock_(wait2|wake)' "$work/imports" || echo 'No ulock imports in the linked debugger'
pattern='^(breakpoints, frames, variables|requests without a session|rebuilds a deterministic graph|inventory preserves physical|Kotlin scripts, a version catalog|artifact fallback, scoped shell|mirror rejects invalid requests|real PTY runs only typed commands)'
BS_APP="$payload" BS_BIN="$payload/build" node --test --test-reporter=tap \
    --test-name-pattern="$pattern" tests/{native-debugger,deps,native-device,project-model,p23-profiler,mirror-router,p23-terminal}.test.cjs \
    | tee "$work/workers.tap"
grep -qx '# pass 8' "$work/workers.tap"
echo "Installed $arch upgrade from 0.3.2"
node tests/installed-desktop.cjs "$app/Contents/MacOS/Bloodroid Studio" "$app/Contents/Resources" --upgrade "$home"
for attempt in 1 2 3; do
    echo "Installed $arch launch $attempt"
    node tests/installed-desktop.cjs "$app/Contents/MacOS/Bloodroid Studio" "$app/Contents/Resources"
done
