"""Plain-rule scope label for a title: in / unclear / out. Same word lists as the Crossref/OpenAlex job (refs_link.py), so the two agree."""
import re
from refs_norm import norm
IRL = re.compile(r"\b(irelands?|irish|irishm[ae]n|irishwom[ae]n|ulster(?:s|m[ae]n)?|eire|northern irish|dublin|belfast|derry|londonderry|cork|galway|limerick|connaught|connacht|munster|leinster|armagh|tyrone|fermanagh|antrim|donegal|monaghan|cavan|louth|kerry|clare|mayo|sligo|leitrim|roscommon|kildare|wicklow|wexford|waterford|kilkenny|tipperary|stormont|dail|oireachtas|seanad|sinn fein|fianna fail|fine gael|orange order|ira|parnell|parnellite|de valera|redmond|carson|craigavon|o connell|oconnell|home rule|troubles|anglo irish|british isles)\b")
TH = re.compile(r"\b(politic\w*|parliament\w*|elect\w*|vot(?:e|es|er|ers|ing)|franchise|suffrage|part(?:y|ies)|govern\w*|council\w*|local authorit\w*|municipal\w*|corporation|administrat\w*|boundar\w*|border\w*|partition\w*|constituenc\w*|census\w*|population\w*|demograph\w*|unionis\w*|nationalis\w*|republican\w*|home rule|devolution|union|state|constitution\w*|referendum\w*|minister\w*|cabinet|dail|oireachtas|seanad|stormont|assembly|sinn fein|fianna fail|fine gael|labour party|poor law|county|counties|barony|baronies|townland\w*|parish\w*|land war|land league|famine|revolution|rebellion|civil war|troubles|conflict|peace|loyalis\w*|orange order|members of parliament|lords|commons|agreement|treaty|parnell\w*|de valera|redmond|carson|o connell|oconnell|statistics)\b")
BOUND = re.compile(r"\b(electoral systems?|proportional representation|single transferable vote|redistricting|gerrymander\w*|house of commons|by elections?)\b")
OWN = {"stormont", "dail", "oireachtas", "seanad", "sinn fein", "fianna fail", "fine gael", "home rule", "troubles", "parnell", "parnellite", "de valera", "redmond", "carson", "o connell", "oconnell", "orange order"}
def scope(title, container=None):
    t = norm(title) + " | " + norm(container or ""); i = IRL.search(t); b = BOUND.search(t); h = None
    if i:
        if i.group() in OWN: return "in", i.group()
        h = next((m for m in TH.finditer(t) if m.group() != i.group()), None)
        return ("in", i.group() + " + " + h.group()) if h else ("unclear", "Irish term only: " + i.group())
    h = TH.search(t)
    if b: return "unclear", "general: " + b.group()
    if h: return "unclear", "theme only: " + h.group()
    return "out", "no Irish or subject term"
