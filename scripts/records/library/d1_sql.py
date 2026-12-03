"""Write a library catalogue database as SQL files that `wrangler d1 execute <db> --remote --file <file>` loads, in
order: generalised 28 Nov 2026 from scripts/records/qub/build-qub-d1-sql.py (which now calls write() with QUB's
schema, so its files are unchanged) for the combined libraries catalogue (build_app_db.py --sql-out). Only writes
local files: no network, no Cloudflare resource.

Files:
  0000-schema.sql        the tables and indexes, no FTS yet
  0001-data-NNN.sql ...  INSERTs, table by table in the order given, a few thousand rows per file, every statement
                         well under D1's 100 KB limit (a file holds one table's rows)
  0002-stats.sql         the figures table
  0003-fts.sql           the FTS5 index (external content) and its rebuild
  load.ps1               the wrangler commands in order (not run)
"""
import os
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']

MAX_STATEMENT = 90_000  # bytes; D1 refuses a statement over 100 KB


def lit(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


def write(db_path, out, *, schema, fts, tables, stats_table, count_table, database_name, title, binding, rows_per_file=4000):
    """Write the files; returns (rows of count_table, files, bytes).

    tables: [(table, [columns, rowid first])] in load order; stats_table: (key, n) rows, written one INSERT OR REPLACE a
    line; count_table: the table load.ps1 counts at the end."""
    os.makedirs(out, exist_ok=True)
    db = open_sqlite_handle(db_path, read_only=True)
    files = []

    def put(name, text):
        with open(os.path.join(out, name), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)
        files.append(name)

    put("0000-schema.sql", schema)
    part = 1
    counts = {}
    for table, cols in tables:
        head = f"INSERT INTO {table} ({', '.join(cols)}) VALUES\n"
        rows = []

        def flush():
            nonlocal part, rows
            if not rows:
                return
            chunks, stmt, size = [], [], len(head)
            for r in rows:
                if stmt and size + len(r) + 2 > MAX_STATEMENT:
                    chunks.append(head + ",\n".join(stmt) + ";\n")
                    stmt, size = [], len(head)
                stmt.append(r)
                size += len(r) + 2
            if stmt:
                chunks.append(head + ",\n".join(stmt) + ";\n")
            put(f"0001-data-{part:03d}.sql", "".join(chunks))
            part += 1
            rows = []

        n = 0
        for r in db.execute(f"SELECT {', '.join(cols)} FROM {table} ORDER BY rowid"):
            value = "(" + ", ".join(lit(v) for v in r) + ")"
            if len(head) + len(value) > MAX_STATEMENT:
                raise SystemExit(f"{table} row {r[0]} alone is over the statement limit")
            rows.append(value)
            n += 1
            if len(rows) >= rows_per_file:
                flush()
        flush()
        counts[table] = n
    stats = db.execute(f"SELECT key, n FROM {stats_table} ORDER BY key").fetchall()
    put("0002-stats.sql", "".join(f"INSERT OR REPLACE INTO {stats_table} (key, n) VALUES ({lit(k)}, {v});\n" for k, v in stats))
    db.close()
    put("0003-fts.sql", fts)
    load = [f"# Load the {title} into D1 database '{database_name}' (owner approval first).",
            f"# npx wrangler d1 create {database_name}    # then add the [[d1_databases]] binding {binding} to wrangler.toml",
            "$ErrorActionPreference = 'Stop'"]
    load += [f"npx wrangler d1 execute {database_name} --remote --file \"{name}\"" for name in files]
    load += [f"npx wrangler d1 execute {database_name} --remote --command \"SELECT COUNT(*) AS n FROM {count_table}\"   # expect {counts.get(count_table, 0)}"]
    with open(os.path.join(out, "load.ps1"), "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(load) + "\n")
    size = sum(os.path.getsize(os.path.join(out, x)) for x in files)
    print(f"done: {counts.get(count_table, 0)} rows in {len(files)} files, {size / 1e6:.1f} MB; load order in {os.path.join(out, 'load.ps1')}")
    return counts.get(count_table, 0), files, size
