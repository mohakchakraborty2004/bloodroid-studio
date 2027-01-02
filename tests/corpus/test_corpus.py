import io
from pathlib import Path
import tarfile
import tempfile
import unittest

import probe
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

    def test_diagnostics(self):
        self.assertEqual(('unsupported', 'unknown plugin.'),
                         probe.failure('Custom Android build requires Gradle. unknown plugin.\n'
                                       'Provide gradlew or install Gradle in Studio.'))
        self.assertEqual('offline', probe.failure('offline dependency resolution')[0])
        self.assertEqual('failed', probe.failure('javac: missing symbol')[0])


if __name__ == '__main__':
    unittest.main()
