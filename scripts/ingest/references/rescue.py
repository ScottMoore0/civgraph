"""Second look at notes set aside as remarks: rescue(text) -> (class, author, short title, year, newspaper name, date text) or None.
Only shapes that are nearly always a citation; everything else stays a remark."""
import re
MON = r"(?:Jan(?:uary|\.)?|Feb(?:ruary|\.)?|Mar(?:ch|\.)?|Apr(?:il|\.)?|May|June?\.?|July?\.?|Aug(?:ust|\.)?|Sept?(?:ember|\.)?|Oct(?:ober|\.)?|Nov(?:ember|\.)?|Dec(?:ember|\.)?)"
YR = r"(?:1[6-9]|20)\d\d"
DATE = rf"(?:\d{{1,2}}(?:st|nd|rd|th)?\s?{MON},?\s?{YR}|{MON}\s?\d{{1,2}}(?:st|nd|rd|th)?,?\s{YR}|\d{{1,2}}[/.]\d{{1,2}}[/.]{YR})"
NM = r"[A-ZÀ-Ý][\w'’À-ÿ-]+"; LEAD = r"(?:(?:[Ss]ee|[Ss]ee also|[Cc]f\.?|[Cc]ited in|[Qq]uoted in|[Ff]or \w+,? see|[Aa]lso),?\s)?"
HEAD = rf"(?:(?:[A-Z]\.\s?){{1,3}}|(?:(?:Mac|Mc|O|Ó|Ní|De|Fitz)\s?))?{NM}(?:\s{NM})?"
ART = re.compile(rf"^{LEAD}(?:[^“‘\"';]{{3,50}},\s)?[“‘\"'][^”\"]{{4,160}}?[”’\"'][,.]?\s(?P<n>(?:The\s)?[A-Z][\w'’&.()\[\] -]{{2,50}}?)(?:\s\([A-Z][\w ,.]+\))?,\s(?P<d>{DATE})\b[^A-Za-z]{{0,14}}(?:p{{1,2}}\.?\s?[\dA-Z]+)?\.?$")
SLASH = re.compile(rf"^{LEAD}(?P<n>(?:The\s)?[A-Z][\w'’&. -]{{3,40}}?),?\s(?P<d>\d{{1,2}}[/.]\d{{1,2}}[/.]{YR})\b[^A-Za-z]{{0,14}}$")
LET = re.compile(rf"^{LEAD}[A-Z][\w.'’ \[\]-]{{1,45}}\sto\s[A-Z][\w.'’ \[\]&-]{{1,60}}(?:\([^)]{{2,40}}\))?,\s.{{0,60}}?{YR}")
SHORT = re.compile(rf"^{LEAD}(?P<a>{HEAD}(?:,? (?:and|&) {HEAD})?),\s[‘“'\"]?(?P<t>(?:The |A |An |In |On )?[A-ZÀ-Ý][\w'’À-ÿ:-]+(?:\s[\w'’&À-ÿ:,-]+){{0,12}}?)[,]?[’”'\"]?,?\s(?:vol\.\s)?(?:[ivxlcIVXLC]{{1,6}},?\s)?(?:pp?\.?\s?)?\d{{1,4}}(?:\s?[-–]\s?\d{{1,4}})?(?:,\s?(?:nn?\.?\s?)?\d+(?:\s?[-–]\s?\d+)?)*\.?$")
AD = re.compile(rf"^{LEAD}(?P<a>{HEAD}(?:,? (?:and|&) {HEAD}|,? et al\.?)?),?\s\(?(?P<y>(?:1[5-9]|20)\d\d)[a-z]?\)?(?:[,:]\s?(?:pp?\.?\s?)?\d[\d\s,–-]*)?\)?\.?$")
OPN = re.compile(rf"^{LEAD}(?P<a>{HEAD}(?:,? (?:and|&) {HEAD})?),?\s\((?:above |supra )?n\.?\s?\d+\)")
NOTP = re.compile(r"\b(?:Letter|Interview|Minutes?|Report|Speech|Diary|Meeting|Statement|Act|Census|Debates?|University|Conference|Church|Archives?|Papers|Book|Session|Office|Library|Committee)\b")
STOPA = re.compile(rf"^(?:{MON}|Table|Tables|Figure|Fig|Plate|Section|Chapter|Article|Appendix|Act|Total|Page|Note|Vol|Volume|Part|Class|Order|Reg|Row|Col|Census|Source|The|In|Of|On|Co|County|Year|Since|From|By|Between|Until|About|Circa|Early|Late|Before|After|During|Spring|Summer|Autumn|Winter|Easter|Christmas|Dublin|Belfast|Cork|Ireland|London|Born|Died|Married|Ibid|See|Also)\b", re.I)
GAP = re.compile(rf"(\d)(?=(?:{MON})\W)"); GAP2 = re.compile(r"\b((?:Jan|Feb|Mar|Apr|Aug|Sept?|Oct|Nov|Dec)\.|(?:January|February|March|April|May|June|July|August|September|October|November|December))(?=\d)")
SEE = re.compile(r"^.{15,}?(?:\(|[.;,]\s|\s)(?:[Ss]ee(?: also)?|[Cc]f\.),?\s(?=[A-ZÀ-Ý‘“])(.{12,170})$", re.S)
def respace(t): return GAP2.sub(r"\1 ", GAP.sub(r"\1 ", re.sub(r"\s+", " ", t or ""))).strip()
def rescue(t):
    t = respace(t)
    if re.match(r"^\W*[Ii]bid", t) and len(t) < 90: return ("ibid", None, None, None, None, None)
    r = one(t)
    if not r and len(t) < 700:
        m = SEE.match(t); r = one(m.group(1).rstrip(")")) if m else None
    return r
def one(t):
    if not 9 <= len(t) <= 330: return None
    m = ART.match(t) or SLASH.match(t)
    if m and not NOTP.search(m.group("n")): return ("newspaper", None, None, None, m.group("n").strip(), m.group("d"))
    if LET.match(t): return ("archive-other", None, None, None, None, None)
    m = OPN.match(t)
    if m and not STOPA.match(m.group("a")): return ("op-cit", m.group("a"), None, None, None, None)
    m = AD.match(t)
    if m and not STOPA.match(m.group("a")): return ("author-date", m.group("a"), None, m.group("y"), None, None)
    m = SHORT.match(t)
    if m and not STOPA.match(m.group("a")) and not re.search(r"\b(?:aged|died|married|born|dau|son of|parish|acres|barony|townland|Esq|Rev|farmer)\b", t, re.I): return ("short-title", m.group("a"), m.group("t"), None, None, None)
