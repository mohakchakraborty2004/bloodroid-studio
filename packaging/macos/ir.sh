#!/bin/bash
# The timed and untimed waits can share a shard. Only one declaration
# carries nounwind, so compare the symbol independently of its attributes.
set -euo pipefail
arch=$1
shift
# Keep Intel on the verified 0.0.30 IR attributes. The additional size
# attributes are covered by the Apple Silicon install and build checks.
case "$arch" in
    arm64) set -- -f packaging/macos/size.sed "$@" ;;
    x64) ;;
    *) exit 2 ;;
esac
sed -f packaging/macos/macos13.sed "$@" |
    awk -F '[(]' '/^declare i32 @__ulock_/ && seen[$1]++ { next } { print }'
