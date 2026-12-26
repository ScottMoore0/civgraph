"""Names, parties and councils of the borough and town volumes (town_contests.py) in the form the site uses.

The volumes print a member elected in capitals and everybody else in ordinary letters. The capitals are
turned back with the spelling the same surname has in ordinary letters, in the volumes or in the county
contests on file; a surname found in neither takes a plain capital, with Mc and O' before it.
"""
import re
from collections import Counter, defaultdict

PARTIES = {
    'F.F.': 'Fianna Fáil', 'F.G.': 'Fine Gael', 'LAB.': 'Irish Labour', 'NON-P': 'Independent', '': 'Independent',
    'S.F.': 'Sinn Féin', 'G.P.': 'Green', 'P.D.': 'Progressive Democrats', 'W.P.': "Workers' Party", 'S.P.': 'Socialist',
    'S.W.P.': 'Socialist Workers', 'C.S.P.': 'Comhar Criostai / Christian Solidarity', 'N.L.P.': 'Natural Law',
    'D.L.': 'Democratic Left', 'S.K.I.A.': 'South Kerry Independent Alliance', 'S.K.I.': 'South Kerry Independent Alliance', 'P.B.P.A.': 'PBP',
    'L.R.P.': 'Letterkenny Residents Party', 'W.U.A.G.S.T.': 'Workers and Unemployed Action Group',
}
# The label is kept beside the name where the site's word for the party is not the book's.
PLAIN = {'F.F.', 'F.G.', 'LAB.', 'NON-P', 'S.F.', 'G.P.', 'P.D.', 'W.P.', 'D.L.'}
# Labels printed with a slip of the pen or the key.
SLIPS = {'F,G,': 'F.G.', 'LAB': 'LAB.', 'S.F': 'S.F.', 'NON-P.': 'NON-P', 'NON-PARTY': 'NON-P'}
SMALL = {'de', 'nee', 'née'}
# Spellings the capitals hide, as the volumes or the county contests give the same person in ordinary letters elsewhere.
# Two printer's slips: a forename where the surname stands (New Ross, 1999; the 2004 book has him right), and a small letter.
NAME_SLIPS = {'RICHARD, DREELAN': 'DREELAN, RICHARD', 'Mclaughlin, Siobhan': 'McLaughlin, Siobhan'}
SPELT = {'MACLOCHLAINN': 'MacLochlainn', 'MACELHINNEY': 'MacElhinney', 'MACSHARRY': 'MacSharry', 'MACMANUS': 'MacManus', 'THÉRỀSE': 'Thérèse'}


def label_of(printed):
    """(the name as printed, the party label)"""
    text = printed.strip().lstrip('*').strip()
    m = re.search(r'\s*\(([^()]*)\)\.?$', text)
    label = m[1].upper().replace(' ', '') if m else ''
    label = SLIPS.get(label, label)
    if m and label in PARTIES:
        return text[:m.start()].strip(), label
    return text, ''


def lower_forms(names):
    """each word's spelling in ordinary letters, by its capitals"""
    forms = defaultdict(Counter)
    for name in names:
        for word in re.findall(r"[^\W\d_]+(?:['’][^\W\d_]+)*", name.replace('’', "'")):
            if word.upper() != word:
                forms[word.upper()][word] += 1
    return {k: v.most_common(1)[0][0] for k, v in forms.items()}


def in_ordinary_letters(text):
    """whether a name is printed so: McKENNA and Ó hARGÁIN are capitals"""
    return bool(re.search(r"[^\W\d_]{2}", text)) and not re.search(r"[^\W\d_a-zà-ÿ]{2}", re.sub(r"\b([OÓD])'", '', text)) and text.upper() != text


def cased(text, forms):
    """a name printed in capitals, in ordinary letters"""
    if in_ordinary_letters(text):
        return text

    def word(m):
        w = m[0]
        if w.lower() in SMALL:
            return w.lower()
        if w.upper() in SPELT:
            return SPELT[w.upper()]
        # MacRAGHNAILL, Ó hEOCHAIDH: the small letters of the capitals are the man's own spelling
        own = re.match(r'^(Mac|h)([^\W\d_a-zà-ÿ]{2,})$', w)
        if own:
            return own[1] + own[2].capitalize()
        if w.upper() in forms:
            return forms[w.upper()]
        if re.match(r"^[OÓ]'.", w):
            return w[:2] + w[2:].capitalize()
        if w == 'PJ':
            return w
        if re.match(r'^MC.', w):
            return 'Mc' + w[2:].capitalize()
        return w.capitalize()
    return re.sub(r"[^\W\d_]+(?:'[^\W\d_]+)*", word, text)


def tidy(text):
    """the spacing and marks of a printed name: Mc Eniff, O' Brien, a loose comma"""
    text = re.sub(r'\s+', ' ', text.replace('’', "'").replace('‘', "'").replace('“', '"').replace('”', '"').replace('‚', ' ')).strip(' ,')
    text = re.sub(r"\bO\s?'\s?", "O'", text, flags=re.I)
    text = re.sub(r"\bD'\s", "D'", text)
    text = re.sub(r'^O (?=[A-GI-Z])', "O'", text)  # O GORMAN; O HEILIGH is the man's own spelling
    return re.sub(r'\b(M[Cc]|M[Aa][Cc])\s+(?=[A-Z])', r'\1', text)


def name_of(printed, forms):
    """(forenames, surname, party label) of a printed row"""
    body, label = label_of(printed)
    # a nickname, "(WADGE)", and a name before marriage stand with the surname in some rows and the forename in others
    aside = re.search(r"\(([^()]*)\)|'([^']{4,})'|\"([^\"]+)\"", tidy(body))
    text = NAME_SLIPS.get(tidy(body), tidy(body))
    extra = ''
    if aside:
        inner = next(g for g in aside.groups() if g)
        extra = cased(inner, forms).strip()
        text = re.sub(r'\s+', ' ', text.replace(aside[0], ' ')).strip(' ,')
    surname, comma, forenames = text.partition(',')
    if not comma:  # "O'HANLON P. J."
        surname, _, forenames = text.partition(' ')
    surname, forenames = cased(surname.strip(), forms), cased(re.sub(r'\s*,\s*', ' ', forenames).strip(), forms)
    # A name before marriage is left out: the family details of living people are not published.
    surname = re.sub(r'\s+n[eé]e\s.*$', '', surname, flags=re.I)
    if re.match('n[eé]e ', extra, re.I):
        extra = ''
    junior = re.search(r' Jnr\.?$', forenames)
    if junior:  # "CONATY, Patrick Jnr."
        surname, forenames = surname + junior[0], forenames[:junior.start()]
    if extra:
        forenames = f'{forenames} "{extra}"' if forenames else extra
    return forenames, surname, label
