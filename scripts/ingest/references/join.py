"""Join the printed references to the Crossref/OpenAlex lists of the same paper: two views of one citation. usage: join.py <references.sqlite> <snapshot of the services' tables>"""
import sys, os, difflib; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_STORAGE = __import__('runpy').run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'packages', 'storage', 'src', 'sqlite.py'))
open_sqlite_handle = _STORAGE['open_sqlite_handle']
from collections import defaultdict, Counter
from refs_norm import norm, main, surname
db = open_sqlite_handle(sys.argv[1]); sv = open_sqlite_handle(sys.argv[2], read_only=True)
db.executescript("pragma synchronous=off; drop table if exists service_match; create table service_match(ref_id int, service text, service_ref_id int, basis text, certainty text)")
P = {d.lower(): p for p, d in db.execute("select paper,doi from papers where doi is not null")}
S = defaultdict(list)
for i, d, s, y, a, t, doi, pr in sv.execute("select id,citing_doi,service,year,author,title,doi,printed from refs"):
    if (d or "").lower() in P: S[d.lower()].append((i, s, (y or "")[:4], surname(a), norm(t), (doi or "").lower(), norm(pr)))
n = Counter(); rows = []
for d, L in S.items():
    O = [(i, (y or "")[:4], surname(a), norm(t), (x or "").lower(), norm(pr)) for i, y, a, t, x, pr in db.execute("select id,p_year,p_authors,p_title,p_doi,printed from refs where paper=? and refers_to is null", (P[d],))]
    if not O: n["papers with a service list, none of ours"] += 1; continue
    n["papers joined"] += 1
    ALL = [(i, x, set(x.split())) for i, x in ((i, norm(pr)) for i, pr in db.execute("select id,printed from refs where paper=?", (P[d],))) if len(x) >= 12]
    for i, s, y, a, t, doi, pr in L:
        n[s] += 1; hit = None
        for basis, cert, f in (("same DOI", "certain", lambda o: doi and o[4] == doi),
            ("same title and year", "certain", lambda o: t and len(t) > 9 and y and o[1] == y and (o[3] == t or main(o[3]) == main(t))),
            ("the service's title stands in the printed words, same year", "certain", lambda o: t and len(t) > 14 and y and y in o[5] and t[:60] in o[5]),
            ("the service gives no year; its title and author stand in the printed words", "likely", lambda o: not y and a and t and len(t) > 14 and t[:60] in o[5] and a.split()[-1] in o[5].split()),
            ("same author and year, title alike", "likely", lambda o: a and y and o[1] == y and o[2] == a and t and o[3] and difflib.SequenceMatcher(None, o[3][:80], t[:80]).ratio() > .7),
            ("same author and year in the printed words, only one such", "possible", None)):
            c = [o for o in O if f(o)] if f else [o for o in O if a and y and y in o[5].split() and a.split()[-1] in o[5].split()]
            if c and (f or len(c) == 1): hit = (c[0][0], basis, cert); break
        if not hit and len(pr) >= 12:                              # the service gave only the printed line (sometimes a whole note)
            c = [o for o in ALL if (len(o[1]) >= 15 and o[1] in pr) or pr in o[1]]
            if c: hit = (max(c, key=lambda o: len(o[1]))[0], "the same printed words", "certain")
            else:
                w = set(pr.split()); b = max(((len(w & o[2]) / min(len(w), len(o[2])), len(w & o[2]), o[0]) for o in ALL if len(o[2]) >= 4), default=(0, 0, 0))
                if len(w) >= 4 and b[0] >= .8 and b[1] >= 4: hit = (b[2], "four fifths of the printed words alike", "likely")
        if s == "crossref" and not (y or a or t or doi):
            n["crossref, printed line only"] += 1; n["crossref, printed line only, matched"] += bool(hit); n["crossref, printed line only, too short to compare (ibid. and the like)"] += len(pr) < 12
        if hit: rows.append((hit[0], s, i, hit[1], hit[2])); n[s + " matched"] += 1; n[s + ": " + hit[2]] += 1
db.executemany("insert into service_match values(?,?,?,?,?)", rows); db.executescript("create index sm on service_match(ref_id)"); db.commit(); print(dict(n))
# ---------- both views together: how many of our papers cite a work, by print, by the services, by either
mine = dict(db.execute("select work_key,family from works where family is not null")); mine.update({a: mine[b] for a, b in db.execute("select work_key,same_as from work_alias") if b in mine})
al = dict(sv.execute("select work_key,same_as from alias")); G = {p: g or p for p, g in db.execute("select paper,same_pages_as from papers")}
theirs = dict(sv.execute("select work_key,family from family_member")); lg = dict(sv.execute("select doi,list_group from papers where list_group is not null"))
U = defaultdict(set)                                              # their work -> papers (an identical chapter list counts once)
seen = {}
for d, k in sv.execute("select citing_doi,work_key from refs where work_key is not null"):
    k = al.get(k, k); p = P.get((d or "").lower())
    if not p: continue
    g = lg.get(d); p = seen.setdefault(g, p) if g else p; U[k].add(G.get(p, p))
vote = defaultdict(Counter)
for k in U:
    if k in mine and k in theirs: vote[theirs[k]][mine[k]] += len(U[k])
toF = {t: c.most_common(1)[0][0] for t, c in vote.items()}
S2 = defaultdict(set)
for k, ps in U.items():
    f = mine.get(k) or toF.get(theirs.get(k))
    if f: S2[f] |= ps
O2 = defaultdict(set)
for f, p in db.execute("select w.family, r.paper from refs r left join work_alias a on a.work_key=r.work_key join works w on w.work_key=coalesce(a.same_as,r.work_key) where w.family is not null"): O2[f].add(G.get(p, p))
for f, p in db.execute("select w.family, r.paper from chapter_in_book c join refs r on r.id=c.ref_id left join work_alias a on a.work_key=c.work_key join works w on w.work_key=coalesce(a.same_as,c.work_key) where w.family is not null"): O2[f].add(G.get(p, p))   # a chapter cited is its book cited
db.executescript("drop table if exists families_both; create table families_both(family text primary key, by_print int, by_services int, by_either int)")
db.executemany("insert into families_both values(?,?,?,?)", ((f, len(O2[f]), len(S2.get(f, ())), len(O2[f] | S2.get(f, set()))) for f in O2)); db.commit()
print("families in both views", sum(1 for f in O2 if f in S2), "works the services list that we did not read", sum(1 for k in U if k not in mine and theirs.get(k) not in toF))
