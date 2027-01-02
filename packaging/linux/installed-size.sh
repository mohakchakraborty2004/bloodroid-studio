#!/usr/bin/env bash
# Compare the actual APT installs on either side of the upgrade. Exclude
# directories, symlinks and unrelated dependencies from the regular-file sum.
set -euo pipefail
root=/opt/bloodroid-studio
bin=$root/resources/app/build
version=$(dpkg-query -W -f='${Version}' bloodroid-studio)
test "$version" = "$1"
dpkg-query -W -f='Installed-Size ${Installed-Size} KiB\n' bloodroid-studio
find "$bin" -type f -printf '%f %s\n' | LC_ALL=C sort
total() {
    find "$1" -type f -printf '%s\n' | awk '{bytes += $1} END {if (!bytes) exit 1; print bytes}'
}
workers=$(total "$bin")
installed=$(total "$root")
echo "$version native bytes $workers installed bytes $installed"
