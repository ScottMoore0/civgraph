"""Cut a paper's text into notes and reference-list entries.
blocks(text) -> list of dict(kind, num, page, printed_page, text, zone_note)
 kind: list (reference list / bibliography), numbered-list, endnote, footnote, unmarked (citation-like lines with no marker found)."""
import re, unicodedata
from collections import Counter, defaultdict
BOILER = re.compile(r"^(?:Downloaded (?:from|by)|This content downloaded|All use subject to|terms of use, available|Core terms of use|.{0,60}subject to (?:the )?(?:Cambridge Core|JSTOR)|http\S*jstor\.org\S*|https?://(?:www\.)?(?:cambridge\.org/core|academic\.oup|about\.jstor)\S*|.{0,80}https?://doi\.org/10\.\S+$|.{0,60}(?:sagepub|tandfonline|oxfordjournals|muse\.jhu)\.\w+.{0,40}$|© ?(?:19|20)\d\d .{0,80}$|Copyright ©.{0,120}$|\W*at .{3,80} on (?:January|February|March|April|May|June|July|August|September|October|November|December) \d.*|.*(?:UTC|Library user on|\bAM|\bPM)$|Published online by Cambridge|Reproduced with permission|Access provided by)", re.I)
COVER = re.compile(r"Your use of the JSTOR archive|To cite this article:|Author\(s\):.{0,400}Stable URL|Project MUSE|You may not reproduce|For additional information about this article", re.S)
LIST_H = re.compile(r"^\W*(?:(?:\d{1,2}|[IVX]{1,4}|[A-H])[.):]?\s+)?(?:(?:select(?:ed|ive)?|general|further|works|cited|list of|primary|secondary|printed|published|unpublished|full|main|key)\s+){0,2}(?:references?(?:\s+(?:cited|list|and notes|and further reading))?|bibliograph(?:y|ies)|works cited|literature cited|sources cited|works consulted|r\s?e\s?f\s?e\s?r\s?e\s?n\s?c\s?e\s?s|b\s?i\s?b\s?l\s?i\s?o\s?g\s?r\s?a\s?p\s?h\s?y|further reading|sources|secondary (?:sources|works)|primary sources|manuscript sources|printed sources|publications|list of references|bibliographical (?:note|references))\s*[:.]?\s*(?:\d{1,4})?$", re.I)
STRONG_H = re.compile(r"references|bibliograph|cited|r\s?e\s?f\s?e\s?r\s?e\s?n", re.I)
NOTE_H = re.compile(r"^\W*(?:end\s?notes?|foot\s?notes?|notes?(?: and references?)?|references and notes|n\s?o\s?t\s?e\s?s|notes (?:to|on) (?:chapter|the text|pages?).{0,30})\W*(?:\d{1,4})?$", re.I)
END_H = re.compile(r"^\W*(?:(?:appendi(?:x|ces)|tables?|figures?|acknowledge?ments?|about the (?:authors?|contributors?)|notes? on contributors?|biographical notes?|author biograph\w*|correspondence|abstract|summary|r[ée]sum[ée]|zusammenfassung|index|notes?|end\s?notes?|supplementary material|funding|declaration of .{0,40}|orcid|disclosure statement|author information|chapter \w+|conflicts? of interest|address for correspondence|received \d.{0,40}|book reviews?|reviews?)\b.{0,40})$", re.I)
CITE = re.compile(r"\b(?:1[5-9]\d\d|20[0-3]\d)\b|\bpp?\.\s?[\dxvi]+|\bibid|\bop\.? ?cit|\bloc\.? ?cit|\bvol\.?\s|\b(?:MSS?|Ms)\b\.?|\bcf\.|\bed(?:s|ited|n)?\b\.?|\bidem\b|\bsee\b|\bCAB|\bD[./]\d|\bHansard\b|\bpassim\b|\bff?\.\s?\d|\bH\.?C\.?\b", re.I)
YEAR = re.compile(r"(?<!\d)(?:1[5-9]\d\d|20[0-3]\d)(?!\d)")
# some publishers' fonts hide digits and small capitals in private-use codes ; put them back
PUA = {0xf730 + i: str(i) for i in range(10)} | {0xf643 + i: str(i) for i in range(10)} | {0xf639 + i: str(i) for i in range(10)} | {0xf761 + i: chr(97 + i) for i in range(26)} | {0xf6dc: "1"}
COMB = {"´": "\u0301", "ˆ": "\u0302", "¨": "\u0308", "˜": "\u0303", "¸": "\u0327", "`": "\u0300"}
def accents(t):
    """'Da´il', 'Cafe´' -> one letter with its accent"""
    t = re.sub(r"([aeiouyAEIOUcCnNsSzZ])([´ˆ¨˜¸])(?=[a-zA-Z\s,.;:)’”]|$)", lambda m: unicodedata.normalize("NFC", m.group(1) + COMB[m.group(2)]) if len(unicodedata.normalize("NFC", m.group(1) + COMB[m.group(2)])) == 1 else m.group(0), t)
    return re.sub(r"([´ˆ¨˜])\s?([aeiouAEIOU])", lambda m: unicodedata.normalize("NFC", m.group(2) + COMB[m.group(1)]), t)
_M = r"(?:Jan(?:uary|\.)|Feb(?:ruary|\.)|Mar(?:ch|\.)|Apr(?:il|\.)|May|June|July|Aug(?:ust|\.)|Sept?(?:ember|\.)|Oct(?:ober|\.)|Nov(?:ember|\.)|Dec(?:ember|\.))"
GAP = re.compile(rf"(?<=\d)(?={_M}\s?,?\s?(?:1[5-9]|20)\d\d)"); GAP2 = re.compile(rf"\b({_M})(?=(?:1[5-9]|20)\d\d\b)")
def clean(t):
    t = t.translate(PUA)
    t = GAP2.sub(r"\1 ", GAP.sub(" ", t))                       # dates that lost their space: '1Feb. 1900', 'July1900'
    if any(c in t for c in "´ˆ¨˜¸"): t = accents(t)
    return (t.replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\ufb00", "ff").replace("\ufb03", "ffi").replace("\ufb04", "ffl").replace("\u00ad", "-").replace("\u00a0", " ").replace("\u2009", " ").replace("\u200a", " ").replace("\u2002", " ").replace("\u2003", " ").replace("\x00", "").replace("\ufeff", "").replace("\u2010", "-").replace("\u2011", "-").replace("\t", " ").replace("\u2005", " ").replace("\u202f", " "))
def join(lines):
    """rejoin broken lines; 'gover-' + 'nment' -> 'government'; keep a hyphen before a capital or digit"""
    o = ""
    for l in lines:
        l = l.strip()
        if not l: continue
        if o.endswith(("-", "¬")) and len(o) > 2 and o[-2].isalpha():
            if o[-1] == "¬" or l[0].islower(): o = o[:-1] + l
            else: o += l
        elif o and re.search(r"(?:https?://|www\.)\S*[/\-_=.&?%]$", o) and re.match(r"[\w%/?=&.\-~]+", l) and " " not in l.split(" ")[0] and not re.match(r"^[A-Z][a-z]+,?$", l.split(" ")[0]): o += l
        else: o += (" " if o else "") + l
    return re.sub(r"\s+", " ", o).strip()
class L:                                   # one printed line
    __slots__ = ("t", "p", "i", "n", "z")
    def __init__(s, t, p, i, n): s.t, s.p, s.i, s.n, s.z = t, p, i, n, None
def pages(text, ocr=False):
    if ocr:
        pp = re.split(r"^=== page \d+ ===\n?", text, flags=re.M)[1:]
    else: pp = text.split("\f")
    raw = []
    for k, p in enumerate(pp):
        rl = clean(p).split("\n"); short = sorted(len(x) for x in rl)
        if rl and short[len(rl) // 2] < 18 and sum(x[:1] == " " for x in rl) > 0.3 * len(rl):    # printed lines broken into words: a word that starts with a space goes on the line before
            m = []
            for x in rl:
                if m and x[:1] == " " and len(m[-1]) < 160: m[-1] += x if x.strip() else " "
                elif m and m[-1].endswith(" ") and len(m[-1]) < 160 and len(x) < 40: m[-1] += x
                else: m.append(x)
            rl = m
        ls = [re.sub(r"\s+", " ", x).strip() for x in rl]
        ls = [x for x in ls if x and not BOILER.match(x)]
        if k <= 1 and COVER.search(p[:3500]) and not re.search(r"\bibid\b|op\. cit", p, re.I) and len(ls) < 90: ls = []
        raw.append(ls)
    hd = Counter()
    key = lambda s: re.sub(r"[\W\d_]+", "", s).lower()
    for ls in raw:
        for x in {key(x) for x in ls[:3] + ls[-3:]}: hd[x] += 1
    lim = 3 if len(raw) > 5 else 2; out = []; off = Counter(); heads = {}
    for k, ls in enumerate(raw):
        o = []; n = len(ls)
        for i, x in enumerate(ls):
            edge = i < 3 or i >= n - 3; kk = key(x)
            if edge:
                m = re.fullmatch(r"\W*(\d{1,4})\W*", x) or re.match(r"^(\d{1,4})\s{1,}[A-Z]", x) or re.search(r"[A-Za-z.]\s{1,}(\d{1,4})$", x)
                if m and (i < 2 or i >= n - 2): off[int(m.group(1)) - k] += 1
                if re.fullmatch(r"\W*\d{1,4}\W*", x) and (i < 2 or i >= n - 2): o.append((x, 1)); continue
                if kk and hd[kk] >= lim and not (LIST_H.match(x) and (hd[kk] < 2 or i < 3 and len(x) < 40 and not any(kk == key(y) for ps in raw[max(0, k - 2):k] for y in ps[:3] + ps[-3:]))) and len(kk) > 3: o.append((x, 1)); continue
            o.append((x, 0))
        out.append(o)
    best = off.most_common(1); shift = best[0][0] if best and best[0][1] >= max(2, len(raw) * 0.4) else None
    lines = []
    for k, o in enumerate(out):
        kept = [x for x, d in o if not d or (shift is not None and re.fullmatch(r"\W*\d{1,4}\W*", x) and int(re.sub(r"\D", "", x)) - k != shift)]
        for i, x in enumerate(kept): lines.append(L(x, k, i, len(kept)))
    return lines, shift, len(raw)

# ---------- numbered notes: the best rising chain of numbers over the whole paper
NUM = re.compile(r"^[^\w\s\[(]{0,2}([\[(]?)(\d{1,3}(?=\W|[A-ZÁÉÍÓÚa-z])(?![OolIi]\W)|[0-9lIiOoSB|]{1,3})([\])]?[.,:]?)(\s*)(.*)$")
GLUE = re.compile(r"^\d{1,3}(?:st|nd|rd|th|[-–]\d|,\d{3}|\.\d|/\d|%|s\b)|^\d{1,3}\s?(?:per cent|%|percent|km|miles|million|years?|members|seats|votes)")
FIX = str.maketrans("lIi|OoSB", "11110058")
CITY = re.compile(r"\((?:[A-Z][\w.,&\-\s:]+,?\s)?(?:c\.\s?)?(?:1[5-9]|20)\d\d")
def candidates(ls):
    c = []
    for k, l in enumerate(ls):
        if GLUE.match(l.t): continue
        m = NUM.match(l.t)
        if not m: continue
        b, num, end, sp, rest = m.groups()
        clean_no = num.isdigit()
        if not clean_no:
            if not re.search(r"\d", num) and not (len(num) == 1 and num in "lIi|" and sp): continue
            if not sp and not end: continue
            if num in ("I", "i") and not re.match(r"(?:Ibid|See|[A-Z][a-z]+,|[A-Z]\.\s?[A-Z])", rest): continue
        n = int(num.translate(FIX) if not clean_no else num)
        if n == 0: continue
        if not rest:
            if k + 1 >= len(ls) or ls[k + 1].p != l.p: continue
            rest = ls[k + 1].t
            w = 0.55
        else: w = 1.0
        ahead = rest; q = k + 1
        while len(ahead) < 200 and q < len(ls) and q < k + 14 and ls[q].p == l.p and (q < k + 4 or len(ls[q].t) < 30): ahead += " " + ls[q].t; q += 1
        a = ahead[:220]; f = rest[:1]
        if f.isdigit() or f in ".,;:)-–": w *= 0.25
        elif f.islower(): w *= 0.6 if re.match(r"(?:ibid|op\.|see|cf|quoted|cited|e\.g|for|de |van |von |in |i?bid|loc)", rest) else 0.2
        w *= 1.0 if len(CITE.findall(a)) >= 2 else 0.7 if CITE.search(a) else 0.3
        if re.match(r"\W{0,2}(?:Ibid|Op\. cit|See |Cf|Idem)", rest, re.I): w = max(w, 1.2)
        if not clean_no: w *= 0.6
        if n > 400: w *= 0.5
        pos = l.i / max(1, l.n)
        c.append((k, n, w, l.p, pos))
    return c
def chain(c):
    """dynamic programme: rising numbers, small gaps cheap; a restart at 1 allowed at a cost"""
    n = len(c)
    if not n: return []
    best = [0.0] * n; prev = [-1] * n; W = 260
    top = (-1, -1.0); tops = []                       # best score of any chain ending before i
    for i, (k, num, w, p, pos) in enumerate(c):
        s = w if num <= 3 else w - min(1.5, 0.15 * num); b = -1
        if tops and num <= 3 and tops[-1][1] - (1.0 + 0.8 * (num - 1)) + w > s: s = tops[-1][1] - (1.0 + 0.8 * (num - 1)) + w; b = tops[-1][0]
        for j in range(i - 1, max(-1, i - W), -1):
            g = num - c[j][1]
            if g < 1 or g > 12: continue
            dp = p - c[j][3]
            if dp > 12: break
            v = best[j] + w - 0.35 * (g - 1) - 0.05 * max(0, dp - 1)
            if v > s: s, b = v, j
        best[i], prev[i] = s, b
        tops.append((i, s) if not tops or s > tops[-1][1] else tops[-1])
    i = tops[-1][0]; o = []
    while i >= 0: o.append(c[i]); i = prev[i]
    return o[::-1]
def good_runs(ch, ls):
    """keep runs that look like notes, drop numbered paragraphs and tables"""
    runs = []; cur = []
    for x in ch:
        if cur and x[1] <= cur[-1][1]: runs.append(cur); cur = []
        cur.append(x)
    if cur: runs.append(cur)
    k = []
    for r in runs:
        s = sum(x[2] for x in r) / len(r)
        if (len(r) >= 3 and s >= 0.55) or (len(r) >= 8 and s >= 0.45) or (len(r) <= 2 and s >= 0.95 and r[0][1] <= 2 and r[0][4] > 0.4): k.append(r)
    return k
TERM = re.compile(r"[.)\]’”\"'?!]\W*$|\d\W*$")
def looks_cite(s): return len(CITE.findall(s)) >= 1
def cut_tail(ls, a, b, lone=False):
    """last note of a page: stop where the text stops looking like a note"""
    e = a + 1; size = len(ls[a].t)
    width = sorted(len(ls[x].t) for x in range(max(0, a - 15), min(len(ls), a + 15)))[-5:][0] if True else 60
    while e < b:
        prev = ls[e - 1].t; nx = " ".join(x.t for x in ls[e:min(b, e + 3)])
        if TERM.search(prev) and (size > 1100 or not looks_cite(nx)) and size > 15: break
        if TERM.search(prev) and size > 500 and ls[e].t[:1].islower(): break
        if NOTE_H.match(ls[e].t) or LIST_H.match(ls[e].t) or re.fullmatch(r"[IVX]{1,5}\.?", ls[e].t): break
        size += len(ls[e].t); e += 1
        if size > 3500: break
    return e
GARB = re.compile(r"^(?:[^\w\s(\[]{1,3}\s?[\dlIOoSB]{0,3}\s?(?=[A-ZÁÉÍÓÚ'‘“\"])|[\dlIiOoSB]{1,3}[^\w\s(\[]{0,2}\s?(?=[A-ZÁÉÍÓÚ][a-z.])|\S{1,3}\s(?=Ibid|Op\. cit|See ))")
NOTGARB = re.compile(r"^['‘“\"][A-ZÁÉÍÓÚ][\w'’]*,? (?:[a-z]|[A-Z])|^(?:[A-Z]\.|Ii?|In|Is|If|It|So|Of|On|Or|Bo?|Il|[lIO]['’])\s?[A-Z]|^\d{1,3} ?(?:%|per)|^[-–—]")
def is_garbled_start(t, prev):
    return bool(TERM.search(prev) and GARB.match(t) and not (NOTGARB.match(t) and not re.match(r"^[\"“‘'*^%&#~°®©]{1,3}(?:[A-Z][\w'’]+, |Ibid|See |Cf)", t)))
def split_cluster(T):
    """T: lines of one cluster of notes; cut where a line begins with a spoilt note number"""
    parts = [[T[0]]]
    for a in range(1, len(T)):
        if is_garbled_start(T[a], T[a - 1]) or (TERM.search(T[a - 1]) and re.match(r"^\. ?(?=[A-Z'‘“\"])|^(?:Ibid|Op\. cit)", T[a])): parts.append([])
        parts[-1].append(T[a])
    return [strip_mark(join(p)) for p in parts]
def strip_mark(t): 
    m = GARB.match(t)
    if m and not NOTGARB.match(t): t = t[m.end():]
    return re.sub(r"^[.\s*†‡§¶^]+(?=\S)", "", t)
def numbered(ls, tag):
    out = []
    for r in good_runs(chain(candidates(ls)), ls):
        for q, x in enumerate(r):
            k = x[0]; nx = r[q + 1] if q + 1 < len(r) else None
            page_end = k
            while page_end < len(ls) and ls[page_end].p == x[3]: page_end += 1
            if nx and nx[3] == x[3] and nx[1] - x[1] <= 6: e = nx[0]
            elif nx and nx[3] == x[3] + 1 and nx[4] < 0.12 and nx[1] == x[1] + 1: e = nx[0]           # endnotes running on over the page
            else:
                e = cut_tail(ls, k, page_end)
                if nx and nx[3] == x[3]: e = min(e, nx[0])
            if x[3] and e == page_end and e < len(ls) and nx and nx[3] == x[3] + 1 and not TERM.search(ls[e - 1].t): # note runs over to the next page's notes
                j = nx[0] - 1; g = []
                while j >= e and len(g) < 6 and looks_cite(ls[j].t): g.append(j); j -= 1
                extra = g[::-1] if g and ls[g[-1]].i > ls[g[-1]].n * 0.4 else []
            else: extra = []
            gap = (nx[1] - x[1] - 1) if nx and nx[3] == x[3] else 3 if e - k > 3 else 0
            idx = list(range(k, e)) + extra
            parts = [[idx[0]]]
            for y in idx[1:]:
                t = ls[y].t
                if gap > 0 and is_garbled_start(t, ls[y - 1].t):
                    parts.append([]); gap -= 1
                parts[-1].append(y)
            for z, ps in enumerate(parts):
                for y in ps: ls[y].z = tag
                tx = join([ls[y].t for y in ps])
                tx = re.sub(r"^[^\w\s\[(]{0,2}[\[(]?(?:\d{1,3}(?![OolIi]\W)|[0-9lIiOoSB|]{1,3})[\])]?[.,:]?\s*", "", tx) if z == 0 else strip_mark(tx)
                out.append(dict(num=x[1] if z == 0 else None, page=ls[ps[0]].p, text=tx, first=ps[0], guessed=z > 0))
    return out

# ---------- reference lists without numbers
NAME = r"(?:(?:[Dd]e|[Vv]an|[Vv]on|[Dd]er|[Dd]en|[Ll]a|[Ll]e|[Dd]u|[Mm]ac|Mc|Ó|O|Ní|Nic|Uí|St\.?|Ua|[Dd]i|[Dd]a)[ '’`]\s?)*[A-ZÁÉÍÓÚÀÈÖÜÄØÅÇŠŽ][\w'’`´\-]*"
A1 = re.compile(r"^\W{0,2}(" + NAME + r"(?:[ \-]" + NAME + r"){0,2}),\s?(?:[A-Z](?:\.|\b)|[A-ZÁÉÍÓÚ][a-zéáíóú]+|[A-ZÁÉÍÓÚ]{2,}\b)")
A2 = re.compile(r"^\W{0,2}(" + NAME + r")\s(?:[A-Z]\.?[\s\-]?){1,3}(?:,|\(|and|&|et al|$|:|\.|\d)")
A3 = re.compile(r"^\W{0,2}(?:[A-Z]\.[\s\-]?){1,3}(" + NAME + r")")
A4 = re.compile(r"^\W{0,2}(?!In )([A-ZÁÉÍÓÚ][^.()\d]{1,140}?)(?:\s?\([A-Z][\w&. ]{1,14}\))?[,.]?\s*(?:[\[(](?:c\.\s?)?(?:1[5-9]\d\d|20[0-3]\d|n\.\s?d|forthcoming|in press)|(?:1[5-9]\d\d|20[0-3]\d)[a-z]?[.,:]\s)")
A5 = re.compile(r"^\W{0,1}(?:[—–―_]{1,}|-{2,}|[-–—]\s?[-–—]+|~{2,})[\s,.(\[]*(?=.)")
HARV = re.compile(r"^\W{0,2}(?:[^\d()\[\]]|\((?!eds?\b)[A-Z][\w .&’'\-]{1,45}\)){2,260}?[,.]?\s*(?:\(?(?:eds?|editors?|comp|dir)\.?\)?s?[,.]?\s*)?[\[(]?(?:c\.\s?|(?:January|February|March|April|May|June|July|August|September|October|November|December) (?:\d{1,2}, )?)?(?:1[5-9]\d\d|20[0-3]\d)[a-z]?(?:\s?[\[(/–-]\s?(?:1[5-9]|20)?\d\d[\])]?)?(?:[\])]|[.,:]\s|\s)")
def skey(t):
    m = A1.match(t) or A2.match(t) or A3.match(t)
    s = m.group(1) if m else t
    s = re.sub(r"^\W*(?:the|an?)\s", "", s.lower()); s = re.sub(r"[^a-z]", "", s.replace("ó", "o").replace("á", "a").replace("é", "e").replace("í", "i").replace("ú", "u").replace("ö", "o").replace("ü", "u"))
    return re.sub(r"^mc", "mac", s)[:6]
PUBL = re.compile(r"^\W{0,2}(?:(?:London|Dublin|Belfast|Oxford|Cambridge|New York|Cork|Galway|Manchester|Edinburgh|Paris|Chicago|Princeton|Harmondsworth|Syracuse|Basingstoke|Aldershot|Bristol|Berkeley|Boston|Washington|Philadelphia|Toronto|Leicester|Liverpool|Glasgow|Brussels|Routledge|Macmillan|Palgrave|Penguin|Longman|Blackwell|Sage|Springer|Elsevier|Ashgate|Berg|Methuen|Edited|In|Vol|Available|Accessed|Retrieved|Unpublished|Paper|Special|Journal|Review|Report|Proceedings|Studies|Press|Department of \w+, University)\b[,:. ]|[^,]{0,40}(?:University )?Press\b)")
def list_entries(ls, idx):
    """idx: line numbers of the list zone. Returns starts by the best nearly-alphabetical chain."""
    N = len(idx); T0 = [ls[i].t for i in idx]
    if not N: return []
    # a line broken into single words by the PDF is read together with the words that follow it
    T = []
    for a in range(N):
        v = T0[a]; b = a + 1
        while len(v) < 30 and b < N and b < a + 7 and len(T0[a]) < 26: v = join([v, T0[b]]); b += 1
        T.append(re.sub(r"^([A-ZÁÉÍÓÚ][A-ZÁÉÍÓÚ'’\-]+)\. (?=[A-Z]\.)", r"\1, ", v))
    ln = sorted(len(x) for x in T0); width = ln[int(len(ln) * 0.8)] if ln else 60
    hv = 0; nm = 0
    for a in range(N):
        if A1.match(T[a]) or A2.match(T[a]):
            nm += 1; J = join(T0[a:a + (3 if len(T0[a]) > 25 else 10)]); hv += bool(HARV.match(J[:300]) and YEAR.search(J[:170]))
    harvard = nm and hv / nm > 0.45
    C = []
    for a in range(N):
        t = T[a]; prev = T0[a - 1] if a else "."; j3 = join(T0[a:a + (3 if len(T0[a]) > 25 else 12)])[:400]; s = 0.0
        endp = bool(TERM.search(prev)) or bool(re.search(r"https?://\S+$|www\.\S+$", prev)); short = len(prev) < width * 0.75
        since = ""; b = a - 1
        while b >= 0 and a - b < 7 and not since.count(" ") > 25:
            since = T0[b] + " " + since
            if A1.match(T0[b]) or A2.match(T0[b]) or A5.match(T0[b]): break
            b -= 1
        d = (bool(A5.match(t)) and len(t) > 3) or bool(harvard and endp and (YEAR.search(since) or len(since) > 200) and re.match(r"^[\[(](?:1[5-9]|20)\d\d[a-z]?[\])][.,:]?(?:\s+[A-Z‘“'\"]|$)|^(?:1[5-9]|20)\d\d[a-z]?[.,:]?\s+[A-Z‘“]", t))
        if d: s = 2.5
        else:
            n1, n2, n3, n4 = A1.match(t), A2.match(t), A3.match(t), A4.match(j3[:220])
            if not re.match(r"^\W{0,2}(?:[A-ZÁÉÍÓÚ]|de |van |von |al-)", t): continue
            strongnext = a + 1 < N and (A1.match(T[a + 1]) or A2.match(T[a + 1])) and HARV.match(join(T[a + 1:a + 3])[:300]) and not YEAR.search(t)
            if harvard and strongnext and TERM.search(T0[a]): continue
            if PUBL.match(t) and not (n1 and HARV.match(j3[:300]) and re.match(r"^\W?\w+, [A-Z]\.", t)): continue
            if n1: s = 1.4
            elif n2: s = 1.3
            elif n4: s = 0.8
            elif n3: s = 0.6
            elif endp and re.match(r"^\W{0,2}[A-Z]", t): s = 0.3
            else: continue
            if harvard:
                h = HARV.match(j3[:300]) and YEAR.search(j3[:190])
                s += 1.0 if h else -0.9
            if strongnext and not n1: s -= 1.0
            if re.match(r"^\W?In[: ]", t): s -= 1.5
            s += 0.5 if endp else -1.1
            s += 0.35 if short else 0
            if re.search(r"(?:\band|&|,|:|\bin|\bof|\bthe|\bby|\beds?\.?|\bvol\.|\bpp?\.|[A-Z]\.)$", prev) and not re.search(r"\d\.?$", prev): s -= 1.2
        if s > 0: C.append((a, s, None if d else skey(t)))
    if not C: return []
    # best chain by key order; stepping back in the alphabet costs (section breaks do it honestly)
    keys = sorted({c[2] for c in C if c[2]}); K = {k: i + 1 for i, k in enumerate(keys)}; M = len(keys) + 1
    fen = [(-1.0, -1)] * (M + 1)
    def q(i):
        r = (0.0, -1)
        while i > 0:
            if fen[i][0] > r[0]: r = fen[i]
            i -= i & -i
        return r
    def u(i, v):
        while i <= M:
            if v[0] > fen[i][0]: fen[i] = v
            i += i & -i
    B = []; P = []; tot = (0.0, -1); keyat = []
    for i, (a, s, k) in enumerate(C):
        if k is None:                                  # dash entry: takes the running chain as it is
            v, p = tot; kk = keyat[p] if p >= 0 else 1
        else:
            kk = K[k]; v, p = q(kk)
            if tot[0] - 1.6 > v: v, p = tot[0] - 1.6, tot[1]
        B.append(v + s); P.append(p); keyat.append(kk); u(kk, (v + s, i))
        if v + s > tot[0]: tot = (v + s, i)
    i = tot[1]; st = []
    while i >= 0: st.append(C[i][0]); i = P[i]
    return st[::-1]
def valid_entry(t): return bool(YEAR.search(t) or re.search(r"n\.\s?d\.|forthcoming|https?://|\bMSS?\b|in press|vol\.|pp\.", t, re.I)) and len(t) > 20

BIBTITLE = re.compile(r"bibliograph(?!ical essay)|writings on irish|publications on|theses on|research on irish history|select list|list of (?:publications|articles|books)|recent (?:publications|articles)|periodical literature|books received", re.I)
def headless(ls):
    """author-year or bibliography lists whose heading is lost: many alphabetical entry starts close together"""
    H = []
    for k, l in enumerate(ls):
        if l.z is not None or not (A1.match(l.t) or A2.match(l.t)): continue
        j3 = join([x.t for x in ls[k:k + 3]])
        if HARV.match(j3[:300]) and YEAR.search(j3[:190]) and (k == 0 or TERM.search(ls[k - 1].t) or ls[k - 1].p != l.p): H.append(k)
    z = []; cur = []
    for k in H:
        if cur and k - cur[-1] > 9: z.append(cur); cur = []
        cur.append(k)
    if cur: z.append(cur)
    o = []
    for c in z:
        ks = [skey(ls[k].t) for k in c]; up = sum(a <= b for a, b in zip(ks, ks[1:]))
        if len(c) >= 5 and up >= 0.75 * (len(c) - 1): o.append((c[0], min(len(ls), c[-1] + 4)))
    return o
def refs_blocks(text, ocr=False, title=""):
    ls, shift, npages = pages(text, ocr); out = []
    pr = lambda p: (p + shift) if shift is not None else None
    N = len(ls); i = 0; zones = []
    # 1 reference lists under a heading
    while i < N:
        if ls[i].z is None and LIST_H.match(ls[i].t) and len(ls[i].t) < 60:
            j = i + 1; look = []; q = j; ch = 0
            while q < N and (len(look) < 45 or ch < 1800) and len(look) < 200: look.append(ls[q].t); ch += len(ls[q].t); q += 1
            y = sum(bool(YEAR.search(x)) for x in look); nm = sum(bool(A1.match(x) or A2.match(x) or A5.match(x) or re.match(r"^[\[(]?\d{1,3}[\])]?[.\s]", x)) for x in look)
            strong = bool(STRONG_H.search(ls[i].t))
            near = strong and sum(bool(YEAR.search(x)) for x in look[:14]) >= 3 and sum(bool(A1.match(x) or A2.match(x) or A5.match(x)) for x in look[:14]) >= 3          # a short list at the end of a chapter
            if near or y >= (2 if strong else 5) and nm >= (2 if strong else 6) and (y >= 0.12 * min(len(look), ch / 45)):
                e = j; dry = 0; lastk = ""
                while e < N:
                    t = ls[e].t
                    if e > j + 2 and END_H.match(t) and not YEAR.search(t) and len(t) < 70 and re.match(r"^\W*(?:\d|[A-Z])", t) and (TERM.search(ls[e - 1].t) or ls[e].p != ls[e - 1].p):
                        nxt = " ".join(x.t for x in ls[e + 1:e + 60])[:600]
                        more = [] if NOTE_H.match(t) else [x for x in range(e + 1, min(N, e + 480)) if (A1.match(ls[x].t) or A2.match(ls[x].t)) and HARV.match(join([y.t for y in ls[x:x + 3]])[:300]) and skey(ls[x].t)[:1] >= lastk]
                        if len(more) >= 4 or (len(more) >= 2 and more[0] - e < 40):
                            if re.match(r"\W*(?:tables?|figures?)\b", t, re.I) or more[0] - e > 25:          # a table set in the middle of the list
                                for x in range(e, more[0]): ls[x].z = "table"
                                e = more[0]; dry = 0; continue
                        elif NOTE_H.match(t) or len(YEAR.findall(nxt)) < 2: break
                    if A1.match(t): lastk = skey(t)[:1]
                    dry = dry - 0.6 if len(t) < 25 else dry
                    dry = 0 if (CITE.search(t) or A1.match(t) or A2.match(t) or "http" in t) else dry + 1
                    if dry > 14: e -= 14; break
                    e += 1
                zones.append((i, j, e)); 
                for x in range(i, e): ls[x].z = ls[x].z or "list"
                i = e; continue
        i += 1
    if BIBTITLE.search(title or "") and sum(b - a for h, a, b in zones) < 0.4 * N and N > 20:
        for x in ls: x.z = None
        zones = [(None, 0, N)]
    elif not zones:
        for a, b in headless(ls):
            zones.append((None, a, b))
            for x in range(a, b): ls[x].z = "list"
    for h, a, b in zones:
        sub = [x for x in ls[a:b] if x.z != "table"]
        for x in sub: x.z = None
        cs = candidates(sub); ch = good_runs(chain(cs), sub); cov = sum(len(r) for r in ch)
        ent = list_entries(sub, list(range(len(sub))))
        hd = ls[h].t if h is not None else "(no heading)"
        if cov >= 5 and cov >= 0.45 * len(ent):
            nb = numbered(sub, "list")
            covered = sum(x.z is not None for x in sub)
            lead = nb and nb[0]["num"] == 1 and sub[0].z is not None            # a list that starts at 1 under its heading, with a table or an appendix after it
            if covered > 0.6 * len(sub) or lead:
                for x in sub: x.z = "list" if covered > 0.6 * len(sub) or x.z is not None else None
                for q in nb: out.append(dict(kind="numbered-list", num=q["num"], page=q["page"], printed_page=pr(q["page"]), text=q["text"], heading=hd))
                continue
        for x in sub: x.z = "list"
        st = ent
        if not st: continue
        if st[0] > 0: st = [0] + st if valid_entry(join([x.t for x in sub[:st[0]]])) else st
        txt = [join([x.t for x in sub[st[u]:(st[u + 1] if u + 1 < len(st) else len(sub))]]) for u in range(len(st))]
        keep = []                                     # an author's name left alone on its line goes with what follows
        for u, s in enumerate(st):
            if keep and len(run) < 75 and not YEAR.search(run) and not HARV.match(txt[u][:200] if A1.match(txt[u]) else ""): run += " " + txt[u]; continue
            keep.append(s); run = txt[u]
        st = keep
        for u, s in enumerate(st):
            e = st[u + 1] if u + 1 < len(st) else len(sub)
            if u + 1 == len(st): e = min(e, s + 12); e = max(s + 1, next((z for z in range(s + 1, e) if TERM.search(sub[z - 1].t) and not CITE.search(" ".join(y.t for y in sub[z:z + 2])) and "http" not in sub[z].t), e))
            tx = join([x.t for x in sub[s:e]]); d = bool(A5.match(tx))
            out.append(dict(kind="list", num=None, page=sub[s].p, printed_page=pr(sub[s].p), text=tx, heading=hd, same_author=d))
    for x in ls:
        if x.z == "table": x.z = None
    # 2 numbered notes over what is left
    rest = [x for x in ls if x.z is None]
    nh = [k for k, x in enumerate(rest) if NOTE_H.match(x.t) and len(x.t) < 40]
    nb = numbered(rest, "note")
    perpage = Counter(q["page"] for q in nb); endp = set()
    for k in nh: endp.add(rest[k].p)
    for q in nb:
        l = rest[q["first"]]; full = perpage[q["page"]] >= 5 and min(rest[z["first"]].i / max(1, rest[z["first"]].n) for z in nb if z["page"] == q["page"]) < 0.2
        after = any(rest[k].p <= q["page"] and k < q["first"] for k in nh)
        out.append(dict(kind="endnote" if after and (full or q["page"] in endp) or full and q["page"] >= npages * 0.6 else "footnote", num=q["num"], page=q["page"], printed_page=pr(q["page"]), text=q["text"], heading=None, guessed=q["guessed"]))
    # 3 notes with signs (* † ‡ §) and citation-like lines that no number was found for
    byp = defaultdict(list)
    for x in rest:
        if x.z is None: byp[x.p].append(x)
    for p, xs in byp.items():
        k = 0; n = len(xs)
        while k < n:
            t = xs[k].t; sym = re.match(r"^([*†‡§¶]{1,3}|\^|\. ?(?=[A-Z'‘“\"])|t(?= [A-Z][a-z]+,)|[®©°•■♦]\s?)\s?(?=[\w'‘“\"])", t); 
            strong = STRONG.search(t)
            if (sym and looks_cite(join([y.t for y in xs[k:k + 3]])) and xs[k].i > xs[k].n * 0.35) or strong:
                s = k; 
                if not sym:                          # step back to where the sentence begins
                    while s > 0 and k - s < 4 and not TERM.search(xs[s - 1].t) and xs[s - 1].z is None and xs[s].i == xs[s - 1].i + 1: s -= 1
                e = k + 1
                while e < n and e - s < 9 and xs[e].i == xs[e - 1].i + 1:
                    if TERM.search(xs[e - 1].t) and not looks_cite(xs[e].t): break
                    e += 1
                for y in xs[s:e]: y.z = "unmarked"
                for tx in split_cluster([y.t for y in xs[s:e]]): out.append(dict(kind="sign-note" if sym else "unmarked", num=None, page=p, printed_page=pr(p), text=tx, heading=None))
                k = e
            else: k += 1
    body = [x for x in ls if x.z is None]
    return out, body, pr, dict(pages=npages, shift=shift, lists=len(zones), lines=N)
STRONG = re.compile(r"\bibid\b|\bop\.? ?cit\b|\bloc\.? ?cit\b|\((?:London|Dublin|Belfast|Oxford|Cambridge|New York|Cork|Manchester|Edinburgh|Paris|Chicago|Princeton|Harmondsworth|Galway|Kingston|Leicester|Syracuse|Basingstoke|Aldershot|Tralee|Naas|Blackrock|Berkeley|Boston)[^()]{0,40},?\s(?:1[5-9]|20)\d\d\)|\b\d{1,3}\s?\((?:1[89]|20)\d\d(?:-\d{1,2})?\),?\s?(?:pp?\.?\s?)?\d+[-–]\d+|\(?(?:unpublished )?(?:Ph\.?\s?D\.?|M\.?A\.?|D\.?Phil\.?)\s(?:thesis|dissertation)", re.I)
