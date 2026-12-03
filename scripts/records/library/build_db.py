r"""Build one library catalogue's database in the Independent QUB Catalogue's schema (packages/api/src/queries/qub.js),
for any institution: the table names take the institution's id (<t>, <t>_fts, <t>_stats); for QUB they are qub, qub_fts and
qub_stats, so scripts/records/qub/build-qub-db.py (which calls build() with table "qub") writes exactly what it wrote before.
Moved here from build-qub-db.py, 28 Nov 2026. Nothing here touches the network.

    python -I -X utf8 scripts/records/library/build_db.py <inst> [--records <inst-full.sqlite>] [--labels <inst-labels.sqlite>]
                                                         [--out <inst-catalogue-in-scope.sqlite>] [--all]

Defaults: the institution's out folder (institutions.py), e.g. <harvest root>\ul\out\ul-catalogue-in-scope.sqlite.
Tables (as QUB's):
  <t>        one row per record: display columns, scope (1 within Civgraph scope / 0 outside), tags ('ABG'),
             the scope reason and method, and the detail JSON the record page reads
  <t>_fts    FTS5 with external content (<t>) over title, author, subjects, notes and facets
  <t>_stats  the whole catalogue's figures: all, in, out, tag:A..tag:H (in scope)
"""
import argparse, json, os, sys, time
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']

FORMATS = {"a": "Text", "t": "Manuscript", "e": "Map", "f": "Manuscript map", "c": "Music score", "d": "Manuscript music",
           "g": "Film or video", "i": "Sound recording", "j": "Music recording", "k": "Image", "m": "Computer file",
           "o": "Kit", "p": "Mixed materials", "r": "Object"}
LEVELS = {"m": "Book", "s": "Journal or series", "i": "Updating resource", "c": "Collection", "d": "Part of a collection",
          "a": "Part of a book", "b": "Part of a serial"}
LANGS = {"eng": "English", "gle": "Irish", "fre": "French", "ger": "German", "lat": "Latin", "spa": "Spanish", "ita": "Italian",
         "gla": "Scottish Gaelic", "wel": "Welsh", "dut": "Dutch", "por": "Portuguese", "rus": "Russian", "chi": "Chinese",
         "jpn": "Japanese", "grc": "Ancient Greek", "gre": "Greek", "heb": "Hebrew", "ara": "Arabic", "swe": "Swedish",
         "dan": "Danish", "nor": "Norwegian", "pol": "Polish", "cze": "Czech", "hun": "Hungarian", "fin": "Finnish",
         "mul": "Several languages", "und": "Undetermined", "zxx": "No linguistic content", "sco": "Scots", "ang": "Old English",
         "enm": "Middle English", "sga": "Old Irish", "mga": "Middle Irish"}


def fmt(rec_type, bib_level, n_online):
    kind = FORMATS.get(rec_type or "", "")
    if kind == "Text":
        kind = LEVELS.get(bib_level or "", "Text")
    if n_online:
        kind = f"{kind} (online)" if kind else "Online"
    return kind


def cut(v, n):
    return v[:n] + "…" if isinstance(v, str) and len(v) > n else v


OUT_KEEP = ("resp", "uniform", "edition", "extent", "series", "isbn", "issn", "oclc", "catSource", "lc050", "ddc", "gov086", "others", "holdings", "online")


def trim(d, in_scope):
    """The record page's detail, bounded: the full record is a click away in QUB's catalogue. A record outside
    Civgraph's scope keeps only its identifying fields (most of the catalogue: it keeps the database small)."""
    if not in_scope:
        d = {k: v for k, v in d.items() if k in OUT_KEEP}
        d["series"] = (d.get("series") or [])[:2]
        d["others"] = (d.get("others") or [])[:4]
        d["holdings"] = (d.get("holdings") or [])[:2]
        d["online"] = (d.get("online") or [])[:1]
    d.pop("subjects", None)
    d.pop("date2", None)
    d.pop("dateType", None)
    for k in ("contents", "summary"):
        d[k] = cut(d.get(k), 1500)
    d["notes"] = [cut(n, 400) for n in (d.get("notes") or [])[:4]]
    d["others"] = (d.get("others") or [])[:12]
    d["holdings"] = (d.get("holdings") or [])[:6]
    d["online"] = [{"label": cut(o.get("label"), 80), "url": o.get("url")} for o in (d.get("online") or [])[:3] if o.get("url")]
    return {k: v for k, v in d.items() if v not in (None, "", [], {})}


def schema(t):
    return f"""
CREATE TABLE {t} (mms_id TEXT NOT NULL, title TEXT, author TEXT, imprint TEXT, year INTEGER, date_text TEXT, format TEXT,
  language TEXT, shelf TEXT, subjects TEXT, notes TEXT, facets TEXT, scope INTEGER NOT NULL, tags TEXT, scope_reason TEXT,
  scope_method TEXT, detail TEXT);
CREATE TABLE {t}_stats (key TEXT PRIMARY KEY, n INTEGER NOT NULL);
"""


def indexes(t):
    return f"""
CREATE UNIQUE INDEX {t}_mms ON {t}(mms_id);
CREATE INDEX {t}_year ON {t}(year, mms_id);
CREATE INDEX {t}_title ON {t}(title);
CREATE VIRTUAL TABLE {t}_fts USING fts5(title, author, subjects, notes, facets, content='{t}', content_rowid='rowid',
  prefix='2 3', tokenize='unicode61 remove_diacritics 2');
INSERT INTO {t}_fts({t}_fts) VALUES('rebuild');
"""


def insert(t):
    return (f"INSERT INTO {t} (rowid, mms_id, title, author, imprint, year, date_text, format, language, shelf, subjects, notes, "
            "facets, scope, tags, scope_reason, scope_method, detail) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")


def build(records, labels_path, out_path, keep_all=False, table="qub"):
    """Write the database; returns (records written, records within scope)."""
    if os.path.exists(out_path):
        os.remove(out_path)
    out = open_sqlite_handle(out_path)
    out.execute("PRAGMA journal_mode=OFF")
    out.execute("PRAGMA synchronous=OFF")
    out.executescript(schema(table))
    src = open_sqlite_handle(records, read_only=True)
    lab = open_sqlite_handle(labels_path, read_only=True)
    labels = {m: (l, t or "", r or "", meth or "") for m, l, t, r, meth in lab.execute("SELECT mms_id, label, tags, reason, method FROM labels")}
    t0 = time.time()
    n = 0
    rows = []
    stats = {"all": 0, "in": 0, "out": 0}
    ins = insert(table)
    q = ("SELECT mms_id, title, author, imprint, pub_year, date_imprint, rec_type, bib_level, language, shelf_mark, subjects, "
         "series, notes, summary, contents, other_names, n_online, detail FROM rec ORDER BY mms_id")
    for (mms, title, author, imprint, year, date_imp, rtype, blevel, lang, shelf, subjects, series, notes, summary, contents,
         others, n_online, detail) in src.execute(q):
        label, tags, reason, method = labels.get(mms, ("Outside of Civgraph scope", "", "not labelled", "none"))
        scope = 1 if label == "Within Civgraph scope" else 0
        try:
            d = json.loads(detail or "{}")
        except ValueError:
            d = {}
        searchable = (" | ".join(filter(None, [series, notes, summary, contents, others, d.get("uniform")]))[:4000] if scope
                      else " | ".join(filter(None, [series, others, d.get("uniform")]))[:600])
        facets = " ".join(["scopein" if scope else "scopeout"] + [f"tag{t.lower()}" for t in tags])
        try:
            y = int(year) if year is not None else None
        except (TypeError, ValueError):
            y = None
        stats["all"] += 1
        stats["in" if scope else "out"] += 1
        if scope:
            for t in tags:
                stats[f"tag:{t}"] = stats.get(f"tag:{t}", 0) + 1
        if not scope and not keep_all:
            continue
        n += 1
        rows.append((n, mms, title, author, imprint, y, (date_imp or "").strip(" .") or None, fmt(rtype, blevel, n_online),
                     LANGS.get(lang or "", lang or None), shelf, subjects, searchable or None, facets, scope, tags,
                     cut(reason, 300), method, json.dumps(trim(d, scope), ensure_ascii=False, separators=(",", ":"))))
        if len(rows) >= 20000:
            out.executemany(ins, rows)
            rows = []
    out.executemany(ins, rows)
    out.executemany(f"INSERT INTO {table}_stats VALUES (?, ?)", sorted(stats.items()))
    out.commit()
    print("indexing", flush=True)
    out.executescript(indexes(table))
    out.commit()
    out.close()
    print(f"done: {n} records, {stats['in']} within scope, {time.time() - t0:.0f}s; {os.path.getsize(out_path) / 1e9:.2f} GB")
    return n, stats["in"]


def main():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import institutions
    ap = argparse.ArgumentParser()
    ap.add_argument("inst")
    ap.add_argument("--records")
    ap.add_argument("--labels")
    ap.add_argument("--out")
    ap.add_argument("--all", action="store_true", help="keep every record, not only those within scope")
    a = ap.parse_args()
    p = institutions.get(a.inst)
    build(a.records or os.path.join(p["out"], f"{a.inst}-full.sqlite"),
          a.labels or os.path.join(p["out"], f"{a.inst}-labels.sqlite"),
          a.out or os.path.join(p["out"], f"{a.inst}-catalogue-in-scope.sqlite"), a.all, a.inst)
    return 0


if __name__ == "__main__":
    sys.exit(main())
