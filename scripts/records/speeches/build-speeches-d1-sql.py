"""Write a Lawmakers speech database (build-speeches-db.py) as SQL files that `wrangler d1 execute <db> --remote --file <file>`
loads, in order. For the owner-approved deployment only (LANDING.md); this script writes local files and touches no network
and no Cloudflare resource.

    python -E -X utf8 scripts/records/speeches/build-speeches-d1-sql.py --db <speeches-seanad.sqlite> --out <folder>
        [--database-name civgraph-speeches-seanad] [--rows-per-file 3000]

Files:
  0000-schema.sql         the tables (as the build wrote them), no indexes and no FTS yet
  0001-data-NNNN.sql ...  INSERTs, a few thousand rows a file, every statement under D1's 100 KB limit; a speech longer than
                          that goes in as its first part and UPDATEs that append the rest
  0002-small.sql          speech_speakers, speech_parties, speech_years, speech_stats
  0003-indexes.sql        the indexes
  0004-fts.sql            the FTS5 index (external content) and its rebuild from speeches
  load.ps1                the wrangler commands in order (not run)
"""
import argparse, os, sqlite3, sys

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
    a = ap.parse_args()
    db = sqlite3.connect(f"file:{a.db}?mode=ro", uri=True)
    body = dict(db.execute("SELECT key, value FROM speech_stats")).get("body", "seanad")
    name = a.database_name or f"civgraph-speeches-{body}"
    os.makedirs(a.out, exist_ok=True)
    files = []

    def write(fname, text):
        with open(os.path.join(a.out, fname), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        files.append(fname)

    master = db.execute("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY rowid").fetchall()
    tables = [sql for t, n, sql in master if t == "table" and not n.startswith("speeches_fts")]
    indexes = [sql for t, n, sql in master if t == "index"]
    fts = [sql for t, n, sql in master if t == "table" and n == "speeches_fts"]
    write("0000-schema.sql", "".join(s.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1) + ";\n" for s in tables))

    cols = [r[1] for r in db.execute("PRAGMA table_info(speeches)")]
    text_at = cols.index("text")
    head = f"INSERT INTO speeches (rowid, {', '.join(cols)}) VALUES\n"
    part, out, stmt, size, rows_in_file, n, long_rows = 1, [], [], len(head), 0, 0, 0

    def end_statement():
        nonlocal stmt, size
        if stmt:
            out.append(head + ",\n".join(stmt) + ";\n")
        stmt, size = [], len(head)

    def flush():
        nonlocal part, out, rows_in_file
        end_statement()
        if out:
            write(f"0001-data-{part:04d}.sql", "".join(out))
            part += 1
        out, rows_in_file = [], 0

    for r in db.execute(f"SELECT rowid, {', '.join(cols)} FROM speeches ORDER BY rowid"):
        r = list(r)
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
        n += 1
        rows_in_file += 1
        if rows_in_file >= a.rows_per_file:
            flush()
    flush()

    small = []
    for t in SMALL:
        tcols = [c[1] for c in db.execute(f"PRAGMA table_info({t})")]
        for row in db.execute(f"SELECT {', '.join(tcols)} FROM {t}"):
            small.append(f"INSERT INTO {t} ({', '.join(tcols)}) VALUES ({', '.join(lit(v) for v in row)});\n")
    write("0002-small.sql", "".join(small))
    write("0003-indexes.sql", "".join(s + ";\n" for s in indexes))
    write("0004-fts.sql", "".join(s + ";\n" for s in fts) + "INSERT INTO speeches_fts(speeches_fts) VALUES('rebuild');\n")

    load = [f"# Load the {body} speeches into D1 database '{name}' (owner approval first; LANDING.md).",
            f"# npx wrangler d1 create {name}    # then bind it in wrangler.toml as SPEECHES_{body.upper()}_DB",
            "$ErrorActionPreference = 'Stop'"]
    load += [f"npx wrangler d1 execute {name} --remote --file \"{f}\"" for f in files]
    load += [f"npx wrangler d1 execute {name} --remote --command \"SELECT COUNT(*) AS n FROM speeches\"   # expect {n}"]
    with open(os.path.join(a.out, "load.ps1"), "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(load) + "\n")
    total = sum(os.path.getsize(os.path.join(a.out, x)) for x in files)
    print(f"done: {n:,} speeches ({long_rows:,} long, appended in parts) in {len(files):,} files, {total / 1e9:.2f} GB; load order in "
          f"{os.path.join(a.out, 'load.ps1')}")


if __name__ == "__main__":
    sys.exit(main())
