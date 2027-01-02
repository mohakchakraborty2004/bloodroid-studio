"""Linux offline corpus runner. See README.md for toolchain and sandbox setup."""
import argparse
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import uuid

from sources import HERE, MIB, corpus, fetch, filename, verify

COMPILER = Path('/workspace/ab-pin/0.0.30/blood')
DIGEST = '40aa10632fa7fbcbbbd40fef9c830db6f9e4e7b67546ec5d76a7f82db5a077d4'
TREE = '4f9c408f3f5928c2316d885f9a979ff98dedb921135589da4ea1698018a0467b'
WORKERS = ('model', 'builder', 'deps')
LOCK = '/tmp/bloodroid-bench.lock'


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def receipts(studio):
    lines = (studio / 'build/toolchain.txt').read_text().splitlines()
    if (not lines or lines[0] != f'anomaly-blood 0.0.30 linux-x86_64 {DIGEST} {TREE}'
            or COMPILER.is_symlink() or digest(COMPILER) != DIGEST):
        raise ValueError('unverified toolchain')
    hashes = {name: digest(studio / 'build' / name) for name in WORKERS}
    for name, sha in hashes.items():
        if f'{name} {sha}' not in lines:
            raise ValueError('unverified worker ' + name)
    return hashes


def sandbox(source, studio, sdk, kotlin, relay=None):
    # Each service gets its own empty root and bounded scratch space. Only
    # trusted host paths are mounted. No host home, project checkout or daemon.
    name = 'corpus-' + uuid.uuid4().hex
    mounts = ['/usr', '/bin', '/lib', '/lib64', '/etc/java-17-openjdk', '/etc/alternatives',
              '/etc/ld.so.cache', '/etc/passwd', '/etc/group', '/etc/ssl/certs',
              f'{sdk}/build-tools/36.0.0:/tools', f'{sdk}/platforms/android-35/android.jar:/android.jar',
              f'{kotlin}:/kotlin', f'{studio}/forge:/studio/forge', f'{source}:/source.tar.gz',
              f'{HERE}/sources.py:/suite/sources.py', f'{HERE}/probe.py:/suite/probe.py']
    mounts += [f'{studio}/build/{w}:/studio/build/{w}' for w in WORKERS]
    if relay is not None:
        if not re.fullmatch('/[a-zA-Z0-9/_.-]+', str(relay)):
            raise ValueError('invalid socket path')
        mounts += [f'{relay}:/suite/repository', f'{HERE}/relay.py:/usr/bin/curl']
    properties = [
        'RootDirectory=/run/' + name, 'RuntimeDirectory=' + name, 'MountAPIVFS=yes',
        'TemporaryFileSystem=/tmp:size=384M,noexec,mode=1777', 'ProtectSystem=strict',
        'PrivateNetwork=yes', 'RestrictAddressFamilies=AF_UNIX', 'PrivateDevices=yes',
        'NoNewPrivileges=yes', 'User=nobody', 'ProtectProc=invisible', 'ProcSubset=pid',
        'CapabilityBoundingSet=', 'RestrictNamespaces=yes', 'ProtectKernelTunables=yes',
        'MemoryMax=2G', 'MemorySwapMax=0', 'CPUQuota=100%', 'TasksMax=128',
        'RuntimeMaxSec=150', 'LimitFSIZE=67108864', 'BindReadOnlyPaths=' + ' '.join(mounts)]
    return ['sudo', '-n', 'systemd-run', '--quiet', '--pipe', '--wait', '--collect',
            *['--property=' + p for p in properties], '/usr/bin/python3', '-B', '/suite/probe.py']


def write(path, data):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(data, indent=2) + '\n')
    temp.replace(path)


def run(args, apps=None, relay=None):
    if apps is None:
        apps = corpus()
    studio, sdk, kotlin = args.studio, args.sdk, args.kotlin
    for p in (studio, sdk, kotlin, args.cache, HERE):
        if not re.fullmatch('/[a-zA-Z0-9/_.-]+', str(p)):
            raise ValueError('use simple absolute paths')
    if not re.fullmatch('[a-f0-9]{40}', args.revision):
        raise ValueError('expected a full Studio commit')
    info = dict(revision=args.revision, compiler=DIGEST, workers=receipts(studio),
                corpus=digest(HERE / 'apps.json'))
    if relay is not None:
        info['transport'] = 'restricted'
    args.output.mkdir(parents=True, exist_ok=True, mode=0o700)
    meta = args.output / 'run.json'
    if meta.exists() and json.loads(meta.read_text()) != info:
        raise ValueError('different inputs, use a fresh output directory')
    write(meta, info)
    for a in apps:
        out = args.output / (a['id'] + '.json')
        if out.exists():
            continue
        source = args.cache / filename(a)
        if not source.is_file() or source.is_symlink() or source.stat().st_size != a['bytes']:
            raise ValueError('missing or invalid archive ' + source.name)
        verify(a, source.read_bytes())
        if receipts(studio) != info['workers']:
            raise ValueError('workers changed during the run')
        result = subprocess.run(sandbox(source, studio, sdk, kotlin, relay), input=json.dumps(a).encode(),
                                stdout=subprocess.PIPE, check=True, timeout=170)
        row = json.loads(result.stdout)
        if row['id'] != a['id']:
            raise ValueError('unexpected result')
        if row['build'] == 'signed':
            payload = base64.b64decode(row.pop('apkData'), validate=True)
            if hashlib.sha256(payload).hexdigest() != row['apkSha256']:
                raise ValueError('APK digest mismatch')
            size = sum(p.stat().st_size for p in args.output.glob('*.apk'))
            if size + len(payload) > 128 * MIB:
                raise ValueError('APK budget exceeded')
            (args.output / (a['id'] + '.apk')).write_bytes(payload)
        write(out, row)
        print(row['id'], row['imported'], row['build'], flush=True)


def absolute(s):
    return Path(s).resolve()


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest='command', required=True)
    commands.add_parser('fetch').add_argument('cache', type=absolute)
    measure = commands.add_parser('measure')
    for name in ('cache', 'studio', 'sdk', 'kotlin', 'output'):
        measure.add_argument(name, type=absolute)
    measure.add_argument('revision')
    args = parser.parse_args()
    if args.command == 'fetch':
        fetch(args.cache)
    else:
        apps = corpus()
        for index in range(0, len(apps), 50):
            with open(LOCK, 'a') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                run(args, apps[index:index + 50])
