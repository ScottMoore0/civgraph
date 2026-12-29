"""Dail bye-elections 1952-68: the count sheets of the 15th-19th Dail result volumes, read by eye;
and three of 29 November 2019 from the returning officers' own sheets (2019.txt).

The transcripts (data/elections/oireachtas-dail-byelection-transcripts/15th.txt ... 19th.txt) hold one
block a sheet, every figure as printed:

  ## 15th 48 1954-03-03/cork-borough       volume, PDF page (from 1), contest file
  E 63322 V 39113 S 1 Q 19557              printed electorate, valid poll, seats, quota
  ELECTED: BARRETT                         the member returned
  CASEY, SEÁN (Lab.): 6402 -6402=          first preferences, then transfer=result for each later count;
                                           '-6402=' is an excluded candidate's papers going out
  NT: . +1205=1205                         non-transferable papers not effective ('.' none printed)
  SINGLE 15th 55 1953-08-21/galway-south   a sheet with one count; its figures were compared with the file's

A sheet is written only where it closes: every result is the last result plus the transfer, every count
sums to the valid poll, every count's transfers sum to nothing, and the quota is the valid poll's.
Nothing is corrected here; a sheet that does not close stops the run. Writes:
  data/elections/oireachtas-dail-byelection-sheets.json     the sheets (the store's records have the
                                                             shape of oireachtas-dail-count-sheets.json)
  data/elections/dail-wikipedia-counts/<date>/<file>.json   the count sidecar the manifest build reads

  python scripts/ingest/oireachtas/import_dail_byelection_sheets.py

Rights: Oireachtas (Open Data) PSI Licence, CC BY 4.0 terms; attribution Houses of the Oireachtas.
Figures only.
"""
from __future__ import annotations

import json
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from dail_sheets_volumes import EARLIER_VOLUMES, volume_url  # noqa: E402

DATA = Path('data/elections')
SOURCE = Path('data/elections-source/data/elections/dail-eireann')
SIDECARS = DATA / 'dail-wikipedia-counts'
TRANSCRIPTS = DATA / 'oireachtas-dail-byelection-transcripts'
OUT = DATA / 'oireachtas-dail-byelection-sheets.json'
IMPORTED = '2026-12-06'
TITLE = 'Election Results and Transfer of Votes'
# The result sheets a returning officer issued by itself, by contest: who issued it, its title and address.
DUBLIN = {'publisher': 'Dublin County Returning Officer', 'site': 'https://dublincountyreturningofficer.com/images/2019-11/'}
# Cork's report is cited by the page that links to it: the report itself has more in it than the count sheet.
CORK = {'publisher': 'Cork City Returning Officer', 'page': 'https://corkreturningofficer.com/bye-election-november-2019/2019-bye-election-result-city'}
OWN_SHEETS = {
    '2019-11-29/dublin-fingal': {**DUBLIN, 'file': '2019_Results_Sheet_Fingal.pdf', 'title': 'Dáil bye-election, 29 November 2019: Dublin Fingal, result sheet'},
    '2019-11-29/dublin-mid-west': {**DUBLIN, 'file': '2019_Results_Sheet_Mid-West.pdf', 'title': 'Dáil bye-election, 29 November 2019: Dublin Mid-West, result sheet'},
    '2019-11-29/cork-north-central': {**CORK, 'file': 'Bye_Election_Reports_Cork_North-Central.pdf', 'title': 'Dáil bye-election, 29 November 2019: Cork North-Central, result sheet'},
}
OWN_IMPORTED = '2026-12-29'


def own_sheet(sheet):
    return OWN_SHEETS.get(f"{sheet['date']}/{sheet['file'][:-5]}")


def norm(s: str) -> str:
    return ''.join(ch for ch in unicodedata.normalize('NFD', s).lower() if ch.isascii() and ch.isalpha())


def parse(text: str):
    sheets, single = [], []
    for line in filter(None, map(str.strip, text.splitlines())):
        if line.startswith('## ') or line.startswith('SINGLE '):
            vol, page, contest = line.split()[1:]
            date, slug = contest.split('/')
            sheet = {'vol': vol, 'pdfPage': int(page), 'date': date, 'file': slug + '.json', 'rows': []}
            (sheets if line.startswith('#') else single).append(sheet)
        elif line.startswith('#'):
            continue
        elif m := re.fullmatch(r'E (\d+) V (\d+) S (\d+) Q (\d+)', line):
            sheets[-1].update(zip(('electorate', 'validPoll', 'seats', 'quota'), map(int, m.groups())))
        elif line.startswith('ELECTED: '):
            sheets[-1]['elected'] = line[9:]
        else:
            name, _, figures = line.rpartition(': ')
            first, *later = figures.split()
            counts, transfers = [None if first == '.' else int(first)], [None]
            for cell in later:
                gain, _, result = cell.partition('=')
                counts.append(int(result) if result else None)
                transfers.append(None if gain in ('', '.') else int(gain))
            sheets[-1]['nt' if name == 'NT' else 'rows'] = (counts, transfers) if name == 'NT' else [*sheets[-1]['rows'], (name, counts, transfers)]
    return sheets, single


def close(sheet):
    """The sheet's own arithmetic; returns what does not close."""
    v, n = sheet['validPoll'], len(sheet['nt'][0])
    fails = [] if sheet['quota'] == v // (sheet['seats'] + 1) + 1 else ['quota']
    rows = [*((c, t) for _, c, t in sheet['rows']), sheet['nt']]
    for k in range(n):
        if sum(c[k] or 0 for c, _ in rows if k < len(c)) != v:
            fails.append(f'count {k + 1} does not sum to the valid poll')
        if sum(t[k] or 0 for _, t in rows if k < len(t)):
            fails.append(f'count {k + 1}: transfers do not balance')
    for c, t in rows:
        fails += [f'{c[k - 1]} {t[k]} is not {c[k]}' for k in range(1, len(c)) if (c[k - 1] or 0) + (t[k] or 0) != (c[k] or 0)]
        if len(c) < n and c[-1] is not None:
            fails.append('a row stops before the last count')
    return fails


def record(sheet, doc):
    n, rows, held = len(sheet['nt'][0]), [], list(doc['candidates'])
    diffs = []
    for name, counts, transfers in sheet['rows']:
        surname = norm(name.split(',')[0])
        # the file's row by first preference and surname; failing that by either alone
        hit = next((c for c in held if c['first_pref'] == counts[0] and norm(c['name']).endswith(surname)), None) \
            or next((c for c in held if norm(c['name']).endswith(surname)), None) \
            or next((c for c in held if c['first_pref'] == counts[0]), None)
        if hit:
            held.remove(hit)
            if hit['first_pref'] != counts[0]:
                diffs.append(f"first preference of {hit['name']}: sheet {counts[0]}, source file {hit['first_pref']}")
        else:
            diffs.append(f'{name}, {counts[0]} first preferences, is not in the source file')
        last = max(i for i, c in enumerate(counts) if c is not None) + 1
        elected = norm(name).startswith(norm(sheet['elected']))
        at = next((i + 1 for i, c in enumerate(counts) if (c or 0) >= sheet['quota']), n) if elected else None
        rows.append({
            'name': hit['name'] if hit else name_in_order(name), 'party': hit.get('party') if hit else printed_party(name),
            'printedName': name, 'counts': counts + [None] * (n - len(counts)), 'transfers': transfers + [None] * (n - len(counts)),
            'electedAt': at, 'lastCount': last, 'status': 'Elected' if elected else 'Excluded' if last < n else 'Not Elected'})
    if held:
        raise SystemExit(f"{sheet['date']}/{sheet['file']}: not on the sheet: {[c['name'] for c in held]}")
    winners = [c['name'] for c in doc['candidates'] if c.get('status') in ('Elected', 'Made Quota')]
    if winners != [r['name'] for r in rows if r['electedAt']]:
        raise SystemExit(f"{sheet['date']}/{sheet['file']}: the file's member is {winners}")
    for key, label in (('valid_poll', 'validPoll'), ('quota', 'quota'), ('electorate', 'electorate')):
        if doc['meta'].get(key) != sheet[label]:
            diffs.append(f"{label}: sheet {sheet[label]}, source file {doc['meta'].get(key)}")
    return {
        'date': sheet['date'], 'file': f"dail-eireann/{sheet['date']}/{sheet['file']}", 'constituency': doc['constituency'],
        'volume': (own_sheet(sheet) or EARLIER_VOLUMES.get(sheet['vol']))['file'], 'pdfPage': sheet['pdfPage'], 'electorate': sheet['electorate'],
        'validPoll': sheet['validPoll'], 'quota': sheet['quota'], 'seats': sheet['seats'], 'numCounts': n, 'method': 'eye',
        'candidates': rows, 'nonTransferable': [None] + [c or 0 for c in sheet['nt'][0][1:]],
        **({'differsFromSourceFile': diffs} if diffs else {}),
    }


def name_in_order(printed: str) -> str:
    """'TALLON, JAMES JOSEPH (Non-Party)' -> 'James Joseph Tallon', for a candidate the file lacks."""
    surname, forenames = re.sub(r' \(.*', '', printed).split(', ')
    return f'{forenames} {surname}'.title()


def printed_party(printed: str):
    m = re.search(r'\((.+)\)$', printed)
    return m.group(1) if m else None


def sidecar(rec, vol, own):
    if own:
        return {**sidecar({**rec}, None, None), 'source': own['publisher'], 'pageTitle': own['title'], 'pageUrl': own.get('page') or own['site'] + own['file'],
                'sectionTitle': '', 'importedAt': OWN_IMPORTED}
    return {
        'schemaVersion': 1, 'source': 'Houses of the Oireachtas', 'pageTitle': f'Dáil Éireann, {TITLE}',
        'pageUrl': f"{volume_url(vol) if vol else ''}#page={rec['pdfPage']}", 'pages': f"PDF p. {rec['pdfPage']}",
        'sectionTitle': f"{rec['volume']}, PDF p. {rec['pdfPage']}",
        'electionDate': rec['date'], 'constituency': rec['constituency'], 'numCounts': rec['numCounts'], 'importedAt': IMPORTED,
        'meta': {'valid_poll': rec['validPoll'], 'quota': rec['quota'], 'seats': rec['seats']},
        'nonTransferable': rec['nonTransferable'],
        'candidates': [{'id': str(i + 1), **{k: c[k] for k in ('name', 'party', 'printedName', 'counts', 'electedAt', 'lastCount', 'status')}}
                       for i, c in enumerate(rec['candidates'])],
    }


def dump(path: Path, doc, indent: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=indent, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')


def main() -> None:
    records, singles = [], []
    for vol in [*EARLIER_VOLUMES, '2019']:
        path = TRANSCRIPTS / f'{vol}.txt'
        sheets, single = parse(path.read_text(encoding='utf-8')) if path.exists() else ([], [])
        singles += [{'file': f"dail-eireann/{s['date']}/{s['file']}", 'volume': EARLIER_VOLUMES[vol]['file'], 'pdfPage': s['pdfPage']} for s in single]
        for s in single:
            assert (SOURCE / s['date'] / s['file']).exists(), s
        for sheet in sheets:
            if fails := close(sheet):
                raise SystemExit(f"{vol} p. {sheet['pdfPage']} {sheet['date']}/{sheet['file']}: {'; '.join(fails)}")
            rec = record(sheet, json.loads((SOURCE / sheet['date'] / sheet['file']).read_text(encoding='utf-8')))
            if own := own_sheet(sheet):
                rec['issuedBy'] = own['publisher']
            records.append(rec)
            dump(SIDECARS / rec['date'] / sheet['file'], sidecar(rec, vol, own_sheet(sheet)), 2)
            for d in rec.get('differsFromSourceFile', []):
                print(f"{rec['file']}: {d}")
    dump(OUT, {
        'schemaVersion': 1,
        'description': ('Count sheets of the Dail bye-elections of 1952-68 that went past a first count, read by eye from the official '
                        'volumes Election Results and Transfer of Votes (Dail Eireann; Stationery Office, Dublin) as scanned by the '
                        'Oireachtas Library, and three of 29 November 2019 from the returning officers\' own sheets (issuedBy); every sheet closes by its own arithmetic. Arrays per candidate are indexed by count; null '
                        'after a candidate is excluded. differsFromSourceFile lists figures where the sheet and the imported '
                        'ElectionsIreland file disagree: the sheet is the official figure. singleCount lists the bye-elections whose '
                        'sheet prints one count only, compared with the figures shown.'),
        'source': {'publisher': 'Houses of the Oireachtas', 'title': TITLE,
                   'licence': 'Oireachtas (Open Data) PSI Licence (CC BY 4.0 terms)',
                   'licenceUrl': 'https://www.oireachtas.ie/en/open-data/license/',
                   'volumes': {v['file']: volume_url(k) for k, v in EARLIER_VOLUMES.items()}},
        'method': 'scripts/ingest/oireachtas/import_dail_byelection_sheets.py',
        'counts': {'contests': len(records), 'singleCount': len(singles)},
        'records': sorted(records, key=lambda r: (r['date'], r['file'])),
        'singleCount': sorted(singles, key=lambda r: r['file']),
    }, 1)
    print(f'{len(records)} sheets, {len(singles)} single-count sheets -> {OUT}')


if __name__ == '__main__':
    main()
