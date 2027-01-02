#!/bin/bash
# The timed and untimed waits can share a shard. Only one declaration
# carries nounwind, so compare the symbol independently of its attributes.
set -euo pipefail
sed -f packaging/macos/macos13.sed "$@" |
    awk -F '[(]' '/^declare i32 @__ulock_/ && seen[$1]++ { next } { print }'
