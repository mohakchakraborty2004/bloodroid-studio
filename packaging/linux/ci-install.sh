#!/usr/bin/env bash
# On disposable GitHub runners only. Enter a private mount and PID namespace
# before setting up a fresh distribution root. Never install into the host.
set -euo pipefail
if [[ $EUID != 0 || ${GITHUB_ACTIONS:-} != true ]]; then exit 2; fi
mount --make-rprivate /
work=$(mktemp -d)
root=$work/root
mkdir "$root"
case "$1" in
    debian12) digest=4f533ded413922a274cb1da49863b31e97ccade8007d1238b7644a7534bc3200 ;;
    debian13) digest=95e67d9a68c49a4851abf3fb57c4ce47e2062edebb16dd0a4bd711b40f37a13b ;;
    fedora43) digest=b8388a7368316b09e5343de6ff8c5ae8e03c2ca8df3bf3f63f5c4df511f9e482 ;;
    *) exit 2 ;;
esac
# Single-layer amd64 images, bookworm-slim, trixie-slim and Fedora 43.
if [[ $1 == fedora43 ]]; then
    curl -fsSL --retry 3 "https://registry.fedoraproject.org/v2/fedora/blobs/sha256:$digest" -o "$work/root.tar.gz"
else
    token=$(curl -fsSL --retry 3 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:library/debian:pull' | jq -er .token)
    curl -fsSL --retry 3 -H "Authorization: Bearer $token" \
        "https://registry-1.docker.io/v2/library/debian/blobs/sha256:$digest" -o "$work/root.tar.gz"
fi
echo "$digest  $work/root.tar.gz" | sha256sum -c -
tar xzf "$work/root.tar.gz" -C "$root"
cp --remove-destination /etc/resolv.conf "$root/etc/resolv.conf"
mount --bind "$root" "$root"
mount -t proc proc "$root/proc"
mount --rbind /dev "$root/dev"
mount -t tmpfs tmpfs "$root/dev/shm"
mkdir -p "$root/check/tests" "$root/check/sdk"
cp package.json "$root/check/"
cp tests/{installed-desktop,upgrade-fixture,logcat-worker.test,logcat-fixture,tester.test}.cjs tests/installed-workers.sh "$root/check/tests/"
cp "$2" "$root/check/node"
mount --bind "$3" "$root/check/sdk"
mount -o remount,bind,ro "$root/check/sdk"
(cd dist && sha256sum -c SHA256SUMS)
cp dist/*.{deb,rpm} dist/*linux-x64.tar.xz "$root/check/"
if [[ $1 == debian12 ]]; then
    # Assemble locally from the verified portable tarball. No runtime or
    # AppImage is transferred through the CI artifact store.
    mkdir -p "$root/check/electron" "$root/check/packaging/linux"
    cp electron/{package-appimage.cjs,bloodroid-studio.desktop,icon.png} "$root/check/electron/"
    cp packaging/linux/AppImage-{LICENSE,NOTICES} "$root/check/packaging/linux/"
    bash packaging/linux/check-runtime.sh "$root/check/runtime-x86_64"
fi
if [[ $1 == debian* ]]; then
    curl -fsSL --retry 3 https://github.com/mohakchakraborty2004/bloodroid-studio/releases/download/v0.3.2/bloodroid-studio_0.3.2_amd64.deb -o "$root/check/old.deb"
    echo "bbabf60a005635befced82c4b12366d1d971cdee9aeae8194999bde3f2d88718  $root/check/old.deb" | sha256sum -c -
fi
# Linux denies unprivileged user namespaces in a chroot. Use a real root
# inside this runner's private mount namespace so Chromium can sandbox itself.
mkdir "$root/previous-root"
cd "$root"
pivot_root . previous-root
cd /
exec /usr/bin/env -i HOME=/root PATH=/usr/sbin:/usr/bin:/sbin:/bin \
    LANG=C.UTF-8 DEBIAN_FRONTEND=noninteractive bash -se <<'GUEST'
if command -v umount >/dev/null; then umount -l /previous-root; fi
. /etc/os-release
echo "$PRETTY_NAME $(getconf GNU_LIBC_VERSION)"
cd /check
if [[ $ID == debian ]]; then
    apt-get update -q
    apt-get install -y --no-install-recommends ./bloodroid*.deb xvfb xauth xz-utils fuse3 squashfs-tools
    test "$(dpkg-query -W -f='${Version}' bloodroid-studio)" = "$(dpkg-deb -f ./bloodroid*.deb Version)"
    apt-get purge -y bloodroid-studio
    apt-get install -y --no-install-recommends ./old.deb
    test "$(dpkg-query -W -f='${Version}' bloodroid-studio)" = 0.3.2
    useradd -m tester
    UPGRADE_HOME=$(runuser -u tester -- /check/node tests/upgrade-fixture.cjs /opt/bloodroid-studio/resources)
    export UPGRADE_HOME
    apt-get install -y --no-install-recommends ./bloodroid*.deb
    test "$(dpkg-query -W -f='${Version}' bloodroid-studio)" = "$(dpkg-deb -f ./bloodroid*.deb Version)"
    dpkg-query -W bloodroid-studio
else
    dnf -y --setopt=install_weak_deps=False install ./bloodroid*.rpm xorg-x11-server-Xvfb \
        xorg-x11-xauth shadow-utils java-21-openjdk-devel dejavu-sans-fonts util-linux
    rpm -q bloodroid-studio
    rpm -V bloodroid-studio
    useradd -m tester
fi
app=/opt/bloodroid-studio
test "$(readlink /usr/bin/bloodroid-studio)" = "$app/bloodroid-studio"
grep -Fx "Exec=$app/bloodroid-studio" /usr/share/applications/bloodroid-studio.desktop
test "$(stat -c '%u:%g:%a' "$app/chrome-sandbox")" = 0:0:4755
ldd "$app"/bloodroid-studio "$app"/resources/app/build/* > /tmp/libs
if grep 'not found' /tmp/libs; then exit 1; fi
runuser -u tester -- env UPGRADE_HOME="${UPGRADE_HOME:-}" ANDROID_HOME=/check/sdk PATH="/check/sdk/build-tools/35.0.0:$PATH" bash -se <<'USER'
. /etc/os-release
bash tests/installed-workers.sh /check/node /opt/bloodroid-studio/resources/app
export DISPLAY=:93
Xvfb "$DISPLAY" -screen 0 1280x800x24 -nolisten tcp &
trap 'kill $!' EXIT
sleep 1
smoke() { timeout 360 /check/node /check/tests/installed-desktop.cjs "$@"; }
upgrade=()
if [[ -n $UPGRADE_HOME ]]; then upgrade=(--upgrade "$UPGRADE_HOME"); fi
smoke /usr/bin/bloodroid-studio /opt/bloodroid-studio/resources "${upgrade[@]}"
if [[ $ID == debian && $VERSION_ID == 12 ]]; then
    unshare --user true
    cd "$HOME"
    tar xf /check/*linux-x64.tar.xz
    smoke "$PWD/bloodroid-studio-linux-x64/bloodroid-studio" "$PWD/bloodroid-studio-linux-x64/resources"
    /check/node -e '
        const {configure, assemble, checkedRuntime} = require("/check/electron/package-appimage.cjs")
        const app = "bloodroid-studio-linux-x64"
        configure(app)
        assemble(app, "studio.AppImage", checkedRuntime("/check/runtime-x86_64"))'
    sha256sum studio.AppImage
    stat -c '%s bytes' studio.AppImage
    ./studio.AppImage --appimage-extract >/dev/null
    smoke "$PWD/squashfs-root/AppRun" "$PWD/squashfs-root/resources"
    if [[ -r /dev/fuse && -w /dev/fuse ]]; then
        smoke "$PWD/studio.AppImage" "$PWD/squashfs-root/resources"
    else
        echo "No accessible FUSE device. Testing extraction mode."
        APPIMAGE_EXTRACT_AND_RUN=1 smoke "$PWD/studio.AppImage" "$PWD/squashfs-root/resources"
    fi
fi
USER
GUEST
