"""Follow up the alarm timeout on a clean AVD without granting permissions."""
import argparse
import fcntl
import json
import re
import tempfile
import time

from emulator import launch
from run import LOCK, absolute, digest
from sources import HERE

APP = 'com.angrydoughnuts.android.alarmclock'


def check(adb, out, row, fingerprint):
    apk = out / (APP + '.apk')
    if row['package'] != APP or digest(apk) != row['apkSha256']:
        raise ValueError('wrong alarm APK')
    adb('shell', 'am', 'force-stop', 'com.android.settings')
    if adb('shell', 'pidof', 'com.android.settings'):
        raise RuntimeError('Settings still running')
    if 'Success' not in adb('install', '--no-streaming', str(apk)):
        raise RuntimeError('install failed')
    try:
        adb('logcat', '-c')
        start = adb('shell', 'am', 'start', '-n', row['activity'])
        time.sleep(8)
        tasks = adb('shell', 'dumpsys', 'activity', 'activities')
        resumed = re.search(r'ResumedActivity[=:].*? u[0-9]+ ([A-Za-z0-9_.$/]+)', tasks)
        if not resumed:
            raise RuntimeError('no resumed activity')
        intents = sorted(set(re.findall(r'act=(android[.]settings[.][A-Z_]+)', tasks)))
        pid = adb('shell', 'pidof', APP)
        crash = APP in adb('logcat', '-b', 'crash', '-d')
        png = adb('exec-out', 'screencap', '-p', binary=True)
        if not png.startswith(b'\x89PNG\r\n\x1a\n') or len(png) > 8 << 20:
            raise RuntimeError('invalid screenshot')
        shot = out / (APP + '.png')
        shot.write_bytes(png)
        return dict(runtime='handoff' if not crash and resumed[1].startswith('com.android.settings/')
                    and intents else 'inconclusive', fingerprint=fingerprint, start=start,
                    settingsStopped=True, foreground=resumed[1], settingsActions=intents,
                    pid=pid, crash=crash, screenshotSha256=digest(shot))
    finally:
        adb('uninstall', APP)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=absolute, help='fresh directory containing only the original alarm APK')
    parser.add_argument('sdk', type=absolute)
    parser.add_argument('--baseline', type=absolute, default=HERE / 'results.json')
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text())
    original = next(r for r in baseline['results'] if r['id'] == APP)
    row = {k: original[k] for k in ('id', 'package', 'activity', 'apkSha256')}
    if row['activity'] != APP + '/.AlarmClockActivity':
        raise ValueError('unexpected launcher')
    with open(LOCK, 'a') as bench, open('/tmp/bloodroid-emu.lock', 'a') as emu:
        fcntl.flock(bench, fcntl.LOCK_EX)
        fcntl.flock(emu, fcntl.LOCK_EX)
        if (args.output / (APP + '.json')).exists():
            raise ValueError('already measured')
        with tempfile.TemporaryDirectory(dir=args.output) as tmp:
            launch(args.output, args.sdk, absolute(tmp), [row], check=check)
