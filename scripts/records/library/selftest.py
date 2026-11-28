"""Self-test of the library pipeline's pure parts (no network, no harvest data): python -I scripts/records/library/selftest.py

QUB's queries and local classes must come out exactly as the 20 Nov / 27 Nov 2026 pipeline had them.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import combine, harvest, institutions, label, parse, scope_rules  # noqa: E402


def h(inst):
    x = harvest.H.__new__(harvest.H)
    x.p = institutions.get(inst)
    x.lo, x.hi, x.filt = x.p["id_lo"], x.p["id_hi"], x.p["filter"]
    return x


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
    print("library pipeline selftest: ok")
    return 0


if __name__ == "__main__":
    sys.exit(main())
