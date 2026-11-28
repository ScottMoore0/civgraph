"""Polite Alma SRU client, one per institution (PRIVATE research intake). Generalised from the QUB client of 20 Nov 2026.

- Neutral client: Python urllib with its default headers. No custom User-Agent, nothing that names Civgraph or its owner
  (owner's rule of 13 Nov 2026), no cookies, no sign-in.
- One request at a time per host, across every process: an exclusive lock file plus a last-request timestamp in the
  institution's state folder keep >= GAP seconds between the end of one request and the start of the next. Different
  institutions use different hosts and locks, so they run in parallel, each at its own pace.
- Backoff on 5xx and network errors (60, 120, 240, 480, 960 s, then PersistentError for the caller to pause and report).
- A 429, a 403, or a body that looks like a CAPTCHA / bot check / access-denied page is never retried and never worked
  around: it raises Blocked, the harvester stops, writes BLOCKED into its state folder and waits for a human.
"""
import os, re, time, urllib.error, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MAX_TRIES = 6
BLOCK_RE = re.compile(rb"captcha|recaptcha|hcaptcha|cf-chl|challenge-platform|Just a moment\.\.\.|Access Denied|"
                      rb"Attention Required|are you a robot|bot detection|unusual traffic", re.I)


class PersistentError(Exception):
    pass


class Blocked(Exception):
    """The host said no (429 / 403 / a challenge page). Stop; never retry or bypass."""


class Client:
    def __init__(self, profile, gap):
        self.p = profile
        self.base = profile["sru"]
        self.gap = gap
        st = profile["state"]
        os.makedirs(st, exist_ok=True)
        self.lock = os.path.join(st, "request.lock")
        self.stamp = os.path.join(st, "last_request.txt")
        self.reqlog = os.path.join(st, "all_requests.log")
        self.blocked = os.path.join(st, "BLOCKED")
        # urllib's default opener: its default User-Agent ("Python-urllib/3.x"), no extra headers
        self.opener = urllib.request.build_opener()

    # ------------------------------------------------------------ pacing
    def _acquire(self):
        while True:
            try:
                fd = os.open(self.lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(fd, str(os.getpid()).encode())
                os.close(fd)
                return
            except FileExistsError:
                try:
                    if time.time() - os.path.getmtime(self.lock) > 600:  # stale lock from a killed process
                        os.remove(self.lock)
                        continue
                except FileNotFoundError:
                    continue
                time.sleep(1)

    def _release(self):
        try:
            os.remove(self.lock)
        except FileNotFoundError:
            pass

    def _wait(self):
        try:
            last = float(open(self.stamp).read().strip())
        except Exception:
            last = 0.0
        d = time.time() - last
        if d < self.gap:
            time.sleep(self.gap - d)

    def _stamp(self):
        with open(self.stamp, "w") as f:
            f.write(f"{time.time():.3f}")

    # ------------------------------------------------------------ requests
    def url_for(self, query, start=1, maxrec=50):
        return (f"{self.base}?version=1.2&operation=searchRetrieve&maximumRecords={maxrec}"
                f"&startRecord={start}&query={urllib.parse.quote(query)}")

    def fetch(self, url, tag=""):
        """Returns (status, body, seconds). Raises PersistentError or Blocked."""
        if os.path.exists(self.blocked):
            raise Blocked(f"BLOCKED file present in {self.p['state']}; a human must look first")
        delay, last_err = 60, None
        for attempt in range(1, MAX_TRIES + 1):
            self._acquire()
            try:
                self._wait()
                t0 = time.time()
                status, body, err = None, b"", None
                try:
                    with self.opener.open(url, timeout=120) as r:
                        body = r.read()
                        status = r.status
                except urllib.error.HTTPError as e:
                    status, err = e.code, f"HTTP {e.code}"
                    try:
                        body = e.read()
                    except Exception:
                        pass
                except Exception as e:
                    err = f"{type(e).__name__}: {e}"
                dt = time.time() - t0
                self._stamp()
            finally:
                self._release()
            with open(self.reqlog, "a", encoding="utf-8") as lg:
                lg.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')}\t{status}\t{len(body)}\t{dt:.2f}s\t{tag}\t{err or ''}\n")
            looks_blocked = status in (403, 429) or (body[:4000] and BLOCK_RE.search(body[:4000]) and b"searchRetrieveResponse" not in body[:4000])
            if looks_blocked:
                msg = f"{time.strftime('%F %T')} {status} {err or 'challenge-like body'} on {url}\n{body[:600]!r}\n"
                with open(self.blocked, "w", encoding="utf-8") as f:
                    f.write(msg)
                raise Blocked(msg)
            if err is None and status == 200:
                return status, body, dt
            last_err = err
            if status is not None and 400 <= status < 500:
                raise PersistentError(f"{err} (client error, not retried) {url}")
            if attempt < MAX_TRIES:
                time.sleep(delay)
                delay *= 2
        raise PersistentError(f"{last_err} after {MAX_TRIES} tries: {url}")

    def count(self, query, tag="count"):
        _, body, _ = self.fetch(self.url_for(query, 1, 0), tag)
        m = NUM_RE.search(body)
        d = DIAG_RE.search(body)
        return (int(m.group(1)) if m else None), (d.group(1).decode("utf-8", "replace") if d else None), body


NUM_RE = re.compile(rb"<numberOfRecords>(\d+)</numberOfRecords>")
DIAG_RE = re.compile(rb"<diag:message>(.*?)</diag:message>", re.S)
