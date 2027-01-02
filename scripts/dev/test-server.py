"""Static file server for the Playwright suite.

`python -m http.server` is threaded, but socketserver's default listen backlog is 5.
Playwright runs several workers in parallel and each test opens a burst of requests for
the app bundle, tiles and browse shards; once the accept queue is full the OS REFUSES
further connections, and a test fails with ECONNREFUSED while every test around it
passes. That reads as a product failure and is not one -- it is the server's backlog.

Observed 2026-08-23: the redirect spec's page.request.get('/test2/sw.js') failed in the
full suite and passed on its own, reproducibly, once the suite grew to 90 tests.

It answers HTTP/1.1 and keeps connections open (22 Dec 2026). The library's default is HTTP/1.0,
which closes the connection after every answer. Windows keeps each closed one in TIME_WAIT for
minutes, so a long run, which asks for hundreds of thousands of files, used up the machine's
connection ports: new connections failed (WinError 10048) and files were dropped at random, each
time in a different test. With HTTP/1.1 the browser sends its requests over a few connections.
That needs every answer to say where it ends. Each does: files, folder redirects, listings and
errors carry the library's Content-Length, the records API's answers carry ours (_records_api),
and a 304 or 204 has no body. A new kind of answer must send its Content-Length too, or the
browser waits for the rest until the connection times out.

The record documents (the election manifest, bundles, summaries and provenance shards, the
Browse and graph trees) are not files in the tree since the records cutover: production
answers them from D1 through the compatibility Functions, byte for byte the records build's
output. So, as tools/dev-site/server.mjs does, they are read from that output (tmp/records,
scripts/records/paths.py local_path_for_url) when it holds them. Without a records build they answer 404,
as on a fresh checkout. Nothing is proxied: the suite never reaches the deployed site.

The map documents moved into D1 in data design phase 3 (PHASE3.md): the app reads its startup
index from /_api/layers?view=index and the catalogue pane from /_api/catalogue?view=pane-core. The
Functions answer those from rows loaded out of the tracked files, so here the same URLs answer
with those files (_api_file): the generated copies the Functions' rows are built from.

The records API (/_api/parties, /_api/persons, /_api/elections and the other routes whose
Functions read only the records database) is answered by those same Functions, run in a
Node process against the records build's database (packages/loader/src/local-api.mjs, through
the D1 shim the records tests use). This server starts it on a free local port and passes
those requests to it; it exits when this server does. Without a records build, or without
node, those URLs answer 404 as before. Any other /_api/ route answers 404.
"""
import http.client
import json
import os
import re
import runpy
import subprocess
import sys
import threading
from urllib.parse import parse_qs, unquote
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

_RECORDS = runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'records', 'paths.py'))
local_path_for_url = _RECORDS['local_path_for_url']
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
# Package files served at another path (packages/served.json, PKG-9): /assets/ui/ is packages/ui/assets/.
with open(os.path.join(REPO, 'packages', 'served.json'), encoding='utf-8') as _f:
    SERVED_FROM = {k: v for k, v in json.load(_f).items() if k != '//'}
CATALOGUE_VIEWS = {'pane': 'catalogue.json', 'places': 'places.json', 'people': 'people.json'}
# The pane split for /maps/'s first load (packages/core/src/catalogue-pane.mjs): written from
# catalogue.json into tmp/ when it changes, as the records load stores them in D1.
PANE_SPLIT = {'pane-core': 'catalogue-core.json', 'contests': 'contests.json', 'map-notes': 'map-notes.json'}


_PANE_SPLIT_LOCK = threading.Lock()


def _pane_split_file(view):
    """The file of a part of the pane (?view=pane-core, contests or map-notes), made from catalogue.json.
    One request makes the files while the others wait, and each appears only when it is whole: a
    browser that asked meanwhile used to get half a file and draw no catalogue (27 Dec 2026)."""
    whole = os.path.join(REPO, 'data', 'catalogue', 'catalogue.json')
    out_dir = os.path.join(REPO, 'tmp', 'catalogue-split')
    outs = {name: os.path.join(out_dir, file) for name, file in PANE_SPLIT.items()}
    with _PANE_SPLIT_LOCK:
        try:
            made = os.path.getmtime(whole)
            if all(os.path.exists(out) and os.path.getmtime(out) >= made for out in outs.values()):
                return outs[view]
            with open(whole, encoding='utf-8') as f:
                doc = json.load(f)
        except OSError:
            return None
        index, texts = doc.pop('contestIndex', {}), doc.pop('electionTexts', {})
        notes = {map_id: record.pop('note') for map_id, record in doc.get('maps', {}).items() if 'note' in record}
        version = doc.get('schemaVersion', 1)
        parts = {'pane-core': doc, 'contests': {'schemaVersion': version, 'contestIndex': index, 'electionTexts': texts}, 'map-notes': {'schemaVersion': version, 'notes': notes}}
        os.makedirs(out_dir, exist_ok=True)
        for name, part in parts.items():
            half = f'{outs[name]}.{os.getpid()}'  # its own name, for a second server on the same files
            with open(half, 'w', encoding='utf-8', newline='\n') as f:
                f.write(json.dumps(part, ensure_ascii=False, separators=(',', ':')) + '\n')
            os.replace(half, outs[name])
    return outs[view]


def _rewrites():
    """The 200 rewrites of site/_redirects (from -> to), as Pages applies them: an exact path, or
    a prefix ending in /* whose target names no :splat (the Elections app shell, 11 Nov 2026)."""
    out = []
    try:
        with open(os.path.join(REPO, 'site', '_redirects'), encoding='utf-8') as f:
            for line in f:
                parts = line.split('#', 1)[0].split()
                if len(parts) == 3 and parts[2] == '200' and ':splat' not in parts[1] and parts[0] != '/test/sw.js':
                    out.append((parts[0], parts[1]))
    except OSError:
        pass
    return out


REWRITES = _rewrites()


def rewrite(bare):
    """The path a 200 rewrite serves for a request path, or the path itself."""
    for frm, to in REWRITES:
        if bare == frm or (frm.endswith('/*') and bare.startswith(frm[:-1])):
            return to + 'index.html' if to.endswith('/') else to  # the file, not a directory redirect
    return bare


_LAYER_DETAILS_LOCK = threading.Lock()
_LAYER_DETAILS_CACHE = None


def _layer_detail_file(layer_id):
    """Per-layer full metadata file under tmp/layer-metadata/layer-details-test2/.

    Returns the pre-built shard when present; otherwise materialises it on demand from
    render/metadata/maps-test.json so Playwright runs in a fresh worktree work too.
    """
    if not layer_id or '/' in layer_id or '\\' in layer_id or '..' in layer_id:
        return None
    clean = layer_id[:-5] if layer_id.endswith('.json') else layer_id
    out_dir = os.path.join(REPO, 'tmp', 'layer-metadata', 'layer-details-test2')
    target = os.path.join(out_dir, clean + '.json')
    if os.path.exists(target):
        return target
    global _LAYER_DETAILS_CACHE
    with _LAYER_DETAILS_LOCK:
        if os.path.exists(target):
            return target
        if _LAYER_DETAILS_CACHE is None:
            full = os.path.join(REPO, 'render', 'metadata', 'maps-test.json')
            try:
                with open(full, encoding='utf-8') as f:
                    doc = json.load(f)
                _LAYER_DETAILS_CACHE = {
                    re.sub(r'[^A-Za-z0-9_.-]+', '-', str(l.get('id') or 'layer')): l
                    for l in doc.get('layers', [])
                }
            except OSError:
                _LAYER_DETAILS_CACHE = {}
        record = _LAYER_DETAILS_CACHE.get(clean)
        if record is None:
            return target
        os.makedirs(out_dir, exist_ok=True)
        half = f'{target}.{os.getpid()}'
        with open(half, 'w', encoding='utf-8', newline='\n') as f:
            f.write(json.dumps(record, ensure_ascii=False, separators=(',', ':')) + '\n')
        os.replace(half, target)
    return target


def _api_file(path, query):
    """The file a phase-3 maps API URL answers with, or None (functions/_api/layers,
    functions/_api/catalogue): the tracked sources, and the per-layer sidecars that
    npm run build (build-test2-metadata-shards.mjs) writes to tmp/layer-metadata/.
    Other /_api/ URLs are left to 404, as before."""
    view = (parse_qs(query).get('view') or [''])[0]
    parts = [p for p in path.split('/') if p]
    if parts[:2] == ['_api', 'layers']:
        rest = parts[2:]
        if not rest:
            return os.path.join(REPO, 'render', 'metadata', 'maps-test-index.json' if view == 'index' else 'maps-test.json')
        if '..' in rest:
            return None
        if len(rest) == 1:
            return _layer_detail_file(rest[0])
        if len(rest) == 2 and rest[1] == 'duplicates':
            return os.path.join(REPO, 'tmp', 'layer-metadata', 'duplicate-feature-ids', rest[0] + '.json')
        return None
    if parts[:3] == ['render', 'metadata', 'layer-details-test2'] and len(parts) == 4:
        return _layer_detail_file(parts[3])
    if parts[:3] == ['render', 'metadata', 'duplicate-feature-ids'] and len(parts) == 4:
        if '..' in parts[3]:
            return None
        return os.path.join(REPO, 'tmp', 'layer-metadata', 'duplicate-feature-ids', parts[3])
    if parts == ['_api', 'catalogue']:
        if view in CATALOGUE_VIEWS:
            return os.path.join(REPO, 'data', 'catalogue', CATALOGUE_VIEWS[view])
        if view in PANE_SPLIT:
            return _pane_split_file(view)
        if not query:
            return os.path.join(REPO, 'data', 'database', 'maps.json')
    return None


_LOCAL_API = os.path.join(REPO, 'packages', 'loader', 'src', 'local-api.mjs')
_RECORDS_DB = _RECORDS['RECORDS_DB']
# The same routes as RECORD_API_ROUTES in packages/loader/src/local-api.mjs.
_API_ROUTE = re.compile(r'^/_api/(elections|find|graph|lists|parties|persons|register-interests|sources|stats|votes|elections-preview/polls|elections-preview/live|contributions/live-count)/?$')
_api_port = None
_RECORD_PAGE = re.compile(r'^/browse/([^/]+)/')


def start_records_api():
    """Start packages/loader/src/local-api.mjs; return its port, or None without a records build."""
    if not os.path.exists(_RECORDS_DB):
        return None
    try:
        proc = subprocess.Popen(['node', '--no-warnings', _LOCAL_API, '--port', '0', '--exit-with-stdin'],
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, cwd=REPO)
    except OSError:
        return None
    line = proc.stdout.readline().decode('utf-8', 'replace').strip()
    if not line.startswith('ready '):
        proc.kill()
        return None
    start_records_api.proc = proc  # its stdin stays open while this process lives
    return int(line.split()[1])


class Server(ThreadingHTTPServer):
    # 5 -> 128. The kernel caps this at somaxconn; asking for more is harmless.
    request_queue_size = 128
    daemon_threads = True

    def handle_error(self, request, client_address):
        # The browser drops connections it no longer needs (a cancelled fetch, a closed page);
        # the traceback that follows is noise in the suite's output, not a failure.
        if isinstance(sys.exc_info()[1], (ConnectionAbortedError, ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)


class Handler(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'  # keep connections open: see the top of this file
    # An idle connection holds a thread, so it is dropped after two minutes: longer than any test
    # waits between two requests, and the browser opens another when it needs one.
    timeout = 120
    # Headers and body go out in two writes. On a connection that stays open, waiting for the
    # first to be acknowledged before sending the second would add a delay to every answer.
    disable_nagle_algorithm = True

    def log_message(self, *args):
        pass  # the suite's own reporter is the signal; per-request lines drown it

    def send_error(self, code, message=None, explain=None):
        # The library closes the connection after any error. A missing file is an ordinary answer
        # here (tiles and thumbnails a checkout does not hold), so a 404 keeps it open.
        if code != 404 or self.command not in ('GET', 'HEAD'):
            super().send_error(code, message, explain)
            return
        body = (self.error_message_format % {'code': 404, 'message': message or 'Not Found', 'explain': explain or 'Nothing matches the given URI'}).encode('utf-8')
        self.send_response(404, message)
        self.send_header('Content-Type', self.error_content_type)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def _records_api(self, head, post=False):
        path = self.path.split('?', 1)[0]
        # A record's page and an entity type's list are answered by their Function too (the local
        # API runs functions/browse/<type>/), so they are server-rendered here as in production.
        page = _RECORD_PAGE.match(unquote(path))
        if page and os.path.isdir(os.path.join(REPO, 'site', 'browse', page.group(1))):
            page = None
        if not _API_ROUTE.match(path) and not page:
            return False
        if not _api_port:
            if page:
                return False
            self.send_error(404)
            return True
        headers = {h: self.headers[h] for h in ('Accept', 'If-None-Match', 'Content-Type') if self.headers.get(h)}
        # The page's own host, so a record page's redirect (a retired slug's 301) stays on this server.
        if self.headers.get('Host'):
            headers['X-Forwarded-Host'] = self.headers['Host']
        conn = http.client.HTTPConnection('127.0.0.1', _api_port, timeout=60)
        try:
            if post:
                # Only the election-night entry form posts (packages/loader/src/local-api.mjs PREVIEW_ROUTES).
                length = int(self.headers.get('Content-Length') or 0)
                conn.request('POST', self.path, body=self.rfile.read(length), headers=headers)
            else:
                conn.request('GET', self.path, headers=headers)
            upstream = conn.getresponse()
            body = upstream.read()
            # Not a page type the local API knows (its plain 404): the static shell, as before.
            if page and upstream.status == 404 and (upstream.getheader('Content-Type') or '').startswith('text/plain'):
                return False
            self.send_response(upstream.status)
            for name, value in upstream.getheaders():
                if name.lower() not in ('content-length', 'connection', 'transfer-encoding', 'date', 'keep-alive'):
                    self.send_header(name, value)
            if upstream.status not in (204, 304):  # these have no body, so no length
                self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            if not head:
                self.wfile.write(body)
        finally:
            conn.close()
        return True

    def do_GET(self):
        if not self._records_api(False):
            super().do_GET()

    def do_POST(self):
        if not self._records_api(False, post=True):
            self.send_error(405)

    def do_HEAD(self):
        if not self._records_api(True):
            super().do_HEAD()

    def translate_path(self, path):
        bare, _, query = path.split('#', 1)[0].partition('?')
        bare = rewrite(bare)
        if bare != path.split('#', 1)[0].partition('?')[0]:
            path = bare
        api = _api_file(unquote(bare), query) if bare.startswith(('/_api/', '/render/metadata/layer-details-test2/', '/render/metadata/duplicate-feature-ids/')) else None
        if api:
            return api
        for served, source in SERVED_FROM.items():
            # A key ending in / is a directory; any other key is one file (the /pkg/ allowlist).
            if unquote(bare).startswith('/' + served) if served.endswith('/') else unquote(bare) == '/' + served:
                return os.path.join(REPO, *(source + unquote(bare)[len(served) + 1:]).split('/'))
        built = local_path_for_url(unquote(bare))
        if built and os.path.exists(built):
            return built
        # A record's own page (/browse/<type>/<slug>, functions/browse/ in production) is the Browse
        # shell here; the app reads the record from the path. Without this a reload of a record's
        # page answered 404 (the app shows the path once a record is open).
        record = re.match(r'^/browse/([^/]+)/.+$', unquote(bare))
        if record and not os.path.exists(os.path.join(REPO, 'site', 'browse', record.group(1))):
            return os.path.join(REPO, 'site', 'browse', 'index.html')
        # The site's own files are in site/ (root tidy, 8 Nov 2026): /X is site/X when site/ has X.
        top = unquote(bare).lstrip('/').split('/', 1)[0]
        if top == '' or os.path.exists(os.path.join(REPO, 'site', top)):
            return super().translate_path('/site/' + path.lstrip('/'))
        return super().translate_path(path)


if __name__ == '__main__':
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5050
    ThreadingHTTPServer.allow_reuse_address = True
    _api_port = start_records_api()
    Server(('127.0.0.1', port), Handler).serve_forever()
