# Android virtual device

On Ubuntu 24.04 x86-64, install Bloodroid Studio and choose virtual device
setup in the IDE. Approving the download fetches **966 MB**. Allow **4 GiB
free** during installation. Studio verifies the download, builds the disk
locally and removes the ISO. The installed base occupies about 1 GiB on
a filesystem that supports sparse files. No separate SDK, guest installer,
root access or terminal setup is needed to create the virtual device.

This is Android-x86 9.0-r2, an older Android release for isolated APK testing.
Use disposable test data. Guest setup and authorization prompts remain under
your control. The runner uses a snapshot, so test writes disappear at shutdown.

If setup is interrupted, retry from Studio. A retry discards incomplete
downloads in its own staging area and starts a fresh transfer. Setup reuses
a ready guest and leaves a damaged or incomplete existing guest untouched.
Keep any important data before moving or repairing an existing disk.

## Integration contract

Package the compiled Blood executables `build/provision` and `build/image`
side by side. The host creates a private managed root at
`$XDG_DATA_HOME/bloodroid-studio` (fallback `~/.local/share/bloodroid-studio`)
and uses it as the working directory. Invoke the absolute executable path
with a single argument. Capture plain text from stdout and stderr.

* `provision --check` performs a read-only local check of the three regular
  files, their exact sizes and Linux, gzip and ext4 signatures. This fast
  status check does not rehash the 4 GiB disk.
* `provision --install` requires explicit user opt-in. It checks available
  space, locks the directory, downloads over HTTPS and runs its sibling
  `image`. For cancellation, terminate the dedicated setup process group.
* Exit 0 means ready, 1 means absent, and 2 means invalid input, an existing
  damaged guest or a setup error. A successful run ends with
  `Android-x86 guest ready.`

The helper stages under `.guest-setup-v1` with mode 0700, then atomically
renames the directory to `guest` without replacing any existing path.
Only marked staging directories are reclaimed. The runner's working
directory is `guest`. Keep the ISO and guest data outside the application
and repository. The Ubuntu package supplies curl, ca-certificates,
coreutils and e2fsprogs. The image builder needs `sha256sum`, `mke2fs` and
`e2fsck` on PATH, including `/usr/sbin`.

## Provenance and assembly

The helper fetches [android-x86_64-9.0-r2.iso](https://downloads.sourceforge.net/project/android-x86/Release%209.0/android-x86_64-9.0-r2.iso)
from the Android-x86 SourceForge mirror with HTTPS-only redirects.
The 965,738,496-byte reference download matched the [publisher's SHA-1](https://www.android-x86.org/releases/releasenote-9-0-r2.html)
`1cc85b5ed7c830ff71aecf8405c7281a9c995aa0`. Before extraction the builder
checks the open ISO against SHA-256
`f7eb8fc56f29ad5432335dc054183acf086c539f3990f0b6e9ff58bd6df4604e`
measured from those verified bytes. Only that release is supported.

Blood reads the ISO9660 directory, copies the four named extents unchanged,
and prepares the filesystem tree. It runs `mke2fs -d` to format a 4 GiB
sparse raw ext4 disk compatible with the guest's 4.19 kernel and
`e2fsck -fn` to validate it. There is no firmware bootloader on the disk.

* Pass `kernel` and `initrd.img` to QEMU with `-kernel` and `-initrd`.
* Attach `android.img` as a whole IDE disk with
  `-drive file=android.img,if=ide,format=raw,snapshot=on`.
* Use `-append "root=/dev/ram0 SRC=/android androidboot.hardware=android_x86_64 console=ttyS0,115200n8 nomodeset vga=0x344"`
  with standard VGA. For a disconnected boot, use `-nic none`.

The stock initrd finds `/android/ramdisk.img` and `/android/system.sfs`,
remounts the disk read-write and binds `/android/data` to `/data`.
No `DATA` override or ISO drive is needed.

## Maintainer tests

On Linux x86-64, run `npm run check:native` from the repository root.
The offline checks force a loopback proxy failure and exercise opt-in,
directory locking, stale links, cleanup and existing data protection.
Missing and corrupt image inputs must leave no files behind.

* Set `BS_GUEST_ISO` to the absolute path of a verified reference ISO to
  exercise full disk assembly. This requires `debugfs`, `e2fsck` and
  scratch space. The test writes and reads a probe through the data
  directory, checks all payload hashes and rejects overwrites.
* For a live setup test, use an empty managed root. Check that status is
  initially 1, cancel a transfer and retry. After success both status and
  another install should return 0 without downloading again. Verify the
  guest contains the boot files and disk, with no retained ISO.
