"""Count sidecars of the local elections whose results books are scans without text (1991 and earlier),
from a transcript of each book: SOURCES_DIR/<year>/count-sheets.json, kept with the books.

The transcript was read from the page images cell by cell by a figure reader trained on the same books,
and by eye wherever a sheet did not close. It holds names, party labels and figures only, never an
address. Every sheet is checked again here, by the rules of build_counts.py: each printed transfer gives
the next printed total, each count adds up to the printed valid poll, the quota is the Droop quota and
the members listed as elected are as many as the seats and lead at the last count. A sheet with a
"leftOut" reason is never written; any other failure stops the run.

  python scripts/ingest/dhlgh-local/scan_counts.py SOURCES_DIR [YEAR ...]    check
  python scripts/ingest/dhlgh-local/scan_counts.py SOURCES_DIR --write       also write the sidecars
"""
import json
import os
import sys

from build_counts import DATA, PORTAL, contests_of, sidecar

PUBLISHER = 'Department of the Environment'
# offset: PDF page less printed page
BOOKS = {
    '1991': {'date': '1991-06-27', 'offset': 8, 'publisher': PUBLISHER, 'title': 'Local Elections, 1991',
             'url': PORTAL + '6b786ee4-9696-49f9-aa77-6936cb80640f/resource/6bf7c339-0814-40cf-9629-ef86399ed6e6/download/1991-complete.pdf'},
    '1985': {'date': '1985-06-20', 'offset': 10, 'publisher': PUBLISHER, 'title': 'Local Elections, 1985',
             'url': PORTAL + 'fc520ac7-705f-4afd-a118-611e4e390e69/resource/fa2790f5-ac92-42c4-9e94-3496f850dd12/download/1985-complete.pdf'},
    '1979': {'date': '1979-06-07', 'offset': 8, 'publisher': PUBLISHER, 'title': 'Local Elections, 1979',
             'url': PORTAL + 'a7be0276-07b2-4815-b6c6-0a74b294055d/resource/df47ed83-133c-4c75-b63e-04e89ddea91b/download/1979-local-election-results.pdf'},
}


def check(sheet):
    """what does not close: totals and transfers have a row for each candidate, then non-transferable"""
    meta, totals, transfers, problems = sheet['meta'], sheet['totals'], sheet['transfers'], []
    for k in range(sheet['counts']):
        if sum(row[k] for row in totals) != meta['valid_poll']:
            problems.append(f'count {k + 1} does not add up to the valid poll')
        if k and any(row[k - 1] + moved[k] != row[k] for row, moved in zip(totals, transfers)):
            problems.append(f'count {k + 1}: a transfer does not give the total under it')
    if meta['quota'] != meta['valid_poll'] // (meta['seats'] + 1) + 1:
        problems.append('not the Droop quota')
    order, last = sheet['elected'], [row[-1] for row in totals[:-1]]
    if len(order) != meta['seats'] or min(last[i] for i in order) < max([v for i, v in enumerate(last) if i not in order] or [0]):
        problems.append('the members listed as elected do not lead at the last count')
    return problems


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    root, *rest = sys.argv[1:]
    with open(os.path.join(DATA, 'corrections', 'source-checked-fixes.json'), encoding='utf-8') as fh:
        fixes = {r['sourceFile']: r['operations'] for r in json.load(fh)['records']}
    failed = False
    for year in [a for a in rest if a in BOOKS] or list(BOOKS):
        book, written = BOOKS[year], []
        contests = {c['file']: c for c in contests_of(book['date'], fixes)}
        with open(os.path.join(root, year, 'count-sheets.json'), encoding='utf-8') as fh:
            sheets = json.load(fh)['sheets']
        for s in sheets:
            if s.get('leftOut'):
                print(f"left out  {year} {s['file']} (PDF p. {s['pages'][0]}): {s['leftOut']}; {check(s) or 'closes'}")
                continue
            # the shape build_counts.sidecar() takes: counts numbered from 1
            data, problems = sidecar({
                **s, 'n': len(s['names']), 'contest': contests[s['file']], 'problems': check(s), 'order': s['elected'],
                'totals': [[None, *row] for row in s['totals']], 'green': [i in s['elected'] for i in range(len(s['names']))],
                'desc': {k: text for k, text in enumerate(s['headings'], 2)},
            }, book)
            if problems:
                failed = True
                print(f"FAILED    {year} {s['file']} (PDF p. {s['pages'][0]}): {problems}")
            else:
                written.append((s['file'], data))
        print(f"{year}: {len(sheets)} sheets, {len(written)} close; contests with no sheet: {sorted(set(contests) - {s['file'] for s in sheets}) or 'none'}")
        if '--write' in rest and not failed:
            folder = os.path.join(DATA, 'roi-local-counts', book['date'])
            os.makedirs(folder, exist_ok=True)
            for name, data in written:
                with open(os.path.join(folder, name), 'w', encoding='utf-8', newline='\n') as fh:
                    fh.write(json.dumps(data, ensure_ascii=False, indent=2) + '\n')
    sys.exit(1 if failed else 0)


if __name__ == '__main__':
    main()
