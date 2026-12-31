"""The contests of the Republic's borough and town councils in 1994, 1999, 2004 and 2009 (body ireland-local-towns):
every candidate and every count, from the Department's book of 1994 and volume 2 of its later results books.

  python scripts/ingest/dhlgh-local/town_contests.py SOURCES_DIR            read and check
  python scripts/ingest/dhlgh-local/town_contests.py SOURCES_DIR --write    also write the contests, their index and
                                                                            the identity rows of new people

Every figure stands as the book prints it. Where a sheet's own figures do not agree (a total that is not the last one
plus the transfer) the contest has it both ways (alsoGiven, packages/core/src/also-given.mjs), and MISPRINTS lists it: any other sheet that does not close stops
the run. The book of 1994 is a scan without text: its sheets come from the transcription kept beside it, 1994/count-sheets.json,
read twice from the page images. SOURCES_DIR holds a folder for each year (MANIFEST.tsv has each file's address and sha256).
"""
import glob
import json
import os
import re
import sys

from build_counts import elected_order, norm, printed
from read_sheets import check, parse
from town_names import PARTIES, PLAIN, label_of, lower_forms, name_of, tidy

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ELECTIONS = os.path.join(REPO, 'data', 'elections-source', 'data')
BODY, SLUG = 'Town councils (Ireland)', 'ireland-local-towns'
PORTAL = 'https://opendata.housing.gov.ie/dataset/'
# offset: PDF page less printed page
# rows: candidates on a page whose heading misprints the number or sets it apart
BOOKS = {
    '1994': {'date': '1994-06-09', 'offset': 8, 'sheets': '1994/count-sheets.json',
             'publisher': 'Department of the Environment', 'title': 'Local Elections, 1994',
             'url': PORTAL + '36c0544e-e38a-4e12-a409-831c6fa4513e/resource/01258022-0a85-4bda-af12-c10827e16d81/download/1994-complete.pdf'},
    '1999': {'date': '1999-06-11', 'offset': 11, 'rows': {64: 13}, 'pdf': '1999/1999-volume-2.pdf',
             'publisher': 'Department of the Environment and Local Government', 'title': 'Local Elections, 1999, Volume 2',
             'url': PORTAL + '0f259824-1e75-4e5d-b7df-573aa913b882/resource/f452a7f0-13ff-4e12-abfc-89b43249e59f/download/1999-volume-2.pdf'},
    '2004': {'date': '2004-06-11', 'offset': 12, 'rows': {}, 'pdf': '2004/local-election-results-2004-volume-2.pdf',
             'publisher': 'Department of the Environment, Heritage and Local Government', 'title': 'Local Elections, 2004, Volume 2',
             'url': PORTAL + 'b6764a8a-2b78-4fb5-a37f-33d5064acb79/resource/897df989-6c95-4d28-88ce-60e5fa77abca/download/local-election-results-2004-volume-2.pdf'},
    '2009': {'date': '2009-06-05', 'offset': 12, 'rows': {126: 19, 136: 23}, 'pdf': '2009/local-election-results-2009-volume-2.pdf',
             'publisher': 'Department of the Environment, Heritage and Local Government', 'title': 'Local Elections 2009: Results, Transfer of Votes and Statistics, Volume 2',
             'url': PORTAL + '0dc64295-a186-442c-ab8f-7633675aea19/resource/092e670a-8b80-42e2-913a-26e12e4ceda4/download/local-election-results-2009-volume-2.pdf'},
}
ACCESSED = '2026-12-06'
# Sheets whose own figures do not agree, read again on the page image (26 Dec 2026): (year, PDF page): where
MISPRINTS = {
    ('1994', 101): 'Gorey', ('1994', 116): 'Tramore',
    ('1999', 19): 'Kilkenny', ('1999', 33): 'Athy', ('1999', 35): 'Ballina', ('1999', 37): 'Ballinasloe', ('1999', 45): 'Carlow',
    ('1999', 47): 'Carrickmacross', ('1999', 67): 'Fermoy', ('1999', 71): 'Kilrush', ('1999', 73): 'Kinsale', ('1999', 87): 'Navan',
    ('1999', 107): 'Wicklow', ('1999', 109): 'Youghal', ('1999', 119): 'Bandon', ('2009', 21): 'Sligo North', ('2009', 41): 'Ballyshannon',
    ('2009', 46): 'Birr', ('2009', 56): 'Carrickmacross', ('2009', 58): 'Carrick-on-Suir', ('2009', 70): 'Cobh', ('2009', 84): 'Enniscorthy',
    ('2009', 100): 'Letterkenny', ('2009', 132): 'Templemore',
}
# A cell whose sign or dash is misprinted while its number is plain: (year, PDF page, printed row, count): (transfer, total)
SIGNS = {('1994', 10, 3, 7): (5, 179), ('1999', 35, 10, 11): (-5, 405), ('1999', 37, 17, 11): (15, 277), ('1999', 45, 17, 11): (67, 164)}
# The electorate box holds the total poll; Table A has the electorate (its turnout agrees with it).
# A candidate printed with no party label. Table E of the books of 1999, 2004 and 2009 gives the candidates, votes and seats of "Non-Party" in every
# council, and counts these men and women there (51 councils checked), so they are Independent; the row keeps the empty label.
# Margaret Trundle is the one it does not: her 162 votes are in Fine Gael's 619 (p. 166). Her sheet prints no party, and none is
# recorded for her. The book of 1994 names nobody Non-Party but those the ballot paper did (its key to abbreviations), and counts the rest under
# "Others" (pp. 118 and 119): no party is recorded for them, but for the two whose label its list of members elected prints.
NO_PARTY_RECORDED = {('2004', 'Midleton Town Council'): {'Margaret Trundle'}}
LABELS_IN_LIST = {('1994', 19): {'Roddy McGuinn': 'F.F.'}, ('1994', 56): {'John Maguire': 'NON-P'}}
ELECTORATES = {('1999', 97): (4147, 143), ('2009', 42): (3886, 139)}  # and the printed page
# What the book gives elsewhere for a figure: (figure, candidate, value, printed page), without a page where it is worked out
HEADING_NOTES = {
    ('1994', 49): [('party', 'Tom Bellew', 'Fine Gael', 41)],  # Non-Party in the table, F.G. in the list of members elected
    ('1994', 58): [('party', 'Hillery Saunders', 'Fine Gael', 114)],  # F.F. on the sheet, counted with Fine Gael in the party table
    ('1994', 82): [('party', 'Norma Foley', 'Fine Gael', 75)],  # F.F. in the table and the party table, F.G. in the list of members elected
    ('1999', 19): [('validPoll', None, 6906, None)],  # 6,903 in the heading and from count 14; the first preferences and counts 1 to 13 make 6,906
    ('1999', 66): [('electorate', None, 5930, 142)],
    ('1999', 97): [('electorate', None, 2369, 86)],  # the heading prints the total poll
    ('2009', 42): [('electorate', None, 2588, 30)],  # the same
    ('2009', 64): [('validPoll', None, 2113, 140), ('spoiled', None, 34, 140)],
}
# In the book's list of members elected, but not marked in the table: (year, PDF page): printed row
UNMARKED = {('2009', 100): 7}  # Victor Fisher, Letterkenny
# Navan prints the quota of the last member elected one row up, against a candidate already excluded.
ROW_UP = {('1999', 87): (15, 17, 11)}
# Carrick-on-Suir, 2009 (PDF p. 58): the row of Jim Drohan is printed one count early. Every count makes the valid poll, and every transfer adds up,
# with + 5 and 175 at count 11, + 8 and 183 at 12, + 2 and 185 at 13 and - 185 at 14.
SHIFTED = {'Jim Drohan': [('transfer', 11, 8, 5), ('count', 11, 183, 175), ('transfer', 12, 2, 8), ('count', 12, 185, 183), ('transfer', 13, -185, 2), ('transfer', 14, None, -185)]}
STYLES = {'CORPORATION': 'Corporation', 'BOROUGH COUNCIL': 'Borough Council', 'URBAN DISTRICT COUNCIL': 'Urban District Council',
          'TOWN COMMISSIONERS': 'Town Commissioners', 'TOWN COUNCIL': 'Town Council'}
TOWNS = {'Droichead Nua': 'Newbridge', 'Muine Bheag': 'Muinebeag', 'Muinebheag': 'Muinebeag', 'Portlaoighise': 'Portlaoise', 'Carrick-On-Suir': 'Carrick-on-Suir'}
# Loughrea, 1999: nine candidates for nine seats, and no poll (PDF p. 136)
# Cootehill, 1994: the same (PDF p. 98)
UNOPPOSED = {'1994': [{'page': 98, 'town': 'Cootehill', 'style': 'Town Commissioners', 'electorate': 1478, 'seats': 9, 'names': [
    'BOYLE, AIDAN (F.G.)', 'BRENNAN, NUALA M. (F.F.)', 'CONNOLLY, BRENDAN (F.G.)', 'McCAUL, VINCENT (F.G.)', 'McNALLY, BRIDIE (F.G.)',
    'OWENS, MARGOT (F.F.)', 'PILKINGTON, JOHN (F.F.)', 'SHERLOCK, HUGH (F.F.)', 'SMITH, MICHAEL (F.F.)']}], '1999': [{'page': 136, 'town': 'Loughrea', 'style': 'Town Commissioners', 'electorate': 2971, 'seats': 9, 'names': [
    'BURKE, GABRIEL (F.F.)', 'BURKE, ORLA (F.F.)', 'CRONIN, ANNA (F.G.)', 'CURLEY, JAMES (F.G.)', 'GUNTER-NIX, MARY (F.F.)',
    'HYNES, PAT (NON-P)', 'KELLY-STEWART, MAURA (F.G.)', 'LOUGHNANE, MATT (F.F.)', 'REGAN, JAMES (F.F.)']}]}


def transcribed(path):
    """the sheets of a transcription, in the shape read_sheets.parse() gives"""
    with open(path, encoding='utf-8') as fh:
        sheets = json.load(fh)['sheets']
    for s in sheets:  # McCOLE is in capitals but for its small c
        s['names'] = [re.sub(r'\bMc(?=[A-Z]{2})', 'MC', name) for name in s['names']]
    return [{**s, 'page': s['pages'][0], 'n': len(s['names']), 'names': [*s['names'], 'Non-transferable', 'TOTAL'], 'issues': [], 'order': s['elected'], 'elected': [],
             'green': [i in s['elected'] for i in range(len(s['names']))],
             'cells': {(r, k + 1): (s['transfers'][r][k] if k else None, s['totals'][r][k], None, 0) for r in range(len(s['totals'])) for k in range(s['counts'])}} for s in sheets]


def heading(sheet):
    """(town, style, area) from the title of a sheet"""
    if 'town' in sheet:
        return sheet['town'], sheet['style'], sheet['area']
    parts = [re.sub(r'(TOTAL ELECTORATE|INVALID BALLOT|VALID POLL|NUMBER OF SEATS|QUOTA|LOCAL ELECTION|PAPERS).*', '', x).strip(' ,') for x in sheet['title']]
    text = re.sub(r'\s+', ' ', ' '.join(p for p in parts if p))
    style = max((s for s in STYLES if text.endswith(s)), key=len)
    text = text[:-len(style)].strip()
    area = re.match(r'^(.+?) (NO\. ?\d|NORTH|SOUTH|EAST|WEST|CENTRAL) LEA\b', text)
    town = (area[1] if area else re.sub(r'\s*\(.*\)$', '', text)).title()
    return TOWNS.get(town, town), STYLES[style], area[2].title().replace('No. ', 'No. ') if area else None


def contest_name(town, style, area=None):
    """"Cashel Town Council"; an area of a divided council "Bray East, Bray Town Council\""""
    council = f'{town} {style}'
    return f'{town} {area}, {council}' if area else council


def slug_of(name):
    return re.sub('-+', '-', re.sub('[^a-z0-9]', '-', ' '.join(re.sub(',', ' ', name).lower().split()))).strip('-')


def repaired(sheet, year):
    """the sheet with the cells of SIGNS and ROW_UP as they are to be read; the rest untouched"""
    for (y, page, row, count), (transfer, total) in SIGNS.items():
        if (y, page) == (year, sheet['page']):
            sheet['cells'][(row, count)] = (transfer, total, None, sheet['cells'][(row, count)][3])
    # a party label run on to a line of its own is not a name (Bundoran, 1999)
    sheet['elected'] = [e for e in sheet['elected'] if not re.fullmatch(r'\([^()]*\)', e[3].strip())]
    if (year, sheet['page']) in UNMARKED:
        sheet['green'][UNMARKED[(year, sheet['page'])]] = True
    if (year, sheet['page']) in ROW_UP:
        above, row, start = ROW_UP[(year, sheet['page'])]
        for count in range(start, max(k for _, k in sheet['cells']) + 1):
            cell = sheet['cells'][(above, count)]
            sheet['cells'][(row, count)], sheet['cells'][(above, count)] = cell, (0, 0, None, cell[3])
    return sheet


def count_notes(sheet, names):
    """the misprints of a sheet that does not close: what is printed (shown) and what the other figures make it (value)

    A total that is not the last one plus the transfer is right, and the transfer wrong, where the count's totals make the valid poll."""
    n, last, valid = sheet['n'], max(k for _, k in sheet['cells']), sheet['meta']['valid_poll']
    shifted = next((name for name in names if name in SHIFTED), None)
    if shifted:
        return [{'figure': figure, 'count': str(k), 'of': shifted, 'shown': shown, 'value': value} for figure, k, shown, value in SHIFTED[shifted]]
    cell = lambda r, k: [v or 0 for v in sheet['cells'].get((r, k), (0, 0))[:2]]
    row = lambda figure, k, r, shown, value: {'figure': figure, 'count': str(k), 'of': names[r] if r < n else None, 'shown': shown, 'value': value}
    held, out = [cell(r, 1)[1] for r in range(n + 1)], []
    for k in range(2, last + 1):
        closes, said = sum(cell(r, k)[1] for r in range(n + 1)) == valid, []
        before = list(held)
        for r in range(n + 1):
            transfer, total = cell(r, k)
            if total == held[r] + transfer:
                held[r] = total
            elif closes:
                said.append(row('transfer', k, r, transfer or None, total - held[r]))
                held[r] = total
            else:
                held[r] += transfer
                said.append(row('count', k, r, total or None, held[r]))
        kept = [r for r in range(n + 1) if before[r] and not held[r] and sum(held) + before[r] == valid]
        if not closes and not said and kept:  # a surplus of nothing printed as a transfer of every vote (Wicklow, 1999)
            held[kept[0]] = before[kept[0]]
            said += [row('transfer', k, kept[0], cell(kept[0], k)[0], 0), row('count', k, kept[0], None, before[kept[0]])]
        elif not closes and not said:
            said.append({'figure': 'validPoll', 'count': str(k), 'shown': valid, 'value': sum(held)})
        elif not closes and sum(held) != valid:
            raise SystemExit(f"not settled: PDF p. {sheet['page']}, count {k}: {sum(held)} of {valid}")
        out += said
    return out


def out_at(run):
    """the count that excludes a candidate: it takes every vote he had, whatever sign or total is printed there"""
    held = run[0][1]
    for k, (transfer, total) in enumerate(run[1:], 2):
        if transfer and abs(transfer) == held and (transfer < 0 or not total):
            return k
        held = total or held
    return None


def rows_of(sheet, forms):
    """the contest's countGroup, a row for each candidate at each count he is in, and what stops it"""
    n, cells, quota = sheet['n'], sheet['cells'], sheet['meta']['quota']
    last = max(k for _, k in cells)
    order, trouble = elected_order(sheet)
    problems = [trouble] if trouble else []
    people = [name_of(sheet['names'][i], forms) for i in range(n)]
    names = [' '.join(x for x in p[:2] if x) for p in people]
    group = []
    for i, (forenames, surname, label) in enumerate(people):
        run = [cells.get((i, k), (None, None))[:2] for k in range(1, last + 1)]
        elected = order is not None and i in order
        out = None if elected else out_at(run)
        if not elected and not out and not run[-1][1]:
            problems.append(f'{names[i]} has no votes at the end and no count that takes them')
        if elected:
            at = next((k for k, (_, v) in enumerate(run, 1) if v and v >= quota), last)
        elif any((v or 0) >= quota for _, v in run):
            problems.append(f'{names[i]} reached the quota and is not in the list of members elected')
        first = run[0][1]
        for k in range(1, (out or last + 1)):
            transfer, total = run[k - 1]
            if k > 1 and not transfer and not total:
                continue
            row = {'Candidate_Id': str(i + 1), 'Count_Number': str(k), 'Firstname': forenames, 'Surname': surname, 'candidateName': names[i],
                   'Party_Name': PARTIES[label], 'Candidate_First_Pref_Votes': str(first), 'Transfers': '' if k == 1 else str(transfer or 0),
                   'Total_Votes': str(total) if total else '', 'Status': 'Elected' if elected else 'Excluded' if out else '',
                   'Occurred_On_Count': str(at if elected else out or '')}
            if label not in PLAIN:
                row['Party_As_Printed'] = label  # '' where the book prints none
            if sheet['names'][i].lstrip().startswith('*'):
                row['Outgoing_Member'] = True
            if elected:
                row['Order_Of_Election'] = str(order.index(i) + 1)
            group.append(row)
    for k in range(2, last + 1):
        transfer, total = cells.get((n, k), (None, None))[:2]
        if transfer or total:
            group.append({'Candidate_Id': '', 'Count_Number': str(k), 'Firstname': '', 'Surname': '', 'candidateName': 'Non-transferable', 'Party_Name': '',
                          'Candidate_First_Pref_Votes': '', 'Transfers': str(transfer or 0), 'Total_Votes': str(total or ''), 'Status': '', 'Occurred_On_Count': ''})
    return group, names, problems


def contest(sheet, year, forms):
    """the contest file, and what stops it"""
    book, key, meta = BOOKS[year], (year, sheet['page']), sheet['meta']
    name = contest_name(*heading(sheet))
    problems, _, _, _ = check(repaired(sheet, year))
    if 'councilSpoiled' in sheet:  # the book gives the invalid votes of a divided council in one sum
        problems.remove('no spoiled')
    if problems and key in MISPRINTS:
        problems = []
    elif not problems and key in MISPRINTS and key[0:2] not in {k[:2] for k in SIGNS} | set(ROW_UP):
        problems = ['listed in MISPRINTS and closes']
    group, names, trouble = rows_of(sheet, forms)
    first, last = (p - book['offset'] for p in (sheet['pages'][0], sheet['pages'][-1]))
    page = lambda p: {'source': f"{book['title']}, p. {p}"} if p else {}
    notes = [{'figure': figure, **({'of': of} if of else {}), 'value': value, **page(p)} for figure, of, value, p in HEADING_NOTES.get(key, [])]
    printed_counts = count_notes(sheet, names) if key in MISPRINTS and key != ('1999', 19) else []
    if key in ROW_UP:
        above, row, start = ROW_UP[key]
        notes += [{'figure': 'count', 'count': f"{start} to {max(k for _, k in sheet['cells'])}", 'of': names[r], 'shown': shown, 'value': value, 'source': f"{book['title']}, p. {first}"} for r, shown, value in ((row, meta['quota'], None), (above, None, meta['quota']))]
    notes += printed_counts
    listed = LABELS_IN_LIST.get(key, {})
    blank = {row['candidateName'] for row in group if row['Candidate_Id'] and row.get('Party_As_Printed') == ''}
    unrecorded = blank - set(listed) if year == '1994' else NO_PARTY_RECORDED.get((year, name), set())
    for row in group:
        if row['candidateName'] in unrecorded:
            row['Party_Name'] = ''
        elif row['candidateName'] in listed:
            row['Party_Name'] = PARTIES[listed[row['candidateName']]]
    if 'councilSpoiled' in sheet:
        notes.append({'figure': 'spoiled', 'value': sheet['councilSpoiled'], **page(sheet['statisticsPage'] - book['offset']), 'whole': True})
    doc = document({**book, 'date': sheet.get('date', book['date'])}, name, first, last, meta, group, notes, ELECTORATES.get(key), sheet.get('statisticsPage'))
    return ({**doc, 'partyLabels': 'none-recorded'} if unrecorded else doc), problems + trouble


def document(book, name, first, last, meta, group, notes=(), table=None, statistics=None):
    cite = lambda pages: {'title': f"{book['title']}, {pages}", 'publisher': book['publisher'], 'url': book['url'], 'kind': 'official', 'accessed': ACCESSED}
    info = {'Constituency_Name': name, 'Number_Of_Seats': str(meta['seats']), 'Total_Electorate': str(table[0] if table else meta['electorate'])}
    if 'valid_poll' in meta:
        invalid = {'Total_Poll': str(meta['valid_poll'] + meta['spoiled']), 'Spoiled': str(meta['spoiled'])} if 'spoiled' in meta else {}
        info |= {'Total_Poll': '', 'Valid_Poll': str(meta['valid_poll']), 'Spoiled': '', 'Quota': str(meta['quota'])} | invalid
        info = {k: v for k, v in info.items() if v}
    # the sheets of 1994 do not give the invalid votes: they are in the general statistics
    invalid_page = statistics - book['offset'] if statistics and 'spoiled' in meta else None
    further = [p for p in (table and table[1], invalid_page) if p]
    return {'body': BODY, 'date': book['date'], 'constituency': name,
            'source': cite(f'p. {first}' if first == last else f'pp. {first}-{last}'),
            **({'sources': [cite(f'p. {p}') for p in further]} if further else {}),
            'figureSources': {'all': 1, **({'electorate': 2} if table else {}), **({'totalPoll': 2, 'spoiled': 2} if invalid_page else {}), 'seats': 1},
            **({'alsoGiven': list(notes)} if notes else {}),
            'Constituency': {'countInfo': info, 'countGroup': group}}


def unopposed(book, entry, forms):
    rows = []
    for i, printed_name in enumerate(entry['names']):
        forenames, surname, label = name_of(printed_name, forms)
        rows.append({'Candidate_Id': str(i + 1), 'Count_Number': '1', 'Firstname': forenames, 'Surname': surname, 'candidateName': f'{forenames} {surname}',
                     'Party_Name': PARTIES[label], 'Candidate_First_Pref_Votes': '', 'Transfers': '', 'Total_Votes': '', 'Status': 'Elected', 'Occurred_On_Count': '1', 'unopposed': True})
    page = entry['page'] - book['offset']
    return document(book, contest_name(entry['town'], entry['style']), page, page, entry, rows)


def held_names():
    """names of the county contests of these years, for the spelling of capitals"""
    for date in ('1999-06-11', '2004-06-11', '2009-06-05', '2014-05-23'):
        for file in sorted(glob.glob(os.path.join(ELECTIONS, 'elections', 'ireland-local', date, '*.json'))):
            if not file.endswith('_index.json'):
                with open(file, encoding='utf-8') as fh:
                    yield from (c.get('name') or '' for c in json.load(fh).get('candidates', []))


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    root, *rest = sys.argv[1:]
    sheets = {year: transcribed(os.path.join(root, book['sheets'])) if 'sheets' in book else parse(os.path.join(root, book['pdf']), year, book['rows']) for year, book in BOOKS.items()}
    forms = lower_forms([*(tidy(label_of(name)[0]) for year in sheets if 'pdf' in BOOKS[year] for s in sheets[year] for name in s['names'][:s['n']]), *held_names()])
    docs, failed = [], False
    for year, book in BOOKS.items():
        made = [contest(s, year, forms) for s in sheets[year]]
        for s, (doc, problems) in zip(sheets[year], made):
            if problems:
                failed = True
                print(f"FAILED {year} PDF p. {s['page']} {doc['constituency']}: {problems}")
        made = [doc for doc, _ in made] + [unopposed(book, entry, forms) for entry in UNOPPOSED.get(year, [])]
        rows = [{r['Candidate_Id'] for r in d['Constituency']['countGroup']} - {''} for d in made]
        print(f"{year}: {len(made)} contests, {sum(map(len, rows))} candidates, {sum(int(d['Constituency']['countInfo']['Number_Of_Seats']) for d in made)} seats, {sum('alsoGiven' in d for d in made)} with other figures")
        docs += made
    for doc in docs:
        for row in doc.get('alsoGiven', []):
            print(f"  {doc['date'][:4]} {doc['constituency']} | {row}")
    if '--write' in rest and not failed:
        for doc in docs:
            save(os.path.join(ELECTIONS, 'elections', SLUG, doc['date'], slug_of(doc['constituency']) + '.json'), doc)
        write_index(docs)
    sys.exit(1 if failed else 0)


def write_index(docs):
    path = os.path.join(ELECTIONS, 'elections_index.json')
    with open(path, encoding='utf-8') as fh:
        text = fh.read()
    index = json.loads(text)
    body = next(b for b in index['bodies'] if b['slug'] == SLUG)
    dates = {d['date']: d for d in body['dates']}
    for date in sorted({d['date'] for d in docs}):
        dates[date] = {**dates.get(date, {}), 'date': date, 'constituencies': sorted(d['constituency'] for d in docs if d['date'] == date)}
    body['dates'] = [dates[d] for d in sorted(dates, reverse=True)]
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(index, ensure_ascii=False, indent=2) + ('\n' if text.endswith('\n') else ''))


if __name__ == '__main__':
    main()
