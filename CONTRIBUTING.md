# Contributing to Bloodroid Studio

Thank you for helping. Bloodroid Studio aims to replace Android Studio on
modest hardware, so every change is judged on three things first: idle memory
must not go up, peak memory must not go up, and builds must not get slower.

## License of contributions

Bloodroid Studio is licensed under the [Apache License, Version 2.0](LICENSE).
By opening a pull request you agree that your contribution is licensed under
the same terms, as section 5 of the license describes, and that you have the
right to submit it. There is no separate contributor agreement to sign.

Do not copy code from projects whose license does not allow it. If you add
third-party code or a new bundled tool, say so in the pull request and add it
to [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Android SDK components
must never be added to a package: their license forbids redistribution.

## Before you start

- For a bug, open an issue with the steps, what you expected and what
  happened. Include your OS and the Studio version.
- For a larger feature, open an issue first so we can agree on the approach.
- Security problems: please do not open a public issue. Contact the
  maintainer privately through GitHub.

## Build and test

Use the [Linux source build guide](docs/electron.md) for host dependencies
and compiler verification. From the repository root, run the following with
Node.js 22.12+ and npm.

```sh
npm ci
sh packaging/toolchain.sh
npm run build:native
npm run check:native
npm test
npm run test:desktop
```

The build uses only [Anomaly Blood v0.0.30](https://github.com/anomalyco/blood/releases/tag/v0.0.30).
For a local copy, set `ANOMALY_BLOOD_ROOT` to the unmodified unpacked release
directory containing `blood`. Keep generated files outside that directory.
Rebuild after changing workers. The [test guide](tests/README.md) explains
which suites need a display, Android tools or opt-in downloads. Include the
skip counts and any untested platforms in your pull request.

## Pull requests

- Keep a pull request to one change. Small ones are reviewed faster.
- Add or update a test for the behavior you change. `npm test` must pass.
- If you touch builds, startup, indexing or anything that stays in memory,
  measure before and after on the same machine and put the numbers in the
  pull request. [perf/README.md](perf/README.md) describes the method. A
  change that makes Studio heavier or slower needs a very good reason.
- Helper processes start on demand, have a memory limit and exit when they
  are done. Nothing may keep running or use CPU while Studio is idle.
- Update the documentation in `docs/` when behavior changes. Keep the
  [21 READMEs](docs/languages.md) in sync. Check their rendered links,
  images, code blocks and tables. Use [GitHub Releases](https://github.com/mohakchakraborty2004/bloodroid-studio/releases)
  for downloads until a specific asset is public. Preserve historical
  measurements with their original release and test conditions.
- Write commit messages as `type(scope): summary`, for example
  `fix(build): keep the helper out of the compilers' memory`.

## Code style

Follow the code around your change. Native workers are written in Anomaly Blood and
live in `native/`. The interface is plain JavaScript and CSS in `web/`, with
no framework and no bundled third-party libraries. Comments explain why, not
what.
