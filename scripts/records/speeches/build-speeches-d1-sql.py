"""Write a Lawmakers speech database (build-speeches-db.py) as SQL files that `wrangler d1 execute <db> --remote --file <file>`
loads, in order. For the owner-approved deployment only (LANDING.md); this script writes local files and touches no network
and no Cloudflare resource.

    python -E -X utf8 scripts/records/speeches/build-speeches-d1-sql.py --db <speeches-seanad.sqlite> --out <folder>
        [--database-name civgraph-speeches-seanad] [--rows-per-file 3000]

Files:
  0000-schema.sql         the tables (as the build wrote them), no indexes and no FTS yet
  0001-data-NNNN.sql ...  INSERT OR REPLACEs, a few thousand rows a file, every statement under D1's 100 KB limit; a speech
                          longer than that goes in as its first part and UPDATEs that append the rest (the REPLACE resets
                          the text first, so a file run twice leaves the same rows)
  0002-small.sql          speech_speakers, speech_parties, speech_years, speech_stats (INSERT OR REPLACE)
  0003-indexes.sql        the indexes (IF NOT EXISTS)
  0004-fts-0000.sql       the FTS5 index (external content), empty
  0004-fts-NNNN.sql ...   one statement each: INSERT INTO speeches_fts ... SELECT over a rowid range of about --fts-bytes of
                          text. One FTS5 'rebuild' over the whole table would be one statement over every speech (gigabytes
                          for the Dail), past what one D1 statement may take; a range is atomic, and the loader checks
                          speeches_fts_docsize over the range before it retries one (an FTS insert run twice would index
                          the speeches twice)
  manifest.json           the files in load order, with each file's kind, rows and (FTS) rowid range, for
                          load-speeches-d1.mjs (resumable, retries, logs rows written)
  load.ps1                the wrangler commands in order (not run; load-speeches-d1.mjs is the resumable way)
"""
import argparse, json, os, sys
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']

MAX_STATEMENT = 90_000  # bytes; D1 refuses a statement over 100 KB
PART = 20_000           # characters of a long text per statement: at most 80 KB, as UTF-8 is at most 4 bytes a character
SMALL = ("speech_speakers", "speech_parties", "speech_years", "speech_stats")


def lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--database-name", default="")
    ap.add_argument("--rows-per-file", type=int, default=3000)
    ap.add_argument("--fts-bytes", type=int, default=8_000_000, help="text bytes indexed per FTS statement")
    a = ap.parse_args()
    db = open_sqlite_handle(a.db, read_only=True)
    body = dict(db.execute("SELECT key, value FROM speech_stats")).get("body", "seanad")
    name = a.database_name or f"civgraph-speeches-{body}"
    os.makedirs(a.out, exist_ok=True)
    files = []
    manifest = []

    def write(fname, text, kind, **extra):
        with open(os.path.join(a.out, fname), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        files.append(fname)
        manifest.append({"file": fname, "kind": kind, **extra})

    master = db.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid").fetchall()
    tables = [sql for t, n, sql in master if t == "table" and not n.startswith("speeches_fts")]
    indexes = [sql for t, n, sql in master if t == "index"]
    fts = [sql for t, n, sql in master if t == "table" and n == "speeches_fts"]
    write("0000-schema.sql", "".join(s.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1) + ";\n" for s in tables), "schema")

    cols = [r[1] for r in db.execute("PRAGMA table_info(speeches)")]
    text_at = cols.index("text")
    head = f"INSERT OR REPLACE INTO speeches (rowid, {', '.join(cols)}) VALUES\n"
    part, out, stmt, size, rows_in_file, n, long_rows, updates = 1, [], [], len(head), 0, 0, 0, 0
    first_rowid = None

    def end_statement():
        nonlocal stmt, size
        if stmt:
            out.append(head + ",\n".join(stmt) + ";\n")
        stmt, size = [], len(head)

    def flush():
        nonlocal part, out, rows_in_file, first_rowid, file_updates
        end_statement()
        if out:
            write(f"0001-data-{part:04d}.sql", "".join(out), "data", rows=rows_in_file, updates=file_updates, rowids=[first_rowid, last_rowid])
            part += 1
        out, rows_in_file, first_rowid, file_updates = [], 0, None, 0

    file_updates, last_rowid = 0, None

    for r in db.execute(f"SELECT rowid, {', '.join(cols)} FROM speeches ORDER BY rowid"):
        r = list(r)
        if first_rowid is None:
            first_rowid = r[0]
        last_rowid = r[0]
        text = r[1 + text_at] or ""
        rest = []
        if len(text.encode("utf-8")) > PART:
            r[1 + text_at] = text[:PART]
            rest = [text[i:i + PART] for i in range(PART, len(text), PART)]
            long_rows += 1
        value = "(" + ", ".join(lit(v) for v in r) + ")"
        b = len(value.encode("utf-8"))
        if b + len(head) > MAX_STATEMENT:
            raise SystemExit(f"row {r[0]} is over the statement limit even cut")
        if size + b + 2 > MAX_STATEMENT:
            end_statement()
        stmt.append(value)
        size += b + 2
        if rest:
            end_statement()
            out.extend(f"UPDATE speeches SET text = text || {lit(p)} WHERE rowid = {r[0]};\n" for p in rest)
            updates += len(rest)
            file_updates += len(rest)
        n += 1
        rows_in_file += 1
        if rows_in_file >= a.rows_per_file:
            flush()
    flush()

    small = []
    for t in SMALL:
        tcols = [c[1] for c in db.execute(f"PRAGMA table_info({t})")]
        for row in db.execute(f"SELECT {', '.join(tcols)} FROM {t}"):
            small.append(f"INSERT OR REPLACE INTO {t} ({', '.join(tcols)}) VALUES ({', '.join(lit(v) for v in row)});\n")
    write("0002-small.sql", "".join(small), "small", rows=len(small))
    write("0003-indexes.sql", "".join(s.replace("INDEX ", "INDEX IF NOT EXISTS ", 1) + ";\n" for s in indexes), "indexes",
          rows=n * len(indexes))
    write("0004-fts-0000.sql", "".join(s.replace("CREATE VIRTUAL TABLE ", "CREATE VIRTUAL TABLE IF NOT EXISTS ", 1) + ";\n" for s in fts),
          "fts-create")

    # The FTS ranges: consecutive rowids holding about --fts-bytes of text each, one statement a file.
    fts_part, lo, hi, acc, count = 1, None, None, 0, 0

    def fts_flush():
        nonlocal fts_part, lo, acc, count
        if lo is None:
            return
        write(f"0004-fts-{fts_part:04d}.sql",
              f"INSERT INTO speeches_fts(rowid, text, facets) SELECT rowid, text, facets FROM speeches WHERE rowid BETWEEN {lo} AND {hi};\n",
              "fts", rows=count, rowids=[lo, hi], textBytes=acc)
        fts_part += 1
        lo, acc, count = None, 0, 0

    for rowid, nbytes in db.execute("SELECT rowid, length(CAST(text AS BLOB)) + length(facets) FROM speeches ORDER BY rowid"):
        if lo is None:
            lo = rowid
        hi = rowid
        acc += nbytes or 0
        count += 1
        if acc >= a.fts_bytes:
            fts_flush()
    fts_flush()

    load = [f"# Load the {body} speeches into D1 database '{name}' (owner approval first; LANDING.md).",
            f"# npx wrangler d1 create {name}    # then bind it in wrangler.toml as SPEECHES_{body.upper()}_DB",
            "$ErrorActionPreference = 'Stop'"]
    load += [f"npx wrangler d1 execute {name} --remote --file \"{f}\"" for f in files]
    load += [f"npx wrangler d1 execute {name} --remote --command \"SELECT COUNT(*) AS n FROM speeches\"   # expect {n}"]
    with open(os.path.join(a.out, "load.ps1"), "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(load) + "\n")
    with open(os.path.join(a.out, "manifest.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump({"database": name, "body": body, "speeches": n, "updates": updates, "files": manifest}, f, indent=1)
        f.write("\n")
    total = sum(os.path.getsize(os.path.join(a.out, x)) for x in files)
    print(f"done: {n:,} speeches ({long_rows:,} long, appended in {updates:,} parts) in {len(files):,} files, {total / 1e9:.2f} GB; load order in "
          f"{os.path.join(a.out, 'load.ps1')}")


if __name__ == "__main__":
    sys.exit(main())
