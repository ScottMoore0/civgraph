"""Write the Independent QUB Catalogue database (build-qub-db.py, records within Civgraph scope) as SQL files that
`wrangler d1 execute <db> --remote --file <file>` loads, in order. For the owner-approved deployment (LANDING.md); this
script only writes local files and touches no network and no Cloudflare resource.

    python -E -X utf8 scripts/records/qub/build-qub-d1-sql.py --db <qub-catalogue.sqlite> --out <folder> [--rows-per-file 4000]

Files:
  0000-schema.sql        the tables and indexes (qub, qub_stats), no FTS yet
  0001-data-NNN.sql ...  INSERTs into qub, a few thousand rows per file, every statement well under D1's 100 KB limit
  0002-stats.sql         qub_stats
  0003-fts.sql           the FTS5 index (external content, as PRONI's) and its rebuild from qub
  load.ps1               the wrangler commands in order (not run)
"""
import argparse, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "library"))
import d1_sql  # noqa: E402

SCHEMA = """CREATE TABLE IF NOT EXISTS qub (mms_id TEXT NOT NULL, title TEXT, author TEXT, imprint TEXT, year INTEGER, date_text TEXT,
  format TEXT, language TEXT, shelf TEXT, subjects TEXT, notes TEXT, facets TEXT, scope INTEGER NOT NULL, tags TEXT, scope_reason TEXT,
  scope_method TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS qub_stats (key TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS qub_mms ON qub(mms_id);
CREATE INDEX IF NOT EXISTS qub_year ON qub(year, mms_id);
CREATE INDEX IF NOT EXISTS qub_title ON qub(title);
"""
FTS = """CREATE VIRTUAL TABLE IF NOT EXISTS qub_fts USING fts5(title, author, subjects, notes, facets, content='qub', content_rowid='rowid',
  prefix='2 3', tokenize='unicode61 remove_diacritics 2');
INSERT INTO qub_fts(qub_fts) VALUES('rebuild');
"""
COLS = ["rowid", "mms_id", "title", "author", "imprint", "year", "date_text", "format", "language", "shelf", "subjects", "notes",
        "facets", "scope", "tags", "scope_reason", "scope_method", "detail"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--db", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--rows-per-file", type=int, default=4000)
    ap.add_argument("--database-name", default="qub-catalogue")
    a = ap.parse_args()
    # Since 28 Nov 2026 the writer is scripts/records/library/d1_sql.py (it also writes the combined libraries
    # catalogue); given QUB's schema it writes the same files as before.
    d1_sql.write(a.db, a.out, schema=SCHEMA, fts=FTS, tables=[("qub", COLS)], stats_table="qub_stats", count_table="qub",
                 database_name=a.database_name, title="Independent QUB Catalogue", binding="QUB_DB", rows_per_file=a.rows_per_file)


if __name__ == "__main__":
    sys.exit(main())
