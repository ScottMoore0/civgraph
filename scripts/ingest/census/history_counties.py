"""County population of all 32 counties, 1841 to 2021/2022:
data/census/derived/island-county-population-1841-2022.csv

Sources (held):
- Republic: CSO table F1001, Population at Each Census (E:/from-D/cso-pxstat/F10/F1001.json).
- Northern Ireland 1841-1971: Table 2, "Population, 1821 - 1971", of the seven 1971 county reports
  (E:/Archive/Documents/1971-census-all-combined.pdf), keyed twice from the page images into
  ni-county-population-1841-1971.csv beside this script (columns _a and _b). change_printed is the
  report's own change since the census before, a third check.
- Northern Ireland 2021: NISRA table builder, people by County (COUNTY_NI):
  D:/civgraph-intake/wave50-2026-12-08/sources/history/county-ni-people-2021.csv. NISRA's note: "the six
  counties of Northern Ireland ... approximated by aggregating the Census 2021 Data Zones". Its Data Zone
  lookup (same folder) puts every Data Zone whole in one county, Belfast and Londonderry cities included,
  with county counts within five per cent of the exact ones.

Belfast grew out of Antrim into Down, so Antrim, Down and Belfast are one area here: both counties
carry the figure for the three together.
"""
import csv
from pathlib import Path

from history_lib import change, cube, whole, write_csv

KEYED = Path(__file__).with_name('ni-county-population-1841-1971.csv')
NI_2021 = Path('D:/civgraph-intake/wave50-2026-12-08/sources/history/county-ni-people-2021.csv')
# The Northern Ireland totals as published (1926 General Report Table 1 for 1841-1911; each census's report after).
NI_TOTAL = {1841: 1648945, 1851: 1442517, 1861: 1396453, 1871: 1359190, 1881: 1304816, 1891: 1236056, 1901: 1236952,
            1911: 1250531, 1926: 1256561, 1937: 1279745, 1951: 1370921, 1961: 1425042, 1966: 1484775, 1971: 1536065,
            2021: 1903175}
# The 1971 Fermanagh report misprints 1926 persons as 57,894. Its males and females (30,102 and 27,882) and its
# changes to and from 1926 give 57,984, the figure in the 1926 reports.
MISPRINT = {('Fermanagh', 1926): (57894, 57984)}
COMBINED = 'Antrim, Down and Belfast'
# The Republic's census year, which names the column, and the Northern Ireland census put beside it.
YEARS = {1841: 1841, 1851: 1851, 1861: 1861, 1871: 1871, 1881: 1881, 1891: 1891, 1901: 1901, 1911: 1911,
         1926: 1926, 1936: 1937, 1951: 1951, 1961: 1961, 1966: 1966, 1971: 1971, 2022: 2021}
PERIODS = [(1841, 1851), (1851, 1911), (1911, 1926), (1926, 1961), (1961, 2022), (1841, 2022)]


def northern_ireland():
    """{(county, census): persons}, Antrim, Down and Belfast joined; every check must hold."""
    out, totals, before = {}, {}, {}
    for row in csv.DictReader(open(KEYED, encoding='utf8')):
        area, census = row['area'], int(row['census'])
        first, second = ([int(row[f'{k}_{side}']) for k in ('persons', 'males', 'females')] for side in 'ab')
        assert first == second, ('the two keyings differ', area, census)
        persons, males, females = first
        if (area, census) in MISPRINT:
            printed, persons = MISPRINT[area, census]
            assert printed == first[0]
        assert persons == males + females, ('males and females', area, census)
        if area in before:
            assert persons - before[area] == int(row['change_printed']), ('printed change', area, census)
        before[area] = persons
        county = COMBINED if area in ('Antrim', 'Down', 'Belfast') else area
        out[county, census] = out.get((county, census), 0) + persons
    for row in csv.DictReader(open(NI_2021, encoding='utf8')):
        label = row['County Label']
        county = COMBINED if label in ('Antrim', 'Down') else label.split('/')[-1]
        out[county, 2021] = out.get((county, 2021), 0) + int(row['Count'])
    for (_, census), persons in out.items():
        totals[census] = totals.get(census, 0) + persons
    assert totals == NI_TOTAL, totals
    return out


def republic():
    """{(county, census): persons}; the counties must sum to the State."""
    values, dims, labels = cube('F1001')
    county, sex, year = (dims.index(d) for d in ('C02779V03348', 'C02199V02655', 'TLIST(A1)'))
    out = {(labels['C02779V03348'][k[county]], int(k[year])): whole(v) for k, v in values.items()
           if labels['C02199V02655'][k[sex]] == 'Both sexes'}
    for census in YEARS:
        assert sum(v for (c, y), v in out.items() if y == census and c != 'State') == out['State', census]
    return {k: v for k, v in out.items() if k[0] != 'State'}


def build():
    ni, roi = northern_ireland(), republic()
    rows = []
    for name in sorted({c for c, _ in roi} | {'Antrim', 'Down', 'Armagh', 'Fermanagh', 'Londonderry', 'Tyrone'}):
        area = COMBINED if name in ('Antrim', 'Down') else name
        figures = {y: ni[area, census] if (area, census) in ni else roi[area, y] for y, census in YEARS.items()}
        row = {'COUNTY': {'Londonderry': 'DERRY'}.get(name, name.upper()),
               'Geography': f'{COMBINED} together' if area == COMBINED else name,
               'Jurisdiction': 'Northern Ireland' if (area, 1841) in ni else 'Republic of Ireland'}
        row |= {f'Population_{y}': figures[y] for y in YEARS}
        row |= {f'Change_{a}_{b}_pct': change(figures[a], figures[b]) for a, b in PERIODS}
        rows.append(row)
    assert len(rows) == 32
    write_csv('island-county-population-1841-2022.csv', rows)


if __name__ == '__main__':
    build()
