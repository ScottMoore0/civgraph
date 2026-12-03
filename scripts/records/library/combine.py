"""The combined view over several library catalogues (PRIVATE staging; not wired into the site).

    python -I -X utf8 combine.py --out <library-combined.sqlite> <inst>=<in-scope db>[,<full db>] ...

Each input is an institution's in-scope database in the QUB schema (build_db.py: table <inst>, or qub for QUB), and
optionally its parsed full records (parse.py: rec, for lccn / oclc_n / isbn13 / issn_n / extent300; without it, the
identifiers come from the detail JSON, which has no LCCN).

One row per (source, record), never merged or rewritten: the combined app shows one result per cluster (work_key) with
"Held by: QUB, Galway, UL, DCU", each holder linking to its own record (holding_url), and never borrows one library's
fields for another's display.

Clustering (owner's brief 28 Nov 2026: prefer under-merging), keys in priority order:
  1. OCLC number (035 (OCoLC))     2. ISBN-13 (020 $a/$z, ISBN-10 converted)     3. LCCN (010)
  4. ISSN (022), serials only       5. normalised title + first author surname + year, only for records with none of
     1-4, and only when the format matches and the pagination (300 $a page count) matches or one side has none.
Guards: a key shared by more than MAX_KEY_SHARE records is ignored (a series ISBN or a set's OCLC number); two records
join only when their normalised titles agree on the first three significant words; a cluster never holds two records of
the same source (the second link is refused, so near-duplicates within one catalogue stay apart).

Tables:
  lib(source, mms_id, holding_url, work_key, cluster_size, sources_in_cluster, title, author, year, format, tags, link_key)
  lib_clusters(work_key, n_records, n_sources, sources, title)
  lib_stats(key, n)
"""
import collections, json, os, re, sys, time, unicodedata
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import institutions  # noqa: E402

MAX_KEY_SHARE = 12
STOP = {"a", "an", "the", "of", "and", "&", "in", "on", "for", "to", "le", "la", "les", "de", "du", "des", "der", "die",
        "das", "an", "na", "agus", "et", "or", "with", "from", "by", "at"}


def norm_words(s):
    s = unicodedata.normalize("NFKD", s or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"\[[^\]]*\]", " ", s)          # [electronic resource], [microform]
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return [w for w in s.split() if w not in STOP]


def title_key(title):
    return " ".join(norm_words(title)[:8])


def head3(title):
    return " ".join(norm_words(title)[:3])


def surname(author):
    if not author:
        return ""
    a = author.split(",")[0]
    w = norm_words(a)
    return w[0] if w else ""


def pages(extent):
    m = re.search(r"(\d+)\s*(p\b|pages|leaves|pp)", extent or "", re.I)
    return int(m.group(1)) if m else None


def isbn13(s):
    d = re.sub(r"[^0-9Xx]", "", (s or "").split(" ")[0]).upper()
    if len(d) == 13 and d.isdigit():
        return d
    if len(d) == 10 and d[:9].isdigit():
        core = "978" + d[:9]
        return core + str((10 - sum((1 if i % 2 == 0 else 3) * int(c) for i, c in enumerate(core)) % 10) % 10)
    return None


def load(source, db_path, full_path):
    db = open_sqlite_handle(db_path, read_only=True)
    table = source if db.execute("SELECT 1 FROM sqlite_master WHERE name=?", (source,)).fetchone() else "qub"
    full = {}
    if full_path:
        f = open_sqlite_handle(full_path, read_only=True)
        cols = {r[1] for r in f.execute("PRAGMA table_info(rec)")}
        if "oclc_n" in cols:
            for m, lccn, oc, isb, iss, ext in f.execute("SELECT mms_id, lccn, oclc_n, isbn13, issn_n, extent300 FROM rec"):
                full[m] = (lccn, oc, isb, iss, ext)
    out = []
    for mms, title, author, year, fmt, tags, detail in db.execute(
            f"SELECT mms_id, title, author, year, format, tags, detail FROM {table} WHERE scope=1"):
        try:
            d = json.loads(detail or "{}")
        except ValueError:
            d = {}
        if mms in full:
            lccn, oc, isb, iss, ext = full[mms]
            oclc = (oc or "").split()
            isbns = (isb or "").split()
            issns = (iss or "").split()
        else:
            lccn, ext = None, d.get("extent")
            oclc = [re.sub(r"\D", "", x).lstrip("0") for x in d.get("oclc") or [] if "OCoLC" in x]
            isbns = [i for i in (isbn13(x) for x in d.get("isbn") or []) if i]
            issns = [f"{m.group(1)}-{m.group(2).upper()}" for m in (re.search(r"(\d{4})-?(\d{3}[\dXx])", x) for x in d.get("issn") or []) if m]
        out.append({"source": source, "mms": mms, "title": title, "author": author, "year": year, "format": fmt or "",
                    "tags": tags, "oclc": [x for x in oclc if x], "isbn": isbns, "lccn": [lccn] if lccn else [],
                    "issn": issns if (fmt or "").startswith(("Journal", "Updating")) else [], "pages": pages(ext)})
    return out


def main():
    args = sys.argv[1:]
    out_path = args[args.index("--out") + 1]
    specs = [a for i, a in enumerate(args) if "=" in a and (i == 0 or args[i - 1] != "--out")]
    recs = []
    for spec in specs:
        src, paths = spec.split("=", 1)
        db_path, _, full_path = paths.partition(",")
        part = load(src, db_path, full_path or None)
        print(f"{src}: {len(part)} in-scope records", flush=True)
        recs += part
    n = len(recs)
    parent = list(range(n))
    members = {i: {recs[i]["source"]} for i in range(n)}
    link_key = [None] * n

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    refused = collections.Counter()

    def union(i, j, how):
        a, b = find(i), find(j)
        if a == b:
            return
        if members[a] & members[b]:
            refused["same source in cluster"] += 1
            return
        if head3(recs[i]["title"]) != head3(recs[j]["title"]):
            refused["titles differ"] += 1
            return
        parent[b] = a
        members[a] |= members.pop(b)
        link_key[i] = link_key[i] or how
        link_key[j] = link_key[j] or how

    used = collections.Counter()
    for field in ("oclc", "isbn", "lccn", "issn"):
        idx = collections.defaultdict(list)
        for i, r in enumerate(recs):
            for v in r[field]:
                idx[v].append(i)
        for v, ids in idx.items():
            if len(ids) < 2:
                continue
            if len(ids) > MAX_KEY_SHARE:
                refused[f"{field} shared by > {MAX_KEY_SHARE}"] += 1
                continue
            for j in ids[1:]:
                before = find(ids[0]) == find(j)
                union(ids[0], j, f"{field}:{v}")
                if not before and find(ids[0]) == find(j):
                    used[field] += 1
    idx = collections.defaultdict(list)
    for i, r in enumerate(recs):
        if r["oclc"] or r["isbn"] or r["lccn"] or r["issn"] or not r["year"] or not r["title"]:
            continue
        idx[(title_key(r["title"]), surname(r["author"]), r["year"], r["format"].split(" (")[0])].append(i)
    for k, ids in idx.items():
        if len(ids) < 2 or len(ids) > MAX_KEY_SHARE:
            continue
        for j in ids[1:]:
            pa, pb = recs[ids[0]]["pages"], recs[j]["pages"]
            if pa and pb and abs(pa - pb) > 2:
                refused["pagination differs"] += 1
                continue
            before = find(ids[0]) == find(j)
            union(ids[0], j, "title+author+year")
            if not before and find(ids[0]) == find(j):
                used["title+author+year"] += 1
    clusters = collections.defaultdict(list)
    for i in range(n):
        clusters[find(i)].append(i)
    if os.path.exists(out_path):
        os.remove(out_path)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    o = open_sqlite_handle(out_path)
    o.executescript("""
    CREATE TABLE lib(source TEXT, mms_id TEXT, holding_url TEXT, work_key TEXT, cluster_size INT, sources_in_cluster TEXT,
      title TEXT, author TEXT, year INT, format TEXT, tags TEXT, link_key TEXT, PRIMARY KEY(source, mms_id));
    CREATE TABLE lib_clusters(work_key TEXT PRIMARY KEY, n_records INT, n_sources INT, sources TEXT, title TEXT);
    CREATE TABLE lib_stats(key TEXT PRIMARY KEY, n INT);""")
    order = [s.split("=", 1)[0] for s in specs]
    stats = collections.Counter()
    seen_keys = set()
    for root, ids in clusters.items():
        ids.sort(key=lambda i: (order.index(recs[i]["source"]), recs[i]["mms"]))
        r0 = recs[ids[0]]
        wk = (f"oclc:{r0['oclc'][0]}" if r0["oclc"] else f"isbn:{r0['isbn'][0]}" if r0["isbn"] else
              f"{r0['source']}:{r0['mms']}")
        if wk in seen_keys:  # the same identifier on a cluster that refused to merge: keep work keys unique
            wk = f"{r0['source']}:{r0['mms']}"
        seen_keys.add(wk)
        srcs = ",".join(sorted({recs[i]["source"] for i in ids}, key=order.index))
        o.execute("INSERT OR REPLACE INTO lib_clusters VALUES(?,?,?,?,?)", (wk, len(ids), srcs.count(",") + 1, srcs, r0["title"]))
        for i in ids:
            r = recs[i]
            o.execute("INSERT INTO lib VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
                      (r["source"], r["mms"], institutions.record_url(r["source"], r["mms"]) if r["source"] in institutions.INSTITUTIONS else None,
                       wk, len(ids), srcs, r["title"], r["author"], r["year"], r["format"], r["tags"], link_key[i]))
        stats[f"clusters_with_{srcs.count(',') + 1}_sources"] += 1
    stats.update({"records": n, "clusters": len(clusters)})
    for k, v in used.items():
        stats[f"links_by_{k}"] = v
    for k, v in refused.items():
        stats[f"refused:{k}"] = v
    for s in order:
        stats[f"records:{s}"] = sum(1 for r in recs if r["source"] == s)
    o.executemany("INSERT INTO lib_stats VALUES(?,?)", sorted(stats.items()))
    o.commit()
    print(json.dumps(dict(sorted(stats.items())), indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
