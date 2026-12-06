"""The official count sheets of the 1979-94, 2014 and 2019 European Parliament elections in Ireland:
check the transcription (data/elections/european-count-sheets.txt) and write one count sidecar per
contest (data/elections/europe-counts/<polling day>/<contest>.json).

Every figure in the transcription is a printed one. Nothing is worked out to fill a gap, and a sheet
whose arithmetic does not close stops the run. Checked for every count: result = last result +
transfer; transfers and non-transferable papers cancel out; results and non-transferable papers add to
the valid poll. Also: first preferences = valid poll = total poll - spoilt papers, the Droop quota, and
as many elected as seats. A misprint in the source goes in the sheet's "! " line.

  python scripts/ingest/dhlgh/european_count_sheets.py            check, and compare with the files on record
  python scripts/ingest/dhlgh/european_count_sheets.py --write    also write the sidecars
"""
import json
import os
import re
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
DATA = os.path.join(REPO, 'data', 'elections')
HELD = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections', 'ireland-european')
PORTAL = 'https://opendata.housing.gov.ie/'


def parse(text):
    """The transcription's sheets, in file order."""
    sheets = []
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith('#'):
            continue
        if line.startswith('%'):
            date, title, publisher, url = [x.strip() for x in line[1:].split('|')]
            volumes[date] = {'title': title, 'publisher': publisher, 'url': url}
        elif line.startswith('@'):
            ident, pages, figures = [x.strip() for x in line[1:].split('|')]
            date, name = ident.split()
            meta = {k: int(v) for k, v in (f.split('=') for f in figures.split())}
            sheets.append({'date': date, 'file': name, 'pages': pages, 'meta': meta, 'candidates': [], 'misprints': []})
        elif line.startswith('!'):
            sheets[-1]['misprints'].append(line[1:].strip())
        elif line.startswith('>'):
            sheets[-1]['heads'] = [h.strip() for h in line[1:].split(' ; ')]
        else:
            label, _, cells = line.rpartition(' : ')
            if label in ('NT', 'NT='):
                sheets[-1][label] = cells.split()
                continue
            printed, _, name = label.rpartition(' = ')
            sheets[-1]['candidates'].append({'printed': printed.lstrip('*').strip(), 'name': name.strip(), 'elected': printed.startswith('*'), 'cells': cells.split()})
    return sheets


volumes = {}


def follow(sheet):
    """Each candidate's result at every count, and the arithmetic's failures."""
    where = f"{sheet['date']} {sheet['file']}"
    meta, errors = sheet['meta'], []
    counts = len(sheet['heads']) + 1
    moved = [0] * counts
    left = [0] * counts
    for c in sheet['candidates']:
        first, *rest = c['cells']
        c['counts'] = [int(first)]
        if len(rest) != counts - 1:
            errors.append(f"{where}: {c['name']} has {len(rest) + 1} cells for {counts} counts")
            continue
        out = False
        for k, cell in enumerate(rest, 1):
            last = c['counts'][-1]
            if out:
                if cell != '.':
                    errors.append(f"{where}: {c['name']} has a figure after exclusion, count {k + 1}")
                continue
            move, _, result = cell.partition('=')
            if cell == '.':
                result = last
            elif cell == 'x' or (move.startswith('-') and not result):
                if cell != 'x' and -int(move) != last:
                    errors.append(f"{where}: {c['name']} count {k + 1} transfers {move} of {last}")
                moved[k] -= last
                c['excludedAt'] = k + 1
                out = True
                continue
            else:
                moved[k] += int(move or 0)
                if last + int(move or 0) != int(result):
                    errors.append(f"{where}: {c['name']} count {k + 1}: {last} {move or 0} is not {result}")
            c['counts'].append(int(result))
    nt = [0]
    if len(sheet['NT']) != counts - 1:
        return [*errors, f"{where}: {len(sheet['NT'])} non-transferable cells for {counts - 1} transfers"]
    for k, cell in enumerate(sheet['NT'], 1):
        nt.append(nt[-1] + (0 if cell == '.' else int(cell)))
        printed = sheet.get('NT=', [])
        if printed and printed[k - 1] != '.' and int(printed[k - 1]) != nt[-1]:
            errors.append(f"{where}: non-transferable total {printed[k - 1]} at count {k + 1}, increments add to {nt[-1]}")
        if moved[k] + nt[k] - nt[k - 1]:
            errors.append(f"{where}: count {k + 1} transfers are out by {moved[k] + nt[k] - nt[k - 1]}")
    sheet['nonTransferable'] = nt
    for k in range(counts):
        total = nt[k] + sum(c['counts'][k] for c in sheet['candidates'] if len(c['counts']) > k)
        if total != meta['valid_poll']:
            errors.append(f"{where}: count {k + 1} adds to {total}, valid poll {meta['valid_poll']}")
    if 'total_poll' in meta and meta['total_poll'] - meta['spoiled'] != meta['valid_poll']:
        errors.append(f"{where}: total poll less spoilt is {meta['total_poll'] - meta['spoiled']}, valid poll {meta['valid_poll']}")
    if meta['valid_poll'] // (meta['seats'] + 1) + 1 != meta['quota']:
        errors.append(f"{where}: quota {meta['quota']} printed, Droop {meta['valid_poll'] // (meta['seats'] + 1) + 1}")
    if sum(c['elected'] for c in sheet['candidates']) != meta['seats']:
        errors.append(f"{where}: {sum(c['elected'] for c in sheet['candidates'])} elected for {meta['seats']} seats")
    return errors


def held_contest(sheet):
    """The contest on record, after the documented corrections."""
    path = f"{sheet['date']}/{sheet['file']}.json"
    with open(os.path.join(HELD, path), encoding='utf-8') as fh:
        held = json.load(fh)
    with open(os.path.join(DATA, 'corrections', 'source-checked-fixes.json'), encoding='utf-8') as fh:
        fixes = [r for r in json.load(fh)['records'] if r['sourceFile'].endswith('ireland-european/' + path)]
    for op in (op for r in fixes for op in r['operations']):
        if op['op'] == 'set' and op['path'].startswith('meta.'):
            held['meta'][op['path'][5:]] = op['value']
        elif op['op'] == 'candidate':
            next(c for c in held['candidates'] if c['name'] == op['name']).update(op['set'])
    return held


def elected_count(sheet, candidate):
    """The count a candidate was elected at: the first at or above the quota, else the last."""
    if not candidate['elected']:
        return None
    return next((n for n, v in enumerate(candidate['counts'], 1) if v >= sheet['meta']['quota']), len(sheet['heads']) + 1)


def compare(sheet, held):
    """The differences between a sheet and the contest on record."""
    out = []
    for field, value in sheet['meta'].items():
        if held['meta'].get(field) not in (None, value):
            out.append(f"{field}: on file {held['meta'][field]}, printed {value}")
    by_name = {c['name']: c for c in held['candidates']}
    for c in sheet['candidates']:
        h = by_name.pop(c['name'], None)
        if not h:
            out.append(f"{c['name']}: not on file")
            continue
        if h['counts'][0] != c['counts'][0]:
            out.append(f"{c['name']} first preferences: on file {h['counts'][0]}, printed {c['counts'][0]}")
        # On file an elected candidate's counts are [first preferences, quotas, count elected, order].
        elected_at = h['counts'][2] if len(h['counts']) > 2 else None
        if elected_at != elected_count(sheet, c):
            out.append(f"{c['name']} elected at count: on file {elected_at}, printed {elected_count(sheet, c)}")
        # An imported label that is only the ballot paper's "Lozenge" names no party: shown as Independent.
        c['party'] = 'Independent' if h['party'].strip() == 'Lozenge' else h['party']
    return out + [f'{name}: not on the sheet' for name in by_name]


def sidecar(sheet, held):
    """The count sidecar the election manifest reads, under the names and parties on record."""
    meta, volume = sheet['meta'], volumes[sheet['date']]
    counts = len(sheet['heads']) + 1
    people = []
    for k, c in enumerate(sheet['candidates'], 1):
        person = {'id': str(k), 'name': c['name'], 'party': c['party'], 'printedName': ('* ' if c['elected'] else '') + c['printed'], 'counts': c['counts']}
        if c['elected']:
            person['electedAt'] = elected_count(sheet, c)
        person['lastCount'] = len(c['counts'])
        person['status'] = 'Elected' if c['elected'] else 'Excluded' if 'excludedAt' in c else 'Not Elected'
        people.append(person)
    winners = sorted((p for p in people if 'electedAt' in p), key=lambda p: (p['electedAt'], -p['counts'][p['electedAt'] - 1]))
    for order, person in enumerate(winners, 1):
        person['electedOrder'] = order
    number = re.search(r'\d+', sheet['pages'])
    note = f"Every count from the {volume['publisher']}, {volume['title']}, {sheet['pages']}."
    return {
        'schemaVersion': 1,
        'source': volume['publisher'],
        'pageTitle': volume['title'],
        'pageUrl': volume['url'] + (f'#page={number[0]}' if sheet['pages'].startswith('PDF') else ''),
        'pages': sheet['pages'],
        'electionDate': sheet['date'],
        'constituency': held.get('constituency') or held['meta'].get('constituency'),
        'numCounts': counts,
        'note': ' '.join([note, *sheet['misprints']]),
        'meta': meta,
        'countDescriptions': [f'Transfer of {h}' for h in sheet['heads']],
        'nonTransferable': sheet['nonTransferable'],
        'candidates': people,
    }


def main():
    with open(os.path.join(DATA, 'european-count-sheets.txt'), encoding='utf-8') as fh:
        sheets = parse(fh.read())
    errors = [e for s in sheets for e in follow(s)]
    for error in errors:
        print('ERROR', error)
    for sheet in sheets:
        for line in compare(sheet, held_contest(sheet)):
            print('DIFFERENCE', sheet['date'], sheet['file'], line)
    figures = sum(len(c['counts']) for s in sheets for c in s['candidates'])
    print(f'{len(sheets)} count sheets, {figures} candidate results, {len(errors)} errors')
    if errors:
        sys.exit(1)
    if '--write' in sys.argv:
        for sheet in sheets:
            folder = os.path.join(DATA, 'europe-counts', sheet['date'])
            os.makedirs(folder, exist_ok=True)
            with open(os.path.join(folder, f"{sheet['file']}.json"), 'w', encoding='utf-8', newline='\n') as fh:
                fh.write(json.dumps(sidecar(sheet, held_contest(sheet)), ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
