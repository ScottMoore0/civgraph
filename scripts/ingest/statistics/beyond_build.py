"""Joining published figures to the boundary maps, and writing the CSVs and the part file."""
import csv
import json
import math
import re
import shutil
from pathlib import Path

from beyond_lib import EDITIONS, UPDATE_DATE, pxstat_url

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DERIVED = ROOT / 'data/census/derived'
PART = ROOT / 'data/database/data-entries/beyond.json'
KEYS = json.loads((HERE / 'area-keys.json').read_text(encoding='utf8'))

OGL = {'name': 'Open Government Licence v3.0', 'short': 'OGL v3.0', 'url': 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/'}
CCBY = {'name': 'Creative Commons Attribution 4.0 International', 'short': 'CC BY 4.0', 'url': 'https://creativecommons.org/licenses/by/4.0/'}

# area: (boundary map, area type)
AREAS = {
    'lgd': ('lgd-2012', 'LGD 2014'), 'dea': ('deas-2012', 'DEA 2014'), 'ward': ('wards-2012', 'Ward 2014'),
    'sdz': ('sdz-2021', 'Super Data Zone 2021'), 'dz': ('dz-2021', 'Data Zone 2021'),
    'lea': ('roi-lea-2019', 'Local Electoral Area 2019'), 'la': ('local-authorities-2024', 'County or city 2019'),
    'county': ('counties-ireland', 'County'), 'garda-division': ('roi-garda-divisions', 'Garda division'),
    'nuts3': ('nuts-3-2016-2021', 'NUTS 3 region'),
}
THEME_WORDS = {
    'population': 'population estimates', 'births-deaths': 'births and deaths', 'benefits': 'benefits',
    'house-prices': 'house prices', 'crime': 'recorded crime', 'health': 'health', 'schools': 'schools',
}
TOTAL_NAMES = {'northern ireland', 'ni', 'ireland', 'state', 'all', 'all counties', 'all local electoral areas', 'n92000002'}
UNPLACED_NAMES = {'unknown', 'unknown local electoral areas', 'unk'}
# How an area is shown, where the CSO's name reads better than the map's capitals.
NAMES = {}


def plain(name):
    return ' '.join(name.replace('ú', 'u').replace('Ú', 'U').replace('&', 'and').upper().split())


def resolver(area):
    """A published name or code -> the boundary map's key, or None."""
    areas = KEYS[AREAS[area][0]]['areas']
    by_name = {plain(name): key for key, name in areas.items()}

    def resolve(raw):
        if raw in areas:
            return raw
        name = plain(raw)
        if area == 'la':
            name = re.sub(r' (CITY AND COUNTY|COUNTY) COUNCIL$', '', name).replace('LAOGHAIRE RATHDOWN', 'LAOGHAIRE-RATHDOWN')
            name = next((name + tail for tail in ('', ' COUNTY COUNCIL', ' CITY AND COUNTY COUNCIL', ' COUNCIL') if name + tail in by_name), name)
        return by_name.get(name)
    return resolve


class Figures(dict):
    """{boundary key: figure}, with the published total and what the source could not place."""
    total = None
    unplaced = 0


def joined(area, raw, names=None, redrawn=0):
    """Published figures under the boundary map's own keys. Every area with a figure must join, but
    for the number the publisher has redrawn: those count as not placed."""
    resolve, out, left = resolver(area), Figures(), []
    for code, value in raw.items():
        label = (names or {}).get(code, code)
        if label.lower() in TOTAL_NAMES or code == '-':
            out.total = value
            continue
        if label.lower() in UNPLACED_NAMES:
            out.unplaced = value or 0
            continue
        key = resolve(code) or resolve(label)
        if key is None:
            # An area that no longer exists (Limerick City, ended 2014) is listed with no figure.
            if value is not None:
                left.append((label, value))
            continue
        if key in out:
            raise ValueError(f'{area}: {label} joins twice')
        out[key] = value
        if names and area in ('lea', 'la', 'county'):
            NAMES.setdefault((area, key), re.sub(r'^Co\. ', '', ' '.join(label.split())))
    if len(left) != redrawn:
        raise ValueError(f'{area}: no boundary for {left}')
    out.unplaced += sum(value for _, value in left)
    return out


def combine(function, *parts):
    """One figure an area from several; blank where any is blank."""
    out = Figures()
    for key in parts[0]:
        values = [p.get(key) for p in parts]
        out[key] = None if any(v is None for v in values) else function(*values)
    if all(p.total is not None for p in parts):
        out.total = function(*[p.total for p in parts])
    if function is add:
        out.unplaced = sum(p.unplaced for p in parts)
    return out


def add(*values):
    return sum(values)


def rate(per, places=1):
    return lambda count, base: round(per * count / base, places)


def rounded(figures, places=1):
    return combine(lambda v: round(v, places), figures)


def number(x):
    return int(x) if x == int(x) else round(x, 4)


def nice_limits(values, classes):
    """Round limits that share the areas out; one set for every year of a topic at an area type."""
    values = sorted(values)
    span = values[int(len(values) * 0.95)] - values[int(len(values) * 0.05)] or values[-1] - values[0]
    power = 10 ** math.floor(math.log10(span / classes))
    step = next(power * m for m in (0.5, 1, 2, 5, 10) if power * m * 3 >= span / classes)
    limits = []
    for i in range(1, classes):
        limit = number(round(values[int(len(values) * i / classes)] / step) * step)
        if values[0] < limit <= values[-1] and (not limits or limit > limits[-1]):
            limits.append(limit)
    return limits


def nice_domain(values):
    low, high = min(values), max(values)
    step = 10 ** math.floor(math.log10(high - low))
    step = step if (high - low) / step > 4 else step / 2
    return [number(math.floor(low / step) * step), number(math.ceil(high / step) * step)]


def text(value):
    if value is None:
        return ''
    return str(int(value)) if float(value).is_integer() else repr(round(value, 2))


# ---- when

def year(y, words=None):
    return {'id': str(y), 'year': int(y), 'text': words or str(y)}


def period(first, last, words, id_):
    return {'id': id_, 'period': f'{first}–{last}', 'text': words}


def financial(label):
    """2025/26"""
    return period(int(label[:4]), int(label[:4]) + 1, label, label.replace('/', '-'))


def topic(slug, label, theme, unit, column, value_label):
    return {'topic': slug, 'label': label, 'theme': theme, 'unit': unit, 'column': column, 'valueLabel': value_label}


class Builder:
    def __init__(self):
        self.tables, self.entries, self.values, self.checks = {}, [], {}, []
        # {matrix: 'april' | 'new' | 'revised'}: which copy of each CSO cube was read
        self.cube_editions = {}

    def updated_cubes(self, table, source):
        """The CSO cubes an entry names (its table and its source) that were read from the fetch of 9 Dec 2026."""
        named = re.findall(r'[A-Z][A-Z0-9]{2,}', f'{table} {source}')
        return [m for m in dict.fromkeys(named) if self.cube_editions.get(m, 'april') != 'april']

    def column(self, file, area, name, figures):
        columns = self.tables.setdefault(file, {'area': area, 'columns': {}})['columns']
        if columns.setdefault(name, dict(figures)) != dict(figures):
            raise ValueError(f'{file}: two meanings of {name}')
        return name

    def entry(self, t, area, when, figures, *, jurisdiction, provider, table, source, count=None, base=None, extra=None,
              note=None, missing=None, estimate=False, sums=True, edition=None, earlier=None):
        """One statistic. count is (column, figures); base is (column, figures, label). A figure from a later edition
        of a table goes in a CSV named for that edition (a published CSV is never replaced), and `earlier` is a
        reference to the edition it replaces."""
        geography, area_type = AREAS[area]
        entry_id = f"{jurisdiction}-{when['id']}-{t['topic']}-{area}"
        updated = self.updated_cubes(table, source) if provider == 'CSO' else []
        # A CSV with figures from the fetch of 9 Dec 2026, or from a later edition of a NISRA table, is a new file:
        # the one it replaces stays on R2.
        file = (f"beyond-{jurisdiction}-{t['theme']}-{area}-{when['id']}{f'-revised-{edition}' if edition else ''}"
                f"{f'.cso-{UPDATE_DATE}' if updated else ''}.csv")
        columns = ['Geography']
        for name, part in [*([base[:2]] if base else []), *([count] if count else []), *(extra or {}).items(), (t['column'], figures)]:
            columns.append(self.column(file, area, name, part))
        shown = [v for v in figures.values() if v is not None]
        blank = len(KEYS[geography]['areas']) - len(shown)
        if blank and not missing:
            raise ValueError(f'{entry_id}: {blank} areas have no figure and no note says why')
        if sums:
            for what, part in (('count', count and count[1]), ('base', base and base[1]), ('value', figures if t['unit'] == 'count' else None)):
                if part:
                    self.checks.append({'id': entry_id, 'part': what, 'areas': len(part), 'blank': sum(v is None for v in part.values()),
                                        'sum': round(sum(v for v in part.values() if v is not None), 1), 'unplaced': part.unplaced, 'published': part.total})
        host = 'nisra.gov.uk' if jurisdiction == 'ni' else 'cso.ie'
        entry = {
            'id': entry_id, 'type': 'data-entry', 'name': f"{t['label']} ({when['text']}, by {area_type})", 'slug': entry_id,
            'category': 'data-population', 'description': '', 'geography': geography, 'csv': f'data/census/derived/{file}',
            'joinKey': KEYS[geography]['joinKey'], 'csvKeyColumn': 'GeographyCode', 'areaNameColumn': 'Geography',
            'valueColumn': t['column'], 'valueLabel': t['valueLabel'],
            'ramp': 'plasma' if t['unit'] == 'change' else 'viridis', 'domain': nice_domain(shown), 'logarithmic': False, 'tableColumns': columns,
            'keywords': [THEME_WORDS[t['theme']], t['label'].lower(), when['text'], provider.lower(), area_type.lower()],
            'source': {'title': source, 'url': f"https://data.{host}/table/{table.split(',')[0]}", 'licence': OGL if jurisdiction == 'ni' else CCBY},
            'topic': t['topic'], 'topicLabel': t['label'], 'theme': t['theme'],
            **{k: when[k] for k in ('year', 'period') if k in when},
            'areaType': area_type, 'jurisdiction': jurisdiction, 'provider': provider, 'table': table, 'unit': t['unit'],
        }
        if updated:
            entry['references'] = [{'label': source, 'url': entry['source']['url'], 'note': f"Licence: {CCBY['name']}"}]
            for matrix in updated:
                edition = self.cube_editions[matrix]
                entry['references'].append({'label': f"CSO PxStat {matrix}, {EDITIONS[edition]['label']}", 'url': pxstat_url(matrix, edition),
                                            'note': 'The figures shown.'})
                if edition == 'revised':
                    entry['references'].append({'label': f"CSO PxStat {matrix}, earlier edition, {EDITIONS['april']['label']}",
                                                'url': pxstat_url(matrix, 'april')})
        if count:
            entry['numeratorColumn'] = count[0]
        if base:
            entry['denominator'] = {'column': base[0], 'label': base[2]}
        if note:
            entry['legendNote'] = note
        if blank:
            entry['noFigureNote'] = missing
        if estimate:
            entry['estimate'] = True
        if earlier:
            entry['references'] = [earlier]
        self.entries.append(entry)
        self.values.setdefault((t['topic'], area_type), []).append(shown)

    def write(self, copy=None):
        for (slug, area_type), uses in self.values.items():
            if len(uses) > 1:
                values = [v for shown in uses for v in shown]
                shared = {'domain': nice_domain(values), 'breaks': nice_limits(values, 6 if len(uses[0]) >= 60 else 5)}
                for entry in self.entries:
                    if (entry['topic'], entry['areaType']) == (slug, area_type):
                        entry.update(shared)
        DERIVED.mkdir(parents=True, exist_ok=True)
        for old in DERIVED.glob('beyond-*.csv'):
            old.unlink()
        for file, table in sorted(self.tables.items()):
            areas = KEYS[AREAS[table['area']][0]]['areas']
            columns = table['columns']
            with open(DERIVED / file, 'w', encoding='utf8', newline='') as out:
                writer = csv.writer(out, lineterminator='\n')
                writer.writerow(['GeographyCode', 'Geography', *columns])
                for key in sorted(areas):
                    if any(key in figures for figures in columns.values()):
                        writer.writerow([key, NAMES.get((table['area'], key)) or areas[key], *(text(figures.get(key)) for figures in columns.values())])
            if copy:
                copy.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(DERIVED / file, copy / file)
        PART.parent.mkdir(parents=True, exist_ok=True)
        PART.write_text(json.dumps({'dataEntries': self.entries}, indent=1, ensure_ascii=False) + '\n', encoding='utf8', newline='\n')
