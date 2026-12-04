r"""Build the combined Irish university libraries catalogue (the /libraries app's database, D1 library-catalogue,
binding LIBRARY_DB; schema library-schema.sql and library-fts.sql) from each library's in-scope database and the
clusters combine.py found, and optionally write it out as SQL files for `wrangler d1 execute` (d1_sql.py).
Owner, 28 Nov 2026: one combined app with "Held by" lists; QUB, University of Galway, UL and DCU may be shown.
Only writes local files: no network, no Cloudflare resource.

    python -I -X utf8 scripts/records/library/build_app_db.py --clusters <library-combined.sqlite> --out <library-catalogue.sqlite>
        [--sql-out <folder>] [--rows-per-file 2000] qub=<qub in-scope db> galway=<galway in-scope db> ul=<...> dcu=<...>

Inputs, in "Held by" order (the order given):
  <inst>=<db>    the library's in-scope database in the QUB schema (build_db.py: table <inst>, or qub for QUB, and
                 <inst>_stats); every record within Civgraph scope goes in, as the library catalogued it
  --clusters     combine.py's output (table lib: source, mms_id, work_key) over the same inputs. A record it does not
                 list is a work of its own; a record it lists that the database does not hold is left out.

QUB's records keep their meaning: the same columns and values as the live /qub database (build_db.py, table qub),
and the same link to QUB's catalogue (institutions.py record_url, which is the live app's qubRecordUrl).
"""
import argparse, collections, json, os, sys, time
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import institutions  # noqa: E402
import d1_sql  # noqa: E402

SCHEMA = open(os.path.join(HERE, "library-schema.sql"), encoding="utf-8").read()
FTS = open(os.path.join(HERE, "library-fts.sql"), encoding="utf-8").read()

SOURCE_COLS = ["rowid", "id", "position", "name", "short", "library", "catalogue_url", "snapshot", "credit", "records", "catalogue_total"]
REC_COLS = ["rowid", "source", "mms_id", "work", "title", "author", "imprint", "year", "date_text", "format", "language", "shelf",
            "subjects", "scope", "tags", "scope_reason", "scope_method", "detail", "holding_url"]
WORK_COLS = ["rowid", "work_key", "sources", "n_sources", "sort_title", "year", "format", "tags", "title", "author", "subjects",
             "notes", "facets"]
NOTES_MAX = 8000  # the search text of a work's notes (each holder's is at most 4,000: build_db.py)
TAG_LETTERS = "ABCDEFGH"


def distinct(values, sep=" | "):
    """The values joined, each once, in order (a work's search text from its holders' records)."""
    seen, out = set(), []
    for v in values:
        for part in (v or "").split(sep):
            p = part.strip()
            if p and p.lower() not in seen:
                seen.add(p.lower())
                out.append(p)
    return sep.join(out) or None


def union_tags(tag_strings):
    have = set("".join(t or "" for t in tag_strings))
    return "".join(t for t in TAG_LETTERS if t in have)


def facets(sources, tags):
    return " ".join(["scopein"] + [f"src{s}" for s in sources] + [f"tag{t.lower()}" for t in tags])


def read_source(source, db_path):
    """A library's in-scope records (QUB schema), and its catalogue figures."""
    db = open_sqlite_handle(db_path, read_only=True)
    table = source if db.execute("SELECT 1 FROM sqlite_master WHERE name=?", (source,)).fetchone() else "qub"
    rows = db.execute(f"SELECT mms_id, title, author, imprint, year, date_text, format, language, shelf, subjects, notes, scope, tags, "
                      f"scope_reason, scope_method, detail FROM {table} WHERE scope = 1 ORDER BY mms_id").fetchall()
    stats = dict(db.execute(f"SELECT key, n FROM {table}_stats").fetchall())
    db.close()
    return rows, stats


def build(specs, clusters_path, out_path):
    """specs: [(source, in-scope db)] in "Held by" order. Returns the figures written to lib_stats."""
    t0 = time.time()
    order = [s for s, _ in specs]
    for s in order:
        if s not in institutions.INSTITUTIONS:
            raise SystemExit(f"unknown library {s!r}; institutions.py knows {', '.join(institutions.INSTITUTIONS)}")
    work_of = {}
    if clusters_path:
        c = open_sqlite_handle(clusters_path, read_only=True)
        work_of = {(src, mms): wk for src, mms, wk in c.execute("SELECT source, mms_id, work_key FROM lib")}
        c.close()
    recs = []  # (position, source, row)
    totals = {}
    for pos, (source, path) in enumerate(specs):
        rows, stats = read_source(source, path)
        totals[source] = stats.get("all")
        recs += [(pos, source, r) for r in rows]
        print(f"{source}: {len(rows)} in-scope records", flush=True)
    works = collections.defaultdict(list)
    unclustered = 0
    for pos, source, r in recs:
        key = work_of.get((source, r[0]))
        if key is None:
            unclustered += 1
            key = f"{source}:{r[0]}"
        works[key].append((pos, source, r))
    # one row per work, in the order of its first holder (library order, then MMS ID): rowids stable for one input
    ordered = sorted(works.items(), key=lambda kv: min((p, r[0]) for p, _, r in kv[1]))
    if os.path.exists(out_path):
        os.remove(out_path)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    out = open_sqlite_handle(out_path)
    out.execute("PRAGMA journal_mode=OFF")
    out.execute("PRAGMA synchronous=OFF")
    out.executescript(SCHEMA)
    stats = collections.Counter()
    held = collections.Counter()
    rec_rows, work_rows = [], []
    rid = 0
    for wid, (key, members) in enumerate(ordered, start=1):
        members.sort(key=lambda m: (m[0], m[2][0]))
        sources = []
        for _, s, _ in members:
            if s not in sources:
                sources.append(s)
        first = members[0][2]
        tags = union_tags(m[2][12] for m in members)
        work_rows.append((wid, key, " ".join(sources), len(sources), first[1], first[4], first[6], tags,
                          distinct(m[2][1] for m in members), distinct(m[2][2] for m in members),
                          distinct(m[2][9] for m in members), (distinct(m[2][10] for m in members) or "")[:NOTES_MAX] or None,
                          facets(sources, tags)))
        for _, s, r in members:
            rid += 1
            (mms, title, author, imprint, year, date_text, fmt, language, shelf, subjects, _notes, scope, rtags, reason,
             method, detail) = r
            rec_rows.append((rid, s, mms, wid, title, author, imprint, year, date_text, fmt, language, shelf, subjects, scope, rtags,
                             reason, method, detail, institutions.record_url(s, mms)))
            stats[f"records:{s}"] += 1
        for s in sources:
            held[s] += 1
            stats[f"works:{s}"] += 1
        stats["works:multi"] += len(sources) > 1
        for t in tags:
            stats[f"tag:{t}"] += 1
    stats["records"] = len(rec_rows)
    stats["works"] = len(work_rows)
    for pos, s in enumerate(order):
        p = institutions.INSTITUTIONS[s]
        out.execute(f"INSERT INTO lib_source ({', '.join(SOURCE_COLS)}) VALUES ({', '.join('?' * len(SOURCE_COLS))})",
                    (pos + 1, s, pos + 1, p["name"], p["short"], p["library"], p.get("home"), p.get("snapshot"), p["credit"],
                     stats[f"records:{s}"], totals.get(s)))
    out.executemany(f"INSERT INTO lib_rec ({', '.join(REC_COLS)}) VALUES ({', '.join('?' * len(REC_COLS))})", rec_rows)
    out.executemany(f"INSERT INTO lib_work ({', '.join(WORK_COLS)}) VALUES ({', '.join('?' * len(WORK_COLS))})", work_rows)
    out.executemany("INSERT INTO lib_stats VALUES (?, ?)", sorted(stats.items()))
    out.commit()
    out.executescript(FTS)
    out.commit()
    out.close()
    print(json.dumps({"unclustered records (a work of their own)": unclustered, **dict(sorted(stats.items()))}, indent=1))
    print(f"done: {len(rec_rows)} records in {len(work_rows)} works, {time.time() - t0:.0f}s; {os.path.getsize(out_path) / 1e6:.1f} MB")
    return dict(stats)


def write_sql(db_path, out_dir, rows_per_file=2000, database_name="library-catalogue"):
    """The database as D1 SQL files and load.ps1 (d1_sql.py)."""
    return d1_sql.write(db_path, out_dir, schema=SCHEMA, fts=FTS,
                        tables=[("lib_source", SOURCE_COLS), ("lib_work", WORK_COLS), ("lib_rec", REC_COLS)],
                        stats_table="lib_stats", count_table="lib_rec", database_name=database_name,
                        title="combined Irish university libraries catalogue", binding="LIBRARY_DB", rows_per_file=rows_per_file)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clusters", help="combine.py's output over the same inputs")
    ap.add_argument("--out", required=True)
    ap.add_argument("--sql-out", help="also write the D1 SQL files here")
    ap.add_argument("--rows-per-file", type=int, default=2000)
    ap.add_argument("--database-name", default="library-catalogue")
    ap.add_argument("inputs", nargs="+", help="<inst>=<in-scope db>, in Held by order")
    a = ap.parse_args()
    specs = []
    for spec in a.inputs:
        src, _, path = spec.partition("=")
        if not path:
            raise SystemExit(f"give each input as <inst>=<in-scope db>, not {spec!r}")
        specs.append((src, path.split(",")[0]))  # combine.py's "<db>,<full db>" form is accepted
    build(specs, a.clusters, a.out)
    if a.sql_out:
        write_sql(a.out, a.sql_out, a.rows_per_file, a.database_name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
