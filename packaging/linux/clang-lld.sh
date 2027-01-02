#!/bin/sh
# Release builds set BLOOD_CC to this absolute path. Keep development builds
# independent of the release host's linker.
set -eu
for arg do
    case "$arg" in
        -c|-S|-E) exec /usr/bin/clang-18 "$@" ;;
        --) break ;;
    esac
done
exec /usr/bin/clang-18 --ld-path=/usr/bin/ld.lld-18 "$@"
