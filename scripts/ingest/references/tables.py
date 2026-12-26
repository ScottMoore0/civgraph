"""Stage 3: the tables for the owner, and the leads proposal. usage: tables.py <references.sqlite> <tables folder> <leads-proposal.jsonl>"""
import sys, os, re, csv, json; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_STORAGE = __import__('runpy').run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'packages', 'storage', 'src', 'sqlite.py'))
open_sqlite_handle = _STORAGE['open_sqlite_handle']
from collections import defaultdict, Counter
from urllib.parse import urlsplit
from refs_norm import norm, main
from scope import scope
DB, T, LP = sys.argv[1:4]; c = open_sqlite_handle(DB, read_only=True); q = c.execute
from settings import setting
LEADS = setting("leads")
LEAVE = json.load(open(setting("leaveOut"), encoding="utf8")) if setting("leaveOut") else {}   # {"<archive> <reference>": why}: a modern number that is a copy of something out of our period, judged by hand
def out(name, head, rows):
    rows = list(rows)
    with open(os.path.join(T, name), "w", encoding="utf-8-sig", newline="") as f: w = csv.writer(f); w.writerow(head); w.writerows(rows)
    print(name, len(rows)); return rows
# leads already on file, by title and by domain
LT = {}; LD = {}; LK = {}
for l in open(LEADS, encoding="utf8") if LEADS else []:
    j = json.loads(l); LK[j["id"]] = j
    if j["kind"] == "site": LD[j["domain"]] = j["id"]
    if j["kind"] in ("ia-item", "google-book", "hathi-item", "hathi-record", "title"):
        for t in set(j.get("cite_titles") or []) | {j.get("work") or ""}:
            if len(norm(t).split()) >= 3: LT.setdefault(norm(t), j["id"])
STOPT = re.compile(r"^(?:introduction|preface|foreword|conclusion|editorial|notes?|ireland|report|review|index|appendix|history|letters?|debates?|papers?|works|journal|minutes|proceedings|census of (?:ireland|population)|(?:university )?press|\S{1,6}|ibid.*|selected (?:works|writings|essays)|collected (?:works|poems)|the (?:times|press))$")
rank = 0; W = []
for r in q("select family,title,author,years,type,container,forms,citing_papers,our_paper,held_source,library_catalogues,open_library,scope,scope_why,example_papers,coalesce(b.by_services,0),coalesce(b.by_either,citing_papers) from families left join families_both b using(family) where our_paper is null and held_source is null order by 17 desc, citing_papers desc, family"):
    if STOPT.match(norm(r[1])) or r[4] in ("web",): continue
    lead = LT.get(norm(r[1])) or LT.get(main(r[1])); W.append(r[:15] + (lead,) + r[15:])
H = ["rank", "title_as_read", "author_as_read", "years_seen", "kind", "container", "forms_joined_for_ranking", "papers_citing", "of_which_read_by_us", "in_crossref_or_openalex", "scope", "scope_rule", "in_library_catalogues_we_hold", "in_open_library", "existing_lead", "example_papers"]
row = lambda i, r: (i, r[1], r[2], r[3], r[4], r[5], r[6], r[17], r[7], r[16], r[12], r[13], r[10], r[11], r[15], r[14])
out("wanted-works-all.csv", H, (row(i, r) for i, r in enumerate((r for r in W if r[7] >= 3), 1)))
out("wanted-works-in-scope.csv", H, (row(i, r) for i, r in enumerate((r for r in W if r[12] == "in" and r[7] >= 2), 1)))
# archive files: a file is a reference with at least a number under its collection; whole collections are listed apart
def deep(n):
    if re.match(r"(?:CAB|HO|CO|WO|FO|CJ|T|PREM|SP|DEFE|FCO|HA|COM|LA|CUST|D|T|MIC|FIN|P)/\d+$", n) or re.match(r"P\d+[a-z]?$|MS \d{1,2}$|CSORP/\d{4}$", n): return False          # a whole class or collection
    return n.count("/") >= 2 or bool(re.search(r"^(?:MS|Add MS)\b", n)) or bool(re.match(r"(?:DT|CAB|HO|CO|CSORP|DFA|JUS)/\w*\d", n))
def whole(repo, n): return re.sub(r"^(DT/S\d+)[A-Z]\w*$", r"\1", n) if repo == "NAI" and n else n          # S 1234A, S 1234B: the parts of one file, ranked together
c.create_function("whole", 2, whole)
A = q("select a.repo,whole(a.repo,a.norm) file_norm,count(distinct a.grp),count(*),sum(a.found_in<>'running text'),min(a.printed),group_concat(distinct a.certainty),p.result,p.proni_ref,p.title,p.dates,p.level,case when a.repo='NAI' then group_concat(distinct nullif(a.norm,whole(a.repo,a.norm))) end,group_concat(distinct a.grp) from archive_refs a left join proni_check p on p.norm=a.norm and a.repo='PRONI' where a.cls='archive' group by a.repo,file_norm having count(distinct a.grp)>=2 order by 3 desc,4 desc").fetchall()
AH = ["rank", "archive", "reference", "papers_citing", "times_cited", "of_which_in_notes", "example_as_printed", "certainty", "proni_catalogue_check", "proni_reference", "proni_title", "proni_dates", "proni_level", "parts_cited_apart", "papers"]
out("archive-files-cited-by-several.csv", AH, ((i, *r[:-1], r[-1][:300].replace(",", "; ")) for i, r in enumerate(A, 1)))
out("proni-files-cited-by-several.csv", AH, ((i, *r[:-1], r[-1][:300].replace(",", "; ")) for i, r in enumerate((r for r in A if r[0] == "PRONI"), 1)))
MOD = {"PRONI", "NAI", "TNA", "NLI", "UCDA", "Military Archives", "Bureau of Military History", "Parliamentary Archives"}
out("archive-files-ireland-since-1700.csv", AH, ((i, *r[:-1], r[-1][:300].replace(",", "; ")) for i, r in enumerate((r for r in A if r[0] in MOD and f"{r[0]} {r[1]}" not in LEAVE and deep(r[1]) and not re.match(r"SP/|C/\d|E/\d|PRO|MS G|WS ", r[1]) and r[7] != "not found"), 1)))
out("proni-every-reference.csv", ["reference", "papers_citing", "check", "proni_reference", "title", "dates", "level"], q("select a.norm,count(distinct a.grp),p.result,p.proni_ref,p.title,p.dates,p.level from archive_refs a join proni_check p on p.norm=a.norm where a.repo='PRONI' group by 1 order by 2 desc,1"))
IRE = re.compile(r"\b(ireland|irish|dublin|belfast|ulster|cork)\b", re.I)
out("parliamentary-papers-we-lack.csv", ["rank", "paper", "session", "volume", "page_first_cited", "papers_citing", "times_in_notes", "open_scan_item", "open_scan_title", "how_the_scan_was_matched", "example_as_printed", "note"], ((i, *r) for i, r in enumerate(q("select norm,session,volume,page,citing_papers,in_notes,open_scan,open_scan_title,basis,example,held_note from parl_papers where held_item is null and coalesce(held_note,'') not like 'held:%' order by citing_papers desc, norm"), 1)))
out("parliamentary-papers-held.csv", ["paper", "papers_citing", "held_item", "title", "basis"], q("select norm,citing_papers,held_item,open_scan_title,basis from parl_papers where held_item is not null order by 2 desc"))
out("held-sources-cited.csv", ["source_id", "source", "how", "papers_citing", "citations"], q("select * from source_citations order by citing_papers desc"))
out("held-sources-and-their-papers.csv", ["source_id", "citing_paper", "citing_title", "citing_year"], q("select distinct w.held_source,p.doi,p.title,p.year from works w join refs r on r.work_key=w.work_key or r.work_key in (select work_key from work_alias where same_as=w.work_key) join papers p on p.paper=r.paper where w.held_source is not null order by 1,4"))
out("our-papers-cited.csv", ["our_paper_doi", "title", "authors", "year", "papers_citing"], q("select p.doi,p.title,p.authors,p.year,f.n from (select our_paper,sum(citing_papers) n from works where our_paper is not null group by 1) f join papers p on p.paper=f.our_paper order by f.n desc"))
out("newspapers-cited.csv", ["newspaper", "papers_citing", "dated_issues_cited", "citations", "on_our_list_of_papers"], q("select repo,count(distinct grp),count(distinct norm),count(*),max(certainty not like 'possible%') from archive_refs where cls='newspaper' group by 1 order by 2 desc"))
out("possible-same-work.csv", ["family", "title", "years_seen", "forms", "papers_citing"], q("select family,title,years,forms,citing_papers from families where forms>1 order by citing_papers desc"))
S = defaultdict(lambda: [set(), set()])
for u, p in q("select r.p_url,coalesce(p.same_pages_as,r.paper) from refs r join papers p on p.paper=r.paper where r.p_url is not null"):
    u = u if "://" in u else "http://" + u
    try: h = (urlsplit(u).hostname or "").lower().removeprefix("www.")
    except ValueError: continue
    if re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", h): S[h][0].add(p); S[h][1].add(u)
sites = sorted(((h, len(a), len(b), sorted(b)[:3], sorted(a)[:5]) for h, (a, b) in S.items()), key=lambda x: (-x[1], x[0]))
out("websites-cited.csv", ["site", "papers_citing", "addresses", "existing_lead", "lead_stage", "examples"], ((h, n, m, LD.get(h) or LD.get("www." + h), (LK.get(LD.get(h) or LD.get("www." + h)) or {}).get("stage"), " ".join(e)[:300]) for h, n, m, e, _ in sites))
# ---------- leads proposal, same keys as leads.jsonl
def lead(kind, key, n, uses, title, pub, dois, sample, note, domain=""):
    return dict(id=f"{kind}:{key}", kind=kind, key=key, domain=domain, regdomain=domain, urls=0, articles=0, gap_articles=0, score=n, gap_kinds={}, held=[], live={}, wayback={}, cite_archive=0, pdf=0, templates={}, work=title, publisher=pub or "", page_titles=[], cite_titles=[title], policy={}, dois=dois, dois_in_core=0, sample_articles=[], rank=None, stage="1-identified", channel="paper-footnotes", dedupKeys=dict(kind=kind, key=key, domain=domain), seenIn=sample, promoted=False, annotation=[x for x in note if x])
slug = lambda s: re.sub(r"[^a-z0-9]+", "-", norm(s))[:90].strip("-"); L = []; have = set(LK); pre = 0
for r in W:
    if r[12] == "in" and r[7] >= 3 and r[4] not in ("archive",):
        if r[15]: pre += 1; continue
        a = (r[0].split(" | ")[-1]).replace("?", "").strip(); L.append(lead("title", slug(r[1] + " " + a), r[7], r[7], r[1], r[2], 0, r[14].split("; "), [f"Cited in {r[7]} of our papers (our reading of their notes and lists); author as read: {r[2] or 'not read'}; years seen: {r[3] or 'none'}; kind: {r[4]}" + (f"; in {r[5]}" if r[5] else ""), f"Scope rule: {r[13]}", f"Library catalogues we hold list it: {r[10]}" if r[10] else None]))
for r in A:
    if r[2] >= 2 and f"{r[0]} {r[1]}" not in LEAVE and deep(r[1]) and r[7] != "not found" and "certain" in (r[6] or "").split(","): L.append(lead("archive-file", f"{r[0]}:{r[1]}", r[2], r[3], f"{r[0]} {r[1]}" + (f": {r[9]}" if r[9] and r[7] == "exact" else ""), r[0], 0, r[-1].split(",")[:5], [f"Cited in {r[2]} of our papers", f"PRONI catalogue: {r[7]}" + (f" ({r[10]})" if r[10] else "") if r[7] else None, "Parts cited apart: " + ", ".join(sorted(r[12].split(","))) if r[12] else None]))
for r in q("select norm,citing_papers,open_scan,open_scan_title,example from parl_papers where held_item is null and held_note is null and session is not null and volume is not null and citing_papers>=2"):
    L.append(lead("parl-paper", r[0], r[1], r[1], r[3] or r[0], "House of Commons", 0, [], [f"Cited in {r[1]} of our papers", f"Open scan: archive.org/details/{r[2]}" if r[2] else None], ))
for h, n, m, e, a in sites:
    if n >= 3 and h not in LD and "www." + h not in LD and h not in ("doi.org", "dx.doi.org", "creativecommons.org", "crossmark.crossref.org", "tandfonline.com", "jstor.org", "journals.cambridge.org", "cambridge.org", "sagepub.com", "tinyurl.com", "bit.ly", "google.com", "books.google.com"): L.append(lead("site", h, n, m, h, "", 0, a, [f"Address cited in {n} of our papers", "Example: " + e[0][:150]], h))
seen = set(); L = [x for x in sorted(L, key=lambda x: -x["score"]) if x["id"] not in have and not (x["id"] in seen or seen.add(x["id"]))]
for i, x in enumerate(L, 1): x["rank"] = i
with open(LP, "w", encoding="utf8", newline="\n") as f:
    for x in L: f.write(json.dumps(x, ensure_ascii=False) + "\n")
print("leads", len(L), Counter(x["kind"] for x in L), "titles already leads", pre)
