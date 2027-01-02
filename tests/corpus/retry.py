"""Run only the baseline's offline misses with restricted native resolution."""
import argparse
from collections import Counter
import fcntl
import json
import tempfile
import threading

from repositories import Repository, Server
from run import HERE, LOCK, absolute, corpus, digest, receipts, run, write
from sources import MIB


def summarize(folder):
    """Keep only complete receipts. A missing row is not a failure."""
    info = json.loads((folder / 'run.json').read_text())
    baseline = json.loads((HERE / 'results.json').read_text())
    if info != dict(baseline['run'], transport='restricted'):
        raise ValueError('unexpected retry inputs')
    report = dict(run=info, results=[])
    for row in baseline['results']:
        if row['build'] != 'offline':
            continue
        app = row['id']
        result = folder / (app + '.json')
        requests = folder / (app + '.requests.json')
        if not result.exists() or not requests.exists():
            continue
        attempt = json.loads(result.read_text())
        if attempt['id'] != app:
            raise ValueError('unexpected package')
        record = {key: attempt[key] for key in ('id', 'build', 'reason', 'statuses')}
        record['deniedOrigins'] = sorted({url.split('/')[2] for url in attempt['denied']})
        record['requestsSha256'] = digest(requests)
        record['outcome'] = 'restricted' if attempt['denied'] else attempt['build']
        if attempt['build'] == 'signed':
            record.update(outcome='signed', apkSha256=attempt['apkSha256'], package=attempt['package'])
        report['results'].append(record)
    return report


def retry(args):
    baseline = json.loads((HERE / 'results.json').read_text())
    if receipts(args.studio) != baseline['run']['workers']:
        raise ValueError('use the baseline workers')
    args.revision = baseline['run']['revision']
    ids = {r['id'] for r in baseline['results'] if r['build'] == 'offline'}
    apps = [a for a in corpus() if a['id'] in ids]
    args.output.mkdir(mode=0o700)
    broker = Repository(args.fixture)
    with tempfile.TemporaryDirectory(dir=args.output) as tmp:
        sock = absolute(tmp) / 'repo'
        with Server(sock, broker) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            for n in range(0, len(apps), 12):
                with open(LOCK, 'a') as lock:
                    fcntl.flock(lock, fcntl.LOCK_EX)
                    for app in apps[n:n + 12]:
                        broker.denied.clear()
                        broker.urls.clear()
                        run(args, [app], sock)
                        path = args.output / (app['id'] + '.json')
                        row = json.loads(path.read_text())
                        row['statuses'] = Counter(code for code, _ in broker.urls.values())
                        row['denied'] = sorted(broker.denied)
                        write(path, row)
                        write(args.output / (app['id'] + '.requests.json'), dict(sorted(broker.urls.items())))
                        write(args.output / 'retries.json', summarize(args.output))
                        print(row['reason'], row['statuses'], broker.requests, 128 * MIB - broker.remaining,
                              flush=True)
            server.shutdown()
    write(args.output / 'budget.json', dict(requests=broker.requests, bytesReserved=128*MIB-broker.remaining))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    for name in ('cache', 'studio', 'sdk', 'kotlin', 'output'):
        parser.add_argument(name, type=absolute)
    parser.add_argument('--fixture', action='append', type=absolute, default=[])
    retry(parser.parse_args())
