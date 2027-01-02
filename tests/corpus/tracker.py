"""Collect complete, comparable measurements and a human-readable tracker."""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import shutil

from run import DIGEST, WORKERS, digest, write
from sources import HERE, corpus


def validate(report, evidence):
    info = report['run']
    if (info['corpus'] != digest(HERE / 'apps.json') or info['compiler'] != DIGEST
            or not re.fullmatch('[a-f0-9]{40}', info['revision'])
            or set(info['workers']) != set(WORKERS)
            or not all(re.fullmatch('[a-f0-9]{64}', s) for s in info['workers'].values())):
        raise ValueError('wrong inputs or worker receipts')
    for app, row in zip(corpus(), report['results'], strict=True):
        if (app['id'] != row['id'] or row['root'] != app.get('root', '.')
                or row['files'] < 1 or row['modules'] < 1
                or row['imported'] not in ('native', 'partial', 'unread', 'unresolved')
                or (row['imported'] == 'native' and not row['module'])
                or (row['imported'] != 'native' and not row['importReason'])
                or row['build'] not in ('unsupported', 'offline', 'toolchain', 'failed', 'timeout', 'unavailable', 'excluded', 'unverified', 'signed')
                or row['runtime'] not in ('untested', 'launched', 'handoff', 'timeout', 'inconclusive', 'failed')):
            raise ValueError('invalid result for ' + app['id'])
        if row['build'] == 'signed':
            if (not re.fullmatch('[a-f0-9]{64}', row['apkSha256'])
                    or row['package'] not in (row['id'], row['id'] + '.debug')):
                raise ValueError('invalid APK receipt')
        elif row['runtime'] != 'untested' or not row['reason']:
            raise ValueError('missing build diagnostic or invalid runtime result')
        if row['runtime'] == 'launched':
            if (not row['resumed'] or not row['pid'] or row['crash'] or not row['fingerprint']
                    or not row['activity'].startswith(row['package'] + '/')
                    or 'Status: ok' not in row['start'] or 'LaunchState: COLD' not in row['start']
                    or digest(evidence / (row['id'] + '.png')) != row['screenshotSha256']):
                raise ValueError('incomplete launch evidence')
        if row['runtime'] not in ('untested', 'launched') and not row.get('runtimeReason'):
            raise ValueError('missing runtime diagnostic')


def text(value):
    # Diagnostics can include arbitrary source text.
    return re.sub(r'([\\|\[\]<>*_\x60])', r'\\\1', ' '.join(value.split()))


def render(report):
    rows = report['results']
    lines = ['# Android compatibility tracker', '',
             f"Studio commit `{report['run']['revision']}`. See the [method and limits](README.md).", '']
    for key, title in (('imported', 'Imports'), ('build', 'Builds'), ('runtime', 'Runtime')):
        counts = Counter(row[key] for row in rows)
        lines += ['**' + title + '**  ' + ', '.join(f'{n} {state}' for state, n in sorted(counts.items())), '']
    lines += ['| Package | Import | Build | Runtime | First diagnostic per stage |',
              '|---|---|---|---|---|']
    for app, row in zip(corpus(), rows, strict=True):
        link = f"[{app['id']}]({app['repo']})"
        runtime = row['runtime']
        if runtime == 'launched':
            runtime = f"[launched](evidence/{row['id']}.png)"
        reasons = []
        for label, key in [('Import', 'importReason'), ('Build', 'reason'), ('Launch', 'runtimeReason')]:
            if row.get(key):
                detail = row[key].removeprefix('Cannot build this project. ')
                reasons.append('**' + label + '** ' + text(detail))
        lines.append(' | '.join(['', link, row['imported'], row['build'], runtime, ' • '.join(reasons), '']).strip())
    return '\n'.join(lines) + '\n'


def collect(out, dest):
    report = dict(run=json.loads((out / 'run.json').read_text()),
                  results=[json.loads((out / (a['id'] + '.json')).read_text()) for a in corpus()])
    validate(report, out)
    dest.mkdir(parents=True, exist_ok=True)
    for row in report['results']:
        if row['runtime'] == 'launched':
            (dest / 'evidence').mkdir(exist_ok=True)
            shutil.copyfile(out / (row['id'] + '.png'), dest / 'evidence' / (row['id'] + '.png'))
    write(dest / 'results.json', report)
    (dest / 'TRACKER.md').write_text(render(report))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    collect(args.output, args.destination)
