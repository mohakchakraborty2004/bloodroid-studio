#!/usr/bin/env bash
# Exercise installed Logcat and test discovery without an attached device.
set -euo pipefail
node=$1
export BS_APP="$2" BS_BIN="$2/build"
test -x "$BS_BIN/logcat"
test -x "$BS_BIN/tester"
report=$(mktemp)
trap 'rm -f "$report"' EXIT
"$node" --test --test-reporter=tap --test-timeout=30000 \
    --test-name-pattern='^(filtered-out arrivals|clock fields|Android Studio filter syntax|tests are found in the sources|a run needs trust)' \
    tests/logcat-worker.test.cjs tests/tester.test.cjs | tee "$report"
grep -qx '# pass 5' "$report"
