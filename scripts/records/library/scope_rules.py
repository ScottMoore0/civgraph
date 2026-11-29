r"""Civgraph scope rules for an Alma library catalogue (PRIVATE intake). Pure functions over one parsed record.

Moved 28 Nov 2026 from the QUB labelling (the qub-app intake folder on the D: drive, owner-approved scope of 27 Nov 2026)
and parameterised by institution: only QUB's own shelf classes (JZN/JZP official publications, DA943 pamphlet volumes,
DA991/DA996) are institution-specific; configure(profile) sets them. With QUB's profile (the default) labels are unchanged.

label(row) -> (band, tags, reason)
  band: 'in'  rule says Within Civgraph scope
        'out' rule says Outside of Civgraph scope
        'mid' possibly in scope: judged by Claude subagents in batches (or the band default)
Scope (owner, 27 Nov 2026): the civic history of Ireland, topics A-H; see SCOPE.md.
"""
import json, re, os

# read-only: the place-name gazetteer (data/catalogue/places.json) of this checkout, or CIVGRAPH_REPO
REPO = os.environ.get("CIVGRAPH_REPO") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))

# The institution's own shelf classes (institutions.py local_classes); QUB's by default, so QUB labels are unchanged.
LOCAL = {"name": "QUB", "official_publications": r"^JZ[NP]", "pamphlet_volumes": [943], "not_local_history": [991, 996]}


def _lc_irl(official):
    own = official.lstrip("^") + "|" if official else ""
    return re.compile(r"^(" + own + r"DA9[0-9][0-9]|KD[EK]|JN1[45]\d\d|JS4[0-9]{3}|G(578|579|183)\d|HA11[45]\d)")


def configure(profile):
    """Use one institution's local classes (institutions.py profile)."""
    global LC_IRL
    lc = profile.get("local_classes") or {}
    LOCAL.clear()
    LOCAL.update({"name": profile.get("id", "").upper(), "official_publications": lc.get("official_publications"),
                  "pamphlet_volumes": list(lc.get("pamphlet_volumes") or []),
                  "not_local_history": list(lc.get("not_local_history") or [])})
    LC_IRL = _lc_irl(LOCAL["official_publications"])

# ---------------------------------------------------------------- Ireland signals
IRL_SUBJ = re.compile(
    r"\bIreland\b|\bIrish Free State\b|\bIrlande\b|\bIrland\b|\bÉire\b|\bEire\b|\bIre\.|\bN\. ?Ire\.|"
    r"\bUlster\b|\bMunster\b|\bLeinster\b|\bConnacht\b|\bConnaught\b|\bSaorstát\b|\bOireachtas\b|\bDáil\b|"
    r"\bStormont\b|\bHibernia\b", re.I)
IRL_TITLE_STRONG = re.compile(
    r"\bIreland\b|\bIrish\b|\bHibernia\b|\bHibernic|\bUlster\b|\bMunster\b|\bLeinster\b|\bConnacht\b|\bConnaught\b|"
    r"\bÉire\b|\bEireann\b|\bÉireann\b|\bSaorstát\b|\bOireachtas\b|\bDáil\b|\bSeanad\b|\bStormont\b|\bFenian|"
    r"\bSinn F[eé]in\b|\bOrange (Order|Institution|lodge)|\bLoyalis|\bUnionis[tm]\b.*\b(Ulster|Ireland|Irish)|"
    r"\bAnglo-Irish\b|\bBelfast\b|\bDublin\b|\bLondonderry\b|\bDerry\b|\bKilkenny\b|\bTipperary\b|\bFermanagh\b|"
    r"\bTyrone\b|\bDonegal\b|\bMonaghan\b|\bRoscommon\b|\bConnemara\b|\bLimerick\b|\bWicklow\b|\bWexford\b|"
    r"\bKildare\b|\bLeitrim\b|\bLongford\b|\bWestmeath\b|\bOffaly\b|\bLaois\b|\bQueen's County\b|\bKing's County\b|"
    r"\bCo\.? (Antrim|Armagh|Down|Cork|Kerry|Clare|Mayo|Sligo|Galway|Louth|Meath|Cavan|Carlow|Waterford|Dublin)\b|"
    r"\bCounty (Antrim|Armagh|Down|Cork|Kerry|Clare|Mayo|Sligo|Galway|Louth|Meath|Cavan|Carlow|Waterford|Dublin)\b|"
    r"\b(Antrim|Armagh|Cork|Galway|Sligo|Waterford|Drogheda|Dundalk|Newry|Lisburn|Coleraine|Enniskillen|Omagh|"
    r"Ballymena|Carrickfergus|Downpatrick|Dungannon|Portadown|Lurgan|Bangor, Co|Kinsale|Youghal|Athlone|Mullingar|"
    r"Tralee|Killarney|Ennis|Clonmel|Cashel|Tuam|Castlebar|Letterkenny)\b")
# names that also mean something else, so a title match on them alone is weak
WEAK_TITLE = re.compile(r"\b(Down|Clare|Kerry|Meath|Louth|Cavan|Mayo|Cork|Derry|Dublin|Antrim|Armagh|Ennis)\b")
NOT_IRL_SUBJ = re.compile(r"Irish Americans|Irish--(United States|Great Britain|England|Scotland|Australia|Canada|"
                          r"New Zealand|Argentina|America|Foreign countries|Newfoundland)|Irish (Canadians|Australians)|"
                          r"\bIreland, Ohio|Dublin \((Ohio|Calif|Va|Ga|Tex|N\.H)", re.I)
IRL_043 = re.compile(r"e-ie|e-uk-ni")
LC_IRL = _lc_irl(LOCAL["official_publications"])

# ---------------------------------------------------------------- topic signals (A-H)
from topics_block import T, TOPIC_SUBJ, TOPIC_TITLE, HARD_OUT

# subject headings that make a record clearly OUT even with an Irish signal (culture, religion, science...)
OUT_SUBJ = T(r"English literature|Irish literature|Irish poetry|Irish drama|Irish fiction|Poetry|Fiction|Drama\b|"
             r"Novel|Short stories|Literature|Folklore|Music|Songs|Ballads|Dance|Art\b|Painting|Painters|Sculpture|"
             r"Architecture|Theater|Theatre|Film|Motion pictures|Irish language|Language and languages|Grammar|"
             r"Linguistics|Philology|Medicine|Medical|Nursing|Hospitals|Diseases|Health\b|Psychology|Psychiatr|"
             r"Education|Schools|Universities|Students|Teachers|Religion|Theology|Sermons|Church history|"
             r"Catholic Church|Church of Ireland|Presbyterian|Methodist|Saints|Monasticism|Bible|Clergy|"
             r"Natural history|Botany|Zoology|Geology|Birds|Plants|Flora|Fauna|Fishes|Insects|Archaeology|"
             r"Antiquities|Excavations|Economic conditions|Economic policy|Economics|Industries|Industry|"
             r"Business|Banks|Trade|Commerce|Manufactures|Labor|Labour|Trade-unions|Social conditions|"
             r"Social life and customs|Women|Children|Family|Sports|Hurling|Gaelic football|Cooking|Food|"
             r"Travel|Tourism|Description and travel|Views|Guidebooks|Famines|Civilization|World War|Military|Air bases|Armed Forces|Royal Air Force|Rowing|Football|Golf|Cricket|Ecclesiastical law|Canon law|Burial|Railways|Transport|Shipbuilding|Engineering|Agriculture\b(?!.*Statistics)|"
             r"Mathematics|Physics|Chemistry|Computer|Biograph(y|ies)--(?!Dictionaries)|Fiction|Juvenile|Textbooks|"
             r"Philosophy|Ethics|Novels|Short stories|Essays|Letters\b|Diaries|Autobiography|Memoirs")
# LC subclasses that are clearly not civic history unless the subject says otherwise
OUT_LC = re.compile(r"^(P|M|N|Q|R|T|S|B[L-X]|L|GV|TX|ML|B$|BF|BH|BJ|BD|BC|BR|BS|BT|BV|BX)")
IN_LC_CIVIC = re.compile(r"^(J[A-Z]?|K[A-Z]*|HA|G$|GA|DA9[0-9][0-9]|Z)")

ROYAL_STYLE = re.compile(r"(England|Great Britain|Angli\w*|Britanni\w*)[^.;:]{0,60}?(Ireland|Hiberni\w*)", re.I)
GUIDE_RX = re.compile(r"\b(guide|guidance|brochure|statement of accounts|union list|manual|handbook|leaflet|calendar|prospectus)\b", re.I)
GOV_CIVIC = re.compile(r"\b(supplementary estimates?|estimates for|area plan|local plan|development plan|planning|law reform|oaths|"
                       r"penalt\w*|prisons?|prisoners?|police|policing|courts?|justice|criminal|laid before|presented to "
                       r"(Parliament|the Assembly)|local government|housing|statistics|statistical|census|electoral|elections?|"
                       r"boundar\w*|valuation|ordnance survey|land registry|registrar)\b", re.I)
UK_ELECTORAL_LAW =T(r"Representation of the People|Ballot Act|Redistribution of Seats|Parliamentary Elections|"
                     r"Corrupt (and Illegal )?Practices|Reform Act|Local Government Act")
UK_SUBJ_ELECTORAL = T(r"Great Britain|England|United Kingdom")
FOREIGN_GEO = T(r"\b(United States|America|Canada|Australia|New Zealand|India|Africa|France|Germany|Italy|Spain|"
                r"Russia|China|Japan|Scotland|Wales|England|London|Europe|Asia|Latin America|Argentina|Newfoundland)\b")


def _load_gazetteer():
    try:
        with open(os.path.join(REPO, "data", "catalogue", "places.json"), encoding="utf-8") as f:
            d = json.load(f)
    except OSError:
        return None
    keep = {"counties-ireland", "settlements-2015", "roi-settlements-ungeneralised", "lgd-1972", "lgd-2012",
            "catholic-dioceses", "admin-areas-1966-07-04", "place-names-gazetteer", "local-authorities-2024"}
    idx = {i for i, m in enumerate(d["maps"]) if m in keep}
    names = set()
    for p in d["places"]:
        if p[1] not in idx:
            continue
        n = re.sub(r"\s*\(.*?\)|\s+(Rural District|Urban District|Municipal Borough|County Borough|County Council|"
                   r"City Council|County)$", "", str(p[0]).strip('"')).strip()
        for part in re.split(r"\s*/\s*| and |-", n):
            part = part.strip()
            if len(part) >= 6 and part.isascii():
                names.add(part.title())
    stop = {"Newcastle", "Richmond", "Hamilton", "Kingston", "Newport", "Belmont", "Victoria", "Waterside", "Ardmore",
            "Milford", "Portland", "Bridgend", "Newtown", "Clifton", "Mountain", "Templeton", "Rockcorry", "Station",
            "Village", "Springfield", "Fairview", "Rathmore", "Riverside", "Glenview", "Seaview", "Acton", "Ashfield",
            "Bushmills", "Castlehill", "Woodstock", "Ballymore", "Moneymore", "Strathfoyle", "Lisnaskea", "Lincoln",
            "Johnstown", "Annsborough", "Gilford", "Crossgar", "Bellevue", "Highfield", "Edenderry", "Rosslare",
            "Clarecastle", "Carlingford", "Dromore", "Kilmore", "Ferns", "Elphin", "Ossory", "Raphoe", "Clogher"}
    return re.compile(r"\b(" + "|".join(sorted((re.escape(n) for n in names - stop), key=len, reverse=True)) + r")\b")


GAZ = _load_gazetteer()


def irl_signal(r):
    """0 none, 1 weak (publication place, gazetteer, ambiguous title), 2 strong."""
    subj = r["subjects"] or ""
    geo = r["geo_subjects"] or ""
    title = r["title"] or ""
    s = 0
    why = []
    if NOT_IRL_SUBJ.search(subj) and not IRL_SUBJ.search(NOT_IRL_SUBJ.sub("", subj)):
        return 0, ["diaspora/elsewhere subject"]
    if r["geo043"] and IRL_043.search(r["geo043"]):
        s = 2; why.append("area code Ireland/NI")
    if IRL_SUBJ.search(subj) or IRL_SUBJ.search(geo):
        s = 2; why.append("Irish subject heading")
    lc = (r["lc090"] or r["lc050"] or "").replace(" ", "").upper()
    if LC_IRL.match(lc):
        s = 2; why.append(f"class {lc[:6]}")
    title = ROYAL_STYLE.sub(" ", title)
    m = IRL_TITLE_STRONG.search(title) or IRL_TITLE_STRONG.search(r["series"] or "")
    if m:
        if WEAK_TITLE.fullmatch(m.group(0)):
            s = max(s, 1); why.append(f"title '{m.group(0)}'")
        else:
            s = 2; why.append(f"title '{m.group(0)}'")
    auth = (r["author"] or "") + " ; " + (r["other_names"] or "")
    if re.search(r"^(Ireland|Northern Ireland|Irish Free State)\b|; (Ireland|Northern Ireland)\b", auth):
        s = 2; why.append("Irish government author")
    if s < 2 and GAZ is not None:
        g = GAZ.search(title)
        if g:
            s = max(s, 1); why.append(f"place '{g.group(0)}'")
    if s < 2 and (r["country"] in ("ie", "nik") or re.search(r"\b(Dublin|Belfast|Cork|Derry|Londonderry|Newry|Limerick|"
                                                              r"Galway|Armagh|Kilkenny|Waterford)\b", r["pub_place"] or "")):
        s = max(s, 1); why.append("published in Ireland")
    return s, why


IRISH_PLACE_HEAD = re.compile(r"^(Ireland|Northern Ireland|Irish Free State|Ulster|Munster|Leinster|Connacht|Connaught|Éire|Eire)\.?(--|$)")
LOCAL_HEAD = re.compile(r"^[A-ZÁÉÍÓÚ][^|()]{1,60} \(((Northern )?Ireland|Ire\.|N\.I\.|(Antrim|Armagh|Carlow|Cavan|Clare|Cork|Derry|Londonderry|Donegal|Down|Dublin|Fermanagh|Galway|Kerry|Kildare|Kilkenny|Laois|Leix|Queen's County|King's County|Leitrim|Limerick|Longford|Louth|Mayo|Meath|Monaghan|Offaly|Roscommon|Sligo|Tipperary|Tyrone|Waterford|Westmeath|Wexford|Wicklow)( \(County\)|, Ireland|, Ire\.)?)[^)]*\)\.?(--|, Ire\.--)(History|Maps|Boundaries|Politics and government|Administrative and political divisions|Historical geography)")
GOV_AUTHOR = re.compile(r"^(Ireland|Northern Ireland|Irish Free State|Ireland \(Eire\)|Saorstát Éireann)\.? ")
GB_PARL = re.compile(r"^Great Britain\. (Parliament|Royal Commission|Commission|Local Government Board|Registrar|Privy Council|Home Office)")


def topics(r):
    subj = r["subjects"] or ""
    heads = [h.strip() for h in subj.split(" | ") if h.strip()]
    title = " ".join(filter(None, [r["title"], r["series"]]))
    auth = r["author"] or ""
    others = r["other_names"] or ""
    tags = {}
    for k, rx in TOPIC_SUBJ.items():
        m = rx.search(subj)
        if m:
            tags[k] = f"subject '{m.group(0)}'"
    for h in heads:
        if IRISH_PLACE_HEAD.match(h) and re.search(r"--(History|Politics and government|Foreign relations|Relations)\b", h):
            tags.setdefault("G", f"subject '{h[:60]}'")
            if "Politics and government" in h:
                tags.setdefault("B", f"subject '{h[:60]}'")
        if IRISH_PLACE_HEAD.match(h) and "--Kings and rulers" in h:
            tags.setdefault("G", f"subject '{h[:60]}'")
        if "--Directories" in h and (IRISH_PLACE_HEAD.match(h) or re.match(r"^[^|()]{1,60} \((Northern )?Ireland", h)):
            tags.setdefault("F", f"directory '{h[:60]}'")
        if LOCAL_HEAD.match(h) or re.match(r"^[A-Z][^|()]{1,60}, (Ire|N\. ?I)\.--(History|Maps|Boundaries)", h):
            tags.setdefault("E", f"local history '{h[:60]}'")
    for k, rx in TOPIC_TITLE.items():
        if k not in tags:
            m = rx.search(title)
            if m:
                tags.setdefault(k + "?", f"title '{m.group(0)}'")
    if re.search(r"\b(Parliament|Oireachtas|D[aá]il|Seanad|Assembly|House of Commons|House of Lords)\b", auth + " ; " + others):
        tags.setdefault("B", "parliamentary author")
    if (GOV_AUTHOR.match(auth) or auth.startswith("Great Britain")) and \
            re.search(r"Laws, etc|Statutes|\bActs?\b|Treaties|^An act|^Anno regni|Proclamation", (r["title"] or "") + " " + (r["detail_uniform"] or ""), re.I):
        tags["A"] = "statute or proclamation (government author)"
    if GOV_AUTHOR.match(auth) or GOV_AUTHOR.match(others):
        tags.setdefault("B", "Irish government publication")
    if GB_PARL.match(auth):
        tags.setdefault("B?", "UK parliamentary/government author")
    lc = (r["lc090"] or r["lc050"] or "").replace(" ", "").upper()
    if lc.startswith("K"):
        tags.setdefault("A", f"class {lc[:5]}")
    if re.match(r"^JN", lc):
        tags.setdefault("B", f"class {lc[:6]}")
    if re.match(r"^JS", lc):
        tags.setdefault("D", f"class {lc[:6]}")
    if re.match(r"^HA", lc):
        tags.setdefault("F", f"class {lc[:6]}")
    gm = re.match(r"^G(\d+)", lc)
    if (gm and int(gm.group(1)) >= 1000) or lc.startswith("GA"):
        tags.setdefault("E", f"class {lc[:6]}")
    if LOCAL["official_publications"] and re.match(LOCAL["official_publications"], lc):
        tags.setdefault("B", f"{LOCAL['name']} official publications class {lc[:6]}")
    m = re.match(r"^DA(\d{3})", lc)
    if m:
        n = int(m.group(1))
        if n in LOCAL["pamphlet_volumes"]:
            pass
        elif 930 <= n <= 979:
            tags.setdefault("G?", f"class {lc[:6]} (Irish political history by period, Northern Ireland)")
        elif n in LOCAL["not_local_history"]:
            pass   # QUB's Ulster description (DA991) and Belfast (DA996): guides, photographs and churches as often as history
        elif 980 <= n <= 999:
            tags.setdefault("E?", f"class {lc[:6]} (Irish local history)")
    return tags


def label(r):
    """band, tags, reason for one record row (a mapping of the parsed columns)."""
    irl, why = irl_signal(r)
    tg = topics(r)
    strong = sorted(k for k in tg if len(k) == 1)
    weak = sorted({k[0] for k in tg if len(k) == 2} - set(strong))
    alltags = sorted(set(strong) | set(weak))
    subj = r["subjects"] or ""
    heads = [h.strip() for h in subj.split(" | ") if h.strip()]
    lc = (r["lc090"] or r["lc050"] or "").replace(" ", "").upper()
    title = r["title"] or ""
    out_subj = OUT_SUBJ.search(subj)
    first_out = bool(heads) and bool(OUT_SUBJ.search(heads[0]))
    reason_t = "; ".join(f"{k}: {v}" for k, v in sorted(tg.items()))
    # UK-wide electoral / local-government law applies to Ireland
    if irl < 2 and UK_ELECTORAL_LAW.search(title + " " + subj) and (UK_SUBJ_ELECTORAL.search(subj) or
                                                                    re.search(r"Great Britain|United Kingdom", r["author"] or "")):
        if not re.search(r"Scotland|England and Wales|London", title):
            return "mid", ["A", "C"], "UK-wide electoral/local-government law: " + reason_t
    if irl == 0:
        return "out", [], "no Irish signal"
    hard = HARD_OUT.search(subj)
    if hard and not re.search(r"Law|Statutes|Elections|Census|Maps", subj):
        return "out", [], f"form '{hard.group(0)}' (literature, fiction or juvenile)"
    lead = ", ".join(why[:3])
    title_only_irl = all(w.startswith("title") or w.startswith("place") or w.startswith("published") for w in why)
    if irl == 2 and title_only_irl and FOREIGN_GEO.search(subj) and not IRL_SUBJ.search(subj):
        return ("mid", strong or weak, f"Irish title ({lead}) but subjects elsewhere; {reason_t}") if (strong or weak) else \
               ("out", [], f"Irish title ({lead}) but subjects elsewhere")
    if irl == 2:
        if strong:
            civic = [k for k in strong if k in "ABCDEFG"]
            if not civic:   # H only: a reference work, in when its subject is not culture/science
                if out_subj:
                    return "out", [], f"Irish ({lead}); reference work on '{out_subj.group(0)}' (not civic)"
                return "in", alltags, f"Irish ({lead}); {reason_t}"
            if out_subj and set(civic) <= {"G", "E"} and not any(
                    IRISH_PLACE_HEAD.match(h) and "Politics and government" in h for h in heads):
                return "mid", strong, f"Irish ({lead}); civic {reason_t} but main subject '{out_subj.group(0)}'"
            gov_only = all(("government publication" in tg[k] or "official publications" in tg[k]) for k in strong if k in tg)
            if gov_only:
                # owner, 27 Nov 2026: B is civic subjects only; a government publication is in only when
                # its subject (or its title, for A and C-H) is one of the civic topics
                civic_weak = [k for k in weak if k != "B"]
                if civic_weak and not GUIDE_RX.search(title):
                    return "in", sorted(set(civic_weak) | {"B"}), f"Irish ({lead}); government publication on a civic topic; {reason_t}"
                gc = GOV_CIVIC.search(title)
                if gc and not GUIDE_RX.search(title):
                    return "in", ["B"], f"Irish ({lead}); government publication on a civic topic (title '{gc.group(0)}')"
                return "out", [], f"Irish ({lead}); government publication, subject not civic (B is civic subjects only)"
            return "in", alltags, f"Irish ({lead}); {reason_t}"
        if weak and out_subj:
            return "out", [], f"Irish ({lead}) but subject '{out_subj.group(0)}'"
        if weak and (re.match(r"^(DA9|J|K|HA|G[0-9A]|Z)", lc) or not subj):
            return "in" if re.match(r"^(DA9|J|K|HA|G[0-9A])", lc) else "mid", weak, f"Irish ({lead}); title or class suggests {reason_t}"
        if OUT_LC.match(lc):
            return "out", [], f"Irish ({lead}) but class {lc[:5]} (literature/science/religion/arts)"
        if out_subj:
            return "out", [], f"Irish ({lead}) but subject '{out_subj.group(0)}'"
        if weak:
            return "mid", weak, f"Irish ({lead}); title suggests {reason_t}"
        if lc.startswith("DA9"):
            return "mid", ["G"], f"Irish history ({lead}), class {lc[:6]}"
        return "out", [], f"Irish ({lead}); no civic topic" + ("" if subj else " (no subject headings)")
    # irl == 1
    if strong and not out_subj and (set(strong) & set("ABCDEF")) and not FOREIGN_GEO.search(subj):
        return "mid", strong, f"possibly Irish ({lead}); {reason_t}"
    return "out", [], f"weak Irish signal ({lead}) without a civic topic"
