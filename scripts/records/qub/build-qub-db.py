"""Build the Independent QUB Catalogue's database (the QUB_DB schema; packages/api/src/queries/qub.js).

    python -E -X utf8 scripts/records/qub/build-qub-db.py --records <qub-full.sqlite> --labels <labels.sqlite> --out <qub-catalogue.sqlite> [--all]

By default the database holds only the records within Civgraph's scope (owner, 27 Nov 2026: the live app holds the
in-scope records; the whole catalogue is on the Internet Archive, scripts/records/qub/export-qub-csv.py). --all keeps
every record (out-of-scope ones with their identifying fields only).

Inputs are PRIVATE intake (the QUB harvest parsed by the intake's parse_full.py, and the Civgraph scope labels);
the output is a local SQLite file the local server reads (scripts/dev/qub-server.mjs). It is D1-compatible (plain
tables and an external-content FTS5 index, as PRONI's), and scripts/records/qub/build-qub-d1-sql.py writes it out as
SQL files for `wrangler d1 execute` once the owner approves a D1 database (LANDING.md). Nothing here touches the network.

Tables:
  qub        one row per record: display columns, scope (1 within Civgraph scope / 0 outside), tags ('ABG'),
             the scope reason and method, and the detail JSON the record page reads
  qub_fts    FTS5 with external content (qub) over title, author, subjects, notes (series, notes, summary,
             contents, other names, uniform title) and facets ('scopein'/'scopeout', 'taga'..'tagh')
  qub_stats  the whole catalogue's figures: all, in, out, tag:A..tag:H (in scope), whatever this file holds

Since 28 Nov 2026 the build itself lives in scripts/records/library/build_db.py, which serves every library catalogue;
this script calls it with the table name "qub", so its output is unchanged.
"""
import argparse, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "library"))
import build_db  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--records", required=True)
    ap.add_argument("--labels", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--all", action="store_true", help="keep every record, not only those within scope")
    a = ap.parse_args()
    build_db.build(a.records, a.labels, a.out, a.all, "qub")


if __name__ == "__main__":
    sys.exit(main())
