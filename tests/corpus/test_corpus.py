import io
import json
import subprocess
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch

import emulator
import refusals
import relay
import repositories
import tracker
import probe
import run
import sources


def tar(*entries):
    data = io.BytesIO()
    with tarfile.open(fileobj=data, mode='w:gz') as archive:
        for name, value in entries:
            entry = tarfile.TarInfo(name)
            entry.mode = 0o777
            if value is None:
                entry.type = tarfile.SYMTYPE
                entry.linkname = '../../outside'
                value = b''
            entry.size = len(value)
            archive.addfile(entry, io.BytesIO(value))
    return data.getvalue()


class Sources(unittest.TestCase):
    def test_identity(self):
        apps = sources.corpus()
        self.assertEqual(200, len(apps))
        for key in ('id', 'repo', 'sha256'):
            with self.subTest(key=key), self.assertRaisesRegex(ValueError, 'duplicate'):
                sources.check([apps[0], dict(apps[1], **{key: apps[0][key]})], 2)
        for change in (dict(root='../etc'), dict(id='../etc'), dict(bytes=500001)):
            with self.assertRaises(ValueError):
                sources.check([dict(apps[0], **change)], 1)
        with self.assertRaisesRegex(ValueError, 'integrity'):
            sources.verify(apps[0], b'x' * apps[0]['bytes'])

    def test_wrong_toolchain_receipt(self):
        with tempfile.TemporaryDirectory() as d:
            build = Path(d) / 'build'
            build.mkdir()
            stamp = f'anomaly-blood 0.0.30 linux-x86_64 {run.DIGEST} '
            (build / 'toolchain.txt').write_text(stamp + '0' * 64)
            with self.assertRaisesRegex(ValueError, 'unverified toolchain'):
                run.receipts(Path(d))

    def test_archive_boundary(self):
        for path in ('x/../escape', '/abs', 'x/a\\b', 'y/file', 'x/.', 'x/ordinary'):
            with self.subTest(path=path), tempfile.TemporaryDirectory() as d:
                with self.assertRaises((ValueError, FileExistsError)):
                    sources.stage(tar(('x/ordinary', b''), (path, b'')), Path(d) / 'project')

    def test_inert_sources(self):
        data = tar(('x/link', None), ('x/gradlew', b'bad'), ('x/app/gradlew', b'bad'),
                   ('x/gradle/wrapper/gradle-wrapper.jar', b'bad'), ('x/.gradle/caches/a', b'bad'),
                   ('x/app/libs/plugin.jar', b'bad'), ('x/build/tool', b'bad'),
                   ('x/disguised', b'PK\x03\x04'), ('x/local.properties', b'bad'),
                   ('x/bin', b'#!/bin/sh'), ('x/build.gradle', b'apply plugin: "unknown"'),
                   ('x/gradle/libs.versions.toml', b'[libraries]'), ('x/app/src/App.kt', b'class App'))
        with tempfile.TemporaryDirectory() as d:
            root = Path(d) / 'project'
            self.assertEqual(3, sources.stage(data, root))
            self.assertFalse((root / 'link').is_symlink())
            for name in ('build.gradle', 'gradle/libs.versions.toml', 'app/src/App.kt'):
                self.assertFalse((root / name).stat().st_mode & 0o111)


class Outcomes(unittest.TestCase):
    def test_no_empty_success(self):
        model = dict(ok=True, state='native', modules=[{'path': ':', 'plugins': []}])
        self.assertEqual('unresolved', probe.classify(model)['imported'])
        model['modules'].append({'path': ':mobile', 'plugins': ['com.android.application']})
        self.assertEqual(':mobile', probe.classify(model)['module'])
        self.assertEqual('native', probe.classify(model)['imported'])
        model.update(state='partial', reason='unknown plugin')
        self.assertEqual('partial', probe.classify(model)['imported'])
        self.assertEqual('unknown plugin', probe.classify(model)['importReason'])
        with self.assertRaises(RuntimeError):
            probe.classify(dict(model, cached=True))

    def test_dangerous_build_inputs(self):
        for module in [dict(compilerPlugins=[{'project': ':plugin'}]),
                       dict(dependencies=[{'configuration': 'debugAnnotationProcessor'}]),
                       dict(dependencies=[{'configuration': 'ksp'}]),
                       dict(android={'settings': [{'key': 'cmake.path'}]})]:
            self.assertTrue(probe.unsafe(dict(modules=[module])))

    def test_launch_timeout_is_local_to_app(self):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            apk = out / 'a.b.apk'
            apk.write_bytes(b'test')
            row = dict(id='a.b', package='a.b', apkSha256=tracker.digest(apk))
            called = []

            def adb(*args):
                called.append(args[0])
                if args[:3] == ('shell', 'am', 'start'):
                    raise subprocess.TimeoutExpired(['adb', '-s', 'device', *args], 45)
                return 'a.b/.Main' if args[0] == 'shell' else 'Success'

            evidence = emulator.check_launch(adb, out, row, 'device')
            self.assertEqual('timeout', evidence['runtime'])
            self.assertIn('shell am start', evidence['runtimeReason'])
            self.assertEqual('uninstall', called[-1])
            apk.write_bytes(b'changed')
            with self.assertRaisesRegex(ValueError, 'mismatch'):
                emulator.check_launch(adb, out, row, 'device')

    @patch('emulator.time.sleep')
    def test_system_redirect_is_not_a_launch(self, _sleep):
        with tempfile.TemporaryDirectory() as d:
            out = Path(d)
            apk = out / 'a.b.apk'
            apk.write_bytes(b'test')
            row = dict(id='a.b', package='a.b', apkSha256=tracker.digest(apk))

            def adb(*args):
                if args[0] != 'shell':
                    return 'Success'
                return {'cmd': 'a.b/.Main', 'pidof': '1234', 'am': 'Status: ok\nLaunchState: COLD\nActivity: com.android.settings/.Main',
                        'dumpsys': 'topResumedActivity=ActivityRecord{42 u0 com.android.settings/.Main t8}'}[args[1]]

            evidence = emulator.check_launch(adb, out, row, 'device')
            self.assertEqual('handoff', evidence['runtime'])
            self.assertIn('com.android.settings', evidence['runtimeReason'])
            self.assertFalse(evidence['crash'])

    def test_missing_default_process_is_inconclusive(self):
        record = dict(crash=False, start='Status: ok\nLaunchState: COLD', pid='', resumed=True)
        evidence = emulator.assess(record, 'a.b')
        self.assertEqual('inconclusive', evidence['runtime'])

    def test_diagnostics(self):
        self.assertEqual(('unsupported', 'unknown plugin.'),
                         probe.failure('Custom Android build requires Gradle. unknown plugin.\n'
                                       'Provide gradlew or install Gradle in Studio.'))
        self.assertEqual('unsupported', probe.failure('Cannot build this project. No namespace')[0])
        self.assertEqual('offline', probe.failure('Cannot build this project. offline cache miss for a:b')[0])
        self.assertEqual('toolchain', probe.failure('Cannot build this project. Java 21 needs a newer JDK')[0])
        self.assertEqual('failed', probe.failure('javac: missing symbol')[0])


class Transport(unittest.TestCase):
    def test_repository_policy(self):
        base = 'https://repo.maven.apache.org/maven2/'
        key = 'org/jetbrains/kotlin/kotlin-stdlib/2.1.21/kotlin-stdlib-2.1.21.jar'
        self.assertEqual(('central', key), repositories.coordinate(base + key))
        for url in [base + '../private.jar', base + 'a/b?c.jar', base + 'a/%2e%2e/c.jar',
                    base + 'a/kotlin-compose-compiler-plugin-embeddable.jar',
                    'http://repo.maven.apache.org/maven2/' + key, 'https://jitpack.io/' + key]:
            with self.subTest(url=url):
                self.assertIsNone(repositories.coordinate(url))
        request = b'url = "https://repo.maven.apache.org/maven2/a/file.jar"\noutput = "f1"\n'
        self.assertEqual(relay.parse(request)[0][1], b'f1')
        with self.assertRaises(ValueError):
            relay.parse(request.replace(b'f1', b'../file'))
        with self.assertRaises(ValueError):
            relay.parse(request + b'location = true')

    def test_fixture_requires_pin_and_origin(self):
        with tempfile.TemporaryDirectory() as d:
            base = Path(d).resolve()
            artifact = base / 'a.jar'
            artifact.write_bytes(b'library')
            (base / 'a.jar.origin').write_text('central')
            (base / 'a.jar.sha256').write_text(run.digest(artifact))
            self.assertEqual((200, b'library'), repositories.fixture([base], 'central', 'a.jar'))
            self.assertIsNone(repositories.fixture([base], 'google', 'a.jar'))
            artifact.write_bytes(b'changed')
            self.assertIsNone(repositories.fixture([base], 'central', 'a.jar'))


class Tracker(unittest.TestCase):
    def test_refusals(self):
        rows = json.loads((sources.HERE / 'results.json').read_text())['results']
        ids = [app for _, apps in refusals.group(rows) for app in apps]
        self.assertCountEqual(ids, [r['id'] for r in rows if r['build'] == 'unsupported'])
        self.assertEqual(refusals.render(rows), (sources.HERE / 'REFUSALS.md').read_text())


    def test_alarm_handoff(self):
        root = sources.HERE
        baseline = json.loads((root / 'results.json').read_text())
        retry = json.loads((root / 'alarm.json').read_text())
        row = next(r for r in baseline['results'] if r['id'] == retry['id'])
        self.assertEqual('timeout', row['runtime'])
        self.assertEqual(row['apkSha256'], retry['apkSha256'])
        self.assertEqual('handoff', retry['runtime'])
        self.assertTrue(retry['settingsStopped'] and retry['settingsActions'] and retry['pid'])
        self.assertTrue(retry['foreground'].startswith('com.android.settings/'))
        self.assertFalse(retry['crash'])
        shot = root / 'evidence' / (retry['id'] + '.png')
        self.assertEqual(run.digest(shot), retry['screenshotSha256'])

    def test_committed_evidence(self):
        root = sources.HERE
        report = json.loads((root / 'results.json').read_text())
        tracker.validate(report, root / 'evidence')
        self.assertEqual((root / 'TRACKER.md').read_text(), tracker.render(report))
        shot = next(r for r in report['results'] if r['runtime'] == 'launched')
        original = shot['screenshotSha256']
        shot['screenshotSha256'] = '0' * 64
        with self.assertRaisesRegex(ValueError, 'launch evidence'):
            tracker.validate(report, root / 'evidence')
        shot['screenshotSha256'] = original
        row = next(r for r in report['results'] if r['runtime'] == 'untested')
        row['runtime'] = 'launched'
        with self.assertRaises(ValueError):
            tracker.validate(report, root / 'evidence')
        row['runtime'] = 'untested'
        report['results'].pop()
        with self.assertRaises(ValueError):
            tracker.validate(report, root / 'evidence')


if __name__ == '__main__':
    unittest.main()
