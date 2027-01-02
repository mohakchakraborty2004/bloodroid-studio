#!/usr/bin/python3 -I
"""Restricted transport for the native resolver's curl batch format."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import socket
import sys


def transfer(pair):
    url, name = pair
    with socket.socket(socket.AF_UNIX) as client:
        client.settimeout(30)
        client.connect('/suite/repository')
        client.sendall(url + b'\n')
        with client.makefile('rb') as reply:
            status = int(reply.readline(8))
            if status == 200:
                data = reply.read((32 << 20) + 1)
                if len(data) > 32 << 20:
                    raise ValueError('artifact too large')
                with Path(name.decode()).open('xb') as target:
                    target.write(data)
    return f'{status} {name.decode()}'


def parse(data):
    pattern = rb'url = "([^"\n]{1,900})"\noutput = "([fsh][0-9]+)"\n'
    pairs = re.findall(pattern, data)
    if not pairs or re.sub(pattern, b'', data) or len(pairs) > 4096:
        raise ValueError('invalid resolver request')
    return pairs


if __name__ == '__main__':
    with ThreadPoolExecutor(max_workers=6) as executor:
        for line in executor.map(transfer, parse(sys.stdin.buffer.read(4 << 20))):
            print(line)
