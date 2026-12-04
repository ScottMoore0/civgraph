"""Self-test of the library pipeline's pure parts (no network, no harvest data): python -I scripts/records/library/selftest.py

QUB's queries and local classes must come out exactly as the 20 Nov / 27 Nov 2026 pipeline had them.
"""
import os, sys, tempfile
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_app_db, build_db, combine, harvest, institutions, label, parse, scope_rules  # noqa: E402


def h(inst):
    x = harvest.H.__new__(harvest.H)
    x.p = institutions.get(inst)
    x.lo, x.hi, x.filt = x.p["id_lo"], x.p["id_hi"], x.p["filter"]
    return x


def app_db():
    """build_app_db.py on two tiny libraries: one title held by both, one by each; the holders' own fields kept."""
    assert institutions.record_url("qub", "99") == build_app_db.institutions.record_url("qub", "99")
    assert "context=L&vid=44QSUB_INST%3AQUB&lang=en" in institutions.record_url("qub", "991"), "the live /qub link"
    with tempfile.TemporaryDirectory() as d:
        paths = {}
        for inst, rows in (("qub", [("991", "History of Down", "B"), ("992", "Belfast poll book", "C")]),
                           ("ul", [("993", "The history of Down : UL", "G"), ("994", "Limerick rates", "D")])):
            path = os.path.join(d, f"{inst}.sqlite")
            db = open_sqlite_handle(path)
            db.executescript(build_db.schema(inst))
            db.executemany(build_db.insert(inst), [(i + 1, m, t, "Author", None, 1850, None, "Book", None, None, None, f"{inst} note",
                                                    "scopein", 1, tags, "r", "rules", "{}") for i, (m, t, tags) in enumerate(rows)])
            db.execute(f"INSERT INTO {inst}_stats VALUES ('all', 100)")
            db.commit()
            db.close()
            paths[inst] = path
        clusters = os.path.join(d, "c.sqlite")
        c = open_sqlite_handle(clusters)
        c.execute("CREATE TABLE lib(source, mms_id, work_key)")
        c.executemany("INSERT INTO lib VALUES (?,?,?)", [("qub", "991", "w1"), ("ul", "993", "w1"), ("qub", "992", "qub:992"), ("ul", "994", "ul:994")])
        c.commit()
        c.close()
        out = os.path.join(d, "app.sqlite")
        stats = build_app_db.build([("qub", paths["qub"]), ("ul", paths["ul"])], clusters, out)
        assert stats["works"] == 3 and stats["records"] == 4 and stats["works:multi"] == 1, stats
        db = open_sqlite_handle(out)
        w = db.execute("SELECT rowid, sources, sort_title, tags, facets FROM lib_work WHERE work_key='w1'").fetchone()
        assert w[1:] == ("qub ul", "History of Down", "BG", "scopein srcqub srcul tagb tagg"), w
        held = db.execute("SELECT source, title, tags FROM lib_rec WHERE work=? ORDER BY rowid", (w[0],)).fetchall()
        assert held == [("qub", "History of Down", "B"), ("ul", "The history of Down : UL", "G")], held
        assert db.execute("SELECT COUNT(*) FROM lib_work_fts WHERE lib_work_fts MATCH 'facets:srcul AND notes:qub'").fetchone()[0] == 1
        assert db.execute("SELECT catalogue_total FROM lib_source WHERE id='ul'").fetchone()[0] == 100
        db.close()


def main():
    q = h("qub")
    assert q.build_query(q.node("1900", "1900")) == "alma.main_pub_date=1900"
    assert q.build_query(q.node(undated=1)) == \
        "alma.mms_id>=991000000000000000 and alma.mms_id<991010000000000000 not alma.main_pub_date>=0000"
    assert q.root_check(3) == "alma.main_pub_date>=2001"
    u = h("ul")
    assert u.build_query(u.node("1900", "1900")) == "alma.is_linked=true and alma.main_pub_date=1900"
    assert u.build_query(u.node(undated=1)).endswith("not alma.main_pub_date>=0000")
    kids = u.split(u.node("1900", "1900"))
    assert kids[0]["ihi"] == kids[1]["ilo"]
    for inst in ("galway", "ul", "dcu"):
        assert institutions.get(inst)["filter"] == "alma.is_linked=true"
        assert institutions.record_url(inst, "991").count("alma991") == 1
    assert parse.isbn13("0-19-821745-3 (pbk.)") == "9780198217459"
    assert parse.isbn13("9780198217459") == "9780198217459"
    assert parse.norm_lccn(" 85-12345 ") == "85012345"
    assert combine.isbn13("0198217453") == "9780198217459"
    assert combine.head3("The History of the County Down [electronic resource]") == "history county down"
    assert combine.pages("xii, 345 p. : ill.") == 345
    assert label.kind("Irish (title 'Belfast'); title suggests G?: title 'war'") == "Irish ; title suggests G?: title"
    assert scope_rules.LOCAL["official_publications"] == r"^JZ[NP]" and scope_rules.LC_IRL.match("JZN123")
    scope_rules.configure(institutions.get("ul"))
    assert scope_rules.LOCAL["official_publications"] is None and not scope_rules.LC_IRL.match("JZN123")
    assert scope_rules.LC_IRL.match("DA990")
    scope_rules.configure(institutions.get("qub"))
    assert scope_rules.LC_IRL.match("JZP1") and scope_rules.LOCAL["pamphlet_volumes"] == [943]
    app_db()
    print("library pipeline selftest: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
