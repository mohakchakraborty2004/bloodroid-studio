"""One isolated app. Launched by run.py inside an empty systemd root."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import zipfile

from sources import MIB, stage, verify

JDK = '/usr/lib/jvm/java-17-openjdk-amd64'
TMP = Path('/tmp')
PROJECT = TMP / 'project'


def environment(root):
    jars = sorted(p for p in Path('/kotlin').glob('*.jar')
                  if not re.search('r8-|parcelize|serialization|annotation-processing', p.name))
    return dict(PATH=f'{JDK}/bin:/tools:/usr/bin:/bin', JAVA_HOME=JDK, HOME='/tmp/home',
                TMPDIR='/tmp', LANG='C.UTF-8', BS_BIN='/studio/build', BS_APP='/studio',
                BS_DATA='/tmp/data', BS_SESSION='/tmp/session', BS_KEY='corpus',
                BS_PROJECT=str(root), BS_DEPS_OFFLINE='1', BS_FORGE_JOBS='1',
                BS_ANDROID_JAR='/android.jar', BS_R8='/kotlin/r8-8.7.18.jar',
                BS_KOTLIN_CP=':'.join(map(str, jars)),
                BS_KOTLIN_STDLIB='/kotlin/kotlin-stdlib-2.1.21.jar')


def worker(env, name, op, request):
    result = subprocess.run(['/studio/build/' + name, op], cwd=TMP, env=env,
                            input=json.dumps(request).encode(), stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, timeout=90 if name == 'builder' else 10)
    if result.returncode:
        raise RuntimeError(f'{name} exit {result.returncode}')
    return json.loads(result.stdout)


def classify(model):
    if not model.get('ok') or model.get('cached') or not model.get('modules'):
        raise RuntimeError('model unavailable or cached')
    apps = [m['path'] for m in model['modules'] if 'com.android.application' in m.get('plugins', [])]
    module = apps[0] if len(apps) == 1 else ':app' if ':app' in apps else ''
    state = model['state']
    reason = model.get('reason', '')
    if state == 'native' and not module:
        state = 'unresolved'
        reason = 'Ambiguous app modules' if apps else 'No Android application module'
    return dict(module=module, imported=state, importReason=reason[:220],
                modules=len(model['modules']))


def unsafe(model):
    for m in model['modules']:
        if m.get('compilerPlugins') or any(
                re.search('kapt|ksp|annotationprocessor', d.get('configuration', ''), re.I)
                for d in m.get('dependencies', [])):
            return 'Compiler plugin or processor'
        if re.search(r'cmake\.path|ndkBuild\.path', json.dumps(m.get('android', {}))):
            return 'External native build script'
    return ''


def failure(log):
    lines = ' '.join(log.split()).removesuffix(' Provide gradlew or install Gradle in Studio.')
    reason = lines.removeprefix('Custom Android build requires Gradle. ')
    if re.search(r'offline|not cached|not in the cache', lines, re.I):
        return 'offline', reason[:260]
    if re.search('download failed|not found in|checksum|not available|cannot get the manifest merger', lines, re.I):
        return 'unavailable', reason[:360]
    if 'needs a newer JDK' in lines:
        return 'toolchain', reason[:260]
    if lines.startswith('Cannot build ') or re.search(r'(needs?|requires) Gradle', lines):
        return 'unsupported', reason[:260]
    return 'failed', reason[-260:] or 'No diagnostic'


def signed_apk(result, app, env):
    path = Path(result['apk']).resolve(strict=True)
    if not path.is_relative_to(PROJECT) or path.suffix != '.apk' or path.stat().st_size > 16 * MIB:
        raise RuntimeError('unexpected APK path or size')
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != result['sha256']:
        raise RuntimeError('APK digest mismatch')
    subprocess.run(['apksigner', 'verify', str(path)], env=env, check=True, timeout=20,
                   stdout=subprocess.DEVNULL)
    package = subprocess.check_output(['aapt2', 'dump', 'packagename', str(path)],
                                      env=env, timeout=10).decode().strip()
    if package != result['package'] or package not in (app, app + '.debug'):
        raise RuntimeError('APK package mismatch')
    with zipfile.ZipFile(path) as z:
        if not {'classes.dex', 'AndroidManifest.xml'} <= set(z.namelist()):
            raise RuntimeError('APK missing code or manifest')
    return dict(build='signed', reason='', package=package, apkSha256=result['sha256'],
                apkData=base64.b64encode(data).decode())


def measure(a):
    data = Path('/source.tar.gz').read_bytes()
    verify(a, data)
    files = stage(data, PROJECT)
    root = PROJECT / a.get('root', '.')
    if not root.is_dir() or not any(root.rglob('AndroidManifest.xml')):
        raise ValueError('missing Android project')
    env = environment(root)
    if Path('/suite/repository').is_socket():
        del env['BS_DEPS_OFFLINE']
    for name in ('home', 'data', 'session'):
        (TMP / name).mkdir()
    if shutil.which('gradle', path=env['PATH']) or (root / 'gradlew').exists():
        raise RuntimeError('unexpected Gradle')
    model = worker(env, 'model', 'read', {'full': True})
    row = dict(id=a['id'], files=files, root=str(root.relative_to(PROJECT)),
               runtime='untested', **classify(model))
    blocked = unsafe(model)
    if blocked:
        return dict(row, build='excluded', reason=blocked)
    request = {'trust': True, 'action': 'build', 'module': row['module']}
    try:
        result = worker(env, 'builder', 'build', request)
    except subprocess.TimeoutExpired:
        return dict(row, build='timeout', reason='Builder exceeded 90 seconds')
    if result.get('ok'):
        try:
            row.update(signed_apk(result, a['id'], env))
        except (RuntimeError, subprocess.CalledProcessError, zipfile.BadZipFile) as e:
            row.update(build='unverified', reason=str(e)[:260])
    else:
        row['build'], row['reason'] = failure(result.get('log', ''))
    return row


if __name__ == '__main__':
    os.umask(0o077)
    print(json.dumps(measure(json.load(sys.stdin))))
