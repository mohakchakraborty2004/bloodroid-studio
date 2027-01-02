"""Trusted host-side transport. Untrusted build sandboxes have no IP access."""
import hashlib
import os
import re
import socketserver
import threading
import urllib.error
import urllib.request

from sources import MIB, NoRedirect

ORIGINS = {'https://dl.google.com/dl/android/maven2/': 'google',
           'https://repo.maven.apache.org/maven2/': 'central'}


def coordinate(url):
    for base, name in ORIGINS.items():
        if url.startswith(base):
            key = url[len(base):]
            if re.fullmatch(r'(?:[a-zA-Z0-9_][a-zA-Z0-9_.+-]*/)+[a-zA-Z0-9_][a-zA-Z0-9_.+-]*'
                            r'\.(?:jar|aar|pom|module|xml)(?:\.sha1|\.sha256)?', key):
                if re.search('compiler-plugin|parcelize-compiler|symbol-processing|kotlin-compiler-embeddable', key):
                    return None
                return name, key
    return None


def fixture(roots, origin, key):
    # Native Maven cache layout. Read only digest-verified, origin-matched entries.
    path = key.removesuffix('.sha256').removesuffix('.sha1')
    escaped = re.sub('[A-Z]', lambda m: '!' + m[0], path)
    for root in roots:
        file = root / escaped
        try:
            if (not file.is_file() or not file.resolve().is_relative_to(root)
                    or file.stat().st_size > 32 * MIB):
                continue
            meta = [root / (escaped + ext) for ext in ('.origin', '.sha256')]
            if any(not p.resolve().is_relative_to(root) or p.stat().st_size > 64 for p in meta):
                continue
            if meta[0].read_text() != origin:
                continue
            data = file.read_bytes()
            pin = meta[1].read_bytes()
            if hashlib.sha256(data).hexdigest().encode() != pin:
                continue
            if key.endswith('.sha1'):
                return 404, b''
            return 200, pin if key.endswith('.sha256') else data
        except OSError:
            continue
    return None


class Repository:
    def __init__(self, roots):
        self.roots = roots
        self.lock = threading.Lock()
        self.remaining = 128 * MIB
        self.requests = 0
        self.responses = {}
        self.denied = set()
        self.urls = {}

    def get(self, url):
        code, data = self.fetch(url)
        with self.lock:
            self.urls[url] = (code, hashlib.sha256(data).hexdigest() if code == 200 else None)
        return code, data

    def fetch(self, url):
        parts = coordinate(url)
        if not parts:
            with self.lock:
                self.denied.add(url)
            return 403, b''
        cached = fixture(self.roots, *parts)
        if cached:
            return cached
        with self.lock:
            if url in self.responses:
                return self.responses[url]
            if self.requests >= 1800 or self.remaining <= 0:
                return 429, b''
            self.requests += 1
        try:
            client = urllib.request.build_opener(NoRedirect)
            with client.open(url, timeout=10) as response:
                length = int(response.headers.get('Content-Length', -1))
                with self.lock:
                    if not 0 < length <= min(self.remaining, 32 * MIB):
                        return 413, b''
                    self.remaining -= length
                data = response.read(length)
                result = (200, data) if len(data) == length else (502, b'')
        except urllib.error.HTTPError as err:
            result = err.code, b''
        except (ValueError, OSError):
            result = 502, b''
        with self.lock:
            self.responses[url] = result
        return result


class Handler(socketserver.StreamRequestHandler):
    def handle(self):
        self.connection.settimeout(12)
        url = self.rfile.readline(904).decode('ascii').rstrip('\n')
        code, data = self.server.repository.get(url)
        self.wfile.write(f'{code}\n'.encode() + data)


class Server(socketserver.ThreadingUnixStreamServer):
    request_queue_size = 12

    def __init__(self, path, repo):
        super().__init__(str(path), Handler)
        self.repository = repo
        # The socket is inside a private host directory. The sandbox runs as nobody.
        os.chmod(path, 0o666)
