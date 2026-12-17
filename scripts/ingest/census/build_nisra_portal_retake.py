"""Re-take the NISRA data portal tables revised since the held copies of 16 Jul 2026, and clean the new ones.

  python -P scripts/ingest/census/build_nisra_portal_retake.py MANIFEST COLLECTION9 COLLECTION REFETCH HELD OUT
      MANIFEST     the 9-10 Dec 2026 fetch's manifest.csv (its portal rows: the PxStat CSV of each table, its R2 key)
      COLLECTION9  the portal's table list as read on 9 Dec 2026 (PxStat ReadCollection JSON)
      COLLECTION   the portal's table list as read on the day of the re-take (15 Dec 2026)
      REFETCH      a folder of the tables fetched again that day (<CODE>.csv, PxStat CSV): every table the
                   re-take needs whose portal date is later than on 9 Dec 2026 must be here
      HELD         a folder of the held cleaned portal tables (<CODE>.csv.gz, the copies of 16 Jul 2026)
      OUT          where the files for R2 are written (outside the repository)

The tables are the 58 updated tables whose figures changed (data/catalogues/nisra-portal-2026-12-09.csv,
figures_changed > 0) and the 200 tables new on 9 Dec 2026. Each is cleaned into the held tables' columns
(beyond_lib.pxstat_rows: Geography Code, Geography Label, Time, the other dimensions, Statistic, Unit, Value;
a blank figure is left out, a figure is NISRA's text) and written under a dated key of its own, with a
manifest in the held manifest's form. Nothing held earlier is replaced.

A revised table is compared with its held copy cell by cell (build_nisra_fetch_index.differs). A changed
figure that is the held figure divided by a power of ten (within 0.5%) is counted as rescaled; any other
change of 10% or more is listed in the large-changes file.

Two guards stop the run before anything is written:
  - nisra-portal-checks.json holds figures as NISRA publishes them; each cleaned table must give them;
  - tables with one title (the farm census tables by Assembly area, DEA, district and ward) must agree on
    their Northern Ireland figure for a statistic and period wherever both give one, to within a factor
    short of 10: a figure ten times another is refused (the held FCDEA, FCLGD and FCWARD of 16 Jul 2026
    gave Northern Ireland 9,977,479 hectares farmed in 2015; FCAA gave 997,747.9).

Writes data/catalogues/nisra-portal-retake-2026-12-15.csv (one row a table) and
nisra-portal-retake-2026-12-15-large.csv (one row a large change), and under OUT the cleaned tables
(data/nisra-portal/cleaned/2026-12-15/), the tables fetched again (data/nisra-portal/revisions/2026-12-15/)
and r2-new-keys.tsv.

A later batch (w56-nisra, 16 Dec 2026) names its tables and its date; every one of them must be in REFETCH, a
table with no held copy is new, and its list also has the area level, periods and size that
emit-nisra-portal-table-records.mjs reads. The same guards apply, with the published figures of its own tables:

  python -P scripts/ingest/census/build_nisra_portal_retake.py --batch 2026-12-16 WMMEQ,WMMLGD,INDHLEFEQ,INDHLEMEQ \\
      COLLECTION9 COLLECTION REFETCH HELD OUT

HELD may be a later batch's cleaned tables: each earlier copy's address is the one in HELD's own manifest.json.
--taken gives the day the tables were fetched where it is not the date in the new keys, --held-from the date of
the held copies in words. The claimant count tables (w57-census, fetched on 16 Dec 2026, after that day's batch):

  python -P scripts/ingest/census/build_nisra_portal_retake.py --batch 2026-12-17 CCMLGD,CCMSOA,CCMAA \\
      --taken 2026-12-16 --held-from "9 Dec 2026" COLLECTION9 COLLECTION REFETCH HELD OUT
"""
import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, '..', 'statistics'))
from beyond_lib import pxstat_area_columns, pxstat_rows  # noqa: E402
from build_nisra_fetch_index import corrections, differs, noted, number  # noqa: E402

DATE = '2026-12-15'
OUT_CATALOGUE = 'data/catalogues'
PORTAL_LIST = 'data/catalogues/nisra-portal-2026-12-09.csv'
CHECKS = os.path.join(HERE, 'nisra-portal-checks.json')
R2 = 'https://data.civgraph.net/'
SOURCE = 'https://ws-data.nisra.gov.uk/public/api.restful/PxStat.Data.Cube_API.ReadDataset/{}/CSV/1.0/en'
LICENCE = 'Open Government Licence v3.0'
NI = 'N92000002'
LARGE = 0.10
# The held manifest's rule, read back from its 1,114 tables (it reproduces every one).
CENSUS = re.compile(r'^(KS|QS|DC|TS|MS|LC|CT)\d')


def stamp(text):
    """A portal date as sortable text: '2026-09-25T9:30:00.000Z' and '2026-09-25T09:30:00Z' are one time."""
    day, _, clock = text.rstrip('Z').partition('T')
    h, m, s = (clock.split(':') + ['0', '0', '0'])[:3]
    return f'{day}T{int(h):02d}:{int(m):02d}:{float(s):06.3f}'


def collection(path):
    with open(path, encoding='utf-8') as stream:
        items = json.load(stream)['link']['item']
    return {i['extension']['matrix']: {'label': re.sub(r'\s+' + re.escape(i['extension']['matrix']) + r'$', '', i['label'].strip()),
                                       'updated': i.get('updated', '')} for i in items}


def clean(path):
    """(rows, meta) for one PxStat CSV: the rows in the held tables' columns without blank figures, and the
    held manifest's description of the table (time_dim, geo_dim, class_dims)."""
    with open(path, encoding='utf-8-sig', newline='') as stream:
        rows = list(csv.reader(stream))
    header, body = rows[0], rows[1:]
    areas = pxstat_area_columns(header, body)
    meta = {'time_dim': header[2], 'geo_dim': header[areas[0]] if areas else None,
            'class_dims': [header[i + 1] for i in range(4, len(header) - 2, 2) if i not in areas]}
    return [r for r in pxstat_rows(path) if r['Value'].strip() != ''], meta


def read_held(path):
    with gzip.open(path, 'rt', encoding='utf-8-sig', newline='') as stream:
        return list(csv.DictReader(stream))


def cell(row):
    """A cell: its period and the labels of every other column (the held copies and the re-take put an area
    in different columns, so the labels are a sorted set)."""
    return (row['Time'].strip(), tuple(sorted(v.strip() for k, v in row.items() if k not in ('Value', 'Geography Code', 'Time') and v and v.strip())))


def cells(rows):
    return {cell(r): number(r['Value']) for r in rows}


def power_of_ten(old, new):
    """k when old is new times 10**k (k not 0) to within 0.5%, else 0."""
    if not old or not new or (old > 0) != (new > 0):
        return 0
    k = round(math.log10(old / new))
    return k if k and abs(old / new / 10 ** k - 1) < 0.005 else 0


def compare(old_rows, new_rows):
    """What changed between a held copy and the re-take: counts, the rescaled blocks and the large changes."""
    old, new = cells(old_rows), cells(new_rows)
    common = sorted(set(old) & set(new))
    changed = [k for k in common if differs(old[k], new[k])]
    rescaled, large, blocks = 0, [], {}
    for k in changed:
        o, n = old[k], new[k]
        factor = power_of_ten(o, n) if o is not None and n is not None else 0
        if factor:
            rescaled += 1
            block = blocks.setdefault(factor, {'cells': 0, 'periods': set()})
            block['cells'] += 1
            block['periods'].add(k[0])
            continue
        if o is None or n is None or (o == 0 and n != 0) or (o and abs(n - o) >= LARGE * abs(o)):
            large.append((k, o, n))
    periods_new = sorted({k[0] for k in new} - {k[0] for k in old})
    return {'cells_compared': len(common), 'figures_changed': len(changed), 'rescaled': rescaled,
            'rescaled_blocks': {f: (b['cells'], sorted(b['periods'])) for f, b in sorted(blocks.items())},
            'large': large, 'periods_changed': sorted({k[0] for k in changed}), 'periods_added': periods_new,
            'cells_gone': len(set(old) - set(new))}


def ni_figures(code, title, rows):
    """{(title, period, other labels): (table, figure)} for a table's Northern Ireland rows."""
    out = {}
    for r in rows:
        if r.get('Geography Code', '').strip() != NI:
            continue
        labels = tuple(sorted(v.strip() for k, v in r.items() if k not in ('Value', 'Geography Code', 'Geography Label', 'Time') and v and v.strip()))
        out[(title, r['Time'].strip(), labels)] = (code, number(r['Value']))
    return out


def ni_conflicts(tables):
    """[(key, (table, figure), (table, figure))] where two tables of one title give Northern Ireland figures
    a power of ten apart. `tables` is [(code, title, rows)]."""
    seen, out = {}, []
    for code, title, rows in tables:
        for key, (table, figure) in ni_figures(code, title, rows).items():
            if key in seen and seen[key][0] != table and figure is not None and seen[key][1] is not None \
                    and power_of_ten(seen[key][1], figure):
                out.append((key, seen[key], (table, figure)))
            seen.setdefault(key, (table, figure))
    return out


def check_known(figures, cleaned):
    """[problem] for each published figure a cleaned table does not give."""
    problems = []
    for f in figures:
        rows = cleaned.get(f['table'])
        if rows is None:
            problems.append(f"{f['table']}: not re-taken")
            continue
        hits = [r['Value'] for r in rows if r['Geography Code'] == f['area'] and r['Time'] == f['period'] and r['Statistic'] == f['statistic']
                and all(r[column] == value for column, value in f.get('where', {}).items())]
        if hits != [f['value']]:
            problems.append(f"{f['table']} {f['area']} {f['period']} {f['statistic']}: {hits} where NISRA publishes {f['value']}")
    return problems


def gz_bytes(rows):
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=list(rows[0]) if rows else ['Geography Code', 'Geography Label', 'Time', 'Statistic', 'Unit', 'Value'], lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    out = io.BytesIO()
    with gzip.GzipFile(fileobj=out, mode='wb', mtime=0, compresslevel=9) as stream:  # mtime 0: the same bytes every run
        stream.write(buffer.getvalue().encode('utf-8'))
    return out.getvalue()


def write_csv(path, rows, fields):
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=fields, lineterminator='\n')
    writer.writeheader()
    writer.writerows(rows)
    with open(path, 'w', encoding='utf-8', newline='') as stream:
        stream.write(buffer.getvalue())


def first_batch(manifest):
    """The 58 revised and 200 new tables of 9 Dec 2026, and where each copy of that day is."""
    with open(manifest, encoding='utf-8', newline='') as stream:
        copies = {r['r2_key'].rsplit('/', 1)[1][:-4]: r for r in csv.DictReader(stream) if r['group'] == 'portal'}
    with open(PORTAL_LIST, encoding='utf-8', newline='') as stream:
        listed = list(csv.DictReader(stream))
    wanted = [r for r in listed if r['status'] == 'new' or r['figures_changed'] not in ('', '0')]
    return copies, wanted


def batch_rows(codes, now, held):
    """The rows of a named batch: a table with a held copy is updated, one without is new."""
    for code in codes:
        if code not in now:
            sys.exit(f'FAIL: {code} is not on the portal')
    return [{'code': code, 'status': 'updated' if os.path.exists(os.path.join(held, f'{code}.csv.gz')) else 'new'} for code in codes]


def extent(path, rows, meta):
    """What the portal list says of a table: its area level (NISRA's name for the column), periods and size."""
    with open(path, encoding='utf-8-sig', newline='') as stream:
        header = next(csv.reader(stream))
    periods = sorted({r['Time'] for r in rows})
    return {'geography': header[header.index(meta['geo_dim']) + 1] if meta['geo_dim'] else '', 'first_period': periods[0],
            'last_period': periods[-1], 'bytes': os.path.getsize(path)}


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--batch', nargs=2, metavar=('DATE', 'CODES'))
    parser.add_argument('--taken')
    parser.add_argument('--held-from', default='16 Jul 2026')
    parser.add_argument('paths', nargs='+')
    options = parser.parse_args()
    args, only, date = options.paths, None, DATE
    if options.batch:
        date, only = options.batch[0], options.batch[1].split(',')
        args = [None, *args]
    taken = options.taken or date
    cleaned_at, refetched_at = f'data/nisra-portal/cleaned/{date}/', f'data/nisra-portal/revisions/{date}/'
    manifest, collection9, collection_now, refetch, held, out = args[:6]
    before, now = collection(collection9), collection(collection_now)
    if only:
        copies, wanted = {}, batch_rows(only, now, held)
    else:
        copies, wanted = first_batch(manifest)
    with open(CHECKS, encoding='utf-8') as stream:
        figures = [f for f in json.load(stream)['figures'] if f.get('batch', DATE) == date]
    with open(os.path.join(held, 'manifest.json'), encoding='utf-8') as stream:
        held_tables = json.load(stream)['tables']
    held_titles, held_urls = ({t['code']: t[field] for t in held_tables} for field in ('label', 'url'))

    cleaned, metas, used = {}, {}, {}
    for r in wanted:
        code = r['code']
        later = only or code in now and code in before and stamp(now[code]['updated']) > stamp(before[code]['updated'])
        if later:
            path = os.path.join(refetch, f'{code}.csv')
            if not os.path.exists(path):
                sys.exit(f'FAIL: {code} was updated on the portal on {now[code]["updated"][:10]}; fetch it again into {refetch}')
            used[code] = {'path': path, 'taken': taken, 'mirror': R2 + refetched_at + f'{code}.csv', 'updated': now[code]['updated']}
        else:
            used[code] = {'path': copies[code]['local_path'], 'taken': '2026-12-09', 'mirror': R2 + copies[code]['r2_key'], 'updated': before[code]['updated']}
        cleaned[code], metas[code] = clean(used[code]['path'])

    # Guards first: nothing is written if a published figure is missed or a table is out by a power of ten.
    problems = check_known(figures, cleaned)
    titles = {code: now.get(code, before.get(code, {})).get('label', '') for code in cleaned}
    group = [(code, titles[code], rows) for code, rows in cleaned.items()]
    for code, title in held_titles.items():
        if code not in cleaned and title in set(titles.values()) and os.path.exists(os.path.join(held, f'{code}.csv.gz')):
            group.append((code, title, read_held(os.path.join(held, f'{code}.csv.gz'))))
    for key, a, b in ni_conflicts(group):
        problems.append(f'{key[0]} {key[1]} {" / ".join(key[2])}: Northern Ireland is {a[1]} in {a[0]} but {b[1]} in {b[0]}')
    if problems:
        sys.exit('FAIL:\n  ' + '\n  '.join(problems))

    keys, table_rows, large_rows, manifest_tables = [], [], [], []
    os.makedirs(os.path.join(out, cleaned_at), exist_ok=True)
    os.makedirs(os.path.join(out, refetched_at), exist_ok=True)
    for r in wanted:
        code, rows, use = r['code'], cleaned[r['code']], used[r['code']]
        data = gz_bytes(rows)
        key = cleaned_at + f'{code}.csv.gz'
        with open(os.path.join(out, key), 'wb') as stream:
            stream.write(data)
        keys.append((key, len(data), hashlib.sha256(data).hexdigest(), 'application/gzip'))
        if use['taken'] == taken:
            raw_key = refetched_at + f'{code}.csv'
            shutil.copyfile(use['path'], os.path.join(out, raw_key))
            with open(use['path'], 'rb') as stream:
                raw = stream.read()
            keys.append((raw_key, len(raw), hashlib.sha256(raw).hexdigest(), 'text/csv'))
        manifest_tables.append({'code': code, 'label': titles[code], 'file': f'{code}.csv.gz', 'url': R2 + key, 'rows': len(rows),
                                **metas[code], 'census_related': 'census' in titles[code].lower() or bool(CENSUS.match(code)),
                                'updated': use['updated']})
        row = {'code': code, 'title': titles[code], 'status': r['status'], 'portal_updated': stamp(use['updated'])[:10], 'taken': use['taken'],
               'rows': len(rows), 'cleaned': R2 + key, 'cleaned_sha256': hashlib.sha256(data).hexdigest(), 'mirror': use['mirror'],
               'source': SOURCE.format(code), 'licence': LICENCE, 'earlier_copy': '', 'cells_compared': '', 'figures_changed': '',
               'rescaled': '', 'large_changes': '', 'periods_changed': '', 'periods_added': '', 'cells_gone': ''}
        if r['status'] == 'updated':
            found = compare(read_held(os.path.join(held, f'{code}.csv.gz')), rows)
            changed = found['periods_changed']
            row.update({'earlier_copy': held_urls[code], 'cells_compared': found['cells_compared'],
                        'figures_changed': found['figures_changed'],
                        'rescaled': '; '.join(f"{n} held figures 10^{f} times NISRA's in {p[0]}" + (f' to {p[-1]}' if len(p) > 1 else '')
                                              for f, (n, p) in found['rescaled_blocks'].items()),
                        'large_changes': len(found['large']),
                        'periods_changed': ' '.join(changed) if len(changed) <= 6 else f'{len(changed)} periods, {changed[0]} to {changed[-1]}',
                        'periods_added': ' '.join(found['periods_added']) if len(found['periods_added']) <= 6
                        else f"{len(found['periods_added'])} periods, {found['periods_added'][0]} to {found['periods_added'][-1]}",
                        'cells_gone': found['cells_gone']})
            for (period, labels), o, n in found['large']:
                large_rows.append({'code': code, 'period': period, 'labels': ' | '.join(labels), 'held': '' if o is None else repr(o),
                                   'retaken': '' if n is None else repr(n),
                                   'change': '' if o in (None, 0) or n is None else f'{(n - o) / abs(o):+.1%}'})
        if only:
            row.update(extent(use['path'], rows, metas[code]))
        table_rows.append(row)

    manifest_out = {'about': 'NISRA Data Portal (PxStat) tables revised since the copies of ' + options.held_from + ' or new since then, ' + (f'taken on {taken} ' if only else 'taken on 9 or 15 Dec 2026 ') +
                             'and cleaned to the tidy schema of data/nisra-portal/cleaned/ (Geography, Time, dims, Statistic, Unit, Value).',
                    'schema': 'https://civgraph.net/agent/schema-contract.md', 'source': 'https://data.nisra.gov.uk/', 'licence': LICENCE,
                    'count': len(manifest_tables), 'tables': manifest_tables}
    data = (json.dumps(manifest_out, indent=1, ensure_ascii=False) + '\n').encode('utf-8')
    with open(os.path.join(out, cleaned_at, 'manifest.json'), 'wb') as stream:
        stream.write(data)
    keys.append((cleaned_at + 'manifest.json', len(data), hashlib.sha256(data).hexdigest(), 'application/json'))
    with open(os.path.join(out, 'r2-new-keys.tsv'), 'w', encoding='utf-8', newline='') as stream:
        stream.write('key\tbytes\tsha256\tcontent_type\n' + ''.join(f'{k}\t{b}\t{h}\t{t}\n' for k, b, h, t in keys))

    wrong = corrections()
    table_rows = [noted(t, wrong) for t in sorted(table_rows, key=lambda t: (t['status'], t['code']))]
    write_csv(os.path.join(OUT_CATALOGUE, f'nisra-portal-retake-{date}.csv'), table_rows, list(table_rows[0]))
    write_csv(os.path.join(OUT_CATALOGUE, f'nisra-portal-retake-{date}-large.csv'), large_rows, ['code', 'period', 'labels', 'held', 'retaken', 'change'])
    revised = [t for t in table_rows if t['status'] == 'updated']
    index_path = os.path.join(OUT_CATALOGUE, 'nisra-files-index.json')
    with open(index_path, encoding='utf-8') as stream:
        index = json.load(stream)
    added = f' and {len(table_rows) - len(revised)} more new ones' if len(table_rows) > len(revised) else ''
    what = (f'{len(revised)} more portal tables revised since the copies of {options.held_from}{added}, ' if only
            else 'The 58 portal tables revised since the copies of 16 Jul 2026 and the 200 new ones, ')
    index[f"retaken_{date.replace('-', '_')}"] = {
        'about': what + 'cleaned like the held tables, '
                 'each on R2 under a new key; earlier copies unchanged. Crown copyright, Open Government Licence v3.0.',
        'tables': len(table_rows), 'revised': len(revised), 'new': len(table_rows) - len(revised),
        f"taken_again_{taken.replace('-', '_')}": sum(1 for t in table_rows if t['taken'] == taken),
        'list': f'https://civgraph.net/data/catalogues/nisra-portal-retake-{date}.csv',
        'large_changes': f'https://civgraph.net/data/catalogues/nisra-portal-retake-{date}-large.csv',
        'manifest': R2 + cleaned_at + 'manifest.json',
        'r2_prefixes': [cleaned_at, refetched_at],
    }
    with open(index_path, 'w', encoding='utf-8', newline='\n') as stream:
        stream.write(json.dumps(index, indent=1, ensure_ascii=False) + '\n')
    print(f"{len(table_rows)} tables cleaned ({len(revised)} revised, {len(table_rows) - len(revised)} new; "
          f"{sum(1 for t in table_rows if t['taken'] == taken)} taken again on {taken}); "
          f"{sum(int(t['figures_changed'] or 0) for t in revised)} figures changed, {sum(1 for t in revised if t['rescaled'])} tables rescaled, "
          f"{len(large_rows)} large changes; {len(figures)} published figures held; {len(keys)} new R2 keys")


if __name__ == '__main__':
    main()
