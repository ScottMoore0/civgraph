"""Write the whole QUB Library catalogue harvest as one gzipped CSV (the Internet Archive item
civgraph-qub-library-catalogue-csv; owner-approved 27 Nov 2026), with each record's link to its record in QUB's catalogue
(the condition of QUB's metadata reuse policy) and Civgraph's scope label.

    python -E -X utf8 scripts/records/qub/export-qub-csv.py --records <qub-full.sqlite> --labels <labels.sqlite> --out <file.csv.gz>

One row per record, in MMS ID order. Lists inside a cell are joined with " | ". UTF-8, RFC 4180 quoting, CRLF.
Nothing here touches the network.
"""
import argparse, os, sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "library"))
import export_csv  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--records", required=True)
    ap.add_argument("--labels", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--columns-out", help="also write the column list (name, source) as text")
    a = ap.parse_args()
    # Since 28 Nov 2026 the writer is scripts/records/library/export_csv.py (any library, and the combined catalogue);
    # for "qub" it writes the same columns, links and rows as before.
    export_csv.export_catalogue("qub", a.records, a.labels, a.out, a.columns_out)


if __name__ == "__main__":
    sys.exit(main())
