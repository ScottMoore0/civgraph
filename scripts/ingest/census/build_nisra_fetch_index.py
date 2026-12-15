"""The catalogue of the NISRA files fetched on 9-10 December 2026 (w52-nisra-fetch), as the site lists it.

  python -P scripts/ingest/census/build_nisra_fetch_index.py MANIFEST PUBPAGES COLLECTION HELD_PORTAL
      MANIFEST     the fetch's manifest.csv (url, local path, bytes, sha256, licence, R2 key, status)
      PUBPAGES     the gap audit's crawl of the publication pages (pubpages.jsonl: slug, date, files)
      COLLECTION   the portal's table list as read on 9 Dec 2026 (PxStat ReadCollection JSON)
      HELD_PORTAL  a folder of the held cleaned portal tables (<CODE>.csv.gz, the copies of 16 Jul 2026)

Writes data/catalogues/nisra-files-2026-12-09.csv (one row a website file: 310 census and 326 others)
and data/catalogues/nisra-portal-2026-12-09.csv (one row a portal table: 200 new, 216 updated). Every
file is already on R2 under a key of its own; nothing held earlier is replaced, so an updated table
names the earlier copy beside the new one, with what changed between them.

A portal table is compared with its earlier copy cell by cell: a cell is the period and the labels of
every other dimension, and a figure is the same if the new one, rounded to the earlier copy's decimals,
equals it (the earlier copies were rounded when they were cleaned). An earlier copy with wrong figures
(data/catalogues/nisra-portal-corrections.json) has a note saying so and the address of its corrected copy.
"""
import csv
import gzip
import io
import json
import os
import re
import sys
from urllib.parse import unquote, urlsplit

OUT = 'data/catalogues'
R2 = 'https://data.civgraph.net/'
EARLIER = 'data/nisra-portal/cleaned/'
LICENCE = 'Open Government Licence v3.0'
GSS = re.compile(r'^[NKEWS]\d{8}$')
# Where the fetch manifest's title column holds a note about the fetch, not the file's title.
TITLES = {'census-2011-commissioned-table-ct0616NI.xlsx': 'CT0616NI Usual resident population by religion'}



def corrections():
    """{table code: {note, corrected}} of the held copies with wrong figures."""
    with open(f'{OUT}/nisra-portal-corrections.json', encoding='utf-8') as stream:
        return {f['code']: f for f in json.load(stream)['files']}


def noted(row, wrong):
    """A list row with the note on its earlier copy, and the copy to use instead (blank for a sound one)."""
    found = wrong.get(row['code'], {})
    return {**row, 'earlier_copy_note': found.get('note', ''), 'earlier_copy_corrected': found.get('corrected', '')}


def published_files(path):
    """{file path on nisra.gov.uk: (publication slug, publication date)} from the crawl of the publication pages."""
    out = {}
    with open(path, encoding='utf-8') as stream:
        for line in stream:
            page = json.loads(line)
            for f in page.get('files', []):
                key = unquote(urlsplit(f['href']).path).lower()
                out.setdefault(key, (page['slug'].replace('/publications/', ''), page.get('date', '')))
    return out


def titles(path):
    with open(path, encoding='utf-8') as stream:
        items = json.load(stream)['link']['item']
    return {i['extension']['matrix']: (re.sub(r'\s+' + re.escape(i['extension']['matrix']) + r'$', '', i['label'].strip()), i.get('updated', '')[:10])
            for i in items}


def number(text):
    try:
        return float(text)
    except ValueError:
        return None


def raw_table(path):
    """A PxStat CSV: STATISTIC, its label, the time code and label, then (code, label) a dimension, UNIT, VALUE."""
    with open(path, encoding='utf-8-sig', newline='') as stream:
        rows = csv.reader(stream)
        header = next(rows)
        pairs = list(range(4, len(header) - 2, 2))
        cells, periods, coded = {}, [], {i: True for i in pairs}
        for row in rows:
            labels = [row[1].strip()] + [row[i + 1].strip() for i in pairs] + [row[-2].strip()]
            cells[(row[3].strip(), tuple(sorted(x for x in labels if x)))] = number(row[-1])
            if row[3].strip() not in periods:
                periods.append(row[3].strip())
            for i in pairs:
                coded[i] = coded[i] and bool(GSS.match(row[i].strip()))
    # The area dimension: the first whose every code is a GSS area code.
    return cells, periods, next((header[i + 1] for i in pairs if coded[i]), '')


def held_table(path):
    with gzip.open(path, 'rt', encoding='utf-8-sig', newline='') as stream:
        cells = {}
        for row in csv.DictReader(stream):
            labels = [v.strip() for k, v in row.items() if k not in ('Value', 'Geography Code', 'Time') and v and v.strip()]
            cells[(row['Time'].strip(), tuple(sorted(labels)))] = number(row['Value'])
    return cells


def differs(old, new):
    if (old is None) != (new is None):
        return True
    if old is None:
        return False
    text = repr(old)
    places = len(text.split('.')[1].rstrip('0')) if '.' in text and 'e' not in text else 6
    return abs(round(new, places) - old) > 1e-9 * max(1, abs(old))


def compare(old, new):
    common = set(old) & set(new)
    changed = sorted({k[0] for k in common if differs(old[k], new[k])})
    return {'common': len(common), 'changed': sum(1 for k in common if differs(old[k], new[k])),
            'added': sorted({k[0] for k in set(new) - set(old)} - {k[0] for k in old}),
            'gone': len(set(old) - set(new)), 'changedPeriods': changed}


def span(periods):
    return (periods[0], periods[-1]) if periods else ('', '')


def main():
    manifest, pubpages, collection, held = sys.argv[1:5]
    with open(manifest, encoding='utf-8', newline='') as stream:
        rows = [r for r in csv.DictReader(stream) if 'uploaded' in r['status']]
    pages, names = published_files(pubpages), titles(collection)
    files, portal = [], []
    for r in rows:
        mirror = R2 + r['r2_key']
        if r['group'] == 'portal':
            code = r['r2_key'].rsplit('/', 1)[1][:-4]
            cells, periods, geography = raw_table(r['local_path'])
            title, updated = names.get(code, ('', ''))
            row = {'code': code, 'title': title, 'updated': updated, 'status': 'new' if r['phase'] == 'p-new' else 'updated',
                   'geography': geography, 'first_period': span(periods)[0], 'last_period': span(periods)[1], 'cells': len(cells),
                   'bytes': r['bytes'], 'sha256': r['sha256'], 'mirror': mirror, 'source': r['url'], 'licence': LICENCE,
                   'earlier_copy': '', 'earlier_cells': '', 'cells_compared': '', 'figures_changed': '', 'periods_changed': '', 'periods_added': ''}
            if row['status'] == 'updated':
                old = held_table(os.path.join(held, f'{code}.csv.gz'))
                found = compare(old, cells)
                changed = found['changedPeriods']
                row.update({'earlier_copy': R2 + EARLIER + f'{code}.csv.gz', 'earlier_cells': len(old), 'cells_compared': found['common'],
                            'figures_changed': found['changed'],
                            'periods_changed': ' '.join(changed) if len(changed) <= 6 else f'{len(changed)} periods, {changed[0]} to {changed[-1]}',
                            'periods_added': ' '.join(found['added'])})
            portal.append(row)
            continue
        path = unquote(urlsplit(r['url']).path)
        slug, date = pages.get(path.lower(), ('', ''))
        files.append({'group': r['group'], 'title': TITLES.get(path.rsplit('/', 1)[1], r['title']), 'file_name': path.rsplit('/', 1)[1], 'format': path.rsplit('.', 1)[1].lower(),
                      'publication_slug': slug, 'publication_date': date, 'bytes': r['bytes'], 'sha256': r['sha256'],
                      'mirror': mirror, 'source': r['url'], 'licence': LICENCE})
    files.sort(key=lambda f: (f['group'], f['publication_date'], f['source']), reverse=False)
    wrong = corrections()
    portal = [noted(p, wrong) for p in sorted(portal, key=lambda p: (p['status'], p['code']))]
    os.makedirs(OUT, exist_ok=True)
    for name, table in (('nisra-files-2026-12-09.csv', files), ('nisra-portal-2026-12-09.csv', portal)):
        buffer = io.StringIO()
        writer = csv.DictWriter(buffer, fieldnames=list(table[0]), lineterminator='\n')
        writer.writeheader()
        writer.writerows(table)
        with open(os.path.join(OUT, name), 'w', encoding='utf-8', newline='') as stream:
            stream.write(buffer.getvalue())
    linked = sum(1 for f in files if f['publication_slug'])
    updated = [p for p in portal if p['status'] == 'updated']
    print(f"{len(files)} website files ({linked} with their publication), {len(portal)} portal tables "
          f"({len(portal) - len(updated)} new, {len(updated)} updated: {sum(1 for p in updated if p['figures_changed'])} with figures changed)")


if __name__ == '__main__':
    main()
