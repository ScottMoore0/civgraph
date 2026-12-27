"""What the private holdings list says we hold, for the build. The list is private, so nothing of it is written here:
the settings file (settings.py) names a JSON file kept outside the repository with
  books       [[source id, first author's surname pattern or '', pattern in the normalised title]]
  newspapers  {newspaper as normalised: [source ids]}
  series      [{cls, match, unless, from, to, source, how}]: an official series, by class, a pattern in the archive or series name and normal form run together,
              and the years covered (a citation with no year fits a rule without years, or one
              whose volumeTo its volume does not pass)
  papers      folders of parliamentary papers, one file for each Internet Archive item number
  notes       {normal form of a parliamentary paper: what we hold of it}
A match says 'the same work'; the edition may differ. With no such file nothing is marked as held."""
import json, os, re
from settings import setting
_P = setting("heldMap"); _D = json.load(open(_P, encoding="utf8")) if _P else {}
BOOKMAP = [tuple(x) for x in _D.get("books", [])]
NEWSMAP = _D.get("newspapers", {})
HELD_NOTES = _D.get("notes", {})
SERIES = [dict(x, rx=re.compile(x["match"]), no=re.compile(x["unless"]) if x.get("unless") else None) for x in _D.get("series", [])]

def classmap(cls, repo, n, series=None):
    """(source id, how) of the first rule an official reference fits; only what the normal form itself shows"""
    s = (repo or "") + n; y = re.search(r"\b(1[5-9]\d\d|20\d\d)\b", n); y = int(y.group(1)) if y else None
    for r in SERIES if series is None else series:
        if r["cls"] != cls or not r["rx"].search(s) or (r.get("no") and r["no"].search(s)): continue
        if y is None and r.get("volumeTo"): ok = int((re.search(r"vol (\d+)", n) or [0, 9999])[1]) <= r["volumeTo"]
        else: ok = not (r.get("from") or r.get("to")) or (y is not None and r.get("from", 0) <= y <= r.get("to", 9999))
        if not ok: continue
        return [(r["source"], r["how"])]
    return []

def held_official():
    """Internet Archive item numbers of the parliamentary papers on our own disks"""
    return {m.group(0) for d in _D.get("papers", []) if os.path.isdir(d) for f in os.listdir(d) for m in [re.match(r"op\d+-\d+", f)] if m}
