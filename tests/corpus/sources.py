"""Fetch pinned F-Droid source archives as data. Never check out or run repositories."""
import hashlib
import io
import json
from pathlib import Path
import re
import tarfile
import urllib.request

HERE = Path(__file__).resolve().parent
BASE = 'https://f-droid.org/repo/'
MIB = 1024 * 1024


def check(pins, count=200):
    if len(pins) != count:
        raise ValueError('wrong corpus size')
    for key in ('id', 'repo', 'sha256'):
        if len({a[key].lower() for a in pins}) != count:
            raise ValueError('duplicate ' + key)
    for a in pins:
        if not (re.fullmatch(r'[a-zA-Z]\w*(?:\.[a-zA-Z]\w*)+', a['id'], re.ASCII)
                and re.fullmatch(r'https://(?:github.com|codeberg.org|gitlab.com)/[\w.-]+/[\w.-]+', a['repo'], re.ASCII)
                and re.fullmatch('[0-9a-f]{64}', a['sha256'])
                and type(a['code']) is int and a['code'] > 0
                and type(a['bytes']) is int and 0 < a['bytes'] <= 500_000
                and ('root' not in a or re.fullmatch(r'[A-Za-z0-9_-]+(?:/[A-Za-z0-9_-]+)*', a['root']))
                and a['license'] and a['category']):
            raise ValueError('invalid source pin')
    if sum(a['bytes'] for a in pins) > 64 * MIB:
        raise ValueError('download budget exceeded')
    return pins


def corpus():
    return check(json.loads((HERE / 'apps.json').read_text()))


def filename(a):
    return f"{a['id']}_{a['code']}_src.tar.gz"


def verify(a, data):
    if len(data) != a['bytes'] or hashlib.sha256(data).hexdigest() != a['sha256']:
        raise ValueError('source integrity failure for ' + a['id'])


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError('unexpected source redirect')


def fetch(cache):
    cache.mkdir(parents=True, exist_ok=True, mode=0o700)
    client = urllib.request.build_opener(NoRedirect)
    for a in corpus():
        file = cache / filename(a)
        if file.exists():
            with file.open('rb') as f:
                verify(a, f.read(a['bytes'] + 1))
            continue
        with client.open(BASE + file.name, timeout=30) as f:
            data = f.read(a['bytes'] + 1)
        verify(a, data)
        with file.open('xb') as f:
            f.write(data)


# Only ordinary files. Gradle scripts are inert parser inputs. No executables,
# compiled artifacts, wrapper, dependency cache, local configuration or keys.
SKIP = {'.git', '.gradle', '.m2', '.idea', '.kotlin', '.cxx', 'build', 'node_modules',
        'gradlew', 'gradlew.bat', 'wrapper', 'local.properties', 'gradle-wrapper.properties'}
BINARY = {'.jar', '.aar', '.apk', '.dex', '.so', '.class', '.zip', '.jks', '.keystore',
          '.bat', '.sh', '.py', '.exe', '.dll', '.cmd', '.com', '.a', '.o', '.wasm'}


def stage(data, dest):
    """Run inside the per-app sandbox. Ignore tar permissions, owners and links."""
    top, total, files = None, 0, 0
    dest.mkdir()
    with tarfile.open(fileobj=io.BytesIO(data), mode='r|gz') as archive:
        for i, member in enumerate(archive):
            parts = member.name.split('/')
            if (any(s in ('', '.', '..') or '\\' in s for s in parts)
                    or len(parts) > 48 or len(member.name) > 1024
                    or any(ord(c) < 32 for c in member.name)):
                raise ValueError('unsafe member path')
            top = top or parts[0]
            total += member.size
            if (top != parts[0] or i >= 10000 or total > 32 * MIB
                    or not 0 <= member.size <= 8 * MIB or member.issparse()):
                raise ValueError('archive limits')
            if member.isdir() or member.issym() or member.islnk():
                continue
            if len(parts) < 2 or not member.isfile():
                raise ValueError('unexpected archive member')
            path = dest.joinpath(*parts[1:])
            if SKIP.intersection(x.lower() for x in parts[1:]) or path.suffix.lower() in BINARY:
                continue
            payload = archive.extractfile(member).read()
            if payload.startswith((b'#!', b'\x7fELF', b'PK\x03\x04', b'\xca\xfe\xba\xbe')):
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open('xb') as f:
                f.write(payload)
            files += 1
    return files
