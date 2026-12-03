"""Label one institution's parsed records Within / Outside Civgraph scope (QUB's owner-approved scope of 27 Nov 2026).

    python -I -X utf8 label.py <inst> [--records <inst-full.sqlite>] [--out <inst-labels.sqlite>] [--compare-qub-rules <rules.sqlite>]

The same method as QUB, minus the manual review for now:
  1. scope_rules.label(): band in / out / mid, tags A-H and a reason (configured with the institution's local classes);
  2. a mid-band record takes the default of its reason kind from QUB's reviewed sample (qub-mid-defaults.json);
     QUB had its mid band judged by Claude subagents; the same review can be run here later and would replace these;
  3. vendor exclusions (owner's brief, 28 Nov 2026): a Community Zone / vendor record (cz) and an online-only record
     (online_only: no physical holding, vendor terms likely) are Outside, method 'vendor-excluded' / 'online-excluded',
     whatever the rules said (the rules' verdict is kept in rule_band so the owner can reverse it).

labels(mms_id, label, tags, reason, method, rule_band): the QUB labels table, plus nothing else.
--compare-qub-rules: for QUB only, check that these rules give the same band/tags/reason as the 27 Nov 2026 rules.sqlite.
"""
import collections, json, os, re, sys, time
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
_STORAGE = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))
open_sqlite_handle, SqliteRow = _STORAGE['open_sqlite_handle'], _STORAGE['Row']
from multiprocessing import Pool
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import institutions  # noqa: E402

IN, OUT = "Within Civgraph scope", "Outside of Civgraph scope"
Q = ("SELECT mms_id,title,author,other_names,pub_place,country,lc090,lc050,subjects,geo_subjects,geo043,series,"
     "json_extract(detail,'$.uniform') AS detail_uniform, cz, online_only FROM rec WHERE rowid BETWEEN ? AND ?")


def kind(reason):
    """finalise.py's kind(): the first two parts of a reason, quoted text, brackets and numbers removed."""
    k = ";".join(reason.split(";")[:2])
    k = re.sub(r"'[^']*'|\([^)]*\)|[0-9]+", "", k)
    return re.sub(r"\s+", " ", k)[:70].strip()


def work(args):
    inst, src_path, rng = args
    import scope_rules as S
    S.configure(institutions.get(inst))
    src = open_sqlite_handle(src_path, read_only=True)
    src.row_factory = SqliteRow
    out = []
    for r in src.execute(Q, rng):
        band, tags, reason = S.label(r)
        out.append((r["mms_id"], band, "".join(tags), reason[:400], r["cz"] or 0, r["online_only"] or 0))
    return out


def main():
    inst = sys.argv[1]
    p = institutions.get(inst)
    arg = lambda k, d=None: sys.argv[sys.argv.index(k) + 1] if k in sys.argv else d
    src_path = arg("--records", os.path.join(p["out"], f"{inst}-full.sqlite"))
    out_path = arg("--out", os.path.join(p["out"], f"{inst}-labels.sqlite"))
    defaults = json.load(open(os.path.join(HERE, "qub-mid-defaults.json"), encoding="utf-8"))["kinds"]
    src = open_sqlite_handle(src_path, read_only=True)
    lo, hi = src.execute("SELECT MIN(rowid), MAX(rowid) FROM rec").fetchone()
    step = 20000
    jobs = [(inst, src_path, (a, min(a + step - 1, hi))) for a in range(lo, hi + 1, step)]
    t0 = time.time()
    rows = []
    with Pool(max(2, (os.cpu_count() or 4) // 2)) as pool:
        for part in pool.imap_unordered(work, jobs):
            rows += part
    if "--compare-qub-rules" in sys.argv:
        ref = open_sqlite_handle(arg('--compare-qub-rules'), read_only=True)
        diff = same = 0
        for m, band, tags, reason, _cz, _ol in rows:
            r = ref.execute("SELECT band, tags, reason FROM rules WHERE mms_id=?", (m,)).fetchone()
            if r is None:
                continue
            if tuple(r) == (band, tags, reason):
                same += 1
            else:
                diff += 1
                if diff <= 10:
                    print("DIFF", m, r, (band, tags, reason))
        print(f"compare with QUB rules.sqlite: {same} same, {diff} different")
        return 0 if diff == 0 else 1
    if os.path.exists(out_path):
        os.remove(out_path)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    out = open_sqlite_handle(out_path)
    out.execute("CREATE TABLE labels(mms_id TEXT PRIMARY KEY, label TEXT NOT NULL, tags TEXT, reason TEXT, method TEXT, rule_band TEXT)")
    cnt, meth, tagc = collections.Counter(), collections.Counter(), collections.Counter()
    dropped = collections.Counter()
    batch = []
    for m, band, tags, reason, cz, online in rows:
        if band == "in":
            lab, t, why, how = "in", tags, reason, "rules"
        elif band == "out":
            lab, t, why, how = "out", "", reason, "rules"
        else:
            d = defaults.get(kind(reason), {}).get("default", "out")
            lab, t = d, (tags if d == "in" else "")
            why, how = f"{reason} (possible; band default '{d}' from QUB's reviewed sample of its kind)", "rules+qub-review-default"
        if lab == "in" and not t:
            t = "G" if "history" in why.lower() else "B"
        if cz or online:
            if lab == "in":
                dropped["cz" if cz else "online"] += 1
            how = "vendor-excluded" if cz else "online-excluded"
            why = (f"left out: {'Community Zone / vendor record' if cz else 'online-only resource record'} (vendor terms; "
                   f"owner's brief 28 Nov 2026). Rules said {lab}: {why}")
            lab, t = "out", ""
        batch.append((m, IN if lab == "in" else OUT, t, why[:500], how, band))
        cnt[lab] += 1
        meth[(how, lab)] += 1
        for x in (t if lab == "in" else ""):
            tagc[x] += 1
    out.executemany("INSERT INTO labels VALUES(?,?,?,?,?,?)", batch)
    out.execute("CREATE INDEX labels_label ON labels(label)")
    out.commit()
    summary = {"inst": inst, "records": len(rows), "within": cnt["in"], "outside": cnt["out"],
               "by_method": {f"{a}:{b}": n for (a, b), n in sorted(meth.items())}, "tags": dict(sorted(tagc.items())),
               "rules_in_but_left_out": dict(dropped), "seconds": round(time.time() - t0)}
    json.dump(summary, open(out_path.replace(".sqlite", "-summary.json"), "w", encoding="utf-8"), indent=1)
    print(json.dumps(summary, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
