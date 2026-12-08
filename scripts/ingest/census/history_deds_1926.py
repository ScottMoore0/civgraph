"""Census of Saorstát Éireann 1926 by district electoral division: data/census/derived/roi-1926-ded.csv.

From the CSO's HCA25 (population 1911 and 1926), HCA29 (religion) and HCA32 (Irish speakers 1911 and 1926), joined to
eds-1926 by ded-1926-map-join.csv (history_ded_join.py). One row a CSO_ID: where the map gives two DEDs one
CSO_ID, the row is the two together.
"""
from history_deds_1911 import map_join, place_of, titled
from history_lib import by_area, change, share, whole, write_csv

RELIGIONS = {'Catholic': 'Roman Catholic', 'ChurchOfIreland': 'Protestant Episcopalians', 'Presbyterian': 'Presbyterians',
             'Methodist': 'Methodist', 'OtherReligion': 'Other Denominations'}
# HCA29 has the figures of each pair the wrong way round: its populations are the other's in HCA25 and HCA32.
EXCHANGED = [('Cloghan DED, Stranorlar', 'Cloghard DED, Stranorlar'), ('Kilmallock DED, Enniscorthy', 'Killoughrum DED, Enniscorthy')]
# HCA25 also has these two's 1911 populations the wrong way round: the 1911 census (HCA04 and its printed Table VI) has
# 644 in Enniskeen and 664 in Lisagoan, and neither boundary had moved.
POPULATION_1911 = {'CN04005': (664, 644), 'CN04008': (644, 664)}


def main():
    base, labels = by_area('HCA25')
    for code, (wrong, right) in POPULATION_1911.items():
        assert base[code]['Population in 1911'] == wrong, code
        base[code]['Population in 1911'] = right
    belief, irish = by_area('HCA29')[0], by_area('HCA32')[0]
    for pair in EXCHANGED:
        a, b = (next(c for c, label in labels.items() if label.startswith(name)) for name in pair)
        belief[a], belief[b] = belief[b], belief[a]
    groups = {}
    for m in map_join(1926):
        groups.setdefault(m['cso_id'], []).append(m)
    rows = []
    for cso_id, members in groups.items():
        codes = list(dict.fromkeys(m['code'] for m in members))

        def total(table, column):
            values = [whole(table[c][column]) for c in codes]
            return None if None in values else sum(values)
        p1911, p1926 = total(base, 'Population in 1911'), total(base, 'Population in 1926')
        faiths = {name: total(belief, column) for name, column in RELIGIONS.items()}
        assert sum(faiths.values()) == total(belief, 'Population in 1926') == total(irish, 'Total Population 1926') == p1926, codes
        i1911, i1926 = total(irish, 'Total Irish Speakers 1911'), total(irish, 'Total Irish Speakers 1926')
        s1911, s1926 = share(i1911, p1911), share(i1926, p1926)
        places = list(dict.fromkeys(place_of(labels[c]) for c in codes))
        name = 'Wicklow Urban' if codes == ['WW03001'] else ' and '.join(titled(m['map_name']) for m in members) + (' together' if len(codes) > 1 else '')
        rows.append({
            'CSO_ID': cso_id, 'DED': ' '.join(codes), 'Geography': name, 'District': ' and '.join(d for d, _ in places), 'County': places[0][1],
            'Population_1911': p1911, 'Population_1926': p1926, 'Change_1911_1926_pct': change(p1911, p1926),
            **faiths, **{f'{f}_pct': share(faiths[f], p1926) for f in ('Catholic', 'ChurchOfIreland', 'Presbyterian')},
            'Irish_speakers_1911': i1911, 'Irish_speakers_1926': i1926, 'Irish_speakers_1911_pct': s1911, 'Irish_speakers_1926_pct': s1926,
            'Irish_speakers_change_points': None if s1911 is None else round(s1926 - s1911, 1)})
    assert [sum(r[c] for r in rows) for c in ('Population_1911', 'Population_1926', 'Irish_speakers_1926')] == [3139688, 2971992, 543511]
    write_csv('roi-1926-ded.csv', rows)
    print('  two DEDs in one row:', [r['Geography'] for r in rows if ' ' in r['DED']])
    print('  no Irish speakers for 1911:', [r['Geography'] for r in rows if r['Irish_speakers_1911'] is None])


if __name__ == '__main__':
    main()
