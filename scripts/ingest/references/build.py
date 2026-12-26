"""Stage 2: join the shards, add the typed book lists, make works, link them to what is held, rank what is wanted.
usage: build.py <work folder on fast disk> <prefix> <out sqlite>     (the inputs that stay private are named in the settings file, settings.py)"""
import sys, os, re, csv, json, gzip, glob, time, difflib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); csv.field_size_limit(10**9)
_STORAGE = __import__('runpy').run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'packages', 'storage', 'src', 'sqlite.py'))
open_sqlite_handle = _STORAGE['open_sqlite_handle']
from collections import defaultdict, Counter
from refs_norm import norm, main, surname, years
from classes import parlpapers, roman, find_all, newspapers
BASE, PRE, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
from settings import setting
SVC = os.path.join(BASE, "svc.sqlite")                  # snapshot of the Crossref/OpenAlex tables, if there is one
t0 = time.time(); say = lambda *a: print(f"{time.time() - t0:6.0f}s", *a, flush=True)
if os.path.exists(OUT): os.remove(OUT)
db = open_sqlite_handle(OUT); db.executescript("pragma journal_mode=off; pragma synchronous=off; pragma cache_size=-400000;")
for i, f in enumerate(sorted(glob.glob(f"{BASE}/{PRE}_[0-9].sqlite"))):
    db.execute("attach ? as s", (f,))
    if i == 0:
        for (q,) in db.execute("select sql from s.sqlite_master where type='table'").fetchall(): db.execute(q)
    for t in ("papers", "refs", "remarks"): db.execute(f"insert into {t} select * from s.{t}")
    db.execute("insert into archive_refs(ref_id,paper,pdf_page,printed_page,found_in,cls,repo,norm,printed,certainty) select ref_id,paper,pdf_page,printed_page,found_in,cls,repo,norm,printed,certainty from s.archive_refs"); db.commit(); db.execute("detach s")
# ---------- three plain corrections found by reading a test sample
LAW = re.compile(r"^\W*(?:\[(?:18|19|20)\d\d\]|\((?:18|19|20)\d\d\))\s(?:\d+\s)?(?:EWHC|EWCA|UKHL|UKSC|UKPC|IEHC|IESC|IECA|NICA|NIQB|NICh|All ER|BLR|QB|AC|WLR|IR|ILRM|NI|ECR|CSOH|CSIH)\b")
db.create_function("law", 1, lambda x: bool(LAW.match(x or "")))
print("neutral law citations read as books", db.execute("update refs set cls='legal-case', p_type=null, p_authors=null, p_title=null, p_container=null, work_key=null where cls in ('book','article','chapter','unparsed') and law(printed)").rowcount)
OFF = re.compile(r"^[a-z][^“”‘\"()/:\d]{3,70},? (?:in )?(?:1[5-9]|20)\d\d(?:[-–]\d{1,4})?(?:, (?:1[5-9]|20)\d\d(?:[-–]\d{1,4})?)*\W*$"); db.create_function("office", 1, lambda x: bool(OFF.match(x or "")))
db.execute("insert into remarks select paper,block,part,pdf_page,kind,note_no,printed from refs where cls='unparsed' and office(printed)"); print("offices held, not references", db.execute("delete from refs where cls='unparsed' and office(printed)").rowcount)
NSP = re.compile(r"(?<=[a-z])(?=(?:Journal|News|Times|Independent|Press|Herald|Weekly|Telegraph|Reporter|Examiner|Chronicle|Post|Mail|Express|Champion|Gazette|Leader|People|Star|Sentinel)\b)"); db.create_function("nsp", 1, lambda x: NSP.sub(" ", x) if x else x)
db.execute("update archive_refs set repo=nsp(repo), norm=nsp(norm) where cls='newspaper'"); db.commit()
EM = re.compile(r"\S*\w\s?@\s?\w[\w-]*(?:\s?\.\s?\w[\w-]*)+"); PH = re.compile(r"\b(?:[Tt]el(?:ephone|\.)?|[Ff]ax|[Mm]obile)\s?(?:[Nn]o\.?)?[.:]*\s?\+?[\d() -]{7,}\d"); db.create_function("noemail", 1, lambda x: PH.sub("[telephone left out]", EM.sub("[e-mail left out]", x)) if x else x)      # no e-mail addresses are kept
CTL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]+"); db.create_function("noctl", 1, lambda x: CTL.sub("", x).strip() if x else x)               # stray control characters from the fonts
for t, cs in (("refs", ("printed", "p_title", "p_authors", "p_container", "p_short_title")), ("remarks", ("printed",)), ("archive_refs", ("printed",))): db.execute(f"update {t} set " + ",".join(f"{c}=noctl({c})" for c in cs))
for t in ("refs", "remarks", "archive_refs"): print(t, "e-mails left out", db.execute(f"update {t} set " + ",".join(f"{c}=noemail({c})" for c in (("printed", "p_title", "p_authors", "p_container", "p_short_title", "p_place_publisher") if t == "refs" else ("printed",))) + " where printed like '%@%' or printed like '%tel%' or printed like '%fax%' or printed like '%mobile%'").rowcount)
say("joined", db.execute("select count(*) from refs").fetchone())
# ---------- typed book lists
rid = 90_000_000
def book(pid, title, author, year, rows):
    global rid; n = 0
    for sec, au, ti, yr, pub, page, printed, arch in rows:
        rid += 1; n += 1; cls = "typed-list"; key = None; tn = norm(ti)
        s = find_all(printed, frozenset(["NAI", "NLI", "PRONI", "TNA"])) if not arch else []
        if arch: s = arch
        manu = bool(re.search(r"archiv|manuscript|library|minute", sec, re.I)); th = re.search(r"thesis", printed, re.I)
        off = bool(re.search(r"publications", sec, re.I)); news = bool(re.search(r"newspaper", sec, re.I))
        cls = "thesis" if th else "archive" if manu or arch else "newspaper-title" if news else "official" if off else "web" if re.search("website", sec, re.I) else "article" if re.search("article", sec, re.I) and re.search(r"^['‘]", ti or "") else "book"
        if cls in ("book", "article", "thesis", "official") and tn:
            a = surname(au); y = str(yr or "")[:4]; key = f"t:{tn}|{y}|{a}" if a and y else f"p:{tn}|{y}|{a}"
        db.execute("insert into refs(id,paper,pos,kind,printed_page,printed,cls,p_style,p_authors,p_year,p_title,p_place_publisher,work_key) values(?,?,?,?,?,?,?,?,?,?,?,?,?)", (rid, pid, n, "typed book list: " + sec, page, printed, cls, "typed", au or None, str(yr or "") or None, (ti or "").strip("‘’'“”\" ") or None, pub or None, key))
        for x in s: db.execute("insert into archive_refs(ref_id,paper,printed_page,found_in,cls,repo,norm,printed,certainty) values(?,?,?,?,?,?,?,?,?)", (rid, pid, page, "typed book list", x["cls"], x["repo"], x["norm"], x["printed"][:300], x["certainty"]))
    db.execute("insert into papers(paper,title,authors,year,doc_type,text_from,refs) values(?,?,?,?,?,?,?)", (pid, title, author, year, "book (typed list)", "typed from page images", n)); return n
# one JSON object a line: id, title, author, year and rows of [section, author, title, year, publisher, page, as printed, archive references or null]
for l in open(setting("typedLists"), encoding="utf8") if setting("typedLists") else []:
    j = json.loads(l); say(j["id"], book(j["id"], j["title"], j["author"], j["year"], j["rows"]))
db.executescript("create index r1 on refs(paper); create index r2 on refs(work_key); create index a1 on archive_refs(norm); create index a2 on archive_refs(ref_id);"); db.commit()
rc = Counter(p for p, in db.execute("select paper from refs")); mc = Counter(p for p, in db.execute("select paper from remarks")); db.executemany("update papers set refs=?, remarks=? where paper=?", [(rc[p], mc[p], p) for p, in db.execute("select paper from papers").fetchall()]); db.commit()
# ---------- files that hold the same printed pages (a whole issue saved under several reviews) count once
sig = defaultdict(set)
for p, t in db.execute("select paper,printed from refs where length(printed)>45"): sig[p].add(hash(norm(t)[:120]))
inv = defaultdict(list)
for p, x in sig.items():
    for h in x: inv[h].append(p)
sh = Counter()
for h, ps in inv.items():
    if 1 < len(ps) <= 60:
        for i in range(len(ps)):
            for j in range(i + 1, len(ps)): sh[(ps[i], ps[j])] += 1
par = {}
def root(p):
    while par.get(p, p) != p: p = par[p]
    return p
for (a, b), n in sh.items():
    if n >= 8 and n >= 0.6 * min(len(sig[a]), len(sig[b])): par[root(b)] = root(a)
G = {p: root(p) for p, in db.execute("select paper from papers")}; say("files that share their pages with another", sum(G[p] != p for p in G))
db.execute("alter table papers add column same_pages_as text"); db.executemany("update papers set same_pages_as=? where paper=?", [(g, p) for p, g in G.items() if g != p])
db.execute("alter table archive_refs add column grp text"); db.create_function("grp", 1, lambda p: G.get(p, p)); db.execute("update archive_refs set grp=grp(paper)"); db.commit()
# ---------- works
W = {}; use = defaultdict(set); possible_use = defaultdict(set); nref = Counter()
ROWS = db.execute("select id,paper,cls,p_type,p_authors,p_editors,p_year,p_title,p_container,p_volume,p_place_publisher,p_doi,work_key,refers_to,kind from refs where work_key is not null").fetchall()
def bad(t): return bool(re.search(r"\b(?:ibid|op cit)\b", norm(t or ""))) or len(norm(t or "")) < 5
for i, p, cls, ty, au, ed, y, ti, co, vo, pl, doi, k, rt, kind in ROWS:
    if ti and not bad(ti) and (k not in W or (len(ti) > len(W[k]["title"]) and not W[k]["ref"])):
        W[k] = dict(title=ti, author=au or ed, year=(y or "")[:4] or None, container=co, type=cls if cls != "work" else ty, doi=doi, place=pl, tn=norm(ti), sn=surname(au or ed), ref=i, host=0)
    if k in W: use[k].add(G.get(p, p)); nref[k] += 1
# a chapter's book is itself a work cited
HB = []
for i, p, cls, ty, au, ed, y, ti, co, vo, pl, doi, k, rt, kind in ROWS:
    if cls == "chapter" and co and y and len(norm(co).split()) >= 2 and not rt:
        c = re.split(r",? (?:vol(?:ume)?|\d+ vols)\b|\(", co)[0].strip(" ,.‘’'\""); hk = f"t:{norm(c)}|{y[:4]}|{surname(ed)}" if surname(ed) else f"p:{norm(c)}|{y[:4]}|"
        if len(norm(c)) < 8: continue
        if hk not in W: W[hk] = dict(title=c, author=ed, year=y[:4], container=None, type="book", doi=None, place=pl, tn=norm(c), sn=surname(ed), ref=i, host=1)
        use[hk].add(G.get(p, p)); nref[hk] += 1; HB.append((i, hk))
db.execute("create table chapter_in_book(ref_id int, work_key text)"); db.executemany("insert into chapter_in_book values(?,?)", HB)
say("works", len(W))
# DOI and identity from the two services' tables and from our own papers: exact title + year + first author
pool = defaultdict(set); ours = defaultdict(set); pdoi = {}
for p, d, t, a, y, dt in db.execute("select paper,doi,title,authors,year,doc_type from papers where doi is not null"):
    pdoi[d.lower()] = p
    if dt != "review" and norm(t) and y and surname(a): ours[(norm(t), str(y), surname(a))].add(p)
have_svc = os.path.exists(SVC)
if have_svc:
    sv = open_sqlite_handle(SVC, read_only=True)
    for d, t, a, y in sv.execute("select doi,title_norm,author,year from works where doi is not null and title_norm is not null and year is not null"):
        if surname(a): pool[(t, str(y), surname(a))].add(d.lower())
bk = defaultdict(set)
for k, w in W.items():
    if w["tn"] and w["year"] and w["sn"]: bk[(w["tn"], w["year"], w["sn"])].add(k)
alias = {}
for s, ks in bk.items():
    d = {W[k]["doi"] for k in ks if k.startswith("doi:")} | pool.get(s, set())
    if len(d) == 1:
        x = "doi:" + next(iter(d))
        for k in ks:
            if k != x: alias[k] = (x, "exact title, year and first author")
        if x not in W: W[x] = dict(W[next(iter(ks))], doi=x[4:])
db.execute("create table work_alias(work_key text primary key, same_as text, basis text)"); db.executemany("insert into work_alias values(?,?,?)", [(k, *v) for k, v in alias.items()])
for k, (x, _) in alias.items(): use[x] |= use.pop(k, set()); nref[x] += nref.pop(k, 0)
live = [k for k in W if k not in alias and use.get(k)]
say("aliases", len(alias), "works left", len(live), "services", have_svc)
# possible sameness: same surname, and a longer/shorter form of one title, or one spelled a little differently (scanning); used for RANKING only
S = defaultdict(list)
for k in live:
    if W[k]["sn"] and W[k]["tn"]: S[W[k]["sn"]].append(k)
fam = {}; PM = []
for sn, ks in S.items():
    roots = {}                                       # title -> family title
    ts = sorted({W[k]["tn"] for k in ks}, key=lambda t: (len(t), t)); byfirst = defaultdict(list)
    n_of = Counter()
    for k in ks: n_of[W[k]["tn"]] += len(use[k])
    for t in ts:
        p = t.split(); r = None
        for n in range(2, len(p)):
            q = " ".join(p[:n])
            if q in roots and len(q) >= 12: r = roots[q]; break
        if r is None and len(t) >= 14:
            for q in byfirst[t[:3]] + byfirst["~" + t[-6:]]:
                if abs(len(q) - len(t)) <= max(3, len(t) // 8) and re.findall(r"\d+", q) == re.findall(r"\d+", t) and difflib.SequenceMatcher(None, q, t).ratio() >= 0.9: r = roots[q]; break
        if r is None: r = t
        roots[t] = r; byfirst[t[:3]].append(t); byfirst["~" + t[-6:]].append(t)
    for k in ks: fam[k] = roots[W[k]["tn"]] + " | " + sn
titles = defaultdict(set)
for k, f in fam.items(): titles[W[k]["tn"]].add(f)
for k in live:
    if k not in fam:                                  # no author read: joins a family only where one family alone has that very title of 4+ words
        t = W[k]["tn"]; c = titles.get(t, ())
        fam[k] = next(iter(c)) if len(c) == 1 and len(t.split()) >= 4 else t + " | ?"
F = defaultdict(list)
for k, f in fam.items(): F[f].append(k)
say("families", len(F))
# ---------- held: our papers, our sources, library catalogues
H = json.load(open(setting("holdings"), encoding="utf8"))["sources"] if setting("holdings") else []; hname = {r["id"]: r["name"] for r in H}
from held import BOOKMAP, NEWSMAP, HELD_NOTES, classmap, held_official
NOTBOOK = {p for p, in db.execute("select paper from papers where doc_type='review' or (doc_type in ('book','frontmatter') and pdf_pages<=40)")}   # a review, or a few pages of a book, is not the book
def ourpaper(k):
    x = ourpaper0(k); return None if x and W[k]["type"] == "book" and x[0] in NOTBOOK else x
def ourpaper0(k):
    w = W[k]
    if w["doi"] and w["doi"].lower() in pdoi: return pdoi[w["doi"].lower()], "doi"
    c = ours.get((w["tn"], w["year"], w["sn"]))
    return (next(iter(c)), "exact title, year and first author") if c and len(c) == 1 else None
def heldsource(w):
    for sid, sn, rx in BOOKMAP:
        if (not sn or re.fullmatch(sn, w["sn"] or "")) and re.search(rx, w["tn"]): return sid
hp = {k: ourpaper(k) for k in live}; hs = {k: heldsource(W[k]) for k in live}
ht = open_sqlite_handle(f"{BASE}/held-titles.sqlite", read_only=True); lib = {}
for k in live:
    w = W[k]
    if not w["year"] or len(w["tn"]) < 6 or w["type"] == "article": continue
    r = {}
    for col in ("tfull", "tmain"):
        for src, i, a in ht.execute(f"select src,id,author from held where {col}=? and year=? limit 30", (w["tn"], int(w["year"]) if w["year"].isdigit() else 0)):
            ag = None if not w["sn"] or not a else surname(a) == w["sn"]
            if ag is not False and (src not in r or ag): r[src] = (i, "title, year and author" if ag else "title and year")
    if r: lib[k] = r
say("library catalogue matches", len(lib))
olf = os.path.join(BASE, "ol-hits.sqlite"); OL = {}
if os.path.exists(olf):
    o = open_sqlite_handle(olf)
    for tn, y, i in o.execute("select tn,year,id from ol where year is not null"): OL.setdefault((tn, str(y)), i)
from scope import scope
db.executescript("""create table works(work_key text primary key, title text, author text, year text, container text, type text, doi text, place_publisher text, title_norm text, surname text, only_as_host_book int, citing_papers int, times_cited int, family text, our_paper text, our_paper_basis text, held_source text, library_catalogues text, open_library text, scope text, scope_why text);
create table links(work_key text, target text, target_id text, basis text, certainty text);
create table families(family text primary key, title text, author text, years text, type text, container text, forms int, citing_papers int, our_paper text, held_source text, library_catalogues text, open_library text, scope text, scope_why text, example_papers text);""")
SC = {}
for k in live:
    w = W[k]; sc = SC[k] = scope(w["title"], w["container"]); ol = OL.get((w["tn"], w["year"])); L = lib.get(k, {})
    db.execute("insert into works values(" + ",".join("?" * 21) + ")", (k, w["title"], w["author"], w["year"], w["container"], w["type"], w["doi"], w["place"], w["tn"], w["sn"], w["host"], len(use[k]), nref[k], fam[k], *(hp[k] or (None, None)), hs[k], " ".join(sorted(L)) or None, ol, *sc))
    if hp[k]: db.execute("insert into links values(?,?,?,?,?)", (k, "our-paper", hp[k][0], hp[k][1], "certain" if hp[k][1] == "doi" else "exact words, not a DOI match"))
    if hs[k]: db.execute("insert into links values(?,?,?,?,?)", (k, "our-source", hs[k], "author and title pattern", "same work; the edition may differ"))
    for s, (i, b) in L.items(): db.execute("insert into links values(?,?,?,?,?)", (k, "library:" + s, i, b, "possible"))
    if ol: db.execute("insert into links values(?,?,?,?,?)", (k, "openlibrary", ol, "title and year", "possible"))
def yearsof(ks):
    """years printed for the work, the commonest first; a year that stands in the title itself is not the year of printing"""
    n = Counter()
    for k in ks:
        if W[k]["year"] and W[k]["year"] not in re.findall(r"\d{4}", W[k]["title"]): n[W[k]["year"]] += len(use[k])
    return " ".join(f"{y}({c})" for y, c in n.most_common(6)) or None
ptitle = {p: t for p, t in db.execute("select paper,title from papers")}
for f, ks in F.items():
    ps = set().union(*(use[k] for k in ks)); b = max(ks, key=lambda k: (len(use[k]), len(W[k]["title"]))); lng = max(ks, key=lambda k: len(W[k]["tn"]) if len(use[k]) * 4 >= len(use[b]) else 0); w = W[b]
    sc = SC[lng] if SC[lng][0] == "in" else SC[b]
    db.execute("insert into families values(" + ",".join("?" * 15) + ")", (f, W[lng]["title"] if len(use[lng]) * 3 >= len(use[b]) else w["title"], w["author"], yearsof(ks), w["type"], w["container"], len(ks), len(ps), next((hp[k][0] for k in ks if hp[k]), None), next((hs[k] for k in ks if hs[k]), None), " ".join(sorted({s for k in ks for s in lib.get(k, {})})) or None, next((OL[(W[k]["tn"], W[k]["year"])] for k in ks if (W[k]["tn"], W[k]["year"]) in OL), None), *sc, "; ".join(sorted(ps)[:5])))
db.executescript("create index w1 on works(family); create index f1 on families(citing_papers); create index l1 on links(work_key);"); db.commit()
say("works and families written")
# Belfast command papers: 'Cmnd. 532' with Belfast words is the Northern Ireland 'Cmd. 532'
NIW = re.compile(r"Belfast|Northern Ireland|Cameron|Hunt|Scarman|Macrory|Disturbances|Stormont|Ulster", re.I); seen_ni = {n for n, in db.execute("select distinct norm from archive_refs where norm like '%(NI)' and cls='parl-paper'")}
for i, n, p in db.execute("select a.id,a.norm,coalesce(r.printed,'') from archive_refs a left join refs r on r.id=a.ref_id where a.cls='parl-paper' and a.norm glob 'Cm*'").fetchall():
    m = re.match(r"Cmn?d\. (\d+)$", n)
    if m and int(m.group(1)) < 700 and f"Cmd. {m.group(1)} (NI)" in seen_ni and NIW.search(p): db.execute("update archive_refs set norm=?, repo='NI Parliament', certainty='likely: the number and the words fit the Belfast series' where id=?", (f"Cmd. {m.group(1)} (NI)", i))
    elif n.startswith("Cmnd.") and n.endswith("(NI)"): db.execute("update archive_refs set norm=? where id=?", (n.replace("Cmnd.", "Cmd."), i))
# ---------- PRONI against its catalogue, exactly
def pkey(s):
    s = s.upper().replace(" ", ""); s = re.sub(r"^(D|T|MIC|LA|BG|DED|CR|SCH|ED|HA|CAB|COM|FIN|VAL|ANT|ARM|DOW|DOWN|FER|TYR|LOND|LON|HLG|AG|CENT|HSS|INF|PM|GOV|DEV|LOC|ENV|PRES|CONF|TUR|UL|MPS|LPC|SO|DCR|NIO|OFMDFM|CREST|DIO|CCR|TRE|MEP|C)[./]?(?=\d)", r"\1/", s)
    return re.sub(r"/+", "/", s.replace(".", "/")).strip("/")
P = {}
for n, in db.execute("select distinct norm from archive_refs where repo='PRONI' and cls='archive'"): P[n] = pkey(n)
want = set()
for k in P.values():
    p = k.split("/")
    for i in range(1, len(p) + 1): want.add("/".join(p[:i]))
    want.add(p[0] + "".join(p[1:2])); 
found = {}
with gzip.open(f"{BASE}/proni-ecatalogue-records.csv.gz", "rt", encoding="utf8") as g:
    rr = csv.reader(g); next(rr)
    for x in rr:
        k = pkey(x[0])
        if k in want and k not in found: found[k] = (x[0], x[1], x[3], x[2])
db.execute("create table proni_check(norm text primary key, result text, proni_ref text, title text, dates text, level text)")
for n, k in P.items():
    if k in found: r = ("exact", *found[k])
    else:
        p = k.split("/"); r = ("not found", None, None, None, None)
        for i in range(len(p) - 1, 1, -1):
            if "/".join(p[:i]) in found: r = ("only a level above found", *found["/".join(p[:i])]); break
    db.execute("insert into proni_check values(?,?,?,?,?,?)", (n, *r))
db.execute("update archive_refs set certainty='doubtful: not in the PRONI catalogue' where repo='PRONI' and certainty='likely' and norm in (select norm from proni_check where result='not found')")
db.commit(); say("PRONI", db.execute("select result,count(*) from proni_check group by 1").fetchall())
# ---------- parliamentary papers against the open scans (University of Southampton, Internet Archive) and what we hold
E = defaultdict(list)
for l in open(setting("openScans"), encoding="utf8") if setting("openScans") else []:
    j = json.loads(l); m = re.search(r"Session (\d{4})(?:[-–/ ]+(\d{2,4}))?[^,]*, Vol\.? ?([IVXLC]+|\d+)(?:[^p]*p\. ?(\d+))?", j.get("description") if isinstance(j.get("description"), str) else " ".join(j.get("description") or []))
    if m: E[(m.group(1), roman(m.group(3)))].append((int(m.group(4) or 0), j["identifier"], j["title"]))
held_pp = held_official()
db.execute("create table parl_papers(norm text primary key, session text, volume int, page int, citing_papers int, in_notes int, held_item text, open_scan text, open_scan_title text, basis text, example text, held_note text)")
PPR = defaultdict(list)
for n, rf, pa, pr, fi, ce, full in db.execute("select a.norm,a.ref_id,a.grp,a.printed,a.found_in,a.certainty,r.printed from archive_refs a left join refs r on r.id=a.ref_id where a.cls='parl-paper'"): PPR[n].append((pa, pr, fi, full))
for n, L in PPR.items():
    m = re.match(r"PP (\d{4})", n); v = re.search(r"vol (\d+)", n); pg = Counter()
    for pa, pr, fi, full in L:
        if full and pr in full:
            z = re.match(r"[\s,.]*(?:pp?\.?\s?)?(\d{1,4})\b(?!\s?(?:Geo|Vict|&))", full[full.index(pr) + len(pr):])
            if z and int(z.group(1)) < 1500: pg[int(z.group(1))] += 1
    page = pg.most_common(1)[0][0] if pg else None; hit = None; basis = None
    if m and v:
        c = sorted(E.get((m.group(1), int(v.group(1))), []))
        if c and page:
            le = [x for x in c if x[0] and x[0] <= page]
            if le: hit = le[-1]; basis = "session and volume; the paper that begins at or last before the page cited" if le[-1][0] != page else "session, volume and first page"
        elif len(c) == 1: hit, basis = c[0], "the only Irish paper scanned in that volume"
    ho = hit[1] if hit and hit[1] in held_pp and basis.endswith("first page") else None
    db.execute("insert into parl_papers values(?,?,?,?,?,?,?,?,?,?,?,?)", (n, m.group(1) if m else None, int(v.group(1)) if v else None, page, len({x[0] for x in L}), sum(x[2] != "running text" for x in L), ho, hit[1] if hit else None, hit[2] if hit else None, basis, (L[0][3] or L[0][1])[:300], HELD_NOTES.get(n) or ("a census report: look first in the census rows of the holdings list" if re.search(r"\bcensus of\b|\bcensus, ", " ".join([(hit[2] if hit else "")] + [(x[3] or "") for x in L[:6]]), re.I) else None)))
db.commit(); say("parliamentary papers", len(PPR))
# ---------- newspapers and debates to the sources we hold
db.execute("create table source_citations(source_id text, source_name text, how text, citing_papers int, citations int)")
SCn = defaultdict(lambda: [set(), 0])
for repo, pa in db.execute("select repo,grp from archive_refs where cls='newspaper'"):
    for s in NEWSMAP.get(repo, []): SCn[(s, "newspaper cited by date")][0].add(pa); SCn[(s, "newspaper cited by date")][1] += 1
for cls, repo, n, pa in db.execute("select cls,repo,norm,grp from archive_refs where cls in ('debates','census','act','statutory-instrument','archive','newspaper')"):
    for s, how in classmap(cls, repo, n): SCn[(s, how)][0].add(pa); SCn[(s, how)][1] += 1
for k in live:
    if hs[k]: SCn[(hs[k], "the work itself")][0] |= use[k]; SCn[(hs[k], "the work itself")][1] += nref[k]
for (s, how), (ps, n) in SCn.items(): db.execute("insert into source_citations values(?,?,?,?,?)", (s, hname.get(s, "?"), how, len(ps), n))
db.executescript("""create view archive_files as select repo, norm, count(distinct grp) as citing_papers, count(*) as citations, sum(found_in<>'running text') as in_notes, min(printed) as example, group_concat(distinct certainty) as certainty from archive_refs where cls='archive' group by repo, norm;
create view what_links_to_what as select r.paper as citing_paper, p.title as citing_title, r.id as ref_id, w.work_key, w.title as cited_title, w.author, w.year, w.our_paper, w.held_source, w.library_catalogues from refs r join papers p on p.paper=r.paper left join work_alias a on a.work_key=r.work_key join works w on w.work_key=coalesce(a.same_as, r.work_key);
create view our_papers_cited as select w.our_paper, p.title, p.authors, p.year, count(distinct r.paper) as citing_papers from works w join refs r on r.work_key=w.work_key join papers p on p.paper=w.our_paper group by 1;""")
db.commit(); say("done")
