# AppImage verification and distribution hold

Use this format only for local and disposable CI tests. The package workflow
keeps the loader and assembled image out of uploaded artifacts. Debian 12
assembles a second test image from the verified portable tarball. The release
inventory rejects AppImages.

## Checked inputs

The [20251108 release](https://github.com/AppImage/type2-runtime/releases/tag/20251108)
and its Git tag identify
[dd6cebedcbddde9c82f89b011e8e1d40b6e43868](https://github.com/AppImage/type2-runtime/tree/dd6cebedcbddde9c82f89b011e8e1d40b6e43868).
The x86-64 binary embeds the matching short revision. Its SHA-256 is
`2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d`.
Run `bash packaging/linux/check-runtime.sh /tmp/runtime-x86_64` from the
checkout with curl, GnuPG, gpgv and Node installed, choosing a fresh destination.
The script checks the upstream detached signature using the hash-pinned public
key at that commit (fingerprint `570C77ACEA40C0F1B758902CBF96CCA56490F695`).
The packager independently checks the binary digest. The upstream
[build log](https://github.com/AppImage/type2-runtime/actions/runs/20037536435)
was unavailable during review. The signature establishes an upstream key match.
We have no independent reproducible build or build attestation.

The [dependency script](https://github.com/AppImage/type2-runtime/blob/dd6cebedcbddde9c82f89b011e8e1d40b6e43868/scripts/common/install-dependencies.sh)
pins two archives. Both downloads matched these SHA-256 values during review.

| Source | SHA-256 |
| --- | --- |
| [libfuse 3.15.0](https://github.com/libfuse/libfuse/releases/download/fuse-3.15.0/fuse-3.15.0.tar.xz) | `70589cfd5e1cff7ccd6ac91c86c01be340b227285c5e200baa284e401eea2ca0` |
| [squashfuse 0.5.2](https://github.com/vasi/squashfuse/archive/0.5.2.tar.gz) | `db0238c5981dabbd80ee09ae15387f390091668ca060a7bc38047912491443d3` |

## Library version evidence

The [x86-64 debug file](https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64.debug)
matched the release SHA-256
`1f3c4a8439e344d74b61bfd0610b89e8499453791bbc3c5b4ae38c181fe54942`.
Both it and the signed runtime report build ID
`a87aaf5da1bf2ef30becedd1aa58e217818fb503` via `readelf -n`.
The debug paths identify musl 1.2.5. Mapping the debug symbols from
`readelf -sW` to the signed runtime with `objdump -d` shows that
`ZSTD_versionString` and `zlibVersion` point to 1.5.6 and 1.3.1, respectively.
`mi_version` returns 217, matching [mimalloc 2.1.7](https://github.com/microsoft/mimalloc/blob/v2.1.7/include/mimalloc.h).
The test image includes [the six libraries’ upstream notices](AppImage-NOTICES).
These version identifiers do not identify Alpine package revisions or patches.

## Before offering a download

- The copied [runtime notice](AppImage-LICENSE) matches upstream. Preserve
  the MIT notice and the additional third-party notices.
- The [static link](https://github.com/AppImage/type2-runtime/blob/dd6cebedcbddde9c82f89b011e8e1d40b6e43868/src/runtime/Makefile)
  also uses mimalloc, absent from the upstream notice. The binary contains
  mimalloc diagnostics. The [Alpine build recipe](https://github.com/AppImage/type2-runtime/blob/dd6cebedcbddde9c82f89b011e8e1d40b6e43868/scripts/docker/Dockerfile)
  leaves exact package revisions open. Verify distribution-specific
  changes and check whether any other linked components require notices. Rebuild from pinned inputs if necessary.
- The [libfuse library license](https://github.com/libfuse/libfuse/blob/fuse-3.15.0/LICENSE)
  covers the linked library under [LGPL 2.1](https://github.com/libfuse/libfuse/blob/fuse-3.15.0/LGPL2.txt).
  Review sections 1, 2 and 6. Include prominent notice, the license, source
  and modification notices for the [mount patch](https://github.com/AppImage/type2-runtime/blob/dd6cebedcbddde9c82f89b011e8e1d40b6e43868/patches/libfuse/mount.c.diff).
  Permit user modification and reverse engineering for debugging those changes.
  For the section 6(a) and 6(d) route, provide the exact patched library source
  and corresponding loader source or relinkable objects, dependencies and build
  scripts alongside the image. Demonstrate relinking against a modified library.
  The Studio source archive alone lacks this material.
- Review the resulting distribution and retest the final bytes before changing
  the inventory allowlist. No public AppImage is planned while these gaps remain.
