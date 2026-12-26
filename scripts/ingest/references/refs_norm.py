"""Plain normalising used everywhere: exact comparison only, never fuzzy."""
import re, unicodedata, html
TAG = re.compile(r"<[^>]{0,80}>"); NON = re.compile(r"[^a-z0-9]+"); YR = re.compile(r"(?<!\d)(1[4-9]\d\d|20[0-3]\d)(?!\d)")
def fold(s): return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c)).lower()
def norm(s):
    if not s: return ""
    s = html.unescape(TAG.sub("", html.unescape(s)))
    s = NON.sub(" ", fold(s.replace("&", " and ").replace("’", "").replace("'", "").replace("‘", ""))).strip()
    return re.sub(r"^(the|a|an) ", "", s)
def main(s):
    """title before the first colon or semicolon"""
    return norm(re.split(r"\s*[:;]\s", (s or "") + " ", maxsplit=1)[0])
def years(s): return sorted({int(y) for y in YR.findall(s or "")})
def surname(s):
    """last word of the first author's family name; initials and Jr/Sr dropped ('Surname S', 'AB Surname Jr', 'Ó Surname, C.')"""
    s = re.split(r";|\s&\s|\sand\s|\set al", (s or "").strip())[0].strip()
    if "," in s: s = s.split(",")[0]
    t = [w for w in s.replace("’", "").replace("'", "").split() if w]
    k = [w for w in t if not re.fullmatch(r"(?:[^\W\d_a-z]\.?-?){1,3}|[^\W\d_]\.?|[JS]r\.?|II+|IV", w)]
    t = k or sorted(t, key=len)[-1:]
    return NON.sub("", fold(t[-1])) if t else ""
