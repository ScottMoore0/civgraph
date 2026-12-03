"""Write a library catalogue as one gzipped CSV: generalised 28 Nov 2026 from scripts/records/qub/export-qub-csv.py
(the Internet Archive item civgraph-qub-library-catalogue-csv; that script now calls export_catalogue() for "qub", so
its file is unchanged), for any institution, and for the combined libraries catalogue.

    python -I -X utf8 scripts/records/library/export_csv.py catalogue <inst> --records <inst-full.sqlite> --labels <inst-labels.sqlite> --out <file.csv.gz>
    python -I -X utf8 scripts/records/library/export_csv.py combined --db <library-catalogue.sqlite> --out <file.csv.gz>

catalogue: one row per record of the library's whole harvest, in MMS ID order, each with its link to its record in the
library's own catalogue (QUB's reuse condition, and the courtesy for the others) and Civgraph's scope label.
combined: one row per library record of the combined app (within Civgraph scope only), by work and then in "Held by"
order, each with its work key, the libraries that hold the work and the link to the library's own record.

Lists inside a cell are joined with " | ". UTF-8, RFC 4180 quoting, CRLF. Nothing here touches the network; nothing
is uploaded (an upload is the owner's decision).
"""
import argparse, csv, gzip, io, json, os, sys, time
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
from urllib.parse import quote

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import institutions  # noqa: E402


def columns(inst):
    """The catalogue CSV's columns (name, source). QUB's names and wording are the published item's."""
    p = institutions.INSTITUTIONS[inst]
    qub = inst == "qub"
    who = "QUB" if qub else p["short"]
    return [
        ("mms_id", f"{who}'s Alma record id (MMS ID)"),
        ("qub_catalogue_url" if qub else "catalogue_url",
         "the record in QUB Library's catalogue (Primo)" if qub else f"the record in {p['library']}'s catalogue (Primo)"),
        ("title", "MARC 245 $a$b$f$g$k$n$p$s"),
        ("statement_of_responsibility", "245 $c"),
        ("uniform_title", "130/240"),
        ("variant_titles", "246"),
        ("author", "100/110/111"),
        ("other_names", "700/710/711 (with relator, when given)"),
        ("edition", "250"),
        ("imprint", "264 (second indicator 1) or 260 $a$b$c"),
        ("place_of_publication", "264/260 $a"),
        ("publisher", "264/260 $b"),
        ("date_of_publication", "264/260 $c"),
        ("date1", "008/07-10"),
        ("year", "008 date 1 as a number, when it is one"),
        ("country_of_publication", "008/15-17 (MARC country code)"),
        ("language", "008/35-37 (MARC language code)"),
        ("record_type", "leader/06"),
        ("bibliographic_level", "leader/07"),
        ("extent", "300"),
        ("series", "490/830/440/800/810/811"),
        ("notes", "500 (first six)"),
        ("summary", "520"),
        ("contents", "505"),
        ("subjects", "600/610/611/630/648/650/651/655/653/690/691, subdivisions joined with --"),
        ("geographic_area_codes", "043"),
        ("isbn", "020"),
        ("issn", "022"),
        ("oclc_numbers", "035 (OCoLC)"),
        ("cataloguing_source", "040 $a$c$d"),
        ("lc_class", "050"),
        ("local_class", f"090 ({who}'s shelf class)"),
        ("dewey_class", "082"),
        ("government_document_number", "086"),
        ("shelf_mark", "090 $a$k or 099"),
        ("holdings", f"{who} holdings at harvest time: library / location / call number / availability"),
        ("online_links", "856 $u and Alma electronic portfolios (AVE)"),
        ("civgraph_scope", "Civgraph's label: Within Civgraph scope / Outside of Civgraph scope"),
        ("civgraph_topics", "Civgraph's topic tags A-H (see README)"),
        ("civgraph_scope_reason", "why the record has its label (rules, or a reviewer's note)"),
        ("civgraph_scope_method", "rules / review / rules+review-default"),
    ]


COMBINED_COLUMNS = [
    ("library", "the library that holds this record (lib_source id: qub, galway, ul, dcu)"),
    ("mms_id", "the library's Alma record id (MMS ID)"),
    ("catalogue_url", "the record in the library's own catalogue"),
    ("work_key", "the work this record belongs to: records of one publication held by several libraries share it"),
    ("held_by", "the libraries holding the work, in Held by order"),
    ("title", "MARC 245"), ("author", "100/110/111"), ("imprint", "264/260"), ("year", "008 date 1"),
    ("format", "material type (leader/06-07), with (online) when it has online links"), ("language", "008/35-37, named"),
    ("shelf_mark", "090 $a$k or 099"), ("subjects", "6XX"),
    ("civgraph_topics", "Civgraph's topic tags A-H"), ("civgraph_scope_reason", "why the record is within Civgraph scope"),
    ("civgraph_scope_method", "rules / review / rules+review-default / rules+qub-review-default"),
]


def joined(v):
    return " | ".join(x for x in (v or []) if x)


def open_csv(path):
    gz = gzip.open(path, "wb", compresslevel=9)
    f = io.TextIOWrapper(gz, encoding="utf-8", newline="")
    return gz, f, csv.writer(f, lineterminator="\r\n")


def close_csv(gz, f):
    f.flush()
    f.detach()
    gz.close()


def write_columns(path, cols):
    if path:
        with open(path, "w", encoding="utf-8") as c:
            c.write("\n".join(f"{name:<28} {src_}" for name, src_ in cols) + "\n")


def export_catalogue(inst, records, labels_path, out, columns_out=None):
    """The library's whole harvest; returns the rows written."""
    profile = institutions.INSTITUTIONS[inst]
    src = open_sqlite_handle(records, read_only=True)
    lab = open_sqlite_handle(labels_path, read_only=True)
    labels = {m: (l, t or "", r or "", meth or "") for m, l, t, r, meth in lab.execute("SELECT mms_id, label, tags, reason, method FROM labels")}
    cols = columns(inst)
    t0 = time.time()
    n = 0
    gz, f, w = open_csv(out)
    w.writerow([c for c, _ in cols])
    q = ("SELECT mms_id, title, author, other_names, imprint, pub_place, publisher, date_imprint, date1, pub_year, country, "
         "language, rec_type, bib_level, shelf_mark, lc090, ddc, gov086, subjects, geo043, series, summary, contents, detail "
         "FROM rec ORDER BY mms_id")
    for (mms, title, author, others, imprint, place, pub, dimp, d1, year, country, lang, rtype, blevel, shelf, lc090,
         ddc, gov086, subjects, geo043, series, summary, contents, detail) in src.execute(q):
        try:
            d = json.loads(detail or "{}")
        except ValueError:
            d = {}
        label, tags, reason, method = labels.get(mms, ("Outside of Civgraph scope", "", "", ""))
        holdings = [" / ".join(x for x in (h.get("library"), h.get("location"), h.get("call"), h.get("availability")) if x)
                    for h in d.get("holdings") or []]
        online = [o.get("url") for o in d.get("online") or [] if o.get("url")]
        other = [(o.get("name") + (f" ({o['role']})" if o.get("role") else "")) for o in d.get("others") or [] if o.get("name")]
        w.writerow([
            mms, profile["primo"].format(mms=quote(mms)), title, d.get("resp"), d.get("uniform"), joined(d.get("variant")), author,
            joined(other) or others, d.get("edition"), imprint, place, pub, dimp, d1, year, country, lang, rtype, blevel,
            d.get("extent"), series, joined(d.get("notes")), summary, contents, subjects, geo043, joined(d.get("isbn")),
            joined(d.get("issn")), joined(d.get("oclc")), d.get("catSource"), d.get("lc050"), lc090, ddc, gov086, shelf,
            joined(holdings), joined(online), label, " ".join(tags), reason, method,
        ])
        n += 1
        if n % 200000 == 0:
            print(f"{n} rows {time.time() - t0:.0f}s", flush=True)
    close_csv(gz, f)
    write_columns(columns_out, cols)
    print(f"done: {n} rows, {time.time() - t0:.0f}s")
    return n


def export_combined(db_path, out, columns_out=None):
    """The combined app's records (build_app_db.py); returns the rows written."""
    db = open_sqlite_handle(db_path, read_only=True)
    t0 = time.time()
    n = 0
    gz, f, w = open_csv(out)
    w.writerow([c for c, _ in COMBINED_COLUMNS])
    q = ("SELECT r.source, r.mms_id, r.holding_url, w.work_key, w.sources, r.title, r.author, r.imprint, r.year, r.format, "
         "r.language, r.shelf, r.subjects, r.tags, r.scope_reason, r.scope_method "
         "FROM lib_rec r JOIN lib_work w ON w.rowid = r.work JOIN lib_source s ON s.id = r.source ORDER BY r.work, s.position, r.mms_id")
    for row in db.execute(q):
        row = list(row)
        row[4] = " ".join(row[4].split())  # the holders, space-separated in Held by order
        row[13] = " ".join(row[13] or "")
        w.writerow(row)
        n += 1
    close_csv(gz, f)
    write_columns(columns_out, COMBINED_COLUMNS)
    print(f"done: {n} rows, {time.time() - t0:.0f}s")
    return n


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="mode", required=True)
    c = sub.add_parser("catalogue", help="one library's whole harvest")
    c.add_argument("inst")
    c.add_argument("--records", required=True)
    c.add_argument("--labels", required=True)
    c.add_argument("--out", required=True)
    c.add_argument("--columns-out", help="also write the column list (name, source) as text")
    m = sub.add_parser("combined", help="the combined app's records")
    m.add_argument("--db", required=True)
    m.add_argument("--out", required=True)
    m.add_argument("--columns-out")
    a = ap.parse_args()
    if a.mode == "catalogue":
        export_catalogue(a.inst, a.records, a.labels, a.out, a.columns_out)
    else:
        export_combined(a.db, a.out, a.columns_out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
