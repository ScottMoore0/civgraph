"""Patterns for the classes of reference that matter most here, each with a normal form.
find_all(text, doc_ctx) -> list of dicts: cls, repo, norm, printed, start, certainty."""
import re
F = re.I
MON = r"(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?"
MN = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
D1 = re.compile(r"\b(\d{1,2})(?:st|nd|rd|th)?(?:\s*[-–—,&]\s*\d{1,2})*\s+(?:of\s+)?(" + MON + r"),?\s+(1[5-9]\d\d|20[0-3]\d)\b", F)
D2 = re.compile(r"\b(" + MON + r")\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(1[5-9]\d\d|20[0-3]\d)\b", F)
def isodate(s):
    m = D1.search(s)
    if m: return iso(m.group(3), m.group(2), m.group(1))
    m = D2.search(s)
    if m: return iso(m.group(3), m.group(1), m.group(2))
    return None
def iso(y, m, d):
    d = int(d); k = MN.get(m[:3].lower())
    return f"{y}-{k:02d}-{d:02d}" if k and 1 <= d <= 31 else None
ROM = re.compile(r"^(?=[ivxlcdm])m*(?:cm|cd|d?c{0,4})(?:xc|xl|l?x{0,4})(?:ix|iv|v?i{0,4})$", F)
RV = dict(i=1, v=5, x=10, l=50, c=100, d=500, m=1000)
def roman(s):
    s = s.strip().lower()
    if s.isdigit(): return int(s)
    if not ROM.match(s): return None
    t = 0
    for a, b in zip(s, s[1:] + " "): t += -RV[a] if b in RV and RV[b] > RV[a] else RV[a]
    return t

# --- repositories (nearest one named before a reference decides an ambiguous code)
REPO = [
 ("PRONI", r"\bP\.?\s?R\.?\s?O\.?\s?[,.]?\s?\(?N\.?\s?I\.?\)?|Public Records? Office,? (?:of )?\(?(?:Northern Ireland|N\.? ?I\.?)\)?|Public Records? Office,? Belfast|\bPRO\(NI\)|\bPublic Records? Office,? N\.I"),
 ("NAI", r"\bN\.?\s?A\.?\s?I\b\.?|National Archives,? (?:of )?\(?Ireland\)?|National Archives,? \(?Dublin\)?|\bP\.?\s?R\.?\s?O\.?\s?I\b\.?|Public Records? Office,? (?:of )?Ireland|Public Records? Office,? Dublin|\bS\.?\s?P\.?\s?O\b\.?(?!\s*(?:\d|\())|State Papers? Office,? (?:Dublin|Ireland|Dublin Castle)|\bN\.?A\.?,? Dublin"),
 ("NLI", r"\bN\.?\s?L\.?\s?I\b\.?|National Library,? (?:of )?Ireland|Nat\. Lib\. Ir\w*|National Library,? \(?Dublin\)?"),
 ("TNA", r"\bT\.?\s?N\.?\s?A\b\.?|National Archives,? (?:of the U\.?K\.?|\(?(?:Kew|London|U\.?K\.?)\)?)|\bP\.?\s?R\.?\s?O\b\.?(?!\s?\(?\s?N\.?\s?I)(?!\.?\s?N\.?\s?I)|Public Records? Office(?!,? (?:of )?\(?(?:N\.|Northern|Ireland|Dublin|Belfast))|\bNAUK\b|\bU\.?K\.?\s?N\.?A\b"),
 ("UCDA", r"\bU\.?\s?C\.?\s?D\.?\s?A\b\.?|\bUCD Archives|University College,? Dublin,? (?:Department of )?Archives|\bUCDAD\b|Archives Department,? (?:University College|UCD)"),
 ("TCD", r"\bT\.?\s?C\.?\s?D\b\.?|Trinity College,? (?:Library,? )?\(?Dublin\)?"),
 ("RIA", r"\bR\.?\s?I\.?\s?A\b\.?|Royal Irish Academy"),
 ("BL", r"\bB\.?\s?L\b\.?|British Library|\bB\.?\s?M\b\.?|British Museum"),
 ("Bodleian", r"\bBodl\w*\.?"),
 ("Lambeth Palace", r"\bLambeth(?: Palace)?(?: Library| Lib\.)?"),
 ("Parliamentary Archives", r"\bH\.?\s?L\.?\s?R\.?\s?O\b\.?|House of Lords Records? Office|Parliamentary Archives"),
 ("Military Archives", r"\bM\.?\s?A\.?\s?I\b|Irish Military Archives|Military Archives|Bureau of Military History|\bB\.?M\.?H\b\.?"),
 ("RCB Library", r"\bR\.?\s?C\.?\s?B\.?(?: Library| Lib\.?)?|Representative (?:Church )?Body Library"),
 ("NLS", r"\bN\.?\s?L\.?\s?S\b\.?|National Library of Scotland"),
 ("NAS", r"\bN\.?\s?A\.?\s?S\b\.?|\bS\.?R\.?O\b\.?|National (?:Archives|Records) of Scotland|Scottish Records? Office"),
 ("Dublin Diocesan Archives", r"\bD\.?\s?D\.?\s?A\b\.?|Dublin Diocesan Archives"),
 ("Armagh Diocesan Archives", r"\bA\.?\s?D\.?\s?A\b\.?|Armagh Diocesan Archives|O Fiaich Library|Ó Fiaich Library"),
 ("Linen Hall Library", r"Linen ?hall Library"),
 ("NIPC", r"Northern Ireland Political Collection"),
 ("Dublin City Archives", r"Dublin City Archives|\bD\.?C\.?A\b"),
 ("Cork City and County Archives", r"Cork (?:City and County )?Archives(?: Institute)?"),
 ("NUI Galway / University of Galway", r"(?:N\.?U\.?I\.?,? Galway|University College,? Galway|University of Galway)[^.;]{0,20}(?:Archives?|Library|MS)"),
 ("Sheffield Archives", r"Sheffield (?:City |Central )?(?:Archives|Libraries|Library)"),
 ("Huntington Library", r"Huntington Library"),
 ("Cambridge University Library", r"\bC\.?U\.?L\b\.?|Cambridge University Library"),
 ("QUB Special Collections", r"Queen['’]?s University,? (?:of )?Belfast,? (?:Library|Special)"),
 ("Archivio Vaticano / Propaganda Fide", r"Archivio (?:Segreto )?Vaticano|Propaganda Fide|\bA\.?S\.?V\b\.?|\bAPF\b"),
 ("Churchill Archives Centre", r"Churchill (?:College,? )?(?:Archives?|Cambridge)"),
 ("Labour History Archive", r"Labour (?:Party|History) (?:Archives?|Museum)"),
]
REPO_RX = re.compile(r"(?=[A-ZÓ])(?:" + "|".join(f"(?P<r{i}>{p})" for i, (_, p) in enumerate(REPO)) + ")")
def repos(t):
    return [(m.start(), m.end(), REPO[int(m.lastgroup[1:])][0]) for m in REPO_RX.finditer(t)]

SEP = r"\s?[/.\-–]\s?"
TAIL = r"(?:/\d{1,3}[A-Z]\d{1,3}[A-Z]?|\s?[/.]\s?[0-9]{1,6}[A-Z]{0,2}|/[A-Z]{1,4}\d{0,3}(?:/\d{1,5})?){0,8}"
PRONI_ONLY = r"HA|COM|FIN|MIC|SCH|LOC|AG|DEV|HLG|GOV|BG|PM|TRE|CONF|CCR|MPS|ANT|ARM|DOW|FER|TYR|LOND|LON|LPC|NICS|HSS|DED|CENT|DCR|TUR|INF|DIO|CR|LA|OFMDFM|NIO|CREST|ENV|UL|VAL|PRES|MEP"
PRONI_BOTH = r"CAB|ED|D|T|C|SO|PRO"
P1 = re.compile(r"(?<![A-Za-z0-9/.])(" + PRONI_ONLY + "|" + PRONI_BOTH + r")(\.?\s?/\s?|\.\s?|\s?)(\d{1,5}[A-Z]{0,2})(" + TAIL + r")(?![\d])")
TNA_CODES = r"CAB|HO|CO|WO|PREM|FO|FCO|DO|CJ|DEFE|ADM|ED|LAB|BT|KV|MEPO|AIR|CRES|MH|HLG|BS|EF|IR|SP|PC|PRO 30|PRO 31|RG|CSC|STAT|INF|NATS|POWE|PIN|AN|RAIL|MT|MAF|HW|GFM|T|E|C|LCO|TS|DPP|SUPP|EG|OD|ASSI|PROB|AO|PMG|CUST"
T0 = re.compile(r"(?<![A-Za-z0-9/.])((?:CAB|HO|CO|WO|PREM|FO|FCO|DO|CJ|DEFE|ADM|KV|MEPO|AIR|SP|S\.P\.|F\.O\.|C\.O\.|H\.O\.|W\.O\.|T))()(\d{1,4})((?:\s?/\s?[0-9A-Z]{1,7}){1,5})(?![\d])")      # no space: FO371/42679
JF = re.compile(r"(?:Department|Dept\.?) of (Justice|Foreign Affairs|External Affairs|Finance|Defence|Education|Health|Local Government|Industry and Commerce)(?:\s(?:files?|papers|records))?,?\s(?:file\s)?((?:(?:19|20)\d\d/)?\d{1,3}/\d{1,4}(?:/\d{1,4})?|[A-Z]{1,2}\s?\d{1,3}/\d{1,4})(?![\d/])", re.I)
OR = re.compile(r"\b(?:O\.?\s?R\.?|Outrage (?:Reports?|Papers?))[,.]?\s?(18\d\d)[,/]\s?(\d{1,2}/\d{1,5}(?:/\d{1,4})?)")
T1 = re.compile(r"(?<![A-Za-z0-9/.])(" + "|".join(r"\.".join(c) + r"\.?" for c in TNA_CODES.split("|") if 1 < len(c) < 5) + "|" + TNA_CODES + r")(\.?\s?/\s?|\.\s?|\s)(\d{1,4})(" + TAIL + r")(?![\d])")
N1 = re.compile(r"(?<![A-Za-z])(?:(?:D\.?\s?/?\s?T\.?|Department of (?:the )?Taoiseach|Dept\.? of (?:the )?Taoiseach|Taoiseach'?s? Dept\.?|TAOIS(?:EACH)?|TSCH)(?:[^A-Za-z0-9]{0,6}|\s?/\s?)(?:files?,?\s)?(?:TAOIS/|TSCH/3/)?)?(?:(?<![A-Za-z])|(?<=(?<![A-Za-z])DT)|(?<=(?<![A-Za-z])D/T))S\.?\s?/?\s?(\d{2},\d{3}(?!\d)|\d{2,5})(?:(?:\s?/\s?)?([A-Z](?:\s?/?\s?\d{1,2})?(?![A-Za-z]))|\s([A-Z])(?=[,;:)/]|\.?$|\.\s?[^A-Za-z\s]))?")
N1C = re.compile(r"D\.?\s?/?\s?T\b|Taoiseach|TAOIS|TSCH|\bS\.?P\.?O\b|\bN\.?A\.?I\b|Cabinet|\bcab(?:inet)? (?:files?|minutes)", 0)
N2 = re.compile(r"\b(TAOIS|TSCH|DFA|DJ|JUS|DE|DO|DH|DHLG|DELG|DLG|DEA|OPW|CSO|CSORP|CSO/RP|C\.?S\.?O\.?\s?R\.?P\.?|CBS|ICR|FIN|D/?FA|D/?J|DT|D/T|D\.\s?T\.|D\.?F\.?A\.?|IND|AGF|ENV|HLTH|2/ROSC|TRE|CAB|G|BR|OP|PRES|LGB|VOL|QRO|M|FIN COMP)[,.]?\s?/?\s?((?:\d{4}|\d{1,4})(?:\s?/\s?[0-9A-Z]{1,7}){1,6}|(?:[A-Z]{1,3}\s?)?\d{1,6}(?:\s?/\s?[0-9A-Z]{1,7}){0,6})")
N3 = re.compile(r"(?:Chief Secretary['’]?s? Office,? )?(?:C\.?\s?S\.?\s?O\.?,?\s*R(?:egistered)?\.?\s?P(?:apers?)?\.?|CSORP|R\.\s?P\.(?=,? 1[89]\d\d)|Registered Papers)[,.\s/]*(?:(1[789]\d\d)[\s/,]+(\d[\d,]*)|(\d[\d,]*)\s?/\s?(1[789]\d\d))?", 0)
L1 = re.compile(r"\b(?:MSS?|Mss?|MSS?\.|ms|mss)\.?\s?(?:no\.?\s?)?((?:(?:P\.?|G|D)\s?)?\d{1,2},\d{3}|(?:(?:P\.?|G|D)\s?)?\d{1,5})(?:\s?\((\d{1,3})\)|\s?/\s?(\d{1,4}))?(?:\s?[-–]\s?(\d[\d,]*))?")
L2 = re.compile(r"\b(Add(?:itional)?\.?|Eg(?:erton)?\.?|Harl(?:eian)?\.?|Sloane|Lansdowne|Cotton(?:ian)?|Stowe|Althorp|Rawl(?:inson)?\.?(?: [A-D])?|Carte|Clarendon|Tanner|Laud(?: Misc\.?)?|Eng\.? (?:hist|lett)\.?(?: [a-e]\.?)?)\s?(?:MSS?\.?|Mss?\.?|MS\.?|Papers|Ch\.?)?\s?,?\s?(?:no\.?\s?)?(\d[\d,]{0,6})")
U1 = re.compile(r"\b((?:LA|P)\s?/?\s?\d{1,4}[a-z]?)((?:\s?/\s?[A-Z]?\d{0,5}[a-z]?(?:\(\d+\))?){0,5})")
W1 = re.compile(r"\b(?:WS|W\.S\.|Witness Statements?)\.?,?\s?(?:no\.?\s?|#|\()?\s?(\d{1,4})(?:\s?[,(][^)]{0,3})?")
PA1 = re.compile(r"\b((?:LG|BL|BBK|DAV|HL/PO|ST|WAR|SAM)\s?/\s?[A-Z0-9]{1,4}(?:\s?/\s?[0-9A-Z]{1,5}){0,5})")

PIECE = re.compile(r"(?:,\s?|\s)(\d{1,4})(?![\d\]]|\s?[-–]\s?\d|\s(?:" + "|".join("jan feb mar apr may jun jul aug sep oct nov dec".split()) + r")\w*)", re.I)
CUT = "doubtful: digits run together in the text"
def ends(code, a, tail, t, e, cert):
    """a piece number printed after a space or a comma ('WO 35 179', 'CAB 27, 522') belongs to its class; '14,640' is one
    number: (normal-form tail, end, certainty)"""
    if not tail and int(re.match(r"\d+", a).group()) < 1000 and code not in ("T", "E", "C"):
        k = PIECE.match(t, e)
        if k and not 1500 <= int(k.group(1)) <= 2030: return "/" + k.group(1), k.end(), "possible" if cert == "possible" else "likely"
    if re.fullmatch(r"\s?/\s?\d{1,2}", tail or ""):
        k = re.match(r",(\d{3})(?![\d,])", t[e:e + 6])
        if k: return tail + k.group(1), e + k.end(), "possible" if cert == "possible" else "likely"
    return tail, e, cert

def ctx(rp, pos, back=260):
    """nearest repository named before pos, within reach"""
    b = None
    for s, e, n in rp:
        if s <= pos + 2: b = (s, e, n)
        else: break
    if b and pos - b[1] <= back: return b[2]
    for s, e, n in rp:          # or named straight after, in brackets or after a comma: '(PRONI, ...)' / 'CAB/4/1, PRONI'
        if pos < s <= pos + 40: return n
    return None
def sq(s): return re.sub(r"\s+", "", s or "")
def pnorm(code, a, tail):
    t = sq(tail).replace("–", "-").strip("./-"); t = re.sub(r"[.]", "/", t)
    return "/".join(x for x in (code, sq(a), t) if x)
def archives(t, doc):
    """doc: set of repositories named anywhere in the paper"""
    if not any(c.isdigit() for c in t): return []
    rp = repos(t); out = []; used = []
    def add(cls, repo, norm, m, cert, s=None, e=None):
        s = m.start() if s is None else s; e = m.end() if e is None else e
        if any(s < b and a < e for a, b in used): return
        if repo != "Bureau of Military History" and t[e - 1:e].isdigit() and t[e:e + 1].isdigit(): cert = CUT
        used.append((s, e)); out.append(dict(cls=cls, repo=repo, norm=norm, start=s, end=e, printed=t[s:e].strip(), certainty=cert))
    for m in N3.finditer(t):
        g = m.groups(); y, n = (g[0], g[1]) if g[0] else (g[3], g[2])
        if y: add("archive", "NAI", f"CSORP/{y}/{n.replace(',', '')}", m, "certain")
    for m in P1.finditer(t):
        code, sep, a, tail = m.groups(); c = ctx(rp, m.start()); slashed = "/" in sep or "/" in tail
        if c == "PRONI":
            if code in ("C", "PRO"): continue
            cert = "certain"
        elif c in (None, "TNA") and code == "CAB" and re.fullmatch(r"[1-9][A-Z]{1,2}", a): cert = "likely"
        elif c is None and "PRONI" in doc and slashed and "/" in m.group(0) and code not in ("C", "PRO", "ED", "CAB", "SO", "LA", "FIN", "COM"): cert = "likely"
        elif c is None and "PRONI" in doc and code == "CAB" and slashed and a in ("4", "5", "6", "7", "8") and "/" in m.group(0): cert = "likely"
        else: continue
        n = int(re.match(r"\d+", a).group())
        if code in ("D", "T") and not slashed and n < 10: continue
        if tail: tail, e, cert = ends(code, a, tail, t, m.end(), cert)
        else: e = m.end()
        add("archive", "PRONI", re.sub(r"^CAB/9([A-Z]{1,2})(?=/|$)", r"CAB/9/\1", pnorm(code, a, tail)), m, cert, e=e)
    for m in OR.finditer(t):
        if ctx(rp, m.start()) == "NAI": add("archive", "NAI", f"OR/{m.group(1)}/{m.group(2)}", m, "certain")
    for m in JF.finditer(t):
        if "NAI" in (ctx(rp, m.start()), ctx(rp, m.end() - 2)): add("archive", "NAI", {"justice": "JUS", "foreign affairs": "DFA", "external affairs": "DFA", "finance": "FIN", "defence": "DD", "education": "ED", "health": "HLTH", "local government": "DLG", "industry and commerce": "IND"}[m.group(1).lower()] + "/" + sq(m.group(2)), m, "certain")
    for m in [*T0.finditer(t), *T1.finditer(t)]:
        code, sep, a, tail = m.groups(); code = code.replace(".", "").strip(); c = ctx(rp, m.start()); sep = sep or ("/" if "/" in tail else "")
        if c is None and code == "SP" and a in ("60", "61", "62", "63", "65", "66", "67") and "/" in tail: add("archive", "TNA", pnorm(code, a, tail), m, "likely"); continue
        if c == "TNA": cert = "certain"
        elif c is None and code in ("CAB", "HO", "CO", "WO", "PREM", "FO", "FCO", "CJ", "DEFE", "KV", "DO") and ("TNA" in doc or "/" in sep): cert = "likely" if "TNA" in doc else "possible"
        else: continue
        if code in ("T", "E", "C") and not ("/" in sep or "/" in tail): continue
        tail, e, cert = ends(code, a, tail, t, m.end(), cert)
        if int(a) > 999 and code in ("HO", "WO", "CO", "CAB", "DO"): cert = CUT
        add("archive", "TNA", pnorm(code, a, tail).replace("PRO 30", "PRO30").replace("PRO 31", "PRO31"), m, cert, e=e)
    for m in N2.finditer(t):
        c = ctx(rp, m.start())
        code = sq(m.group(1)).replace(".", "").upper(); ref = sq(m.group(2))
        if c == "NAI": cert = "certain"
        elif c is None and "NAI" in doc and code in ("TAOIS", "TSCH", "DFA", "D/FA", "DT", "D/T", "D/J", "JUS", "DE", "CSORP", "CBS", "D/F", "OPW") and "/" in m.group(0): cert = "likely"
        else: continue
        if code in ("DT", "D/T", "TSCH", "TAOIS") and re.match(r"S\d{2,5}(?!\d|/\d)", ref): continue       # the S files are read below, with their letter
        code = {"D/FA": "DFA", "D/J": "DJ", "D/T": "DT", "CSO/RP": "CSORP"}.get(code, code)
        if code in ("G", "M", "VOL", "BR", "OP", "PRES", "DO", "FIN", "IND") and "/" not in m.group(0): continue
        add("archive", "NAI", f"{code}/{ref}", m, cert)
    for m in N1.finditer(t):
        c = ctx(rp, m.start()); own = N1C.search(m.group(0))
        if re.match(r"D\.?\s?/?\s?T|TAOIS|TSCH", m.group(0)) and re.match(r"\s?/\s?\d", t[m.end():]): continue          # 'DT S99/7/310' was read above
        near = N1C.search(t[max(0, m.start() - 80):m.start()])
        if own or (c == "NAI" and (near or len(m.group(1)) >= 4)) or (near and "NAI" in doc and len(m.group(1)) >= 4):
            add("archive", "NAI", "DT/S" + m.group(1).replace(",", "") + sq(m.group(2) or m.group(3)).replace("/", ""), m, "certain" if c == "NAI" or own else "likely")
    for m in L2.finditer(t):
        c = ctx(rp, m.start()); k = m.group(1).lower()
        if "MS" not in m.group(0).upper() and c not in ("BL", "Bodleian"): continue
        r = "Bodleian" if re.match(r"rawl|carte|claren|tann|laud|eng", k) else "BL"
        nm = {"add": "Add MS", "eg": "Egerton MS", "ha": "Harley MS", "sl": "Sloane MS", "la": "Lansdowne MS", "co": "Cotton MS", "st": "Stowe MS", "al": "Althorp"}
        base = "Carte MS" if k.startswith("carte") else ("MS " + m.group(1).strip(". ").title() if r == "Bodleian" else nm.get(k[:3] if k.startswith("add") else k[:2], k))
        no = re.sub(r"^(\d{4,5}),\d{0,2}$", r"\1", m.group(2)); e = m.start(2) + len(no)          # '40771,13': a folio follows, not three figures of the number
        add("archive", r, f"{base} {no.replace(',', '').strip()}", m, "certain" if c in ("BL", "Bodleian") else "likely", e=e)
    for m in W1.finditer(t):
        c = ctx(rp, m.start())
        if c in ("Military Archives", "NAI") or "Military Archives" in doc: add("archive", "Bureau of Military History", "WS " + m.group(1), m, "certain" if c else "likely")
    for m in PA1.finditer(t):
        if ctx(rp, m.start()) == "Parliamentary Archives" or ("Parliamentary Archives" in doc and re.match(r"LG|BL|BBK", m.group(0))): add("archive", "Parliamentary Archives", sq(m.group(1)), m, "certain")
    for m in U1.finditer(t):
        if ctx(rp, m.start()) == "UCDA" or ("UCDA" in doc and re.match(r"P\s?\d+[a-z]?\s?/", m.group(0))): add("archive", "UCDA", sq(m.group(0)).replace("P/", "P"), m, "certain" if ctx(rp, m.start()) == "UCDA" else "likely")
    for m in L1.finditer(t):
        c = ctx(rp, m.start())
        if c in (None, "Military Archives", "PRONI", "UCDA", "TNA"): continue
        n = sq(m.group(1)).replace(",", "").replace(".", ""); x = m.group(2) or m.group(3)
        cert = "certain"; e = None; a = t[m.end():m.end() + 14]
        if c == "RIA" and not x:                                  # shelfmarks of the form 23 E 29
            k = re.match(r"\.?\s?([A-Z])[./]?\s?(?:no\.\s?)?(\d{1,3})\b", a)
            if k: n = f"{n} {k.group(1)} {k.group(2)}"; e = m.end() + k.end()
            elif len(n) < 3: cert = "possible: shelfmark cut short"
        if c == "NLI" and n.isdigit() and len(n) < 3 and not x:   # 'MS 31, 421' is MS 31,421
            k = re.match(r"[,.]?\s?(\d{3})\b(?!\s?(?:pp|ff))(?:\s?/\s?(\d{1,4})\b)?", a)
            if k: n += k.group(1); x = k.group(2); e = m.end() + k.end(); cert = "likely"
        add("archive", c, f"MS {n}" + (f"/{x}" if x and c in ("NLI", "TCD") else ""), m, cert, e=e)
    return sorted(out, key=lambda r: r["start"])

# --- parliamentary papers
CMD = r"(?:C\.?|Cd\.?|Cmd\.?|Cmnd\.?|Crnnd\.?|Crnd\.?|Cm\.?)"
PP1 = re.compile(r"\b(?:(H\.?\s?[CL])\.?(?!\s?Deb)[,.]?\s*(?:papers?,?\s*)?|(P\.?\s?P)\.?,?\s*(?:\(?H\.?\s?[CL]\.?\)?,?\s*)?|((?:British |House of Commons )?Parliamentary Papers|Parl\.? Papers|B\.?P\.?P\.?),?\s*(?:\(?H\.?\s?[CL]\.?\)?,?\s*)?)((?:1[789]|20)\d\d(?:\s?[-–/]\s?\d{1,4})?),?\s*(?:session \w+,?\s*)?(?:([\[(])\s?(" + CMD + r")?[\s,]*(\d[\d,]{0,5}(?:-[IVXivx0-9]+)?)\s?[\])])?[,.]?\s*(?:vol\.?\s*)?([ivxlcIVXLC]{1,9}|\d{1,3})?\b")
PP2 = re.compile(r"(?<![A-Za-z.])[\[(]?\s?(C|Cd|Cmd|Cmnd|Cm)\b\.?\s?(\d{1,2},\d{3}|\d{1,4})(?:-[IVXivx]+)?(?:\s*[\])])?(?:[\s,(]*(N\.?\s?I\.?)\b\)?)?")
PP3 = re.compile(r"\b(H\.?\s?[CL]|N\.?I\.?H\.?C|HC\.?)\.?\s?(?:Paper\s?)?(\d{2,4})(?:[\s,(]*(N\.?\s?I\.?)\b\)?)")
PP4 = re.compile(r"[,(]\s*((?:1[89])\d\d(?:[-–/]\d{1,4})?),?\s*([\[(])\s?(" + CMD + r")?[\s,]*(\d{1,4})\s?[\])],?\s*(?:vol\.?\s*)?([ivxlcIVXLC]{1,9})\b")
CS = {"c": (1870, 1899, "C."), "cd": (1900, 1918, "Cd."), "cmd": (1919, 1956, "Cmd."), "cmnd": (1956, 1986, "Cmnd."), "cm": (1986, 2030, "Cm.")}
YR = re.compile(r"(?<!\d)(1[4-9]\d\d|20[0-3]\d)(?!\d)")
def sess(s):
    m = re.match(r"(\d{4})\s?[-–/]\s?(\d{1,4})$", s.strip())
    if not m: return s.strip()[:4]
    a, b = m.groups(); b = a[:4 - len(b)] + b if len(b) < 4 else b
    return f"{a}-{b[2:]}" if 0 < int(b) - int(a) < 3 else a
def parlpapers(t):
    out = []; used = []
    def add(norm, m, cert, ni=False):
        if any(m.start() < b and a < m.end() for a, b in used): return
        used.append((m.start(), m.end())); out.append(dict(cls="parl-paper", repo="NI Parliament" if ni else "UK Parliament", norm=norm, start=m.start(), end=m.end(), printed=t[m.start():m.end()].strip(" ,;"), certainty=cert))
    for m in PP1.finditer(t):
        h, pp, lp, s, br, cmd, no, vol = m.groups(); s = sess(s)
        if not no and not (vol and (pp or lp or roman(vol))): continue
        v = roman(vol) if vol else None
        if cmd or (br == "[" and no and int(s[:4]) >= 1870): k = f"{cmd_label(cmd, s)} {no.replace(',', '')}"; norm = f"PP {s} [{k}]"
        elif no: norm = f"PP {s} " + (f"[{no}]" if br == "[" else ("HL " if h and "L" in h else "") + f"({no.replace(',', '')})")
        else: norm = f"PP {s}"
        add(norm + (f" vol {v}" if v else ""), m, "certain" if no else "volume only")
    for m in PP2.finditer(t):
        k, n, ni = m.groups(); a, b, lab = CS[k.lower()]; n = int(n.replace(",", "")); w = t[max(0, m.start() - 160):m.end() + 60]; ys = [int(y) for y in YR.findall(w)]
        ok = any(a - 1 <= y <= b + 1 for y in ys); br = m.group(0).lstrip()[:1] in "[("
        if ni and not br and k != "C": ok = True
        if k in ("C", "Cm") and not (ok and (br or "HMSO" in w or "H.M.S.O" in w)): continue
        if not ok and not ni and k in ("Cd", "Cmd", "Cmnd") and n < 20: continue
        # Cmd. ended in 1956 at Westminster: a "Cmd." dated 1957 or later is a Northern Ireland paper
        if k == "Cmd" and not ni and ys and min(ys) >= 1957 and n < 700: add(f"Cmd. {n} (NI)", m, "likely", True); continue
        add(f"{lab} {n}" + (" (NI)" if ni else ""), m, "certain" if ok else "likely", bool(ni))
    for m in PP3.finditer(t): add(f"HC {m.group(2)} (NI)", m, "certain", True)
    for m in PP4.finditer(t):
        s, br, cmd, no, vol = m.groups(); s = sess(s); v = roman(vol)
        if not v: continue
        norm = f"PP {s} [{cmd_label(cmd, s)} {no}]" if cmd or (br == "[" and int(s[:4]) >= 1870) else f"PP {s} " + (f"[{no}]" if br == "[" else f"({no})")
        add(norm + f" vol {v}", m, "certain")
    return out
def cmd_label(cmd, s):
    k = (cmd or "").strip(". ").lower()
    if k in CS: return CS[k][2]
    y = int(s[:4]); return "C." if y < 1900 else "Cd." if y < 1919 else "Cmd." if y < 1957 else "Cmnd."

# --- debates
DEB = re.compile(r"\b(?:(D[áa]il(?: [ÉE]ireann)?|Seanad(?: [ÉE]ireann)?)(?:'s)?,?\s?(?:Official |Parl(?:iamentary|\.)? |Proceedings|\()?\s?(?:deb(?:ate)?s?\b\.?|report|R[ée]p|díosp)|(Hansard|Parl(?:iamentary)?\.? Deb(?:ate)?s?\b\.?|Parl\. Deb\.?|H\.?\s?[CL]\.?\s?Deb(?:ate)?s?\b\.?|(?:Commons|Lords) Debates|Stormont (?:Debates|Hansard)|N\.?I\.? (?:Parl\.? |Commons |Senate |House of Commons )?(?:Deb(?:ate)?s?\b\.?|Hansard)))", F)
VOL = re.compile(r"\b(?:vol(?:ume|s)?\.?\s*)(\d{1,4}|[ivxlc]{1,9})\b", F)
VOL2 = re.compile(r"^[^A-Za-z0-9]{0,4}(?:\(?(?:H\.?[CL]\.?|Commons|Lords|series \w+|\w+ ser(?:ies|\.)|\d(?:rd|th)? ser(?:ies|\.)?|N\.?I\.?)\)?[\s,.]*){0,4}(\d{1,3}|[ivxlcIVXLC]{1,9})\b")
COL = re.compile(r"\b(?:cols?|columns?|cc?)\.?\s?(\d[\d,]{0,5})(?:\s?[-–]\s?(\d{1,5}))?", F)
def debates(t):
    out = []; last = -1
    for m in DEB.finditer(t):
        if m.start() < last: continue
        w = t[m.end():m.end() + 150]; w = re.split(r";|\bibid", w, maxsplit=1, flags=F)[0]
        W = t[max(0, m.start() - 60):m.end()] + w
        d = m.group(1) or ""; low = W.lower()
        if d: h = "Seanad" if d.lower().startswith("sea") else "Dáil"
        elif re.search(r"stormont|\bn\.?\s?i\.?\b|northern ireland", low): h = "NI Senate" if "senate" in low else "NI Commons"
        else: h = "UK Lords" if re.search(r"\bh\.?\s?l\b|lords|\(lords\)", low) else "UK Commons" if re.search(r"\bh\.?\s?c\b|commons", low) else "UK"
        v = VOL.search(w); v = v.group(1) if v else None
        if not v:
            k = re.match(r"\s*[1-6]\b\s?(?:\(?(?:commons|lords|H\.?[CL]\.?)\)?)?\s*,\s*(?=[ivxlc\d])", w, F) if m.group(0) == "Hansard" else None
            q = VOL2.search(w[k.end():] if k else w); v = q.group(1) if q else None
        v = roman(v) if v else None; c = COL.search(w); dt = isodate(w)
        s = re.search(r"\b(1st|2nd|3rd|4th|5th|6th|first|second|third|fourth|fifth|sixth)\s?ser|ser(?:ies|\.)\s?([1-6]|third|fourth|fifth)|Hansard,?\s([1-5])(?=,)", W, F)
        sr = next((x for x in s.groups() if x), None) if s else None
        if sr: sr = {"first": "1", "second": "2", "third": "3", "fourth": "4", "fifth": "5", "sixth": "6"}.get(sr.lower(), sr[0])
        if not (v or c or dt): continue
        norm = f"{h} debates" + (f" s{sr}" if sr else "") + (f" vol {v}" if v else "") + (f" col {c.group(1).replace(',', '')}" if c else "") + (f" {dt}" if dt else "")
        last = e = max([m.end()] + [m.end() + x.end() for x in (VOL.search(w), c, D1.search(w)) if x])
        out.append(dict(cls="debates", repo=h, norm=norm, start=m.start(), end=e, printed=t[m.start():e], certainty="certain" if v or dt else "likely"))
    return out

# --- newspapers with dates
NEWS_KNOWN = ["Irish Times", "Irish Independent", "Irish Press", "Irish News", "Belfast News-?\\s?Letter", "News-?Letter", "Belfast Telegraph", "Northern Whig", "Freeman['’]?s Journal", "Cork Examiner", "Irish Examiner", "The Examiner", "Sunday Independent", "Sunday Press", "Sunday Tribune", "Sunday Business Post", "Sunday World", "Sunday Times", "The Times", "Times", "London Times", "Guardian", "Manchester Guardian", "Daily Telegraph", "Morning Post", "Morning Chronicle", "Daily News", "Daily Mail", "Daily Express", "Observer", "Independent", "Financial Times", "Fortnight", "Hibernia", "Magill", "An Phoblacht(?:/Republican News)?", "Republican News", "United Irishman", "United Ireland", "United Irishmen", "The Nation", "Nation", "Dublin Evening (?:Post|Mail)", "Evening (?:Mail|Herald|Press|Echo|Telegraph)", "Saunders['’]?s?s? News-?Letter", "Faulkner['’]?s Dublin Journal", "Dublin Journal", "Dublin Gazette", "Belfast Gazette", "London Gazette", "Iris Oifigi[úu]il", "Impartial Reporter", "Fermanagh Herald", "Fermanagh Times", "Derry Journal", "Londonderry Sentinel", "Londonderry Standard", "Ulster Herald", "Tyrone Courier", "Tyrone Constitution", "Mid-Ulster Mail", "Dungannon News", "Down Recorder", "Newry Reporter", "Newry Telegraph", "Frontier Sentinel", "Armagh Guardian", "Ulster Gazette", "Ulster Examiner", "Morning News", "Northern Star", "Northern Standard", "Anglo-Celt", "Dundalk Democrat", "Dundalk Examiner", "Drogheda (?:Independent|Argus|Conservative)", "Meath Chronicle", "Westmeath (?:Independent|Examiner|Guardian)", "Leinster (?:Leader|Express|Reporter)", "King['’]?s County Chronicle", "Kilkenny (?:People|Journal|Moderator)", "Carlow (?:Sentinel|Nationalist|Post)", "Nationalist(?: and Leinster Times)?", "Wexford (?:People|Independent|Free Press)", "Wicklow (?:People|News-?Letter)", "Waterford (?:News|Star|Chronicle|Mail|Standard|News and Star)", "Munster Express", "Munster News", "Clare (?:Champion|Journal|Freeman)", "Limerick (?:Leader|Chronicle|Echo|Reporter)", "Kerry(?:man| Sentinel| Evening Post| Evening Star| People| Champion)", "Kerryman", "Southern Star", "Skibbereen Eagle", "Cork Constitution", "Constitution", "Tipperary (?:Star|Vindicator|Free Press|Advocate)", "Nenagh Guardian", "Connaught? (?:Telegraph|Tribune|Leader)", "Connacht (?:Tribune|Sentinel)", "Mayo (?:News|Constitution|Examiner)", "Western (?:People|News)", "Sligo (?:Champion|Independent|Chronicle|Journal)", "Leitrim (?:Observer|Advertiser)", "Roscommon (?:Herald|Journal|Messenger|Champion)", "Longford (?:Leader|Journal)", "Galway (?:Vindicator|Express|Observer|Advertiser)", "Tuam (?:Herald|News)", "Donegal (?:Democrat|News|Vindicator|People['’]s Press)", "Derry (?:People|Standard)", "Coleraine Chronicle", "Ballymena Observer", "Larne Times", "Lurgan (?:Mail|Times)", "Portadown (?:News|Times)", "Irish (?:Worker|Volunteer|Freedom|Citizen|Bulletin|World|People|Statesman|Catholic|Daily Telegraph|Peasant|Nation|Felon|Democrat|Post|Homestead|Farmers? Journal)", "Sinn F[ée]in", "Voice of Labour", "Workers['’] Republic", "The Leader", "Leader", "New York Times", "Washington Post", "Boston Pilot", "Gaelic American", "Catholic (?:Herald|Times|Telegraph)", "The Tablet", "Tablet", "Pall Mall Gazette", "Illustrated London News", "The Economist", "Economist", "Spectator", "New Statesman", "Scotsman", "Glasgow Herald", "Liverpool (?:Mercury|Echo|Daily Post|Courier)", "The Pilot", "Pilot", "Weekly (?:Freeman|Irish Times|Register)", "Protestant Telegraph", "Orange Standard", "Ulster (?:Times|Star)", "Loyalist News", "Combat", "Starry Plough", "Banner of Ulster", "The Vindicator", "Vindicator", "The Warder", "Warder", "Dublin (?:Morning Register|Weekly Register|Daily Express|Evening Packet|Chronicle)", "Hibernian Journal", "Public Register"]
CAPW = r"(?:[A-Z][\w'’\-]+|of|and|the|&|an)"
GEN = r"(?:The |An )?(?:[A-Z][\w'’\-]+ ){1,4}(?:Times|News|Journal|Herald|Telegraph|Chronicle|Independent|Examiner|Mail|Guardian|Observer|Leader|Star|Express|Gazette|Tribune|Mercury|Advertiser|Reporter|Post|Echo|Champion|Democrat|Standard|Sentinel|Whig|Courier|Record(?:er)?|Press|Argus|Vindicator|News-?Letter|Constitution|Intelligencer|Free Press|Citizen|Standard|Dispatch|People)"
DATE = r"(?:\d{1,2}(?:st|nd|rd|th)?(?:\s*(?:[-–,&]|and)\s*\d{1,2})*\s+" + MON + r"(?:,?\s+(?:1[5-9]\d\d|20[0-3]\d))?|" + MON + r"\s+\d{1,2}(?:st|nd|rd|th)?,?\s+(?:1[5-9]\d\d|20[0-3]\d))"
NW = re.compile(r"\b(?-i:(?=[A-Z]))((?:The )?(?:" + "|".join(NEWS_KNOWN) + r")|" + GEN + r")['’”\"]*(?:\s?\((?:Dublin|Belfast|London|Cork|Derry|Limerick|Galway|New York|[A-Z][a-z]+)\)|\s?\([A-Z][^)]{0,25}edition\))?[,.:]?\s?\(?(?:(?:Mon|Tues?|Wed(?:nes)?|Thur?s?|Fri|Sat(?:ur)?|Sun)(?:day)?\.?,?\s?)?(" + DATE + r")", F)
KN = re.compile(r"^(?:the )?(?:" + "|".join(NEWS_KNOWN) + r")$", F)
MORE = re.compile(r"^\s*(?:[,;]|and|&)\s*(" + DATE + ")", F)
ANYP = re.compile(r"^\W{0,2}(?:See |In )?((?:The |An )?[A-ZÁÉÍÓÚ][\w'’&\-]+(?:\s(?:[A-ZÁÉÍÓÚ][\w'’&\-]+|of|and|the|na|an)){0,5})(?:\s\([A-Z][^)]{2,30}\))?,\s(" + DATE + r")[\s,.]*(?:(?:pp?|cols?)\.?\s?[\d,\s–-]+)?\W*$", F)
def alldates(L):
    """'1, 2 April' + '3 May 1800' -> three days: a date without its year takes the next year printed in the same run"""
    out = []; yr = None
    for s in reversed(L):
        y = re.search(r"\b(1[5-9]\d\d|20[0-3]\d)\b", s); yr = y.group(1) if y else yr; mo = re.search(MON, s, F)
        ds = re.findall(r"\b(\d{1,2})(?=\D|$)", s.replace(y.group(0), "") if y else s) if mo else []
        rng = re.search(r"\d\s?[-–]\s?\d", s)
        for d in reversed(ds[:1] if rng else ds): out.append(iso(yr, mo.group(0), d) if yr else None)
    return list(dict.fromkeys(reversed(out))) or [None]
def newspapers(t):
    out = []; m = ANYP.match(t)
    if m and not NW.search(t) and isodate(m.group(2)) and not re.search(r"\b(?:Letter|Interview|Minutes?|Report|Speech|Diary|Circular|Memorandum|Cabinet|Meeting|Statement|Act|Census|Debates?|Hansard|Ibid|University|Conference|Lecture|Office|Papers|MSS?)\b", m.group(1), F):
        d = isodate(m.group(2)); n = m.group(1); return [dict(cls="newspaper", repo=n, norm=f"{n} {d}", start=m.start(), end=m.end(), printed=m.group(0), certainty="possible: title not on our list of papers")]
    for m in NW.finditer(t):
        name = re.sub(r"\s+", " ", m.group(1)).strip(); known = bool(KN.match(name))
        if not name[0].isupper(): continue
        d = isodate(m.group(2)); 
        if not known and re.search(r"\b(?:Journal|Record|Press|Leader|People|Post)$", name) and not d: continue
        n = re.sub(r"^(?:See |In |Cited in |Quoted in |From |And )+", "", name, flags=F); n = re.sub(r"^The (?!Times$|Nation$|Leader$|Tablet$|Economist$|Pilot$|Examiner$|Warder$)", "", n)
        n = {"Times": "The Times", "News-Letter": "Belfast News-Letter", "Belfast News Letter": "Belfast News-Letter", "Belfast Newsletter": "Belfast News-Letter", "Newsletter": "Belfast News-Letter", "Nation": "The Nation", "Freemans Journal": "Freeman's Journal"}.get(n, n).replace("’", "'")
        dates = [m.group(2)]; e = m.end()
        while True:
            q = MORE.match(t[e:])
            if not q: break
            dates.append(q.group(1)); e += q.end()
        for x in alldates(dates):
            out.append(dict(cls="newspaper", repo=n, norm=f"{n} {x}" if x else n, start=m.start(), end=e, printed=t[m.start():e], certainty="certain" if known and x else "likely" if x else "no full date"))
    return out

CEN = re.compile(r"\b(?:Census (?:of (?:the )?(?:population|Ireland|Northern Ireland|Great Britain|England(?: and Wales)?|Scotland|Irish Free State|Saorst[áa]t [ÉE]ireann|Population of (?:Northern )?Ireland))[^.;\n]{0,60}?\b(1[6-9]\d\d|20[0-2]\d)\b|\b(1[789]\d\d|20[0-2]\d) census\b(?: of (?:population|Ireland|Northern Ireland))?|Census(?: Returns?)?,? (?:for )?(1[789]\d\d|20[0-2]\d)\b)", F)
def census(t, doc_ni=False):
    out = []
    for m in CEN.finditer(t):
        y = next(g for g in m.groups() if g); w = t[max(0, m.start() - 60):m.end() + 60]
        j = "Northern Ireland" if re.search(r"Northern Ireland|\bN\.I\.", w) else "Great Britain" if re.search(r"England|Scotland|Great Britain", w) else "Ireland" if re.search(r"Ireland|Irish|[ÉE]ireann|Saorst", w) else "unstated"
        out.append(dict(cls="census", repo=j, norm=f"Census {j} {y}", start=m.start(), end=m.end(), printed=m.group(0), certainty="certain" if j != "unstated" else "likely"))
    return out

ACT = re.compile(r"\b((?:[A-Z][\w'’\-]*|\([^)]{2,40}\)|and|of|the|for|to|in|&)(?:[\s,]+(?:[A-Z][\w'’\-]*|\((?!\d)[^)]{2,60}\)|and|of|the|for|to|in|&)){0,14}\s(?:Act|Bill|Acts|Order))(?:\s?\((?:N\.?I\.?|Northern Ireland|Ireland)\))?,?\s?\(?((?:1[2-9]|20)\d\d)\b\)?")
REG = re.compile(r"\b(\d{1,2}(?:\s?(?:&|and)\s?\d{1,2})?)\s?(Geo\.?|George|Vict?\.?|Victoria|Edw\.?|Will\.?|Wm\.?|Will?\.? (?:&|and) Mary?|Hen\.?|Eliz\.?|Jas\.?|Chas?\.?|Car\.?|Anne?)\s?(I{1,3}|IV|VI{0,3}|\d)?\.?,?\s?(?:\(Ire(?:l(?:and)?)?\.?\)|\[Ire\.?\])?,?\s?c(?:h|ap)?\.?\s?(\d{1,3}|[ivxlc]{1,9})\b", F)
SI = re.compile(r"\b(?:(S\.?\s?R\.?\s?(?:&|and)\s?O\.?|Statutory Rules (?:and|&) Orders)(?:\s?\(?(N\.?I\.?)\)?)?|(S\.?\s?I\.?)|(Statutory Instruments?)|(S\.?R\.?(?=\s?\(?N\.?I)|Statutory Rules?)(?:\s?(?:of )?\(?(?:N\.?I\.?|Northern Ireland)\)?)?),?\s?(?:((?:19|20)\d\d)[\s/,]*(?:No\.?)?\s?(\d{1,4})\b|No\.?\s?(\d{1,4})(?:\s?(?:of|/)\s?|,?\s?\(?)((?:19|20)\d\d)|(?:(?<=SI\s)|(?<=S\.I\.\s)|(?<=S\.I\s))(\d{1,4})\s(?:of|/)\s((?:19|20)\d\d))")
STOPACT = re.compile(r"^(?:(?:The|See|Under|Of|In|And|For|To|This|That|By|With|From|Section|Sections|Schedule|Part|Article|Since|When|While|After|Before|Cf|Also|Hence|Thus|However|Although|Similarly|But|If|As|On|Both|Because|Until)\s)+", F)
def laws(t):
    out = []
    for m in ACT.finditer(t):
        n = STOPACT.sub("", re.sub(r"\s+", " ", m.group(1))).strip(" ,"); 
        if len(n.split()) < 2 or not n[0].isupper(): continue
        ni = bool(re.search(r"\(N\.?I\.?\)|\(Northern Ireland\)", m.group(0)))
        n = re.sub(r"\s?\((?:N\.?I\.?|Northern Ireland)\)", "", n)
        out.append(dict(cls="act", repo="Northern Ireland" if ni else None, norm=f"{n}" + (" (Northern Ireland)" if ni else "") + f" {m.group(2)}", start=m.start(), end=m.end(), printed=m.group(0), certainty="certain"))
    for m in REG.finditer(t):
        a, k, n, c = m.groups(); r = roman(n) if n else ""
        k = {"geo": "Geo", "vic": "Vict", "edw": "Edw", "wil": "Will", "wm": "Will", "wm.": "Will", "hen": "Hen", "eli": "Eliz", "jas": "Jas", "cha": "Chas", "car": "Chas", "ann": "Anne"}.get(k[:3].lower(), k)
        out.append(dict(cls="act", repo=None, norm=f"{re.sub(r'\s?(?:&|and)\s?', '&', a)} {k} {r or ''} c.{roman(c)}".replace("  ", " "), start=m.start(), end=m.end(), printed=m.group(0), certainty="certain"))
    for m in SI.finditer(t):
        g = m.groups(); y, n = (g[5], g[6]) if g[5] else (g[8], g[7]) if g[8] else (g[10], g[9]); kind = "SR&O" if g[0] else "SR (NI)" if g[4] else "SI"
        if g[1] : kind += " (NI)"
        out.append(dict(cls="statutory-instrument", repo=None, norm=f"{kind} {y}/{n}", start=m.start(), end=m.end(), printed=m.group(0), certainty="certain"))
    return out

HINT = re.compile(r"\d")
def find_all(t, doc=frozenset()):
    if not HINT.search(t): return []
    r = archives(t, doc) + parlpapers(t) + debates(t)
    busy = [(x["start"], x["end"]) for x in r]
    for x in newspapers(t) + census(t) + laws(t):
        if x["cls"] in ("act",) and any(x["start"] < b and a < x["end"] for a, b in busy): continue
        r.append(x)
    return sorted(r, key=lambda x: x["start"])
