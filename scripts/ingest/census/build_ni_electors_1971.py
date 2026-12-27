#!/usr/bin/env python3
"""Electors on the 1971 register by ward and by district of 1972, from the Commissioner's report.

Source: Local Government Boundaries: Final Recommendations by the Local Government Boundaries
Commissioner, F. A. L. Harrison (Belfast: HMSO, 1972), pages xiv to xxvi. The figures were read
from the page images, not from the scan's text layer. scripts/ingest/census/ni-electors-1971.txt
holds them as printed: a line for each district (page, its printed total), then its wards in the
report's order with their electors; then the table of pages xiv and xv (area in acres, population,
rateable value, net annual value, electors, wards).

Checks, all fatal: 526 wards in 26 districts, each district's wards as many as printed; each
district's wards add to its printed total, but for the two the report itself has wrong by two
(KNOWN); the columns of the district table add to its printed totals; every ward has its key in the
wards-1972 crosswalk (data/database/census-join-crosswalks/wards-1972.json), each once.

    python scripts/ingest/census/build_ni_electors_1971.py [--check]

Outputs (tracked):
    data/census/derived/ni-1971-electors-ward1972.csv
    data/census/derived/ni-1971-electors-lgd1972.csv
"""
import csv, io, json, re, sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).with_name('ni-electors-1971.txt')
CROSSWALK = REPO / 'data/database/census-join-crosswalks/wards-1972.json'
OUT = REPO / 'data/census/derived'

# The wards' sum less the printed district total, where the report disagrees with itself. The two
# cancel, so the wards add to the printed total for Northern Ireland.
KNOWN = {'Cookstown': 2, 'Castlereagh': -2}
TOTALS = [3481102, 1529900, 15016147, 19636307, 1031694, 526]


def slug(text):
    return re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', text.lower())).strip('-')


def bare(text):
    # The map prints "Belleek & Boa" where the report prints "Belleek and Boa"; its keys drop the sign.
    return re.sub(r'\band\b|[^a-z]', '', re.sub(r'[^a-z]+', ' ', text.lower()))


def read():
    wards, printed, table = [], {}, []
    part, district, page = 'wards', '', ''
    for line in SOURCE.read_text(encoding='utf8').splitlines():
        if not line or line.startswith('//'):
            continue
        if line.startswith('# '):
            district, page, total = line[2:].split('|')
            printed[district] = int(total)
        elif line == '= districts':
            part = 'districts'
        elif part == 'districts':
            number, name, *figures = line.split('|')
            table.append((int(number), name, [int(f) for f in figures]))
        else:
            for item in line.split(';'):
                name, electors = item.rsplit(' ', 1)
                wards.append((district, name, int(electors), page))
    return wards, printed, table


def text_of(rows):
    out = io.StringIO()
    csv.writer(out, lineterminator='\n').writerows(rows)
    return out.getvalue()


def main():
    wards, printed, table = read()
    assert len(wards) == 526 and len(table) == 26, (len(wards), len(table))
    assert [sum(row[2][k] for row in table) for k in range(6)] == TOTALS
    for _, name, figures in table:
        here = [w[2] for w in wards if w[0] == name]
        assert len(here) == figures[5], (name, len(here), figures[5])
        assert figures[4] == printed[name], name
        assert sum(here) - printed[name] == KNOWN.get(name, 0), (name, sum(here), printed[name])
    keys = {bare(key.split('--')[0]) + '|' + bare(key.split('--')[1]): key for key in json.loads(CROSSWALK.read_text(encoding='utf8'))['map']}
    rows = [['W72_ID', 'Geography', 'District', 'Electors', 'Page']]
    for district, name, electors, page in wards:
        rows.append([keys.pop(bare(district) + '|' + bare(name)), name, district, electors, page])
    assert not keys, sorted(keys)
    districts = [['NAME', 'Geography', 'Electors', 'Wards', 'Area_acres', 'Population_1971', 'Rateable_value', 'Net_annual_value']]
    for _, name, (acres, people, rateable, net, electors, count) in table:
        districts.append([name.upper(), name, electors, count, acres, people, rateable, net])
    files = {'ni-1971-electors-ward1972.csv': text_of(rows), 'ni-1971-electors-lgd1972.csv': text_of(districts)}
    for name, text in files.items():
        path = OUT / name
        if '--check' in sys.argv:
            assert path.read_text(encoding='utf8') == text, f'{name} is not what the script writes'
        else:
            path.write_text(text, encoding='utf8', newline='\n')
        print(name, text.count('\n') - 1, 'rows')


if __name__ == '__main__':
    main()
