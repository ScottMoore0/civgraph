"""Turn a note into single citations, class each, and guess its fields. Everything here is a guess and is stored as 'parsed'."""
import re
from refs_norm import norm, surname, fold
from classes import find_all, roman, isodate
from split import YEAR, NAME, A5
F = re.I
IBID = re.compile(r"^\W{0,3}(?:See |Cf\.? |In |Quoted in |Cited in )?(?:[IlT1]b[il1]d(?:em)?|Ib\.|Idem|Id\.(?=[ ,]))\b\.?", F)
OPCIT = re.compile(r"\b(?:op\.?\s?cit|loc\.?\s?cit|art\.? cit)\b|\bsupra\b,?\s(?:note|n\b)|\b(?:above|cited),? n(?:ote)?\.?\s\d", F)
LOWOK = set("and et al van de von der den la le du di da del the of for in with eds ed editor editors ten ter y e i & others dir".split())
CITYC = re.compile(r"[.,;]?\s\(?(?=(?:London|Dublin|Belfast|Oxford|Cambridge|New York|Cork|Galway|Manchester|Edinburgh|Paris|Chicago|Princeton|Harmondsworth|Syracuse|Basingstoke|Aldershot|Farnham|Bristol|Berkeley|Boston|Washington|Philadelphia|Baltimore|Toronto|Leicester|Liverpool|Glasgow|Limerick|Maynooth|Brussels|The Hague|Lanham|Westport|Notre Dame|New Haven|Thousand Oaks|Cheltenham|Abingdon|Houndmills|Hemel Hempstead|Englewood Cliffs|Bloomington|Ann Arbor|Ithaca|Durham|Luxembourg|Geneva|Berlin|Amsterdam|Stanford|New Jersey|Derry|Tralee|Kilkenny|Naas|Newbridge|Blackrock)\b(?:[,\s]+[A-Z][\w.]*){0,3}\s?:\s)")
LEAD0 = r"(?:(?:but |and )?(?:see(?: also| further| especially| generally| in particular| for example| for instance|,? e\.g\.|,? inter ali[ao]s?)?|cf\.?(?: also)?|compare|also|quoted (?:in|by|from)|cited (?:in|by)|citing|quoting|reprinted in|e\.g\.|for example|for instance|inter ali[ao]s?|among others|notably|especially|esp\.|viz\.?|from|as in|discussed in|reviewed in)[,:]?\s+)"
LEAD = re.compile(r"^\W{0,2}(?:(?-i:(?:and|or|or by|and by)\s(?=[A-Z]))" + LEAD0 + r"*|" + LEAD0 + r"+)", F)
LEAD2 = re.compile(r"^(?:For|On)\b[^.;()]{3,200}?,?\s(?:see(?: also| especially| for example| in particular| generally|,? esp\.?|,? e\.g\.)?|cf\.?)[,:]?\s+(?=[A-Z'‘“\"])")
QO = "‘“\"'`"
ABBR = re.compile(r"(?:\b(?:[A-Z]|Mr|Mrs|Dr|St|Rev|Sir|vol|vols|no|nos|ed|eds|edn|pp?|ch|chap|pt|ser|cf|Co|ff?|repr|rev|trans|Fr|Jr|Sr|Prof|Capt|Col|Gen|Hist|Soc|Jn|Jnl|Ir|Stud|Econ|Proc|Trans|Rec|Archaeol|Univ|viz|al|c|ca|Feb|Jan|Mar|Apr|Aug|Sept?|Oct|Nov|Dec|Parl|Deb|comp|introd?|Ltd|Inc|Hon|Lt|Bros|Dept|Govt?|Gt|Brit|Eng|Lond|Dub|Nat|Lib|Arch|Pol|Rev|J|Int|Am|Sci|Med|fig|n))\.$")
ANDW = re.compile(r"(?<=[)\d])(,?\s(?:and|&)\s)(?=(?:also |see |in )*(?:[A-ZÁÉÍÓÚ][\w'’.\-]*\s?){1,5}(?:, (?:[A-Z][\w'’.\-]*\s?){1,5})*(?:,? and (?:[A-Z][\w'’.\-]*\s?){1,5})?,\s[A-Z‘“])")
EMB = re.compile(r"(?<=[a-z)])([:.])\s(?=(?:[A-Z]\.\s?){1,3}[A-Z][\w'’\-]+(?: [A-Z][\w'’\-]+)?,\s[‘“])")
def split_note(t):
    """cut at ';' outside brackets and quotes, and at a full stop between two complete citations"""
    parts = []; d = 0; cur = ""; q = False
    for i, ch in enumerate(t):
        if ch in "([": d += 1
        elif ch in ")]": d = max(0, d - 1)
        elif ch in "“": q = True
        elif ch in "”": q = False
        if ch == ";" and d == 0 and not (q and "”" in t[i:i + 160]) and not re.search(r"&\w{2,6}$", cur): parts.append(cur); cur = ""; continue
        if ch == ";" and d > 0 and len(cur) - max(cur.rfind("("), cur.rfind("[")) > 220: parts.append(cur); cur = ""; d = 0; continue
        cur += ch
    parts.append(cur); o = []
    for p in parts:
        last = 0
        for m in re.finditer(r"(?:(?<=[\d)’”'\"\]])|(?<=\bff)|(?<=\b[Ii]bid)|(?<=\bcit)|(?<=[a-z]{4}))[.?!]\s+(?=[‘“\"'(]?[A-ZÁÉÍÓÚ])", p):
            a, b = p[last:m.end()], p[m.end():]
            if ABBR.search(a.strip()): continue
            if full(a) and (full(b) or IBID.match(b) or LEAD.match(b)) or (IBID.match(a.strip()) and len(b) > 12) or (len(a) > 25 and re.match(r"(?:See|Cf|Ibid|Also|Quoted|Compare)\b", b) and cited(a)): o.append(a.strip()); last = m.end()
        rest = p[last:].strip()
        while True:                                       # 'X (Dublin, 1990), and Y, Title (London, 1991)'; prose ': A. Name, ‘Title’, Journal, 22 (1900)'
            k = next((m for m in ANDW.finditer(rest) if full(rest[:m.start(1)]) and full(rest[m.end(1):])), None) or next((m for m in EMB.finditer(rest) if m.start() > 40 and PAGES.search(rest[:m.start()]) and full(rest[m.end():])), None)
            if not k: break
            o.append(rest[:k.start(1)].strip(" ,")); rest = rest[k.end(1):].strip()
        o.append(rest)
    return [x for x in o if len(x.strip(" .,;")) > 2]
PLYR = re.compile(r"\((?!pp?\.)([^()]{0,110}?)\b((?:1[4-9]\d\d|20[0-3]\d)(?:\s?[-–/]\s?\d{1,4})?|n\.\s?d\.?|forthcoming)[a-z]?\]?\s*\)", F)
PAGES = re.compile(r"\bpp?\.?\s?([\divxlc]+(?:\s?[-–—]+\s?[\divxlc]+)?)", 0)
CASE = re.compile(r"\bv\.?\s[A-Z]|\[(?:19|20)\d\d\]\s?(?:\d+\s)?[A-Z]{2,}|\bIEHC\b|\bIESC\b|\bEWCA\b|\bUKHL\b|\b\d+ (?:U\.?S\.?|F\.\d?d|I\.?R\.?|ILRM)\s\d+")
THESIS = re.compile(r"\b(?:Ph\.?\s?D\.?|M\.?\s?A\.?|M\.?\s?Phil\.?|D\.?\s?Phil\.?|M\.?\s?Litt\.?|M\.?\s?Sc\.?|B\.?\s?A\.?|doctoral|master['’]?s|M\.?\s?S\.?Sc\.?)[^.;]{0,20}?\s(?:thesis|dissertation)|\b(?:unpublished|unpubl?\.?) (?:thesis|dissertation)|\bthesis\b", F)
URL = re.compile(r"(?:https?://|www\.)[^\s<>\"”’)\]]+", F)
DOI = re.compile(r"\b10\.\d{4,9}/[^\s\"<>;”’]+", F)
JV = re.compile(r"^(.{3,140}?),?\s+(?:\(?(?:new|\d\w{1,2}|n\.?s\.?) ser(?:ies|\.),?\)?\s*)?(?:vol(?:ume)?s?\.?\s*)?(\d{1,4}|[ivxlcIVXLC]{1,9})\b(?:\s?[,:.(/]\s?(?:no\.?|nos\.?|issue|pt\.?|part)?\s?\(?(\d{1,4}(?:[-–/]\d{1,4})?)\)?)?(?=[\s,:.;()]|$)", F)
CITY1 = re.compile(r"\b(?:London|Dublin|Belfast|Oxford|Cambridge|New York|Cork|Galway|Manchester|Edinburgh|Paris|Chicago|Princeton|Harmondsworth|Syracuse|Basingstoke|Aldershot|Tralee|Naas|Blackrock|Derry|Limerick|Maynooth|Dundalk|Glasgow|Liverpool)\b[^;]{0,60}?\b(?:1[5-9]|20)\d\d")
def full(s): return bool(PLYR.search(s) or CITY1.search(s) or (YEAR.search(s) and (re.search(r"\bpp?\.\s?\d|\bvol", s) or re.search(r"[:,]\s?\d+[-–]\d+", s))) or special_like(s) or URL.search(s))
def special_like(s): return bool(re.search(r"\bMSS?\b|\bHansard|\bDeb(?:ates|\.|s)|P\.?R\.?O\.?N\.?I|\bCAB\b|\bD[./]\d{2,}|H\.C\.\s\d{4}|\bCmn?d\b|\d{1,2}\s(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s(?:1[5-9]|20)\d\d", s))
def cited(s): return bool(full(s) or YEAR.search(s) or PAGES.search(s) or OPCIT.search(s))
NM = r"(?>[A-ZÁÉÍÓÚÀÈÖÜÄØÅÇŠŽ][\w'’`´\-]*)"; INI = r"(?:[A-ZÁÉÍÓÚÖ]\.[\s\-]?|[A-Z](?=[\s,]))"
CORE = r"(?>[A-ZÁÉÍÓÚÀÈÖÜÄØÅÇŠŽ][\w'’`´\-]*)"
TOK = r"(?>[A-ZÁÉÍÓÚÖ]\.-?|(?:de|van|von|der|den|ab|ap|la|le|du|di|da|al)(?=\s)|" + CORE + r")"
PERSON = r"(?>(?:(?:Sir|Rev\.?|Dr\.?|Fr\.?|Lord|Prof\.?|Mrs?\.?|Bishop|Canon|Mgr)\s)?" + TOK + r"(?:\s?" + TOK + r"){0,6}+(?:,? (?:Jr|Sr|S\.?J|O\.?F\.?M|O\.?P|II|III)\b\.?)?)"
PEOPLE = re.compile(r"^(" + PERSON + r"(?:(?:,\s|,?\s(?:and|&|with)\s|\sand\s)" + PERSON + r"){0,5}(?:,?\set al\.?|,? and others)?)\s?(\(?\b(?:eds?|editors?|comps?|trans)\b\.?\)?)?[,:]\s+(.*)$", re.S)
INV = re.compile(r"^(" + r"(?:(?:de|De|van|Van|von|Mac|Mc|Ó|O|Ní|Nic|du|Du|La|Le)\s|O['’`]\s?){0,2}" + NM + r"(?:[ \-]" + NM + r")?" + r",\s(?:(?:Rev|Sir|Fr|Dr)\.?\s)?(?:(?:" + INI + r"){1,4}|" + NM + r"(?:\s(?:" + INI + r"|" + NM + r")){0,3})(?:,? (?:Jr|Sr|S\.?J|II|III)\.?)?((?:(?:;|,|,?\s(?:and|&))\s?(?:(?:and|&)\s)?(?:(?:[A-Z]\.\s?){1,3})?[^.,;:()‘“\"]{3,40}(?:,\s(?:" + INI + r"){1,4})?){0,6}?))\s?(\(?\b(?:eds?|editors?)\b\.?\)?)?\s?(?:[.,:]\s*|(?<=\.\s)|(?<=\.))(?=[A-Z‘“\"'(\[])(.*)$", re.S)
HV = re.compile(r"^\W{0,2}((?:[^()\[\]]|\((?!eds?\b|\d|comps?\b|c\.|n\.)[A-Za-z][\w .&’'\-]{1,45}\)(?=\W*[\[(]?(?:1[5-9]|20)\d\d)){2,320}?)[,.]?\s*(\(?\b(?:eds?|editors?|comps?)\b\.?\)?)?[,.]?\s*[\[(]?\s?((?:c\.\s?|(?:January|February|March|April|May|June|July|August|September|October|November|December) (?:\d{1,2}, )?|\d{1,2} \w+ )?(?:1[4-9]\d\d|20[0-3]\d)(?:\s?[\[(/–-]{1,2}\s?(?:1[4-9]\d\d|20[0-3]\d|\d\d)[\])]?)?|n\.\s?d\.?|forthcoming|in press)([a-z])?\s?[\])]?\s*[.,:;]?\s*(?=\S)(.*)$", re.S | F)
CLOSE = {"‘": "’", "“": "”", '"': '"', "'": "'", "`": "'"}
PEOPLE2 = re.compile(r"^(" + PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r"){1,5})()(?<=[a-z]),\s+([A-Z][^,]{3,60}:\s.*)$", re.S)
PEOPLE1 = re.compile(r"^(" + PERSON + r"(?:\s(?:and|&)\s" + PERSON + r")?)\s?(\(?\b(?:eds?|editors?|comps?|trans)\b\.?\)?)?,\s+(.*)$", re.S)
INED = re.compile(r"^(.{8,320}?)[,.?]?\s+[Ii]n:?\s+(?=[^.]{0,20}(?:[A-Z]\.|[A-Z][a-z]+)[^:]{0,140}?\(?\b[Ee]ds?\b)")
CITIES = r"(?:London|Dublin|Belfast|Oxford|Cambridge|New York|Cork|Galway|Manchester|Edinburgh|Paris|Chicago|Princeton|Harmondsworth|Syracuse|Basingstoke|Aldershot|Tralee|Naas|Blackrock|Derry|Limerick|Maynooth|Dundalk|Glasgow|Liverpool|Leiden|Boston|Leicester|Bristol)"
def quoted(t):
    """title in quotes at the start of t: (title, rest)"""
    t = t.lstrip()
    if not t or t[0] not in QO: return None
    d = 2 if t[:2] in ("‘‘", "''", "``") else 1; q = t[0]; c = CLOSE[q]; b = t[d:]
    for m in re.finditer(re.escape(c * d) + r"(?=[\s,.;:)(\d]|$)" if d == 2 else "[" + re.escape(c) + ("”\"" if q in "“\"" else "’'") + r"](?=[\s,.;:)(\d]|$)", b):
        x = b[:m.start()]; after = b[m.end():]
        if q in "‘'`" and re.search(r"s$", x) and re.match(r"\s[a-z]", after) and re.search(r"['’](?=[\s,.;:)]|$)", after): continue   # possessive, not a close
        if len(x) < 4: continue
        if q in "‘'`" and re.search(r"s$", x) and re.match(r"\s[A-Z(]", after) and re.search(r"^[^‘“]{2,60}['’](?=\s?[,.;:)]|\sin\b|$)", after): continue
        if re.match(r"\s(?:and|or|of|in the|to|as|is|was)\s", after) and "’" in after[:120] and q in "‘'": continue
        return x.strip(" ,."), after.lstrip(" ,.")
    return None
def dot_split(t):
    """first sentence end that is not an abbreviation or an initial"""
    for m in re.finditer(r"[.?!]\s+(?=[A-Z‘“\"'(\[\d])", t):
        a = t[:m.start() + 1]
        if ABBR.search(a) and m.group(0)[0] == ".": continue
        if m.group(0)[0] in "?!" and not re.match(r"\W?(?:In\b|(?:[A-Z][\w.&'’]*[ ,]+(?:of |and |the |& |for |in )*){1,9}(?:vol\.? ?)?[\dIVXLC]|[A-Z][\w ,]+:)", t[m.end():]): continue
        return a.rstrip(" ."), t[m.end():]
    return None
def tidy(s): return re.sub(r"\s+", " ", s or "").strip(" ,.;:-–") or None
def tail_fields(r, rest):
    m = DOI.search(rest); r["doi"] = r.get("doi") or (m.group(0).rstrip(".,)").lower() if m else None)
    rest = re.sub(r"\b(?:doi:?\s?|https?://(?:dx\.)?doi\.org/)?10\.\d{4,9}/\S+", "", rest, flags=F)
    m = PAGES.search(rest)
    if m: r["pages"] = m.group(1).replace("–", "-").replace("—", "-").replace(" ", "")
    return rest
def container(r, rest):
    """journal, volume, issue, pages after an article title"""
    rest = tail_fields(r, re.sub(r"^\W*[\[(](?:1[5-9]|20)\d\d[\])],?\s", "", rest.strip(" ,.")))
    if re.match(r"\(?in\b[:\s]", rest, F):
        r["work_type"] = "chapter"; body = re.sub(r"^\(?in\b[:\s]+", "", rest, flags=F)
        m = PEOPLE.match(body)
        e = re.match(r"^(.{3,160}?)\s?\(?\b(?:eds?|editors?)\b\.?\)?[,.:]?\s+(.*)$", body, re.S)
        if e and re.match(r"[A-Z]", e.group(2)) and not re.fullmatch(PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r")*", e.group(1).strip(" ,(")) and re.match(PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r")*\s?(?:\(|,|$)", re.sub(r"^by ", "", e.group(2))): r["container"] = tidy(e.group(1)); r["editors"] = tidy(re.split(r"\s?\(|, \d", e.group(2))[0]); return
        if e and len(e.group(1)) < 160 and not re.search(r"\((?:[^)]*\d{4})", e.group(1)): r["editors"], body = tidy(e.group(1)), e.group(2)
        elif m and len(m.group(3)) > 8: r["editors"], body = tidy(m.group(1)), m.group(3)
        q = re.split(r"\s?\((?=[^()]*\d{4}|eds?\b|vol|pp)|,? edited by |, ed(?:s|ited)?\. |,? \bpp?\.\s?\d|, \d+[-–]\d+", body, maxsplit=1)
        c = q[0]; d = dot_split(c + " "); c = d[0] if d and len(d[0]) > 8 else c
        r["container"] = tidy(c)[:200] if tidy(c) else None
        return
    j = JV.match(rest)
    if j and not re.match(r"^\W*$", j.group(1)):
        r["container"], v, r["issue"] = tidy(j.group(1)), j.group(2), j.group(3); n = roman(v)
        if n and 1400 <= n <= 2035: v = None; n = None
        r["volume"] = str(n) if n else v
        if r["issue"] and re.search(r"\d[-–]\d", r["issue"]) and not re.search(r"\(|no", rest[j.end(2):j.end(3)], F): r["pages"] = r.get("pages") or r["issue"].replace("–", "-"); r["issue"] = None
        if not r.get("pages"):
            k = re.search(r"[:,]\s*(\d{1,4}\s?[-–—]\s?\d{1,4})", rest[j.end(2):])
            if k: r["pages"] = re.sub(r"\s", "", k.group(1)).replace("–", "-").replace("—", "-")
    else: r["container"] = tidy(re.split(r"\(|,\s*\d|\bpp?\.", rest, maxsplit=1)[0])
    if r["container"] and len(r["container"]) > 160: r["container"] = r["container"][:160]
def place(r, s):
    m = PLYR.search(s)
    if m and m.group(1).strip(" ,:"): r["place_publisher"] = tidy(m.group(1))
def parse_work(t, prev_author=None, lst=False, depth=0):
    r = dict(style=None, work_type=None, authors=None, editors=None, year=None, title=None, container=None, volume=None, issue=None, pages=None, doi=None, url=None, place_publisher=None)
    t0 = t; t = LEAD.sub("", t.strip()); t = LEAD2.sub("", t)
    if not lst: t = re.sub(r"\((1[0-9]\d\d\s?[-–]\s?1[0-9]\d\d)\)(?=[^()]{0,120}\([^()]*(?:1[5-9]|20)\d\d[^()]*\))", r"\1", t)      # life dates in a title are not the year of printing
    u = URL.search(t)
    if u: r["url"] = u.group(0).rstrip(".,;")
    m = DOI.search(t); r["doi"] = m.group(0).rstrip(".,)").lower() if m else None
    k = re.search(r"[.,;(\[]\s?(?:Available (?:online|at|from|on)|Accessed|Retrieved|Last accessed|Date accessed)\b|\[(?:accessed|cited|viewed)", t, F)
    if k and k.start() > 25 and YEAR.search(t[:k.start()]): t = t[:k.start() + 1].rstrip("([;,")        # the date of looking at a page is not the work's year
    t = re.sub(r"^’(?=[A-Z])|(?<=, )[’](?=[A-Z][a-z]*\s)", "‘", t)                                          # opening quote read as a closing one
    t = re.sub(r"^([A-ZÁÉÍÓÚ][A-ZÁÉÍÓÚ'’\-]+)\. (?=[A-Z]\.)", r"\1, ", t); t = re.sub(r"(,? in)\. (?=[A-Z])", r"\1 ", t)
    if prev_author and re.match(r"^(?:Idem|Eadem|Id\.),?\s(?=[A-Z‘“'\"])", t, F): t = prev_author + ", " + re.sub(r"^\w+\.?,?\s", "", t); r["same_author"] = True
    if lst and prev_author and re.match(r"^[\[(]?(?:1[5-9]|20)\d\d[a-z]?[\])]?[.,:]?\s", t): t = prev_author + " " + t; r["same_author"] = True
    d = A5.match(t)
    if lst and d and len(t) > d.end():
        t = (prev_author + ", " if prev_author else "? ") + t[d.end():].lstrip(" ,.") if not re.match(r"^\W*(?:\(?(?:1[5-9]|20)\d\d)", t[d.end():]) else (prev_author or "?") + " " + t[d.end():]
        r["same_author"] = True
    k = re.match(r"^(" + PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r"){0,4}),\s(eds?|editors?|comps?)\b\.?,?\s(?=[A-Z‘“])", t)
    if k: t = k.group(1) + " (" + k.group(2) + "), " + t[k.end():]
    t = re.sub(r"\((\d{4})[:,;]? (?:orig(?:inally)?\.?(?: publ?\w*\.?)?|first publ?\w*\.?|\[?1st edn?\.?)[^()]{0,25}\)", r"(\1)", t, flags=F)
    if lst: t = re.sub(r"^J (?=[A-Z][\w'’-]+,\s[A-Z]\.)", "", t)                                      # a bullet sign read as J
    # A) author (year) title
    m = HV.match(t)
    if m:
        a = m.group(1).strip(" ,."); 
        namey = bool(re.search(r",\s?" + INI, a) or re.match(r"^" + PERSON + r"(?:(?:,|,?\s(?:and|&))\s" + PERSON + r")*(?:,? et al\.?)?$", a) or re.search(r"\s[A-Z]{1,3}(?:,|$)", a)) and not re.search(r"[‘“\"]|\bvol|\bpp?\.", a)
        org = lst and len(a) < 130 and not re.search(r"[‘“\"]|\bvol\b|\bpp?\.|\d", a) and not re.search(r"[:.]\s[A-Z][a-z]+", a)
        inv = INV.match(t); bare = not re.match(r"^\W{0,2}[^()\[\]]{2,320}?[,.]?\s*(?:\(?\b(?:eds?|editors?|comps?)\b\.?\)?)?[,.]?\s*[\[(]", t[:m.start(3)] )
        res = re.sub(r"\b(?:[A-Z]\w{0,2}\.\s?-?)+", " ", a)
        if bare:                                   # a year with no bracket: it must stand straight after names, not inside a title
            low = [w for w in re.findall(r"\b[a-zà-ÿ]\w*", res) if w not in LOWOK]
            if (namey and low and re.search(r",\s?[A-Z]", a)) or re.search(r"[:?!]|\.\s", res) or re.match(r"\s?[-–]\s?\d{2,4}\b", t[m.end(3):]) or re.search(r"\d\s?[-–/]\s?\d", m.group(3)): namey = org = False
        if not lst and re.search(r"[,\s](?:[ivxlc]+|vol\.?|no\.?)$|^(?:Ibid|See)", a): namey = False
        if (namey or org) and not (re.search(r"[.:]\s", re.sub(r"\b[A-Z]\w{0,2}\.", "", a)) and not re.search(r",\s?[A-Z]\.", a)) and len(m.group(5)) > 6 and (lst or re.match(r"^.{0,320}?[\[(]\s?(?:1[4-9]|20)\d\d", t)):
            if not re.search(r"\(\s*[A-Z][a-z]+[^()]*$", t[:m.start(3)]):
                r.update(style="author-year", authors=tidy(a), year=(YEAR.search(m.group(3)).group(0) if YEAR.search(m.group(3)) else None)); x = m.group(5)
                if m.group(2): r["authors_are_editors"] = True
                q = quoted(x)
                if q: r["title"], rest = q; r["work_type"] = "article"; container(r, rest); place(r, rest); return fin(r)
                s = dot_split(x + " "); rest = tail_fields(r, x); cc = CITYC.search(x)
                ie = INED.match(x)
                if ie: r["title"] = tidy(ie.group(1)); r["work_type"] = "chapter"; container(r, x[ie.end(1):].lstrip(" ,.?")); return fin(r)
                if cc and cc.start() > 8 and (not s or cc.start() < len(s[0])): s = (x[:cc.start()], x[cc.end():])
                if s: ti, rest = s
                else:
                    k = re.match(r"^(.{8,250}?)[,.]\s(?=(?:[A-Z][\w &]+:|London|Dublin|Belfast|Oxford|Cambridge|New York|Cork)\b)", x); ti = k.group(1) if k else re.split(r"\s\((?=[^)]*:|London|Dublin)|https?:|, (?:vol|pp)", x)[0]; rest = x[len(ti):]
                r["title"] = tidy(ti)
                if re.match(r"\W*in\b[:\s]", rest, F) or (JV.match(rest.strip(" ,.")) and re.search(r"\d+\s?[-–—:(]", rest) and not re.match(r"^\W*[A-Z][\w .,&]+:\s[A-Z]", rest)): r["work_type"] = "article"; container(r, rest)
                else: r["work_type"] = "book"; tail_fields(r, rest); pp = tidy(rest); r["place_publisher"] = pp[:120] if pp else None
                return fin(r)
    y = PLYR.search(t); ys = YEAR.findall(t)
    r["year"] = (YEAR.search(y.group(0)).group(0) if y and YEAR.search(y.group(0)) else None) or (ys[-1] if ys else None)
    k = VANC.match(t) if lst else None                                                               # medical style: Smith AB, Jones C: Title. Journal 1991, 12:3-9
    if k and YEAR.search(k.group(3)):
        r.update(style="surname-first", authors=tidy(k.group(1)), title=tidy(k.group(2)), work_type="article"); j = re.match(r"^([A-Z][^\d;:(]{2,90}?)[.,]?\s\(?((?:1[89]|20)\d\d)[^,;:]{0,12}[,;:]\s?(\d+)(?:\s?\(([^)]{1,9})\))?[:,]\s?(\w?\d+[-–\d]*)", k.group(3))
        if j: r["container"], r["year"], r["volume"], r["issue"], r["pages"] = tidy(j.group(1)), j.group(2), j.group(3), j.group(4), j.group(5)
        else: r["year"] = YEAR.search(k.group(3)).group(0); r["work_type"] = "book"; r["place_publisher"] = tidy(k.group(3))[:120]
        return fin(r)
    k = LAWREV.match(t) if not lst or re.search(r"L\.\s?(?:Rev|J|Q)", t) else None                      # American law style: Name, Title, 1 Some L. Rev. 1 (1900)
    if k: r.update(style="note", authors=tidy(k.group(1)), title=tidy(k.group(2)), volume=k.group(3), container=tidy(k.group(4)), pages=k.group(5), year=k.group(6), work_type="article"); return fin(r)
    # B) Surname, First. Title   C) First Surname, Title
    inv = INV.match(t) if (lst or re.match(r"^" + NM + r",\s(?:" + INI + ")", t)) else None; ppl = PEOPLE.match(t)
    if ppl and "," in ppl.group(1) and (ppl.string[ppl.start(3) - 2:ppl.start(3)].strip() == ":" or ppl.string[:ppl.start(3)].rstrip().endswith(":") or ppl.group(3)[:1].islower() or re.match(r"\d", ppl.group(3))): ppl = PEOPLE2.match(t) or PEOPLE1.match(t) or ppl
    if ppl and re.match(r"(?:eds?|edited|trans|vols?|repr)\b\.?\s|\d", ppl.group(3)):     # 'Name, Title, ed. X' taken as three people, or 'Title, ed. X'
        k = re.match(r"^([^,]{4,60}),\s(.{4,200}?),?\s(?=(?:eds?|edited|trans|vols?|repr)\b)", t)
        if k: 
            class _M:                                     # same shape as a match
                def __init__(q, *g): q.g = g
                def group(q, n): return q.g[n]
            ppl = _M(None, k.group(1), None, t[k.end(1) + 2:])
        else:
            r["style"] = "title-first"; r["title"] = tidy(ppl.group(1)); r["work_type"] = "book"; k = re.match(r"(?:eds?|edited)\.?\s(?:by\s)?([^(\d]{4,120})", ppl.group(3)); r["editors"] = tidy(k.group(1)) if k else None; place(r, t); return fin(r)
    if ppl and re.match(r"(?!(?:de|van|von|al-|d['’])\b)[a-z]", ppl.group(3)) : ppl = None
    if ppl and not isinstance(ppl.group(0), type(None)) and ", " in ppl.group(1):                      # 'A. Name, States, War and Trade': a lone word is the title's, not a second author
        pp = ppl.group(1).split(", ")
        if len(pp[0].split()) > 1 and re.fullmatch(r"[A-ZÁÉÍÓÚ][\w'’-]+", pp[-1]) and pp[-1] not in ("Jr", "Sr", "II", "III", "SJ") and not ppl.group(2):
            class _P:
                def __init__(q, *g): q.g = g
                def group(q, n): return q.g[n]
            ppl = _P(ppl.group(0), ", ".join(pp[:-1]), None, pp[-1] + t[len(ppl.group(1)):])
    if inv and (lst or not ppl): au, ed, rest = inv.group(1), inv.group(3), inv.group(4); r["style"] = "surname-first"
    elif ppl: au, ed, rest = ppl.group(1), ppl.group(2), ppl.group(3); r["style"] = "note"
    elif quoted(t): au, ed, rest = None, None, t; r["style"] = "title-first"
    else:
        k = [z for z in re.finditer(r"(?:(?<=[:.,;] )|(?<=\()|(?<=\bin )|(?<=\bby )|(?<=\bsee )|(?<=\bfrom ))(?=" + PERSON + r"(?:(?:,\s|\sand\s)" + PERSON + r"){0,3},\s[‘“])", t)]
        if k and k[0].start() > 0 and not depth: return parse_work(t[k[0].start():], None, False, 1)
        s = re.split(r"\s\((?=[^()]*(?:1[4-9]|20)\d\d)", t, maxsplit=1)
        k = re.search(r"(?:\b(?:see|by|from|in|of|are|is|include|includes)\s|[:(]\s?|[a-z\d]\.\s(?:[a-z\d]\S{0,3}\s)?)(?=" + PERSON + r"(?:\sand\s" + PERSON + r")?(?:\s\(eds?\.?\))?,\s[A-Z][^()]{5,150}\s\([^()]*(?:1[5-9]|20)\d\d)", t) if not depth and not lst else None
        if k and k.end() > 12: return parse_work(t[k.end():], None, False, 1)
        if not lst and (len(s[0]) > 190 or s[0][:1].islower() or IBID.match(s[0]) or re.search(r"[a-z]{3}[.?!]\s[A-Z]", s[0]) or re.search(r"\b(?:however|although|was|were|had|has been|is an?|are|I)\b", s[0]) and len(s[0]) > 70): return None
        if y and 8 < len(s[0]) < 260: r["style"] = "title-first"; r["title"] = tidy(s[0]); r["work_type"] = "book"; place(r, t); tail_fields(r, t[y.end():]); return fin(r)
        return None
    r["authors"] = tidy(au); 
    if ed: r["authors_are_editors"] = True
    q = quoted(rest)
    if q and re.match(r":\s[A-Z]", rest[rest.find(q[0]) + len(q[0]) + 1:].lstrip(" ,.")) and (y and ":" in (y.group(1) or "") or re.search(r"\(" + CITIES + r",?\s\d{4}\)", rest)):
        r["title"] = tidy(re.split(r"\s\((?=[^()]*\d{4})", rest)[0]); r["work_type"] = "book"; place(r, rest); return fin(r)
    if q:
        r["title"], after = q; r["work_type"] = "article"
        container(r, after); place(r, after); return fin(r)
    s = re.split(r"\s?[\[(](?=[^()]*(?:\b(?:1[4-9]|20)\d\d|n\.\s?d\.))", rest, maxsplit=1); ti = s[0]
    if len(s) == 1 or r["style"] == "surname-first":
        d = dot_split(ti + " ")
        if d and len(d[0]) > 5: ti, aft = d; pp = tidy(re.split(r"(?:1[4-9]|20)\d\d", aft)[0]); r["place_publisher"] = pp[:120] if pp and ":" in aft[:80] else None
        elif len(s) == 1: ti = re.split(r",\s(?:pp?\.|vol|ed\.|\d{1,3}(?:[-–]\d+)?(?:[,.]|$)|" + CITIES + r"\b|[A-Z][a-z]+(?: [A-Z][a-z]+)?,?\s(?:1[4-9]|20)\d\d)", ti)[0]
    ti = re.split(r",\s(?:pp?\.\s?\d|vols?\.?\s|\d+ vols|ed(?:s|ited)?\.?\s(?:by\s)?[A-Z]|trans\.?\s|(?:\d\w\w|2nd|rev\.?|new|second|third) edn?\b)", ti)[0]
    r["title"] = tidy(ti); r["work_type"] = "book"; place(r, rest); tail_fields(r, rest[len(ti):])
    return fin(r)
norm0 = lambda t: re.sub(r"[^a-z ]", "", (t or "").lower()).strip()
def fin(r):
    ti = r["title"]
    if ti and len(ti) > 12:
        k = re.search(r"[,.]\s(?:" + CITIES[3:-1] + r"|N\.\s?Y\.?|Englewood(?: Cliffs)?|Englewood Cliffs|New Haven|Berkeley|Cambridge,? Mass|Washington|Philadelphia|Toronto|Sydney|Melbourne|Basingstoke|Garden City|Reading|Brighton|Aldershot|Farnham|Ithaca|Baltimore|Stanford|Ann Arbor)(?:,\s[A-Z][\w.&’' ]{2,40})*$", ti)
        if k and k.start() > 10: r["place_publisher"] = r["place_publisher"] or tidy(ti[k.start() + 1:]); ti = ti[:k.start()]
    if ti: ti = re.sub(r"(?<=.{8}),?\s(?:trans(?:lated)?\b\.?|ed(?:ited)?\.? by|\d(?:st|nd|rd|th) (?:ser|edn?|ed\.)|(?:rev|new)\.? edn?)(?:\s.*|\.?)$", "", ti)
    if ti: ti = re.sub(r"\s*\[(?:online|electronic version|review of|in irish)[^\]]*\]|,?\s(?:esp(?:ecially)?\.?|passim)(?:\s.*)?$|(?<=[a-z]),\s[ivxlc]{1,5}$", "", ti, flags=F)
    if not ti or len(ti) < 4 or not re.search(r"[A-Za-z]{3}", ti): r["title"] = None
    else: r["title"] = re.sub(r"^[‘“'\"`]+(?=[^’”\"']*$)", "", ti)[:400]
    if r["authors"] and len(r["authors"]) > 400: r["authors"] = r["authors"][:400]
    return r
VANC = re.compile(r"^\W{0,3}((?:[A-ZÁÉÍÓÚ][\w'’-]+(?:[ -][A-Z][\w'’-]+)? [A-Z]{1,4}(?:,\s|\sand\s|,?\s&\s|;\s)){0,12}[A-ZÁÉÍÓÚ][\w'’-]+(?:[ -][A-Z][\w'’-]+)? [A-Z]{1,4}(?:,? et al\.?)?)[.:]\s([A-Z][^.?]{9,250}[.?])\s(.{4,})$", re.S)
LAWREV = re.compile(r"^\W{0,2}(" + PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r"){0,3}),\s([^()]{8,220}?),\s(\d{1,3})\s([A-Z][A-Za-z.&’' ]{2,50}?)\s(\d{1,4})(?:,\s?[\d\-–, n.]+)?\s\((?:[A-Za-z. ]*)((?:1[89]|20)\d\d)\)")
LETTER = re.compile(r"^\W{0,2}(?:(?:Telegram|Letter|Memorandum|Memo|Minute|Note|Report)[, ]+(?:from |by )?)?[A-ZÁÉÍÓÚ][^;:()‘“]{1,60}? to (?:the )?\[?[A-ZÁÉÍÓÚ][^;()‘“]{1,60}?,\s(?:[A-Z][a-z]+,\s)?(?:c\.\s?)?(?:\d{1,2}(?:st|nd|rd|th)?\s[A-Z][a-z]{2,8}\.?,?\s(?:1[5-9]|20)\d\d|[A-Z][a-z]{2,8}\.? (?:\d{1,2}, )?(?:1[5-9]|20)\d\d|n\.\s?d\.)")
SHORT = re.compile(r"^\W{0,2}(" + PERSON + r"(?:(?:,\s|,?\s(?:and|&)\s)" + PERSON + r"){0,3})(?:,?\s\(?eds?\.?\)?)?,\s(?:[‘“\"']([^’”\"]{3,90})[’”\"']+|([A-ZÁÉÍÓÚ][^,;()]{2,80}?))(?:,|\s\(|\.$|$|,?\sp)", 0)
def classify(seg, kind, doc, prev_author=None):
    """one citation -> dict(cls, parsed, specials)"""
    lst = kind in ("list", "numbered-list")
    sp = find_all(seg, doc)
    if not lst and (IBID.match(seg) and not PLYR.search(seg) or re.search(r"\b(?:cited|quoted) (?:in|by) ibid", seg, F)): return dict(cls="ibid", w=None, sp=sp)
    if OPCIT.search(seg): return dict(cls="op-cit", w=short(seg), sp=sp)
    w = None; hard = [x for x in sp if x["cls"] in ("archive", "parl-paper", "debates", "newspaper", "statutory-instrument")]
    if lst or full(seg): w = parse_work(seg, prev_author, lst)
    if w and w["title"] and (w["year"] or w["doi"] or w["url"] or (lst and len(seg) > 25)):
        th = bool(THESIS.search(seg))
        pl = PLYR.search(seg); strong = w["authors"] and (w["style"] == "author-year" or (pl and re.search(r"[A-Za-z]{3}", pl.group(1) or "")) or w["volume"] or CITY1.search(seg) or w["container"] and w["work_type"] in ("article", "chapter") or th)
        if not strong and re.search(r"\bpapers$", norm0(w["title"])) and re.search(r"\d", seg): return dict(cls=hard[0]["cls"] if hard else "archive-other", w=None, sp=sp)
        if pl and re.search(r"\d{1,2}(?:st|nd|rd|th)?\s(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?,?\s?$", pl.group(1) or "") and w["work_type"] == "book" and not CITY1.search(seg): return dict(cls=sp[0]["cls"] if sp else "archive-other", w=None, sp=sp)     # a dated letter, not a publisher
        if hard and not (strong and hard[0]["cls"] in ("newspaper", "parl-paper") and (lst or w["style"] != "note" or pl)):
            return dict(cls=hard[0]["cls"], w=w if strong and hard[0]["cls"] != "archive" else None, sp=sp)
        if sp and not strong: return dict(cls=sp[0]["cls"], w=None, sp=sp)
        if CASE.search(seg) and not strong: return dict(cls="legal-case", w=None, sp=sp)
        if strong or lst or (pl and w["style"] in ("title-first", "note")): return dict(cls="thesis" if th else w["work_type"] or "work", w=w, sp=sp)
    if sp: return dict(cls=sp[0]["cls"], w=None, sp=sp)
    if CASE.search(seg): return dict(cls="legal-case", w=None, sp=sp)
    if not lst and LETTER.match(LEAD.sub("", seg)): return dict(cls="archive-other", w=None, sp=sp)
    if re.search(r"\bMSS?\b|\b(?:P\.?R\.?O|N\.?L\.?I|N\.?A\.?I?|S\.?P\.?O|B\.?L|B\.?M|T\.?C\.?D|U\.?C\.?D\.?A|TNA|PRONI)\b\.?[,\s]|\bpapers\b.{0,40}(?:\d|box|vol|folder)", seg): return dict(cls="archive-other", w=None, sp=sp)
    if not lst and re.match(r"^\W{0,2}(?:[A-Z]{2,7}|[A-Z][A-Za-z]{0,3}[A-Z][A-Za-z]{0,3})[:,]\s.{0,90}\d", seg) and re.search(r"\w/\w*\d|\d/\d|\b\d*[A-Z]{1,4}\s?\d+|box|carton|file|dossier", seg): return dict(cls="archive-other", w=None, sp=sp)
    x = short(seg)
    if x and re.search(r"[,”’\"']\s?\d{1,4}(?:[-–]\d{1,4})?(?:,\s?\d{1,4}(?:[-–]\d{1,4})?)*\W*$", seg): return dict(cls="short-title", w=x, sp=sp)
    if x and PAGES.search(seg) or x and re.search(r",\s\d{1,4}(?:[-–]\d{1,4})?\.?$|(?:chap(?:ter)?|ch)\.?\s?\d", seg) or x and x["short_title"] and len(seg) < 90 and lst is False and re.search(r"\.$", seg): return dict(cls="short-title", w=x, sp=sp)
    if URL.search(seg): return dict(cls="web", w=dict(style="web", title=None, url=URL.search(seg).group(0).rstrip(".,;")), sp=sp)
    if re.search(r"\binterview(?:ed)?\b", seg, F) and len(seg) < 200: return dict(cls="interview", w=None, sp=sp)
    if lst and len(seg) > 25: return dict(cls="unparsed", w=w, sp=sp)
    if not lst and re.search(r"\([^()]*[A-ZÁÉÍÓÚ][\w'’-]+,? (?:19|20)\d\d[a-z]?\b[^()]*\)", seg) and not CITY1.search(seg) and not IMPRINT.search(seg): return rescued(seg, w, sp)
    if (full(seg) or (YEAR.search(seg) and PAGES.search(seg))) and (len(seg) < 260 or CITY1.search(seg) and len(seg) < 700): return dict(cls="unparsed", w=w, sp=sp)
    if PAGES.search(seg) and len(seg) < 100 and seg[:1].isupper() and not re.match(r"(?:See (?:above|below)|Above|Below|Page)", seg): return dict(cls="short-title", w=dict(style="short", authors=None, short_title=tidy(re.split(r",?\s?\bpp?\.?\s?\d", LEAD.sub("", seg))[0]), title=None), sp=sp)
    return rescued(seg, None, sp)
IMPRINT = re.compile(r"[A-ZÀ-Ý][\w'’-]+,\s[^()]{10,220}\((?:[A-Z][^()]{2,60}[:,]\s?)?[A-Z][\w' .&-]+,\s(?:19|20)\d\d\)[^()]{0,40}$")
from rescue import rescue
def rescued(seg, w, sp):
    """before a note is set aside as a remark: is it one of the short shapes that are nearly always a citation?"""
    r = rescue(seg)
    if not r: return dict(cls="comment", w=w, sp=sp)
    if r[4]:
        from classes import newspapers
        n = newspapers(f"{r[4]}, {r[5]}") or [dict(cls="newspaper", repo=r[4], norm=r[4], printed=f"{r[4]}, {r[5]}", certainty="no full date")]
        for x in n: x["certainty"] = "certain" if x["certainty"] == "certain" else "possible: title not on our list of papers"
        sp = sp + n
    return dict(cls=r[0], w=dict(style="short", authors=r[1], short_title=(r[2] or "").strip(" ,") or None, year=r[3], title=None), sp=sp)
def short(seg):
    s = LEAD2.sub("", LEAD.sub("", seg)); m = SHORT.match(s)
    if m and not OPCIT.search(m.group(2) or m.group(3) or ""): return dict(style="short", authors=tidy(m.group(1)), short_title=tidy(m.group(2) or m.group(3)), title=None)
    m = re.match(r"^\W{0,2}(" + PERSON + r")(?:(?:,|\s(?:and|&))\s" + PERSON + r")*,?\s(?=\W?op|\W?loc|\W?art|pp?\.)", s)
    return dict(style="short", authors=tidy(m.group(1)), short_title=None, title=None) if m else None
