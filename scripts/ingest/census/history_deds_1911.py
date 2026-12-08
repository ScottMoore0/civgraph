"""Census of Ireland 1911 by district electoral division: data/census/derived/ireland-1911-ded.csv.

From the CSO's HCA04 (area, houses, population 1891 to 1911), HCA09 (religion, reading and writing) and HCA13
(tenements of one room by number of occupants), joined to eds-1911 by ded-1911-map-join.csv
(history_ded_join.py). One key column a province, blank outside it.
"""
import csv
import re
from pathlib import Path

from history_lib import by_area, change, cube, share, whole, write_csv

HERE = Path(__file__).parent
SQ_KM = 0.0040468564224
RELIGIONS = {'Catholic': 'Roman Catholics', 'ChurchOfIreland': 'Protestant Episcopalians', 'Presbyterian': 'Presbyterians',
             'Methodist': 'Methodists', 'OtherReligion': 'All Other Denominations'}
# Acres that HCA04 has wrong or not at all, from the printed Table VI (ed-to-union-1911.csv in the Poor Law Union work);
# the map's own acreage agrees with each.
ACRES = {'KY01001': (11842, 1842), 'MO04016': (8034, 8634), 'TP08001': (None, 5070), 'TP08007': (None, 6832)}
DISTRICT = {'Castelereagh': 'Castlereagh', 'Linaskea': 'Lisnaskea', 'Distrct': 'District', 'Middelton': 'Midleton', 'Middleton': 'Midleton', 'Millford': 'Milford',
            'Castle Urban': 'Castlebar Urban', 'West, Rural': 'West Rural', 'Dromore West, Dromore West': 'Dromore West', 'Carrick-On-': 'Carrick-on-', 'Skull': 'Schull',
            'Belfast City (or County Borough)': 'Belfast City', 'Co Borough': 'County Borough'}
SMALL = r"\b(And|Or|Of|On|The)\b"


def map_join(year):
    with open(HERE / f'ded-{year}-map-join.csv', encoding='utf8') as f:
        return list(csv.DictReader(f))


def titled(name):
    """The map's name in ordinary capitals: ST. MARY'S NO. 2 is St. Mary's No. 2."""
    name = re.sub(r"[^\W\d_]+(['’][^\W\d_]+)*", lambda m: m[0][:1].upper() + m[0][1:].lower(), re.sub(r'\s+', ' ', name).strip())
    name = re.sub(r"\b([OD]['’])([a-z])", lambda m: m[1] + m[2].upper(), name)
    return name[:1] + re.sub(SMALL, lambda m: m[0].lower(), name[1:])


def place_of(label):
    """(county district without its former name, county) from a table's label."""
    text = re.sub(r'\s*\(formerly .*?\)', ' ', re.sub(r'^.*?\bDED\b[\s,]*', '', label))
    for wrong, right in DISTRICT.items():
        text = text.replace(wrong, right)
    district, county = re.sub(r'(Tipperary)(,? (NR|SR|(North|South) Riding))', r'\1', text).rsplit(', ', 1)
    county = re.sub(r'^Co ', '', re.sub(r' \(excl city\)', '', county)).strip()
    county = {'Kings County': "King's County", 'Queens County': "Queen's County", 'Laoighise': 'Laois', 'Dublin City': 'Dublin'}.get(county, county)
    district = re.sub(r'\bRural$', 'Rural District', re.sub(r'\s+', ' ', district).strip())
    return re.sub(r'^City \(or County Borough\)(?: of (.*))?$', lambda m: f'{m[1] or county} City', district), county


def one_room():
    """{DED: (one-room tenements, people in them)}, 12 or more occupants counted as 12."""
    values, dims, labels = cube('HCA13')
    occupants, area = dims.index('C04393V03435'), dims.index('C04056V04818')
    out = {}
    for at, value in values.items():
        label = labels['C04393V03435'][at[occupants]]
        if label != '1 or more occupants':
            homes, people = out.get(at[area], (0, 0))
            out[at[area]] = (homes + whole(value or 0), people + int(label.split()[0]) * whole(value or 0))
    return out


def main():
    base, labels = by_area('HCA04')
    belief = {name: by_area('HCA09', C02199V02655='Both sexes', C04173V04944=label)[0]
              for name, label in {**RELIGIONS, 'All': 'All Religions'}.items()}
    rooms, estimate = one_room(), by_area('HCA17')[0]
    rows = []
    for m in map_join(1911):
        code = m['code']
        b, every = base[code], belief['All'][code]
        acres = whole(b['Area, rounded Acres']) or None
        if code in ACRES:
            wrong, right = ACRES[code]
            assert acres == wrong, (code, acres)
            acres = right
        p1891, p1901, p1911 = (whole(b[f'Population in {y}']) or None for y in (1891, 1901, 1911))
        faiths = {name: whole(belief[name][code]['Population']) for name in RELIGIONS}
        assert sum(faiths.values()) == whole(every['Population']) == p1911, code
        homes, people = rooms[code]
        assert people == estimate[code]['Estimated Population Living in One Room Tenements'], code
        aged, illiterate = (whole(every[f'Population aged 9 years and over{s}']) for s in ('', ' who are illiterate'))
        district, county = place_of(labels[code])
        rows.append({
            'DED': code, **{f'fid_{p}': m['fid'] if p == m['province'] else '' for p in ('connacht', 'leinster', 'munster', 'ulster')},
            'Geography': titled(m['map_name']), 'District': district, 'County': county,
            'Acres': acres, 'Population_1891': p1891, 'Population_1901': p1901, 'Population_1911': p1911,
            'Change_1891_1911_pct': change(p1891, p1911), 'People_per_km2': round(p1911 / (acres * SQ_KM), 1) if acres else None,
            **faiths, **{f'{name}_pct': share(faiths[name], p1911) for name in ('Catholic', 'ChurchOfIreland', 'Presbyterian')},
            'Aged_9_and_over': aged, 'Cannot_read_or_write': illiterate, 'Cannot_read_or_write_pct': share(illiterate, aged),
            'One_room_homes': homes, 'People_in_one_room_homes': people, 'People_in_one_room_homes_pct': share(people, p1911)})
    assert sum(r['Population_1911'] for r in rows) == 4390219
    write_csv('ireland-1911-ded.csv', rows)
    print('  no 1891 population:', sum(r['Population_1891'] is None for r in rows), '; no acres:', [r['Geography'] for r in rows if not r['Acres']])


if __name__ == '__main__':
    main()
