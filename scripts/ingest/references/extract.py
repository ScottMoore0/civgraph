"""Stage 1: every paper's text -> its notes and lists -> single citations, classed and parsed.
usage: python -P -X utf8 extract.py <base with text_*.sqlite, catalogue.sqlite, ocr/> <out.sqlite> <shard> <nshards>"""
import sys, os, re, json, time, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_STORAGE = __import__('runpy').run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'packages', 'storage', 'src', 'sqlite.py'))
open_sqlite_handle = _STORAGE['open_sqlite_handle']
from split import refs_blocks, clean, YEAR, join, TERM
from parse import PERSON, split_note, classify, PAGES, IBID, LEAD, tidy, parse_work, THESIS
from classes import repos, find_all, MON, isodate
from refs_norm import norm, surname
DATE0 = re.compile(r"^\W*(?:\d{1,2}(?:[-–, &]+\d{1,2})*\s(?:" + MON + r")|" + MON + r"\s\d{1,2},)[\s,.\d]*(?:(?:pp?|cols?)\.?[\s\d,.–-]+)?$", re.I)
WORKC = {"book", "article", "chapter", "thesis", "work"}
REV1 = re.compile(r"\bPp?p?\.?\s?[ivxl\d]+[\d ,+ivxl\[\]]*(?:pp?\b\.?)?|\b\d{2,4}\s?pp?\b\.?", re.I)
REV2 = re.compile(r"[£$€]\s?[\dIil]|\bISBN\b|\bhardback|\bpaperback|\bpaper\b|\bcloth\b|\bIR£|\d+s\.? ?(?:\d+d|net)?|\bhbk|\bpbk", re.I)
def reviewed(lines):
    """the heading a book review gives to the book it reviews"""
    out = []; T = [re.sub(r"\bi(?=[5-9]\d\d\b)", "1", x.t) for x in lines]; last = -9
    for i, t in enumerate(T):
        w = " ".join(T[i:i + 3])
        if i < last or not REV1.search(t) or not REV2.search(w) or not YEAR.search(" ".join(T[max(0, i - 4):i + 3])): continue
        s = i; p = lines[i].p; b = next((j for j in range(i, max(i - 6, last - 1, -1), -1) if lines[j].p == p and re.search(r"(?:^|[.,’”)]\s?|\s)(?:By|BY|Edited|Eds?\.|ed\.|edited)\s(?:by\s)?[A-ZÓÁ]", T[j])), None)
        b2 = next((j for j in range(max(0, last, i - 5), i + 1) if lines[j].p == p and re.search(r"(?:^|[.,’”)\d]\s?)(?:By|Edited by)(?:\s[A-ZÓÁ]|$)", T[j])), None)
        if b2 is not None or b is not None: s = b2 if b2 is not None else b
        while s > max(0, last) and i - s < 8 and lines[s - 1].p == p and not (re.search(r"[a-z]{3,}\.$", T[s - 1]) and sum(map(len, T[s:i + 1])) > 100 + 60 * bool(re.match(r"\W*[A-Z][\w ]+:\s", T[s]))) and not (re.search(r"\b(?:University|College|Institute|School|Department|Maynooth)\b", T[s - 1]) and not re.search(r"Press|:|\d", T[s - 1])) and "@" not in T[s - 1] and not (re.fullmatch(r"[A-Z .]{3,40}", T[s - 1]) and not re.match(r"[A-Z][\w .,&-]+:\s?[A-Z].*\d{4}", T[s])) and not re.fullmatch(r".{0,50}(?:Review|Journal|Studies|Reviews).{0,30}", T[s - 1]): s -= 1
        e = i + 1
        while e < len(T) and e - i < 4 and lines[e].p == lines[i].p and (REV2.search(T[e]) or YEAR.search(T[e]) and len(T[e]) < 60): e += 1
        while s < i and len(T[s]) < 34 and re.fullmatch(r"[A-Z][\w.]+(?: [A-Z][\w.]+)?, [A-Z][\w. ]+", T[s]): s += 1       # the reviewer's town
        tx = join(T[s:e])
        if 30 < len(tx) < 700 and not re.match(r"\W*[a-z]", tx): out.append((lines[s].p, tx, T[s:e])); last = e
    return out
CW = r"(?>[A-ZÁÉÍÓÚ][A-ZÁÉÍÓÚ'’.\-c]*)"; CN = r"(?>" + CW + r"(?:\s" + CW + r"){1,5})"
CAPA = re.compile(r"\b(" + CN + r"(?:,?\s(?:and|&|AND)\s" + CN + r"){0,3})\s?(\(eds?\.?\))?,\s?((?!THE\b|AND\b)[A-Z‘'“][^()]{5,220}?)\s?\((?=[^()]*(?:1[5-9]|20)\d\d)")
NAMET0 = r"^\W*(?P<a>" + PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r"){0,3})(?:,? \(?(?:eds?|editors?)\.?\)?)?[.,]\s(?P<t>[A-Z‘“][^()]{8,250}?)[.,]?\s"
NAMET = re.compile(NAMET0 + r"\((?=[^()]*\d{4})", 0)
NAMET2 = re.compile(NAMET0 + r"(?=[A-Z][\w .]{2,30}:\s[A-Z][^:(]{3,80}?\d{4})")
def rparse(t, rows=None):
    t = re.split(r"\S+@\S+|https?://\S+", t)[-1].strip(); g = [m for m in CAPA.finditer(t) if re.search(r"[A-Z]{3}", m.group(1)) and re.search(r"[a-z]{3}", m.group(3))]
    k = REV1.search(t); ys = [m.group(0) for m in YEAR.finditer(t) if k and m.start() < k.start()] or YEAR.findall(t)
    k = next((j for j in range(1, len(rows or [])) if re.match(r"[A-Z][\w .,&-]+:\s?[A-Z].*\b(?:19|20)\d\d\b", rows[j]) and re.fullmatch(r"(?:(?:EDITED |ED\. )?BY )?(?:[A-ZÁÉÍÓÚ][A-ZÁÉÍÓÚ'’.\-]*\s?){2,14}(?:\(?(?:eds?|EDS?)\.?\)?)?", rows[j - 1])), None)       # title / AUTHOR / Place: Publisher, year on lines of their own
    if k and k > 1:
        b = k - 2
        while b > 0 and k - b < 4 and not re.search(r"\.$|^[A-Z][\w ]{2,40}$|©|University", rows[b - 1]): b -= 1
        return dict(style="review-heading", work_type="book", title=tidy(join(rows[b:k - 1])), authors=tidy(re.sub(r"^(?:EDITED |ED\. )?BY ", "", rows[k - 1])), year=YEAR.search(rows[k]).group(0))
    if not g and not re.search(r"\b(?:[Bb]y|Edited|edited|eds?\.)\s[A-Z]", t):                    # Name. Title. Place: Publisher, year   |   NAME. Title. (Place: Publisher. year
        z = next((z for N in (NAMET, NAMET2) for z in (N.match(join(rows[j:]) if rows else t) for j in range(min(6, len(rows or [1])))) if z), None)
        if z and ys: return dict(style="review-heading", work_type="book", title=tidy(z.group("t")), authors=tidy(z.group("a")), year=ys[-1])
    if g: return dict(style="review-heading", work_type="book", title=tidy(g[-1].group(3)), authors=tidy(g[-1].group(1)), year=YEAR.search(t[g[-1].end():]).group(0))
    k = re.search(r"(?<=[a-z.] )(?=(?:[A-ZÁÉÍÓÚ][A-ZÁÉÍÓÚ'’:,\-]*\s+){3,}[^()]{0,200}?(?:By|Edited|BY)\b)", t)
    if k and k.start() < 160: t = t[k.start():]                       # words of the review before a heading in capitals
    m = (re.match(r"^\W*(.{4,250}?)[.,]?\s\(?(?:Edited by|By)\s([A-ZÁÉÍÓÚ][^()\d]{3,140}?)(?:[.,]?\s\(?(?:Pp|pp)\b|(?<![\s.][A-Z])\)?[.(]\s|\s\(|,\s(?=[A-Z][a-z]+:|\d))", t)
         or re.match(r"^\W*(.{4,250}?)[.,]?\s\(?(?:[Bb]y|BY|[Ee]dited by|[Ee]d(?:s|ited)?\.?(?: by)?)\s([A-ZÁÉÍÓÚ][^()\d]{3,140}?)(?:[.,]?\s\(?(?:Pp|pp)\b|(?<![\s.][A-Z])\)?[.(]\s|\s\(|,\s(?=[A-Z][a-z]+:|\d))", t))
    y = YEAR.findall(t); r = None
    if m: r = dict(style="review-heading", work_type="book", title=tidy(m.group(1)), authors=tidy(m.group(2)), year=(YEAR.findall(re.split(r"ISBN|[£$€]", t[m.end(2):])[0]) or ys or [None])[-1])
    else: r = parse_work(t, None, False) or {}
    if r and r.get("title") and y and not r.get("year"): r["year"] = y[0]
    if r and r.get("title") and (re.search(r"Click here|\bPress\b[^a-z]{0,8}\d{4}|^Press\b|^[a-z]", r["title"]) or not r.get("authors")): r["title"] = None        # not a heading we can read: the words stay, unparsed
    return r if r and r.get("title") else None
def run(base, out, shard, n):
    cat = open_sqlite_handle(f"{base}/catalogue.sqlite", read_only=True)
    P = cat.execute("select fname, doi, title, authors, year, container, doc_type, volume, page_range, doi_verified from catalogue where dup_of is null order by fname").fetchall()
    P = [p for i, p in enumerate(P) if i % n == shard]
    if os.environ.get("ONLY"): want = set(json.load(open(os.environ["ONLY"], encoding="utf8"))); P = [p for p in P if p[0] in want]        # for tests
    if os.environ.get("SLICE"): x, y = map(int, os.environ["SLICE"].split(":")); P = P[x:y]
    tx = [open_sqlite_handle(f"{base}/text_{s}.sqlite", read_only=True) for s in range(4)]
    if os.path.exists(out): os.remove(out)
    db = open_sqlite_handle(out); db.executescript("""pragma journal_mode=off; pragma synchronous=off;
    create table papers(paper text primary key, doi text, title text, authors text, year int, container text, doc_type text, volume text, page_range text, doi_verified int, text_from text, pdf_pages int, lists int, blocks int, refs int, remarks int, kinds text, repos text, secs real);
    create table refs(id integer primary key, paper text, pos int, block int, part int, kind text, note_no int, note_no_read text, pdf_page int, printed_page int, printed text, cls text, p_style text, p_type text, p_authors text, p_editors text, p_year text, p_title text, p_container text, p_volume text, p_issue text, p_pages text, p_doi text, p_url text, p_place_publisher text, p_short_title text, p_same_author int, cited_page text, refers_to int, refers_basis text, work_key text);
    create table archive_refs(id integer primary key, ref_id int, paper text, pdf_page int, printed_page int, found_in text, cls text, repo text, norm text, printed text, certainty text);
    create table remarks(paper text, block int, part int, pdf_page int, kind text, note_no int, printed text);""")
    rid = shard * 10_000_000; 
    T0 = time.time(); last_f = None; done = 0
    for f, doi, title, au, yr, cont, dt, vol, pr_, ver in P:
        if time.time() - T0 > 5: print("slow", round(time.time() - T0, 1), last_f, flush=True)
        T0 = time.time(); r = None; last_f = f; done += 1
        if done % 1000 == 0: db.commit(); print(done, "of", len(P), flush=True)
        for c in tx:
            r = c.execute("select text_z, chars from files where fname=?", (f,)).fetchone()
            if r: break
        o = f"{base}/ocr/{f[:-4]}.txt"; ocr = os.path.exists(o) and (r is None or (r[1] or 0) < 500 or r[1] < os.path.getsize(o) * 0.5)
        t = open(o, encoding="utf8", errors="replace").read() if ocr else zlib.decompress(r[0]).decode("utf8", "replace") if r and r[0] else ""
        B, body, pp, inf = refs_blocks(t, ocr, title or ""); doc = frozenset(x[2] for x in repos(clean(t)))
        LB = [b for b in B if b["kind"] in ("list", "numbered-list")]
        if len(LB) >= 8 and sum(bool(YEAR.search(b["text"][:200])) for b in LB) >= 0.8 * len(LB):        # a dated list: a short scrap with no date is the end of the entry before it
            keep = []
            for b in B:
                if keep and b["kind"] == "list" and keep[-1]["kind"] == "list" and len(b["text"]) < 90 and not YEAR.search(b["text"]) and not re.search(r"forthcoming|in press|n\.\s?d", b["text"], re.I): keep[-1]["text"] = join([keep[-1]["text"], b["text"]]); continue
                keep.append(b)
            B = keep
        keep = []                                       # 'Surname, First (1900)' on a line of its own, the title on the next
        for b in B:
            if keep and b["kind"] == keep[-1]["kind"] == "list" and len(keep[-1]["text"]) < 170 and re.match(r"[A-ZÀ-Ý][\w'’-]+,\s(?:(?:[A-ZÀ-Ý][\w'’.-]*|and|&|et|al\.?|de|von|van|der|eds?\.?)[,.]?\s)+\((?:1[89]|20)\d\d[a-z]?\)[.:]?$", keep[-1]["text"]) and re.match(r"[\"“‘'A-Z]", b["text"]) and (b["text"][0] in "\"“‘'" or not YEAR.search(b["text"][:60])) and len(re.findall(r"\w+", keep[-1]["text"])) < 22 and re.match(r"[A-Z][\w'’-]+,\s", keep[-1]["text"]): keep[-1]["text"] = join([keep[-1]["text"], b["text"]]); continue
            keep.append(b)
        B = keep; rows = []; rem = 0; pa = None; prev = None; pos = 0; K = {}
        for bi, b in enumerate(B):
            segs = split_note(b["text"]) if b["kind"] not in ("list", "numbered-list") else [b["text"]]
            cur = []
            for si, s in enumerate(segs):
                s = s.strip(); 
                if len(s) < 4: continue
                c = classify(s, b["kind"], doc, pa); w = c["w"] or {}
                if c["cls"] == "comment":
                    db.execute("insert into remarks values(?,?,?,?,?,?,?)", (f, bi, si, b["page"] + 1, b["kind"], b["num"], s[:1200])); rem += 1; continue
                pos += 1; rid += 1
                if w.get("authors"): pa = w["authors"]
                m = PAGES.search(s); K[b["kind"]] = K.get(b["kind"], 0) + 1
                q = dict(id=rid, cls=c["cls"], w=w, s=s, b=bi, num=b["num"], kind=b["kind"], si=si, sp=c["sp"], ref=None, basis=None, page=b["page"], pr=b["printed_page"], pos=pos, cp=m.group(1) if m and b["kind"] not in ("list", "numbered-list") else None)
                rows.append(q); cur.append(q)
            # --- a bare date after a newspaper is another number of that paper
            for i, q in enumerate(cur):
                if q["cls"] == "unparsed" and DATE0.match(q["s"]):
                    z = cur[i - 1] if i else (prev[1][-1] if prev and prev[1] else None)
                    if z and z["cls"] in ("newspaper", "newspaper-continued"):
                        q["cls"] = "newspaper-continued"; q["ref"] = z["id"]; q["basis"] = ("certain: date following a newspaper in the same note" if i else "possible: bare date in the note after a newspaper"); q["np"] = z.get("np") or next((x["repo"] for x in z["sp"] if x["cls"] == "newspaper"), None)
                        d = isodate(q["s"])
                        if q["np"] and d: q["sp"] = q["sp"] + [dict(cls="newspaper", repo=q["np"], norm=f"{q['np']} {d}", printed=q["s"], certainty="certain" if i else "possible")]
            # --- ibid: certain only when the thing meant can be one thing
            for i, q in enumerate(cur):
                if q["cls"] != "ibid": continue
                if i > 0: q["ref"], q["basis"] = cur[i - 1]["id"], "certain: the citation just before it in the same note"
                elif q["si"] == 0 and prev and b["num"] and prev[0] == b["num"] - 1 and len(prev[1]) == 1 and prev[2] == 0: q["ref"], q["basis"] = prev[1][0]["id"], "certain: the one citation in the note before"
                elif q["si"] == 0 and prev and prev[1]: q["ref"], q["basis"] = prev[1][-1]["id"], "possible: the last citation found before it"
            prev = (b["num"], cur, sum(1 for s in segs if len(s) >= 4) - len(cur))
        # --- op. cit. and short titles: to the one full citation in this paper they can mean
        full = [q for q in rows if q["cls"] in WORKC and q["w"].get("title")]; bys = {}
        for q in full:
            for a in {surname(q["w"].get("authors")), surname(q["w"].get("editors"))} - {""}: bys.setdefault(a, []).append(q)
        for q in rows:
            if q["cls"] not in ("op-cit", "short-title") or not q["w"].get("authors"): continue
            c = bys.get(surname(q["w"]["authors"]), []); works = {}
            for x in c: works.setdefault(norm(x["w"]["title"])[:40], x)
            st = norm(q["w"].get("short_title") or "")
            if st:
                h = [x for x in works.values() if (" " + norm(x["w"]["title"]) + " ").find(" " + st + " ") >= 0 or norm(x["w"]["title"]).startswith(st[:25]) and len(st) > 8]
                if len(h) == 1: q["ref"], q["basis"] = h[0]["id"], "certain: same surname and the short title stands in the full one"; continue
                if len(works) == 1: q["ref"], q["basis"] = next(iter(works.values()))["id"], "possible: only work here by that surname, title differs"
            elif len(works) == 1: q["ref"], q["basis"] = next(iter(works.values()))["id"], "certain: only work by that surname cited in this paper"
        byid = {q["id"]: q for q in rows}
        def root(q, d=0):
            """follow a chain of ibids; the chain is only as certain as its weakest step"""
            while q["ref"] and d < 60:
                if not q["basis"].startswith("certain"): return None
                q = byid[q["ref"]]; d += 1
            return q
        for q in rows:
            w = q["w"]; key = None
            if q["cls"] in WORKC and w.get("title"):
                a = surname(w.get("authors") or w.get("editors")); tn = norm(w["title"])
                if w.get("doi"): key = "doi:" + w["doi"]
                elif tn and w.get("year") and a: key = f"t:{tn}|{w['year'][:4]}|{a}"
                elif tn: key = f"p:{tn}|{(w.get('year') or '')[:4]}|{a}"
            q["key"] = key
        for q in rows:
            if q["key"] is None and q["ref"]:
                z = root(q)
                if z and z is not q: q["key"] = z["key"]
            w = q["w"]
            db.execute("insert into refs values(" + ",".join("?" * 31) + ")", (q["id"], f, q["pos"], q["b"], q["si"], q["kind"], q["num"], None if q["num"] or q["kind"] in ("list",) else "not read", q["page"] + 1, q["pr"], q["s"][:4000], q["cls"], w.get("style"), w.get("work_type"), w.get("authors"), w.get("editors"), w.get("year"), w.get("title"), w.get("container"), w.get("volume"), w.get("issue"), w.get("pages"), w.get("doi"), w.get("url"), w.get("place_publisher"), w.get("short_title"), 1 if w.get("same_author") else None, q["cp"], q["ref"], q["basis"], q["key"]))
            for x in q["sp"]: db.execute("insert into archive_refs(ref_id,paper,pdf_page,printed_page,found_in,cls,repo,norm,printed,certainty) values(?,?,?,?,?,?,?,?,?,?)", (q["id"], f, q["page"] + 1, q["pr"], q["kind"], x["cls"], x["repo"], x["norm"], x["printed"][:400], x["certainty"]))
        # --- the same classes named in the running text, and books under review
        by = {}
        for l in body: by.setdefault(l.p, []).append(l)
        for p, ls in by.items():
            s = join([l.t for l in ls])
            for x in find_all(s, doc):
                if x["certainty"] in ("no full date",): continue
                db.execute("insert into archive_refs(ref_id,paper,pdf_page,printed_page,found_in,cls,repo,norm,printed,certainty) values(?,?,?,?,?,?,?,?,?,?)", (None, f, p + 1, pp(p), "running text", x["cls"], x["repo"], x["norm"], x["printed"][:400], x["certainty"]))
        if dt in ("review", "short-item", "article"):
            for p, s, rr in reviewed(body):
                w = rparse(s, rr); pos += 1; rid += 1
                if not w and dt == "article": continue
                w = w or {}; a = surname(w.get("authors")); tn = norm(w.get("title") or "")
                key = f"t:{tn}|{w['year'][:4]}|{a}" if tn and w.get("year") and a else f"p:{tn}||{a}" if tn else None
                db.execute("insert into refs(id,paper,pos,kind,pdf_page,printed_page,printed,cls,p_style,p_type,p_authors,p_year,p_title,p_place_publisher,work_key) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", (rid, f, pos, "review-heading", p + 1, pp(p), s[:1000], "book" if w else "unparsed", w.get("style"), "book" if w else None, w.get("authors"), w.get("year"), w.get("title"), w.get("place_publisher"), key)); K["review-heading"] = K.get("review-heading", 0) + 1
        db.execute("insert into papers values(" + ",".join("?" * 19) + ")", (f, doi, title, au, yr, cont, dt, vol, pr_, ver, "ocr" if ocr else "pdf text" if len(t) > 200 else "none", inf["pages"], inf["lists"], len(B), sum(K.values()), rem, json.dumps(K), " ".join(sorted(doc)), round(time.time() - T0, 2)))
    db.commit(); print("shard", shard, "papers", len(P), "last id", rid)
if __name__ == "__main__": run(sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]))
