"""The principal people's names as the 1939 edition prints them, from the machine reading of its pages.

restore() puts back the small raised letters the machine reads as marks (Capt?, Rich4), joins a word cut at the end of a
line, and drops stray marks. It writes both Esq and Esqr as "Esq": the machine reading does not tell them apart.
readings() is the file of what was read by eye from the page images (readings.txt), applied after restore().
"""
import re

# Words of small letters that stand alone in the names column: never the second half of a cut word.
ALONE = set("""a and his hir her their of in ye y the at gent gents gentl gentle gentles gentt gentleman gentlemen deceased decayed sonn sonns sonne sonnes son
sons sone to for with mac fitz wife wifes wiues wid widd widow widdow merchant merchants m'chant m'chants mchant elder younger also alias alius als esq esqr
esqrs o de by from being two three foot companies said towne town brother brothers daughter daughters sister servants souldiers mother is are was that as on
both all other others oge roe more mor boy bwy bane beg begg reagh duffe vno lodger lodg lodgur lodg' bruer bruar clarke clerke mercer grocer vintner tanner
clothier smith taylor shopkeeper shop apothecary apothicary apothycary doctor minister lawyer distiller maulster malster barber mct mctt mcht mcbt mt met merct
merctt marcht marchant marchants proprietor holder one knt kt bart bar barron baron lord ensigne officers officer liueing liuing late maior mayor agent estate
mannor father poore this absentee absent there who not here farmer parish alien allien collector sq ls jones idward ras vntill gent' decayed""".split())
RAISED = [
    (r"\bCapt[?2]", 'Captn'), (r"\bDoct[?™\"]", 'Doctr'), (r"\bAlex(?:4t|dt|[?4])", 'Alexdr'), (r"\bAlexand[?t](?![a-z])", 'Alexandr'), (r"\bConn\?", 'Connr'),
    (r"\bRich[?4¢éd]¢?(?![a-z])", 'Richd'), (r"\bRick\?", 'Rickd'), (r"\bEdw[?4é¢]", 'Edwd'), (r"\bEdm[?4¢é]", 'Edmd'), (r"\bL[4@¢](?=\s|$)", 'Ld'),
    (r"\bLieut[?2]", 'Lieutn'), (r"\bW ?™", 'Wm'), (r"\bSen[?t](?![a-z])", 'Senr'), (r"\bJun[\"?t](?![a-z])", 'Junr'), (r"\bRott\b", 'Robt'), (r"\bCap'(?= )", 'Capt'),
    (r"\bQuartermast\??(?![a-z])", 'Quartermastr'), (r"\bM\?t?(?= [A-Z])", 'Mr'), (r"\bMt(?= [A-Z][a-z])", 'Mr'), (r"\bDt(?= [A-Z][a-z])", 'Dr'), (r"\bST(?= [A-Z][a-z])", 'Sr'),
    (r"\bAd ?vent[?t]t?(?![a-z])", 'Adventr'), (r"\bAduent\?", 'Aduentr'),
    (r"\bE(?:sqrs|saqrs|sars)\b", 'Esqrs'), (r"\bEs[qa][?u]?[r?]?(?![a-z])\??", 'Esq'), (r"(?<![A-Za-z])[\[Il'i]+f?s?sqr?\b|\bFsg\b", 'Esq'), (r"\b(?:Pennfather|Sheapherd) sq\b", lambda m: m[0][:-2] + 'Esq'),
    (r"\bJ[oc]bn\b|\bJchn\b", 'John'), (r"\bGeorze\b", 'George'), (r"\b(Daniel|Nathaniel|Michael|Samuel|Gabriel)\]", r'\1l'), (r"\bSam[!l]*!", 'Samll'),
    (r"(?:(?<=\s)|^)6 ?(?=[A-Z])", 'O '), (r"\bg(?:cnt|eut|ont|2nt)\b|\bceat\b", 'gent'), (r"\bgentie\b|\beentle\b", 'gentle'), (r"\bgent [o]t (?=[A-Z])", 'gent of '),
    (r"\bAld[^A-Za-z ,.;:']+t(?![a-z])|\bAldt\b", 'Alder'), (r"M[¢®©]", 'Mc'), (r"\bMce(?=[A-Z])", 'Mc'), (r"\bAld[?2](?![a-z])", 'Aldr'),
    # "St" and "Sr" are both a raised letter: before a surname it is St, before a first name Sr.
    (r"(?<=[a-z] )Sr (?=(?:George|John|Lawrence|Lawrance)(?: (?:Knt|Esq|gent|his|Esqrs)\b|,|$))", 'St '), (r"(?:(?<=, )|(?<=gent )|^)St (?=[A-Z][a-z]+ [A-Z])", 'Sr '),
]


def restore(text):
    text = re.sub(r'\s+', ' ', text).strip()
    for pattern, put in RAISED:
        text = re.sub(pattern, put, text)
    text = re.sub(r'[«»_|~^*+]+', '', text)

    def join(m):
        return m[0] if m[2].lower() in ALONE else m[1] + m[2]
    text = re.sub(r"\b([A-Z][A-Za-z']+|gentle|mer|mar) ([a-z][a-z']*)\b", join, text)
    return re.sub(r'\s+([,;.:])', r'\1', re.sub(r'\s+', ' ', text)).strip()


def readings(path):
    """[(what to do, place id, text)] in the order written."""
    out = []
    for line in open(path, encoding='utf-8'):
        line = line.rstrip('\n')
        if not line or line.startswith('#'):
            continue
        what, rest = line.split(' ', 1)
        at, _, text = rest.partition(' |')
        out.append((what, 'c1659-' + at.strip(), text[1:] if text.startswith(' ') else text))
    return out


def apply(rows, path):
    """Apply the readings to {id: row}. A substitution that finds nothing is a mistake in the file, and stops the build."""
    dropped = {}
    for what, at, text in readings(path):
        row = rows[at]
        if what == 'drop':
            if row['people'] not in ('', '0'):
                raise SystemExit(f'{at}: a row with people cannot be dropped')
            dropped[at] = text
            continue
        if what == 'place':
            row['place'] = text
        elif what == 'set':
            row['tituladoes'] = text
        else:
            was, _, now = text.partition(' =>')
            new, n = re.subn(was, lambda _: now[1:] if now.startswith(' ') else now, row['tituladoes'], count=1)
            if not n:
                raise SystemExit(f'{at}: "{was}" is not in: {row["tituladoes"][:200]}')
            row['tituladoes'] = re.sub(r'^[\s,;.]+', '', re.sub(r'\s+', ' ', new)).strip()
        row['names_read'] = 'page image'
    for at in dropped:
        del rows[at]
    return dropped
