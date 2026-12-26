"""One count sidecar for each electoral area of the local elections of 1999 to 2019
(data/elections/roi-local-counts/<polling day>/<area>.json), from the Department's results books.

A sheet is written only when its own arithmetic closes: every candidate's last total plus the transfer is
the next total; each count's transfers, with the papers that were not transferable, cancel out; each
count adds up to the valid poll and to the printed TOTAL; the quota is the Droop quota; and as many
are elected as there are seats. Nothing is adjusted to make a sheet close. LEFT_OUT lists the sheets
that stay out, with the reason; any other failure stops the run.

The sheets are matched to the contests on file by names and first preferences together, and keep the
names and parties on file (after the source-checked fixes); the printed name is in printedName, less any maiden name.

  python scripts/ingest/dhlgh-local/build_counts.py SOURCES_DIR [YEAR ...]   check and compare
  python scripts/ingest/dhlgh-local/build_counts.py SOURCES_DIR --write      also write the sidecars

SOURCES_DIR holds a folder for each year (its MANIFEST.tsv has each file's address and sha256).
"""
import json
import os
import re
import sys
import unicodedata
from difflib import get_close_matches

from read_sheets import check, parse

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DATA = os.path.join(REPO, 'data', 'elections')
PREFIX = 'data/elections-source/data/elections/ireland-local/'
PORTAL = 'https://opendata.housing.gov.ie/dataset/'
TITLE = 'Results, Transfer of Votes and Statistics'
# offset: PDF page less printed page
BOOKS = {
    '2019': {'date': '2019-05-24', 'offset': 0, 'pdf': '2019/local-election-results-2019.pdf',
             'publisher': 'Department of Housing, Local Government and Heritage', 'title': f'Local Elections 2019: {TITLE}',
             'url': PORTAL + 'd8092fff-40f7-4bae-b9a6-297a86e7e9ea/resource/18d573f9-9e1f-4359-9185-16ca02c70419/download/local-election-results-2019.pdf'},
    '2014': {'date': '2014-05-23', 'offset': 12, 'pdf': '2014/local-election-results-2014.pdf',
             'publisher': 'Department of the Environment, Community and Local Government', 'title': f'Local Elections 2014: {TITLE}',
             'url': PORTAL + 'a346551c-eb44-4aee-9370-61b09880ee47/resource/908d7108-fe5f-4e0c-8b7a-c1e9c960ba26/download/local-election-results-2014.pdf'},
    '2009': {'date': '2009-06-05', 'offset': 14, 'pdf': '2009/local-election-results-2009-volume-1.pdf',
             'publisher': 'Department of the Environment, Heritage and Local Government', 'title': f'Local Elections 2009: {TITLE}, Volume 1',
             'url': PORTAL + '0dc64295-a186-442c-ab8f-7633675aea19/resource/7f8a0f95-7cd7-4e7d-a1a2-9758a2df8c77/download/local-election-results-2009-volume-1.pdf'},
    '2004': {'date': '2004-06-11', 'offset': 9, 'pdf': '2004/local-election-results-2004-volume-1.pdf',
             'publisher': 'Department of the Environment, Heritage and Local Government', 'title': 'Local Elections, 2004, Volume 1',
             'url': PORTAL + 'b6764a8a-2b78-4fb5-a37f-33d5064acb79/resource/b66c4d1b-bc46-4036-8476-d20deb3e2206/download/local-election-results-2004-volume-1.pdf'},
    '1999': {'date': '1999-06-11', 'offset': 10, 'pdf': '1999/1999-volume-1.pdf',
             'publisher': 'Department of the Environment and Local Government', 'title': 'Local Elections, 1999, Volume 1',
             'url': PORTAL + '0f259824-1e75-4e5d-b7df-573aa913b882/resource/50b18437-8d95-48ea-9f0e-9ce8a0e16ed1/download/1999-volume-1.pdf'},
}
# Read by eye on the printed page as well (6 Dec 2026): the book's own figures do not close.
# (year, contest file): reason
# An area the import misspelt, as the books head it (area-names-2026-12-26, source-checked-fixes.json).
PRINTED_AREAS = {'Skibereen': 'Skibbereen', 'Muinebhheag': 'Muinebeag'}
LEFT_OUT = {
    ('2019', 'tallaght-south'): 'the eighth count adds each transfer twice, so its totals are 51 over the valid poll',
    ('2014', 'limerick-city-east'): 'counts 11, 13 and 14 do not add up to the valid poll',
    ('2014', 'clare-west'): 'the third count is 29 short of the valid poll, and one running total is misprinted',
    ('2014', 'sligo'): 'one transfer at the fourteenth count does not give the total printed under it',
    ('2014', 'templemore-thurles'): 'one running total at the twelfth count is misprinted',
    ('2009', 'tralee'): 'one transfer at the fifth count does not give the total printed under it',
    ('2009', 'sligo-strandhill'): 'one running total at the fifth count is misprinted',
    ('2009', 'tipperary'): 'one running total at the tenth count is misprinted',
    ('2004', 'wexford'): 'one transfer at the eleventh count is not printed',
    ('1999', 'ennis'): 'the thirteenth count leaves the surplus it distributes on its holder',
    ('1999', 'bantry'): 'one transfer at the eighth count does not give the total printed under it',
    ('1999', 'artane'): 'the papers not transferable at the fourth count are misprinted (+4652)',
    ('1999', 'ballyfermot'): 'a transfer of the second count is printed at the first',
    ('1999', 'cabra-glasnevin'): 'the papers not transferable at the sixth count do not give the total printed under them',
    ('1999', 'pembroke'): 'one transfer at the fifth count is not printed and another does not give the total under it',
    ('1999', 'rathmines'): 'the papers not transferable at the second count are not printed',
}
NICKNAMES = [set(x.split()) for x in (
    'patrick pat paddy padraig padraic patsy patk',
    'james jim jimmy jamie seamus',
    'john johnny jack sean shane jonny johnnie eoin',
    'michael mick micheal mike mickey',
    'thomas tom tommy tomas',
    'william bill billy willie liam will',
    'anthony tony antoin',
    'christopher chris christy',
    'joseph joe joey seosamh',
    'daniel dan danny donal donall',
    'edward ned eddie ed eamon eamonn ted',
    'gerard ger gerry gearoid jerry gerald jeremiah',
    'margaret peggy mags maggie mairead',
    'elizabeth liz betty eilis lizzie lisa',
    'robert bob bobby rob robbie',
    'peter peadar pete',
    'richard dick richie ricky',
    'francis frank fran proinsias',
    'martin mairtin matt',
    'matthew mattie matt matty',
    'stephen steve stefan',
    'kathleen kate kathy katie catherine cathy cait caitlin',
    'mary maire maura maria moira',
    'patricia pat tricia trish patsy',
    'david dave dathi davy',
    'timothy tim',
    'nicholas nicky noel nick',
    'lawrence laurence larry lar',
    'philip phil',
    'denis dennis donncha dinny',
    'eugene gene',
    'bernard barney brian brendan',
    'andrew andy',
    'charles charlie cathal',
    'hugh hughie aodh',
    'henry harry',
    'kenneth ken kenny',
    'cornelius con connie',
    'dermot diarmuid',
    'terence terry',
    'deirdre dee',
    'alexander alex sandy',
    'susan sue',
    'josephine jo josie',
    'bridget bridie breda brid',
    'samantha sam',
    'jacqueline jackie',
    'florence flor',
    'deborah debbie',
    'vincent vinny vince',
    'ronald ron ronnie',
    'raymond ray',
    'albert bertie',
    'barbara babs',
    'angela angie',
    'jennifer jenny',
    'eleanor ellen nora',
)]


MAIDEN = [(re.compile(r"\s*[(\[]\s*n[ée]e\s+[^)\]]+[)\]]", re.I), ''),  # Smith (nee Jones)
          (re.compile(r"\s*\(n[ée]e\)\s+[\w'’]+", re.I), ''),  # Smith (Nee) Jones
          (re.compile(r",?\s+NEE\s+[A-Z'’]+(?=,)"), '')]  # SMITH, NEE JONES, MARY


def without_maiden_name(text):
    """a name or heading as the count sheet prints it, less a maiden name: most of these women are living, and it is not shown"""
    for pattern, put in MAIDEN:
        text = pattern.sub(put, text)
    return text


def norm(name):
    """the name's words: no accents, case or punctuation"""
    plain = ''.join(c for c in unicodedata.normalize('NFD', name) if not unicodedata.combining(c)).lower()
    return re.sub('[^a-z ]', '', plain.replace('-', ' ').replace('.', ' ')).split()


def printed(label):
    """surname and forenames of a printed row: "* SMITH, JOHN (F.G.)\""""
    body = re.match(r'^(.*?)\s*(?:\(\s*[^()]*\s*\))?$', label.strip().lstrip('* ').strip())[1]
    surname, _, forenames = body.partition(',')
    return surname.strip(), forenames.strip()


def likeness(surname, forenames, on_file):
    """how well a printed name fits one on file, 0 to 10"""
    held, sur, fore = norm(on_file), norm(surname), norm(forenames)
    if not sur:
        return 0
    if held == fore + sur:
        return 10
    if sorted(held) == sorted(fore + sur):
        return 9.5
    score = 5 if ''.join(held).endswith(''.join(sur)) else 3 * len(set(sur) & set(held)) / len(set(sur))
    rest = [w for w in held if w not in sur]
    if score and fore and rest:
        if rest[0] == fore[0] or set(rest) & set(fore):
            score += 3
        elif any(a in group and b in group for group in NICKNAMES for a in rest for b in fore):
            score += 2.5
        elif rest[0][0] == fore[0][0]:
            score += 1
    return score


def assign(sheet, totals, contest):
    """printed row -> candidate on file, by name and first preferences together"""
    pairs = []
    for i in range(sheet['n']):
        surname, forenames = printed(sheet['names'][i])
        for j, held in enumerate(contest['candidates']):
            score, same = likeness(surname, forenames, held['name']), totals[i][1] == held['votes']
            if score or same:
                pairs.append((score + (4 if same else 0), score, i, j))
    rows, taken = {}, set()
    for both, score, i, j in sorted(pairs, key=lambda p: (-p[0], -p[1], p[2], p[3])):
        if i not in rows and j not in taken and both >= 4:
            rows[i] = j
            taken.add(j)
    return rows


def contests_of(date, fixes):
    """the contests on file, with the source-checked fixes to names, parties and votes"""
    folder = os.path.join(REPO, PREFIX, date)
    out = []
    for name in sorted(os.listdir(folder)):
        if name == '_index.json':
            continue
        with open(os.path.join(folder, name), encoding='utf-8') as fh:
            raw = json.load(fh)
        ops = fixes.get(PREFIX + date + '/' + name, [])
        rows = next((op['candidates'] for op in ops if op['op'] == 'replaceCandidates'), raw['candidates'])
        rows = [dict(r) for r in rows]
        for op in ops:
            if op['op'] == 'candidate':
                for row in rows:
                    if norm(row['name']) == norm(op['name']):
                        row.update(op['set'])
        out.append({'file': name, 'constituency': raw['constituency'], 'council': raw.get('council'), 'candidates': [
            {'name': r['name'], 'party': r.get('Party_Name') or r.get('party'), 'votes': r.get('first_pref')} for r in rows]})
    return out


def match(sheets, contests):
    """each sheet's contest: the one most of its candidates fit, and no contest twice"""
    used = {}
    for sheet in sheets:
        fit = [(len([1 for i, j in assign(sheet, sheet['totals'], c).items()
                     if likeness(*printed(sheet['names'][i]), c['candidates'][j]['name']) >= 5]), c['file'], c) for c in contests]
        count, name, contest = max(fit, key=lambda f: (f[0], f[1]))
        if count < .75 * sheet['n'] or name in used:
            raise SystemExit(f"PDF p. {sheet['page']}: no single contest on file fits ({name}, {count} of {sheet['n']})")
        used[name] = sheet
        sheet['contest'] = contest
    return [c['file'] for c in contests if c['file'] not in used]


def elected_order(sheet):
    """printed rows of the members elected, in the order the book lists them"""
    if 'order' in sheet:
        return sheet['order'], None
    elected = [i for i in range(sheet['n']) if sheet['green'][i]]
    words = {i: [norm(part) for part in printed(sheet['names'][i])] for i in elected}
    # two columns of names read down the first, then down the second
    columns = []
    for _, x, _, _ in sorted(sheet['elected'], key=lambda e: e[1]):
        if not columns or x - columns[-1] > 30:
            columns.append(x)
    read = sorted(sheet['elected'], key=lambda e: (e[0], sum(x <= e[1] for x in columns), e[2]))
    # a list printed on two pages of one sheet is the same list
    listed = list(dict.fromkeys(text for _, _, _, text in read))
    order = {}
    for whole in (True, False):
        for text in listed:
            body = norm(re.sub(r'\([^()]*\)\s*$', '', text))
            fits = [i for i in elected if i not in order.values() and (
                sorted(words[i][0] + words[i][1]) == sorted(body) if whole else ''.join(body).endswith(''.join(words[i][0])))]
            if text not in order and len(fits) == 1:
                order[text] = fits[0]
    # one name spelt differently in the list and the table (Kilrone, Kilrane)
    left, rows = [x for x in listed if x not in order], [i for i in elected if i not in order.values()]
    if len(left) == len(rows) == 1:
        order[left[0]] = rows[0]
    if len(order) != len(listed) or len(listed) != sheet['meta'].get('seats'):
        return None, f'elected list: {left} fit no row ({len(listed)} names)'
    return [order[text] for text in listed], None


def named(label, on_file, heading):
    """whether a count's heading names this candidate, allowing a misspelling (McNeils for McNelis)"""
    words = norm(heading)
    if any(''.join(norm(part)) in ''.join(words) for part in printed(label) if part):
        return True
    return any(get_close_matches(name, words, 1, .8) for name in (norm(on_file)[-1], ''.join(norm(printed(label)[0]))))


def sidecar(sheet, book):
    """the count sidecar, and what stops it being written"""
    meta, totals, counts, n, contest = sheet['meta'], sheet['totals'], sheet['counts'], sheet['n'], sheet['contest']
    problems = list(sheet['problems'])
    order, trouble = elected_order(sheet)
    if trouble:
        problems.append(trouble)
    if sum(sheet['green'][:n]) != meta.get('seats'):
        problems.append(f"{sum(sheet['green'][:n])} rows marked elected for {meta.get('seats')} seats")
    rows = assign(sheet, totals, contest)
    if len(rows) != n or len(contest['candidates']) != n:
        problems.append(f"{len(rows)} of {n} candidates on file ({len(contest['candidates'])} there)")
    if problems:
        return None, problems
    people = []
    for i in range(n):
        held = contest['candidates'][rows[i]]
        run = totals[i][1:]
        out = next((k for k in range(1, counts) if run[k] == 0 and run[k - 1]), None)
        if out and any(run[out:]):
            problems.append(f"{held['name']}: votes after exclusion")
        run = run[:out] if out else run
        person = {'id': str(i + 1), 'name': held['name'], 'party': held['party'], 'printedName': without_maiden_name(sheet['names'][i]), 'counts': run}
        if sheet['green'][i]:
            person['electedAt'] = next((k for k, v in enumerate(run, 1) if v >= meta['quota']), counts)
            person['electedOrder'] = order.index(i) + 1
        elif max(run) >= meta['quota']:
            problems.append(f"{held['name']} reached the quota and is not marked elected")
        person['lastCount'] = len(run)
        person['status'] = 'Elected' if sheet['green'][i] else 'Excluded' if out else 'Not Elected'
        people.append(person)
        # the heading of the count names whoever was excluded
        if out and not named(sheet['names'][i], held['name'], sheet['desc'][out + 1]):
            problems.append(f"{held['name']} goes out at count {out + 1}, headed {sheet['desc'][out + 1]!r}")
    first, last = (p - book['offset'] for p in (sheet['pages'][0], sheet['pages'][-1]))
    pages = f'p. {first}' if first == last else f'pp. {first}-{last}'
    area = re.sub(r'\s*\(.*\)$', '', contest['constituency']).rstrip('*')  # ElectionsIreland.org's mark, not the book's
    area = PRINTED_AREAS.get(area, area)
    return {
        'schemaVersion': 1,
        'source': book['publisher'],
        'pageTitle': book['title'],
        'pageUrl': f"{book['url']}#page={sheet['pages'][0]}",
        'pages': pages,
        'sectionTitle': f"{area} LEA, {contest['council']}",
        'electionDate': book['date'],
        'constituency': contest['constituency'],
        'numCounts': counts,
        'note': f"Every count from the {book['publisher']}, {book['title']}, {pages} ({area} LEA).",
        # the books before 1999 do not print the spoilt votes of an area
        'meta': {'electorate': meta['electorate'],
                 **({'total_poll': meta['valid_poll'] + meta['spoiled'], 'spoiled': meta['spoiled']} if 'spoiled' in meta else {}),
                 'valid_poll': meta['valid_poll'], 'quota': meta['quota'], 'seats': meta['seats']},
        'countDescriptions': [re.sub('^Transfer Of', 'Transfer of', without_maiden_name(sheet['desc'][k])).replace('And Result', 'and Result') for k in range(2, counts + 1)],
        'nonTransferable': totals[n][1:],
        'candidates': people,
    }, problems


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    root, *rest = sys.argv[1:]
    years = [a for a in rest if a in BOOKS] or list(BOOKS)
    with open(os.path.join(DATA, 'corrections', 'source-checked-fixes.json'), encoding='utf-8') as fh:
        fixes = {r['sourceFile']: r['operations'] for r in json.load(fh)['records']}
    failed = False
    for year in years:
        book = BOOKS[year]
        sheets = parse(os.path.join(root, book['pdf']), year)
        for s in sheets:
            s['problems'], s['totals'], s['counts'], _ = check(s)
        unmatched = match(sheets, contests_of(book['date'], fixes))
        written = []
        for s in sheets:
            data, problems = sidecar(s, book)
            out = LEFT_OUT.get((year, s['contest']['file'][:-5]))
            if out:
                print(f"left out  {year} {s['contest']['file']} (PDF p. {s['page']}): {out}; {problems or 'closes'}")
            elif problems:
                failed = True
                print(f"FAILED    {year} {s['contest']['file']} (PDF p. {s['page']}): {problems}")
            else:
                written.append((s['contest']['file'], data))
        print(f"{year}: {len(sheets)} sheets, {len(written)} close; contests with no sheet: {unmatched or 'none'}")
        if '--write' in rest and not failed:
            folder = os.path.join(DATA, 'roi-local-counts', book['date'])
            os.makedirs(folder, exist_ok=True)
            for name, data in written:
                with open(os.path.join(folder, name), 'w', encoding='utf-8', newline='\n') as fh:
                    fh.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
