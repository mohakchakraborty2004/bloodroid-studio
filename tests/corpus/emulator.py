"""Launch signed corpus APKs only on a new offline, disposable API 35 AVD."""
import argparse
import fcntl
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time

from run import LOCK, absolute, digest, write
from sources import corpus


def smoke(adb, out, row, fingerprint):
    app = row['id']
    package = row['package']
    apk = out / (app + '.apk')
    if package not in (app, app + '.debug') or digest(apk) != row['apkSha256']:
        raise ValueError('package or digest mismatch')
    evidence = dict(fingerprint=fingerprint, runtime='failed')
    install = adb('install', '--no-streaming', str(apk))
    if 'Success' not in install:
        return dict(evidence, runtimeReason=install[-200:])
    try:
        resolved = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief',
                       '-c', 'android.intent.category.LAUNCHER', package).splitlines()
        activity = resolved[-1] if resolved else ''
        if not re.fullmatch(re.escape(package) + r'/[A-Za-z_.0-9]+', activity):
            return dict(evidence, runtimeReason='No launcher activity')
        adb('logcat', '-c')
        start = adb('shell', 'am', 'start', '-W', '-n', activity)
        time.sleep(6)
        pid = adb('shell', 'pidof', package)
        activities = adb('shell', 'dumpsys', 'activity', 'activities')
        focused = re.search(r'ResumedActivity[=:].*? u[0-9]+ ([A-Za-z0-9_.]+)/', activities)
        foreground = focused.group(1) if focused else ''
        resumed = foreground == package
        crash = adb('logcat', '-b', 'crash', '-d')
        evidence.update(activity=activity, pid=pid, resumed=resumed, start=start,
                        crash=package in crash)
        problem = assess(evidence, foreground)
        if problem:
            return problem
        png = adb('exec-out', 'screencap', '-p', binary=True)
        if not png.startswith(b'\x89PNG\r\n\x1a\n') or len(png) > 8 << 20:
            raise RuntimeError('invalid screenshot')
        shot = out / (app + '.png')
        shot.write_bytes(png)
        return dict(evidence, runtime='launched', screenshotSha256=digest(shot))
    finally:
        adb('uninstall', package)


def assess(evidence, foreground):
    if evidence['crash']:
        return dict(evidence, runtimeReason='Package appeared in crash log')
    if 'Status: ok' not in evidence['start'] or 'LaunchState: COLD' not in evidence['start']:
        return dict(evidence, runtimeReason='am start did not confirm a cold launch')
    if not evidence['resumed']:
        state = 'handoff' if foreground and f'Activity: {foreground}/' in evidence['start'] else 'inconclusive'
        return dict(evidence, runtime=state,
                    runtimeReason='Foreground package was ' + (foreground or 'unknown'))
    if not re.fullmatch(r'[0-9]+(?: [0-9]+)*', evidence['pid']):
        return dict(evidence, runtime='inconclusive',
                    runtimeReason='Activity resumed but pidof could not confirm a process named after the package')
    return None


def check_launch(adb, out, row, fingerprint):
    try:
        return smoke(adb, out, row, fingerprint)
    except subprocess.TimeoutExpired as error:
        action = ' '.join(map(str, error.cmd[3:6]))
        return dict(runtime='timeout', fingerprint=fingerprint,
                    runtimeReason=f'ADB timeout after {error.timeout}s during {action}')


def launch(out, sdk, home, rows, check=check_launch):
    if {name for _, name in socket.if_nameindex()} != {'lo'} or os.getuid() == 0:
        raise RuntimeError('requires an unprivileged, loopback-only network namespace')
    avd = home / 'corpus.avd'
    avd.mkdir()
    (home / 'corpus.ini').write_text(f'avd.ini.encoding=UTF-8\npath={avd}\ntarget=android-35\n')
    (avd / 'config.ini').write_text("""abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.ramSize=2048
hw.lcd.height=1280
hw.lcd.width=720
hw.lcd.density=320
disk.dataPartition.size=2048M
image.sysdir.1=system-images/android-35/default/x86_64/
tag.id=default
""")
    env = dict(ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk), ANDROID_AVD_HOME=str(home),
               PATH='/usr/bin:/bin', HOME=str(home), TMPDIR=str(home), ANDROID_ADB_SERVER_PORT='5173')
    adb_path = sdk / 'platform-tools/adb'

    def adb(*args, binary=False):
        process = subprocess.run([adb_path, '-s', 'emulator-5574', *args], env=env,
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=45)
        if binary:
            return process.stdout
        return (process.stdout or process.stderr).decode(errors='replace').strip()

    adb('start-server')
    with (out / 'emulator.log').open('w') as log:
        emulator = subprocess.Popen([sdk / 'emulator/emulator', '-avd', 'corpus', '-port', '5574',
                                     '-wipe-data', '-no-snapshot', '-no-window', '-no-audio',
                                     '-no-boot-anim', '-gpu', 'swiftshader_indirect', '-no-metrics'],
                                    env=env, stdout=log, stderr=subprocess.STDOUT)
        try:
            for _ in range(120):
                if emulator.poll() is not None:
                    raise RuntimeError('emulator exited, see emulator.log')
                if adb('shell', 'getprop', 'sys.boot_completed') == '1':
                    break
                time.sleep(2)
            else:
                raise RuntimeError('AVD boot timed out')
            fingerprint = adb('shell', 'getprop', 'ro.build.fingerprint')
            adb('shell', 'input', 'keyevent', '82')
            time.sleep(4)
            for row in rows:
                evidence = check(adb, out, row, fingerprint)
                row.update(evidence)
                write(out / (row['id'] + '.json'), row)
                print(row['id'], evidence, flush=True)
        finally:
            if emulator.poll() is None:
                adb('emu', 'kill')
                try:
                    emulator.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    emulator.kill()
                    emulator.wait()
            adb('kill-server')


def run(out, sdk):
    rows = []
    for a in corpus():
        row = json.loads((out / (a['id'] + '.json')).read_text())
        if a['id'] != row['id']:
            raise ValueError('wrong result ID')
        if row['build'] == 'signed' and row['runtime'] == 'untested':
            rows.append(row)
    if rows:
        with open('/tmp/bloodroid-emu.lock', 'a') as lock, tempfile.TemporaryDirectory(dir=out) as tmp:
            fcntl.flock(lock, fcntl.LOCK_EX)
            launch(out, sdk, Path(tmp), rows)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('output', type=absolute)
    parser.add_argument('sdk', type=absolute)
    args = parser.parse_args()
    with open(LOCK, 'a') as bench:
        fcntl.flock(bench, fcntl.LOCK_EX)
        run(args.output, args.sdk)
