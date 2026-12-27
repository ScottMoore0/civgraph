"""Census of Saorstát Éireann 1926 by district electoral division: density and women from print, ages counted from the returns.

Totals only: never a person, a return, a household or a name. Reads the CSO's HCA25 (CSO_PXSTAT_DIR) and the totals made
privately from the National Archives' returns (CIVGRAPH_CENSUS_1926_DIR: totals-1926-ded.csv, one row a division), and writes
  data/census/derived/roi-1926-ded-ages-all-2026-12-26.csv   one row a feature of eds-1926, joined by its row in its province's map
  data/database/data-entries/history-1926.json           the statistics (then npm run build:owner-notes, build:data-entries)

People, males, females and acres are the printed figures: a count from the returns never replaces one. Only ages, which print
does not give by division, are counted. They are blank only where the count is more than 10% from the printed population or
fewer than 85% of people can be counted; a small number is shown (the owner, 26 December 2026). TOGETHER names the divisions the Archives file with each other, which share one figure (Shown_with).

The Archives' copy lacks 4% of ages, children's most of all, and an age that the form contradicts (a wife of 4, a child of 71
whose parents' being alive was asked only of under-15s) is a misreading and is not used. Where there is no age, the other
answers say whether the person is under 15: yes for one who answered the parents question and gave no work; no for the
married, widowed, a head, wife or parent, and for one who gave work. Each was right for 97% or more of the people whose age is
known. The rest (1%) are left out. Aged 65 and over needs an age, so its share is of the people whose age is known.
"""
import csv
import json
import os
from pathlib import Path

from history_deds_1911 import SQ_KM, map_join, place_of, titled
from history_entries import CC_BY, DED_1926, entry
from history_lib import REPO, by_area, share, whole, write_csv

TABLE = 'roi-1926-ded-ages-all-2026-12-26.csv'
OUT_ENTRIES = REPO / 'data/database/data-entries/history-1926.json'
PROVINCES = ('connacht', 'leinster', 'munster', 'ulster')
TOGETHER = [('CK09001', 'CK16025'), ('TP10001', 'TP10002'), ('KK01001', 'KK06011'), ('CN08005', 'CN08006'), ('DB06001', 'DB10007'), ('WD06001', 'WD06005')]
BANDS = ('0_4', '5_9', '10_14', '15_24', '25_34', '35_44', '45_54', '55_64', '65_74', '75_up')
NEAR, ANSWERED = 0.10, 0.85


def near(people, population):
    """Whether a count from the returns is close enough to print to be shown."""
    return abs(people - population) <= NEAR * population


def ages(counted, printed):
    """(under 15, people known to be under 15 or not, 65 and over, people whose age is known) of one figure's divisions, None where it is not shown."""
    people, population = sum(whole(r['people']) for r in counted), sum(printed)
    if not near(people, population):
        return None, None, None, None
    bands = [sum(whole(r[f'age_{b}']) for r in counted) for b in BANDS]
    young, grown = (sum(whole(r[c]) for r in counted) for c in ('under_15_no_age', 'over_15_no_age'))
    known = sum(bands)
    return *shown(sum(bands[:3]) + young, known + young + grown, people), *shown(sum(bands[8:]), known, people)


def shown(count, base, people):
    """(count, base), or neither where too few of the people are in the base."""
    return (count, base) if base >= ANSWERED * people else (None, None)


def divisions(folder):
    base, labels = by_area('HCA25')
    joined = {m['code']: m for m in map_join(1926)}
    with open(folder / 'totals-1926-ded.csv', encoding='utf8') as f:
        counted = {r['ded_code']: r for r in csv.DictReader(f)}
    names = {c: 'Wicklow Urban' if c == 'WW03001' else titled(m['map_name']) for c, m in joined.items()}
    group = {code: pair for pair in TOGETHER for code in pair}
    out = []
    for code, m in joined.items():
        people, males, females, acres = (whole(base[code][c]) for c in ('Population in 1926', 'Male Population', 'Female Population', 'Area, Acres'))
        assert males + females == people, code
        # The census gives Arklow's and Ennis's areas for the town alone.
        measured = not acres
        acres = acres or round(float(m['map_acres']))
        shown_as = group.get(code, (code,))
        young, placed, old, known = ages([counted[c] for c in shown_as if c in counted], [whole(base[c]['Population in 1926']) for c in shown_as])
        district, county = place_of(labels[code])
        out.append({
            'DED': code, **{f'fid_{p}': m['fid'] if m['province'] == p else None for p in PROVINCES}, 'Geography': names[code], 'District': district, 'County': county,
            'Population_1926': people, 'Males_1926': males, 'Females_1926': females, 'Females_pct_1926': share(females, people),
            'Acres': acres, 'Area_from': 'Map' if measured else 'Census', 'People_per_km2': round(people / (acres * SQ_KM), 1),
            'Shown_with_1926': ' and '.join(names[c] for c in shown_as) if len(shown_as) > 1 and (placed or known) else None,
            'Under_15_1926': young, 'Under_15_or_not_1926': placed, 'Under_15_pct_1926': share(young, placed), 'Aged_65_and_over_1926': old, 'Age_answered_1926': known, 'Aged_65_and_over_pct_1926': share(old, known)})
    assert len(out) == 3048 and [sum(r[c] for r in out) for c in ('Population_1926', 'Males_1926', 'Females_1926')] == [2971992, 1506889, 1465103]
    return out


# ---- The statistics -------------------------------------------------------------------------------------------

CSV = {**DED_1926, 'csv': f'data/census/derived/{TABLE}', 'year': 1926}
PRINT = {'title': 'CSO, Historical Censuses of Population, population and area (HCA25)', 'url': 'https://data.cso.ie/table/HCA25', 'licence': CC_BY}
RETURNS = {'title': 'The National Archives, Ireland, 1926 census. Totals calculated by Civgraph', 'url': 'https://nationalarchives.ie/collections/search-the-1926-census/', 'licence': CC_BY}
# The statement the Archives ask for, in their words, with the page of their permission.
STATEMENT = {'label': 'The National Archives, Ireland, permission to reuse the 1926 census', 'url': 'https://nationalarchives.ie/search-the-1926-census-2/permission-to-reuse-census-1926/',
             'note': 'This work includes content from records of the 1926 Census of Ireland, made available by the National Archives of Ireland under the Creative Commons Attribution 4.0 International (CC BY 4.0) licence. Please see further: https://nationalarchives.ie/collections/search-the-1926-census/'}
WORDS = ['ded', 'irish free state', '1926']


def statistics(rows):
    """The words a reader sees are the 1911 maps', with the year changed; what is new is a draft in data/owner-wording.json."""
    def aged(slug, name, column, base, counted, words, topic, breaks, **rest):
        return entry(
            f'roi-1926-{slug}-returns-ded', f'{name} 1926 (by District Electoral Division)', value=f'{column}_pct_1926', label=f'{name.removeprefix("People ").capitalize()} (%)',
            columns=['District', 'County', f'{column}_1926', base, 'Shown_with_1926', f'{column}_pct_1926'], keywords=[*words, *WORDS, 'national archives'], source=RETURNS, references=[STATEMENT],
            **{**CSV, 'provider': 'The National Archives, Ireland'}, topic=topic, topicLabel=f'{name} (early censuses)', theme='age', unit='percent', ramp='viridis', domain=[0, 100], breaks=breaks,
            numeratorColumn=f'{column}_1926', denominator={'column': base, 'label': counted}, noFigureNote='', **rest)
    blank = lambda column: ['blank', f'{sum(r[column] in (None, "") for r in rows)} of {len(rows):,} divisions']
    unknown = sum(int(r['Population_1926']) - int(r['Age_answered_1926']) for r in rows if r['Aged_65_and_over_pct_1926'] not in (None, ''))
    return [
        entry('roi-1926-population-density-ded', 'Population density 1926 (by District Electoral Division)', value='People_per_km2', label='People per km²',
              columns=['District', 'County', 'Population_1926', 'Acres', 'People_per_km2'], keywords=['population density', *WORDS], source=PRINT, **CSV, table='HCA25',
              topic='population-density-historic', topicLabel='Population density per km² (early censuses)', theme='population', unit='density', ramp='viridis', domain=[0.5, 50000], breaks=[15, 25, 35, 50, 100, 1000, 10000]),
        entry('roi-1926-female-share-ded', 'Female population share 1926 (by District Electoral Division)', value='Females_pct_1926', label='Female (%)',
              columns=['District', 'County', 'Males_1926', 'Females_1926', 'Population_1926', 'Females_pct_1926'], keywords=['female population share', 'women', 'sex', *WORDS], source=PRINT, **CSV, table='HCA25',
              topic='female-share-historic', topicLabel='Female population share (1926)', theme='population', unit='percent', ramp='viridis', domain=[20, 65], breaks=[44, 46, 47.5, 49, 50, 52],
              numeratorColumn='Females_1926', denominator={'column': 'Population_1926', 'label': 'people'}),
        aged('under-15', 'People aged under 15', 'Under_15', 'Under_15_or_not_1926', 'people known to be under 15 or not', ['age', 'children'], 'under-15-historic', [23, 26, 28, 30, 32, 35],
             legendNote='Divisions are blank where the returns do not match the printed population, and some share one figure.',
             # The mean difference from the county figures of the printed census (w69-1926-all, 26 Dec 2026).
             noteFields=[blank('Under_15_pct_1926'), ['againstPrinted', '0.27 points lower on average']]),
        aged('aged-65', 'People aged 65 and over', 'Aged_65_and_over', 'Age_answered_1926', 'people whose age is known', ['age', 'older people'], 'aged-65-historic', [4, 6, 8, 10, 12, 15],
             noteFields=[blank('Aged_65_and_over_pct_1926'), ['ageNotKnown', f'{unknown:,} people']]),
    ]


if __name__ == '__main__':
    rows = divisions(Path(os.environ['CIVGRAPH_CENSUS_1926_DIR']))
    write_csv(TABLE, rows)
    print('  no share under 15:', sum(r['Under_15_pct_1926'] is None for r in rows), '| none 65 and over:', sum(r['Aged_65_and_over_pct_1926'] is None for r in rows), '| neither:', sum(r['Under_15_or_not_1926'] is None and r['Age_answered_1926'] is None for r in rows))
    made = statistics(rows)
    OUT_ENTRIES.write_text(json.dumps({'dataEntries': made}, ensure_ascii=False, indent=1) + '\n', encoding='utf8', newline='\n')
    print(f'{OUT_ENTRIES.name}: {len(made)} statistics')
