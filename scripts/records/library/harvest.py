"""Alma SRU catalogue harvest for one institution (PRIVATE research intake; nothing published).

Generalised 28 Nov 2026 from the QUB harvester of 20 Nov 2026 (the QUB harvest folder on the E: drive, scripts\\harvest.py): the same
phases, partitions, storage and resume logic, parameterised by institution (institutions.py).

Usage:  python -I harvest.py <inst> run          plan (if needed) + harvest every phase, resumable
        python -I harvest.py <inst> plan PHASE   plan one phase only (count queries), no harvesting
        python -I harvest.py <inst> status       print progress (no network) and rewrite STATUS.md
Stop safely: create <root>\\state\\STOP (the process exits after the current request).

Phases (the QUB order):
  1  publication years 1801-2000, one partition per year (split by MMS ID range when > CAP)
  2  dates before 1801 (main_pub_date 0000-1800), split by date range, then by MMS ID
  3  2001 onward: one partition per year 2001-2026, plus 2027-9999 (odd/future dates)
  4  records with no usable date: MMS ID ranges, NOT alma.main_pub_date>=0000
  9  repair: re-harvest partitions that came back short (records added mid-partition)
Every query carries the institution's filter (institutions.py), so Community Zone vendor records are never requested.

Storage: <root>/raw/phase<N>/<partition>.xml.gz, one gzip member per SRU page, appended; state/progress.sqlite records
each page's byte offset/length and the sha256 of the raw body, so a restart truncates a half-written tail and carries on.
Exit codes: 0 finished or stopped on request; 1 unexpected error; 2 persistent server/network error; 3 already running;
4 BLOCKED (429, 403 or a challenge page: never retried, a human must look; state/BLOCKED says what came back).
"""
import gzip, hashlib, io, json, os, re, sqlite3, subprocess, sys, time, traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import institutions, sru  # noqa: E402

CAP = 9800             # plan partitions at or below this (hard SRU cap is 10,000; margin for growth)
HARD = 10000
PAGE = 50
DATED = "alma.main_pub_date>=0000"   # every record with a usable main_pub_date (verified on QUB)
ID_RE = re.compile(rb'<controlfield tag="001">(\d+)</controlfield>')


class H:
    """One institution's harvest: paths, client and query building."""

    def __init__(self, inst):
        self.p = institutions.get(inst)
        self.inst = inst
        self.root = self.p["root"]
        self.state = self.p["state"]
        os.makedirs(self.state, exist_ok=True)
        self.db_path = os.path.join(self.state, "progress.sqlite")
        self.logf = os.path.join(self.state, "harvest.log")
        self.stopfile = os.path.join(self.state, "STOP")
        self.pidfile = os.path.join(self.state, "harvest.pid")
        self.lo, self.hi = self.p["id_lo"], self.p["id_hi"]
        self.filt = self.p.get("filter")
        self.client = sru.Client(self.p, institutions.GAP)
        self.pages_since_status = 0
        self.final_state = None

    def log(self, msg):
        line = f"{time.strftime('%Y-%m-%d %H:%M:%S')}  {msg}"
        print(line, flush=True)
        with open(self.logf, "a", encoding="utf-8") as f:
            f.write(line + "\n")

    def db(self):
        c = sqlite3.connect(self.db_path, timeout=60)
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript("""
        CREATE TABLE IF NOT EXISTS partitions(
          id INTEGER PRIMARY KEY, phase INT, decade TEXT, label TEXT, query TEXT UNIQUE,
          dlo TEXT, dhi TEXT, ilo TEXT, ihi TEXT, undated INT,
          planned_count INT, first_count INT, last_count INT, status TEXT DEFAULT 'planned',
          next_start INT DEFAULT 1, pages INT DEFAULT 0, records INT DEFAULT 0, unique_ids INT,
          bytes_raw INT DEFAULT 0, bytes_gz INT DEFAULT 0, file TEXT, started TEXT, finished TEXT,
          indexed INT DEFAULT 0, note TEXT);
        CREATE TABLE IF NOT EXISTS pages(
          partition_id INT, start INT, http INT, nrecs INT, raw_bytes INT, gz_offset INT, gz_len INT,
          sha256 TEXT, number_of_records INT, fetched_at TEXT, secs REAL, PRIMARY KEY(partition_id, start));
        CREATE TABLE IF NOT EXISTS ids(partition_id INT, mms_id TEXT, PRIMARY KEY(partition_id, mms_id));
        CREATE INDEX IF NOT EXISTS ids_mms ON ids(mms_id);
        CREATE TABLE IF NOT EXISTS plan_checks(
          phase INT, label TEXT, query TEXT, count INT, children_sum INT, note TEXT, at TEXT);
        CREATE TABLE IF NOT EXISTS phases(phase INT PRIMARY KEY, root_count INT, planned_sum INT,
          planned_at TEXT, done_at TEXT, note TEXT);
        CREATE TABLE IF NOT EXISTS milestones(key TEXT PRIMARY KEY, at TEXT, note TEXT);
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
        """)
        return c

    # ------------------------------------------------------------ query building / planning
    def f(self, q):
        return f"{self.filt} and {q}" if self.filt else q

    def build_query(self, n):
        if n["undated"]:
            return self.f(f"alma.mms_id>={n['ilo']} and alma.mms_id<{n['ihi']}") + f" not {DATED}"
        parts = [f"alma.main_pub_date={n['dlo']}" if n["dlo"] == n["dhi"]
                 else f"alma.main_pub_date>={n['dlo']} and alma.main_pub_date<={n['dhi']}"]
        if not (int(n["ilo"]) == self.lo and int(n["ihi"]) == self.hi):
            parts.append(f"alma.mms_id>={n['ilo']} and alma.mms_id<{n['ihi']}")
        return self.f(" and ".join(parts))

    def node(self, dlo=None, dhi=None, undated=0):
        return {"dlo": dlo, "dhi": dhi, "ilo": str(self.lo), "ihi": str(self.hi), "undated": undated}

    def decade_of(self, n):
        if n["undated"]:
            return "undated"
        a, b = int(n["dlo"]), int(n["dhi"])
        return f"{a // 10 * 10}s" if a // 10 == b // 10 else f"{n['dlo']}-{n['dhi']}"

    def label_of(self, n):
        lab = "undated" if n["undated"] else n["dlo"] if n["dlo"] == n["dhi"] else f"{n['dlo']}-{n['dhi']}"
        if not (int(n["ilo"]) == self.lo and int(n["ihi"]) == self.hi):
            lab += f"_id{n['ilo'][2:9]}-{n['ihi'][2:9]}"
        return lab

    def counted(self, q):
        n, diag, _ = self.client.count(q, "plan")
        if n is None:
            raise sru.PersistentError(f"no count for {q}: {diag}")
        return n

    def split(self, n):
        """Split a node in two: by date range if it spans years, else by MMS ID range."""
        if not n["undated"] and n["dlo"] != n["dhi"]:
            a, b = int(n["dlo"]), int(n["dhi"])
            m = (a + b) // 2
            return [dict(n, dhi=f"{m:04d}"), dict(n, dlo=f"{m + 1:04d}")]
        lo, hi = int(n["ilo"]), int(n["ihi"])
        if hi - lo < 2:
            raise RuntimeError(f"cannot split further: {n}")
        m = (lo + hi) // 2
        return [dict(n, ihi=str(m)), dict(n, ilo=str(m))]

    def plan_node(self, c, phase, n, cnt=None, out=None):
        if out is None:
            out = []
        q = self.build_query(n)
        if cnt is None:
            cnt = self.counted(q)
        if cnt == 0:
            return out
        if cnt <= CAP:
            out.append((n, cnt))
            return out
        kids = self.split(n)
        kc = [self.counted(self.build_query(k)) for k in kids]
        note = "" if sum(kc) == cnt else f"MISMATCH children {sum(kc)} != {cnt}"
        c.execute("INSERT INTO plan_checks VALUES(?,?,?,?,?,?,?)",
                  (phase, self.label_of(n), q, cnt, sum(kc), note, time.strftime('%F %T')))
        c.commit()
        if note:
            self.log(f"WARN plan {self.label_of(n)}: {note}")
        for k, kcnt in zip(kids, kc):
            self.plan_node(c, phase, k, kcnt, out)
        return out

    def roots(self, phase):
        if phase == 1:
            return [self.node(f"{y}", f"{y}") for y in range(1801, 2001)]
        if phase == 2:
            return [self.node("0000", "1800")]
        if phase == 3:
            return [self.node(f"{y}", f"{y}") for y in range(2001, 2027)] + [self.node("2027", "9999")]
        if phase == 4:
            return [self.node(undated=1)]
        raise ValueError(phase)

    def root_check(self, phase):
        return {1: self.f("alma.main_pub_date>=1801 and alma.main_pub_date<=2000"),
                2: self.f("alma.main_pub_date>=0000 and alma.main_pub_date<=1800"),
                3: self.f("alma.main_pub_date>=2001"),
                4: self.f(f"alma.mms_id>={self.lo} and alma.mms_id<{self.hi}") + f" not {DATED}"}[phase]

    def whole(self):
        return self.f(f"alma.mms_id>={self.lo} and alma.mms_id<{self.hi}")

    def plan_phase(self, c, phase):
        if c.execute("SELECT planned_at FROM phases WHERE phase=?", (phase,)).fetchone():
            return
        self.log(f"PHASE {phase} planning started")
        root_total = self.counted(self.root_check(phase))
        leaves, root_sum = [], 0
        rts = self.roots(phase)
        for r in rts:
            rc = self.counted(self.build_query(r)) if len(rts) > 1 else root_total
            root_sum += rc
            c.execute("INSERT INTO plan_checks VALUES(?,?,?,?,?,?,?)",
                      (phase, "root:" + self.label_of(r), self.build_query(r), rc, None, "", time.strftime('%F %T')))
            c.commit()
            self.plan_node(c, phase, r, rc, leaves)
            self.write_status(c)
        planned_sum = sum(k for _, k in leaves)
        note = f"root query {root_total}; sum of root nodes {root_sum}; sum of partitions {planned_sum}"
        if not (root_total == root_sum == planned_sum):
            note += "  MISMATCH (records added/changed during planning, or non-additive index)"
            self.log(f"WARN phase {phase}: {note}")
        for n, k in leaves:
            c.execute("""INSERT OR IGNORE INTO partitions(phase,decade,label,query,dlo,dhi,ilo,ihi,undated,planned_count)
                         VALUES(?,?,?,?,?,?,?,?,?,?)""",
                      (phase, self.decade_of(n), self.label_of(n), self.build_query(n), n["dlo"], n["dhi"], n["ilo"],
                       n["ihi"], n["undated"], k))
        c.execute("INSERT OR REPLACE INTO phases(phase,root_count,planned_sum,planned_at,note) VALUES(?,?,?,?,?)",
                  (phase, root_total, planned_sum, time.strftime('%F %T'), note))
        c.commit()
        self.log(f"PHASE {phase} planned: {len(leaves)} partitions, {note}")

    # ------------------------------------------------------------ harvesting
    def stop_requested(self):
        return os.path.exists(self.stopfile)

    def harvest_partition(self, c, pid):
        phase, label, q, start, fname = c.execute(
            "SELECT phase,label,query,next_start,file FROM partitions WHERE id=?", (pid,)).fetchone()
        if not fname:
            fname = os.path.join("raw", f"phase{phase}", f"{pid:05d}_{label}.xml.gz")
            c.execute("UPDATE partitions SET file=?, started=?, status='active' WHERE id=?",
                      (fname, time.strftime('%F %T'), pid))
            c.commit()
        path = os.path.join(self.root, fname)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        end = c.execute("SELECT COALESCE(MAX(gz_offset+gz_len),0) FROM pages WHERE partition_id=?", (pid,)).fetchone()[0]
        if os.path.exists(path) and os.path.getsize(path) != end:
            with open(path, "r+b") as fh:
                fh.truncate(end)
        elif not os.path.exists(path):
            open(path, "wb").close()
        total = c.execute("SELECT last_count FROM partitions WHERE id=?", (pid,)).fetchone()[0]
        while True:
            if self.stop_requested():
                return "stopped"
            if (total is not None and start > total) or start > HARD:
                break
            st, body, secs = self.client.fetch(self.client.url_for(q, start, PAGE), f"p{pid}@{start}")
            m = sru.NUM_RE.search(body)
            d = sru.DIAG_RE.search(body)
            if m is None:
                raise sru.PersistentError(f"no numberOfRecords in response p{pid}@{start}: "
                                          f"{(d.group(1) if d else body[:200])!r}")
            total = int(m.group(1))
            ids = [x.decode() for x in ID_RE.findall(body)]
            nrec = body.count(b"<recordData>")
            if start == 1:
                c.execute("UPDATE partitions SET first_count=? WHERE id=?", (total, pid))
                if total > HARD:
                    c.execute("UPDATE partitions SET status='resplit', note=? WHERE id=?", (f"grew to {total} > {HARD}", pid))
                    c.commit()
                    return "resplit"
            if d and nrec == 0 and start <= total:
                raise sru.PersistentError(f"diagnostic p{pid}@{start}: {d.group(1)!r}")
            buf = io.BytesIO()
            with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0) as gz:
                gz.write(body)
            gzb = buf.getvalue()
            with open(path, "ab") as fh:
                off = fh.tell()
                fh.write(gzb)
                fh.flush()
                os.fsync(fh.fileno())
            c.execute("INSERT OR REPLACE INTO pages VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                      (pid, start, st, nrec, len(body), off, len(gzb), hashlib.sha256(body).hexdigest(), total,
                       time.strftime('%F %T'), round(secs, 2)))
            c.executemany("INSERT OR IGNORE INTO ids VALUES(?,?)", [(pid, i) for i in ids])
            c.execute("""UPDATE partitions SET next_start=?, pages=pages+1, records=records+?, bytes_raw=bytes_raw+?,
                         bytes_gz=bytes_gz+?, last_count=? WHERE id=?""",
                      (start + PAGE, nrec, len(body), len(gzb), total, pid))
            c.commit()
            self.pages_since_status += 1
            if self.pages_since_status >= 25:
                self.write_status(c)
            if nrec == 0:
                break
            start += PAGE
        uniq = c.execute("SELECT COUNT(*) FROM ids WHERE partition_id=?", (pid,)).fetchone()[0]
        total = c.execute("SELECT last_count FROM partitions WHERE id=?", (pid,)).fetchone()[0] or 0
        status = "done" if uniq >= min(total, HARD) else "short"
        note = None if status == "done" else f"unique {uniq} < reported {total}"
        c.execute("UPDATE partitions SET status=?, unique_ids=?, finished=?, note=COALESCE(?,note) WHERE id=?",
                  (status, uniq, time.strftime('%F %T'), note, pid))
        c.commit()
        if status == "short":
            self.log(f"WARN partition {pid} {label} short: {note}")
        return status

    def resplit(self, c, pid):
        r = c.execute("SELECT phase,dlo,dhi,ilo,ihi,undated,file FROM partitions WHERE id=?", (pid,)).fetchone()
        phase = r[0]
        n = {"dlo": r[1], "dhi": r[2], "ilo": r[3], "ihi": r[4], "undated": r[5]}
        leaves = []
        for k in self.split(n):
            self.plan_node(c, phase, k, None, leaves)
        for kn, kc in leaves:
            c.execute("""INSERT OR IGNORE INTO partitions(phase,decade,label,query,dlo,dhi,ilo,ihi,undated,planned_count,note)
                         VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
                      (phase, self.decade_of(kn), self.label_of(kn), self.build_query(kn), kn["dlo"], kn["dhi"], kn["ilo"],
                       kn["ihi"], kn["undated"], kc, f"resplit of {pid}"))
        c.execute("DELETE FROM pages WHERE partition_id=?", (pid,))
        c.execute("DELETE FROM ids WHERE partition_id=?", (pid,))
        c.execute("UPDATE partitions SET status='superseded' WHERE id=?", (pid,))
        c.commit()
        if r[6] and os.path.exists(os.path.join(self.root, r[6])):
            os.remove(os.path.join(self.root, r[6]))
        self.log(f"partition {pid} re-split into {len(leaves)}")

    def reset_partition(self, c, pid):
        r = c.execute("SELECT file FROM partitions WHERE id=?", (pid,)).fetchone()
        c.execute("DELETE FROM pages WHERE partition_id=?", (pid,))
        c.execute("DELETE FROM ids WHERE partition_id=?", (pid,))
        c.execute("""UPDATE partitions SET status='planned', next_start=1, pages=0, records=0, unique_ids=NULL,
                     bytes_raw=0, bytes_gz=0, first_count=NULL, last_count=NULL, indexed=0,
                     note='re-harvest after short' WHERE id=?""", (pid,))
        c.commit()
        if r[0] and os.path.exists(os.path.join(self.root, r[0])):
            os.remove(os.path.join(self.root, r[0]))

    def milestones(self, c):
        for phase, decade, n_all, n_done in c.execute(
                """SELECT phase, decade, COUNT(*), SUM(status IN ('done','short')) FROM partitions
                   WHERE status!='superseded' GROUP BY phase, decade""").fetchall():
            key = f"phase{phase}:{decade}"
            if n_all == n_done and not c.execute("SELECT 1 FROM milestones WHERE key=?", (key,)).fetchone():
                recs = c.execute("""SELECT SUM(unique_ids), SUM(last_count) FROM partitions WHERE phase=? AND decade=?
                                    AND status!='superseded'""", (phase, decade)).fetchone()
                c.execute("INSERT INTO milestones VALUES(?,?,?)", (key, time.strftime('%F %T'), f"{recs}"))
                c.commit()
                self.log(f"MILESTONE decade done: phase {phase} {decade}: {recs[0]} unique records (reported {recs[1]})")

    def overall(self, c):
        t = c.execute("""SELECT COUNT(*), SUM(status='done'), SUM(status='short'), SUM(records), SUM(bytes_gz)
                         FROM partitions WHERE status!='superseded'""").fetchone()
        u = c.execute("SELECT COUNT(DISTINCT mms_id) FROM ids").fetchone()[0]
        return t, u

    # ------------------------------------------------------------ status file
    def write_status(self, c, state=None):
        self.pages_since_status = 0
        try:
            meta = dict(c.execute("SELECT key, value FROM meta").fetchall())
            target = int(meta.get("target_total") or 0)
            t, u = self.overall(c)
            recent = c.execute("SELECT fetched_at FROM pages ORDER BY fetched_at DESC LIMIT 200").fetchall()
            pace = None
            if len(recent) >= 20:
                a = time.mktime(time.strptime(recent[-1][0], "%Y-%m-%d %H:%M:%S"))
                b = time.mktime(time.strptime(recent[0][0], "%Y-%m-%d %H:%M:%S"))
                pace = (b - a) / max(1, len(recent) - 1)
            left_pages = max(0, target - u) / PAGE if target else None
            eta = (time.strftime("%Y-%m-%d %H:%M", time.localtime(time.time() + left_pages * pace))
                   if pace and left_pages is not None else "unknown (planning or too few pages yet)")
            phases = c.execute("SELECT phase, root_count, planned_sum, planned_at, done_at FROM phases ORDER BY phase").fetchall()
            pid = open(self.pidfile).read().strip() if os.path.exists(self.pidfile) else None
            blocked = open(self.client.blocked, encoding="utf-8").read() if os.path.exists(self.client.blocked) else None
            last = c.execute("SELECT MAX(fetched_at) FROM pages").fetchone()[0]
            s = {
                "institution": self.p["name"], "inst": self.inst, "updated": time.strftime('%F %T'),
                "state": state or ("BLOCKED" if blocked else "running" if pid else "not running"),
                "harvester_pid": pid, "endpoint": self.p["sru"], "filter": self.filt,
                "target_total_local_records": target, "unique_records_harvested": u,
                "pages": c.execute("SELECT COUNT(*) FROM pages").fetchone()[0], "gz_bytes": t[4] or 0,
                "partitions": t[0], "partitions_done": t[1], "partitions_short": t[2],
                "seconds_per_page_recent": round(pace, 1) if pace else None, "eta": eta, "last_page_at": last,
                "phases": [{"phase": a, "root_count": b, "planned_sum": cc, "planned_at": d, "done_at": e}
                           for a, b, cc, d, e in phases],
                "blocked": blocked,
            }
            json.dump(s, open(os.path.join(self.root, "status.json"), "w", encoding="utf-8"), indent=1)
            md = [f"# {self.p['name']} catalogue harvest: status (auto-written)", "",
                  "PRIVATE research intake (owner approved 28 Nov 2026). Nothing here is published; raw data stays on E:.", "",
                  f"- Updated: {s['updated']}. State: **{s['state']}** (harvester pid {pid or '-'}).",
                  f"- Endpoint: {self.p['sru']} (filter `{self.filt}`: local records only, Community Zone vendor records left out).",
                  f"- Harvested: {u:,} unique records of {target:,} local records ({(100 * u / target) if target else 0:.1f}%), "
                  f"{s['pages']:,} pages, {(t[4] or 0) / 1e6:.0f} MB gz.",
                  f"- Pace: {s['seconds_per_page_recent']} s/page recently. ETA: {eta}. Last page: {last}.",
                  f"- Partitions: {t[0]} planned, {t[1]} done, {t[2]} short.", ""]
            for ph in s["phases"]:
                md.append(f"- Phase {ph['phase']}: root count {ph['root_count']}, planned {ph['planned_sum']}, "
                          f"planned {ph['planned_at']}, done {ph['done_at'] or '-'}")
            if blocked:
                md += ["", "## BLOCKED", "", "The host refused or challenged a request. Nothing was retried. A human must look:",
                       "", "```", blocked[:1500], "```"]
            md += ["", "## Stop and resume", "",
                   f"- Stop safely: create an empty file `{self.stopfile}` (exits after the current request).",
                   f"- Resume: delete `STOP` (and `BLOCKED` only after a human has checked why), then run "
                   f"`{os.path.join(institutions.HARVEST_ROOT, '_code', 'start.ps1')} {self.inst}`.",
                   f"- Progress without network: `python -I {os.path.join(institutions.HARVEST_ROOT, '_code', 'library', 'harvest.py')} {self.inst} status`.",
                   f"- Log: `{self.logf}`; every request: `{self.client.reqlog}`."]
            open(os.path.join(self.root, "STATUS.md"), "w", encoding="utf-8").write("\n".join(md) + "\n")
        except Exception as e:  # status is a convenience; never let it stop the harvest
            self.log(f"WARN status write failed: {e!r}")

    # ------------------------------------------------------------ main loop
    def run(self):
        if os.path.exists(self.pidfile):
            try:
                old = int(open(self.pidfile).read())
                out = subprocess.run(["tasklist", "/FI", f"PID eq {old}", "/NH"], capture_output=True, text=True).stdout
                if str(old) in out and "python" in out.lower():
                    print(f"another harvester is running (pid {old})")
                    return 3
            except Exception:
                pass
        open(self.pidfile, "w").write(str(os.getpid()))
        if os.path.exists(self.stopfile):
            os.remove(self.stopfile)
        c = self.db()
        self.log(f"START harvester pid {os.getpid()} for {self.inst} ({self.p['sru']}, filter {self.filt!r})")
        try:
            if not c.execute("SELECT value FROM meta WHERE key='target_total'").fetchone():
                n = self.counted(self.whole())
                c.execute("INSERT OR REPLACE INTO meta VALUES('target_total', ?)", (str(n),))
                c.execute("INSERT OR REPLACE INTO meta VALUES('target_query', ?)", (self.whole(),))
                c.execute("INSERT OR REPLACE INTO meta VALUES('target_at', ?)", (time.strftime('%F %T'),))
                c.commit()
                self.log(f"target: {n} local records ({self.whole()})")
            self.write_status(c)
            for phase in (1, 2, 3, 4):
                self.plan_phase(c, phase)
                while True:
                    if self.stop_requested():
                        self.log("STOPPED on request (resumable)")
                        return 0
                    r = c.execute("""SELECT id, status FROM partitions WHERE phase=? AND status IN ('planned','active','resplit')
                                     ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, COALESCE(dlo,'zzzz'), ilo, id
                                     LIMIT 1""", (phase,)).fetchone()
                    if not r:
                        break
                    pid, st = r
                    if st == "resplit":
                        self.resplit(c, pid)
                        continue
                    res = self.harvest_partition(c, pid)
                    if res == "stopped":
                        self.log("STOPPED on request (resumable)")
                        return 0
                    if res == "resplit":
                        self.resplit(c, pid)
                        continue
                    self.milestones(c)
                    self.write_status(c)
                if not c.execute("SELECT done_at FROM phases WHERE phase=?", (phase,)).fetchone()[0]:
                    c.execute("UPDATE phases SET done_at=? WHERE phase=?", (time.strftime('%F %T'), phase))
                    c.commit()
                    t, u = self.overall(c)
                    self.log(f"MILESTONE PHASE {phase} done. overall: {u} unique records, {t[4]} bytes gz, short {t[2]}")
            for (pid,) in c.execute("SELECT id FROM partitions WHERE status='short' AND COALESCE(note,'') NOT LIKE '%repaired%'").fetchall():
                if self.stop_requested():
                    self.log("STOPPED on request (resumable)")
                    return 0
                self.log(f"repair: re-harvesting short partition {pid}")
                self.reset_partition(c, pid)
                res = self.harvest_partition(c, pid)
                c.execute("UPDATE partitions SET note=COALESCE(note,'')||' repaired:'||? WHERE id=?", (res, pid))
                c.commit()
            total_now = self.counted(self.whole())
            t, u = self.overall(c)
            c.execute("INSERT OR REPLACE INTO milestones VALUES('ALL',?,?)",
                      (time.strftime('%F %T'), f"local total now {total_now}; harvested unique {u}"))
            c.commit()
            self.log(f"MILESTONE ALL DONE: harvested {u} unique records; local total now {total_now}; gz bytes {t[4]}")
            self.final_state = "finished"
            return 0
        except sru.Blocked as e:
            self.log(f"BLOCKED: stopping, nothing retried. {e}")
            self.final_state = "BLOCKED"
            return 4
        except sru.PersistentError as e:
            self.log(f"PAUSED persistent error, not retrying further: {e}")
            self.final_state = "paused (persistent error; the supervisor retries after 1 hour)"
            return 2
        except Exception as e:
            self.log(f"ERROR unexpected: {e!r}\n{traceback.format_exc()}")
            return 1
        finally:
            try:
                os.remove(self.pidfile)
            except Exception:
                pass
            self.write_status(c, self.final_state or ("stopped (resumable)" if self.stop_requested() else None))

    def status(self):
        c = self.db()
        for row in c.execute("""SELECT phase, COUNT(*), SUM(status='done'), SUM(status='short'), SUM(status='active'),
                                SUM(planned_count), SUM(records), SUM(bytes_gz) FROM partitions WHERE status!='superseded'
                                GROUP BY phase"""):
            print("phase %s: partitions %s done %s short %s active %s planned_recs %s harvested %s gz %s" % row)
        for row in c.execute("SELECT * FROM phases"):
            print(row)
        t, u = self.overall(c)
        print("unique records:", u)
        self.write_status(c)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 64
    h = H(sys.argv[1])
    cmd = sys.argv[2]
    if cmd == "run":
        return h.run()
    if cmd == "plan":
        h.plan_phase(h.db(), int(sys.argv[3]))
        return 0
    if cmd == "status":
        h.status()
        return 0
    print(__doc__)
    return 64


if __name__ == "__main__":
    sys.exit(main())
