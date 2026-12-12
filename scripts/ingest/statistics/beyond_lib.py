"""Readers for the held NISRA data portal tables and CSO PxStat cubes, and the CSV writer."""
import csv
import gzip
import json
import re
from pathlib import Path


class PxCube:
    """One PxStat cube as the CSO's API gave it (JSON-stat 2.0), read by code."""

    def __init__(self, matrix, folder):
        self.matrix = matrix
        path = Path(folder) / matrix[:3] / f'{matrix}.json'
        self.data = json.loads(path.read_text(encoding='utf8'))
        self.ids = self.data['id']
        self.index = {}
        for dim in self.ids:
            category = self.data['dimension'][dim]['category']
            codes = category.get('index') or list(category['label'])
            if isinstance(codes, dict):
                codes = sorted(codes, key=codes.get)
            self.index[dim] = {code: i for i, code in enumerate(codes)}

    def dimension(self, label):
        for dim in self.ids:
            if self.data['dimension'][dim]['label'].strip().lower() == label.lower() or dim == label:
                return dim
        raise KeyError(f'{self.matrix}: no dimension {label}')

    def codes(self, dim):
        return list(self.index[dim])

    def label(self, dim, code):
        return self.data['dimension'][dim]['category']['label'][code]

    def code(self, dim, label):
        found = [c for c in self.index[dim] if self.label(dim, c).strip() == label]
        if len(found) != 1:
            raise KeyError(f'{self.matrix}: {len(found)} codes are labelled {label!r} in {dim}')
        return found[0]

    def value(self, chosen):
        """The figure for one code of every dimension; a dimension with one code may be left out."""
        position = 0
        for dim in self.ids:
            codes = self.index[dim]
            code = chosen.get(dim, next(iter(codes)) if len(codes) == 1 else None)
            position = position * len(codes) + codes[code]
        values = self.data['value']
        return values[position] if isinstance(values, list) else values.get(str(position))

    def pick(self, labels):
        """{area code: figure} over the one dimension given as None; the others by their labels."""
        chosen, area = {}, None
        for name, label in labels.items():
            dim = self.dimension(name)
            if label is None:
                area = dim
            else:
                chosen[dim] = self.code(dim, label)
        return {code: self.value({**chosen, area: code}) for code in self.codes(area)}, area


def portal_rows(table, folder):
    """The rows of one cleaned NISRA data portal table, or of one as the portal gives it (<table>.csv, PxStat CSV)."""
    raw = Path(folder) / f'{table}.csv'
    if raw.exists():
        yield from pxstat_rows(raw)
        return
    with gzip.open(Path(folder) / f'{table}.csv.gz', 'rt', encoding='utf-8-sig', newline='') as file:
        yield from csv.DictReader(file)


def pxstat_rows(path):
    """A PxStat CSV (STATISTIC, its label, the time code and label, (code, label) a dimension, UNIT, VALUE) in the
    cleaned tables' columns: the dimension whose codes are area codes as Geography Code and Label, the others
    under their labels' headers, then Time, Statistic, Unit and Value."""
    with open(path, encoding='utf-8-sig', newline='') as file:
        rows = list(csv.reader(file))
    header, body = rows[0], rows[1:]
    pairs = list(range(4, len(header) - 2, 2))
    areas = [i for i in pairs if all(re.match(r'^[NKEWS]\d{8}$', row[i]) for row in body)][:1]
    for row in body:
        out = {'Geography Code': row[areas[0]] if areas else '', 'Geography Label': row[areas[0] + 1] if areas else '', 'Time': row[3]}
        out.update({header[i + 1]: row[i + 1] for i in pairs if i not in areas})
        out.update({'Statistic': row[1], 'Unit': row[-2], 'Value': row[-1]})
        yield out


def portal_pick(table, folder, **where):
    """{area: figure} from a portal table. `area` names the area column; the rest are column=value,
    with _ for a space in a column name; `period` is the Time column."""
    area = where.pop('area')
    wanted = {'Time': where.pop('period'), **{k.replace('_', ' '): v for k, v in where.items()}}
    out = {}
    for row in portal_rows(table, folder):
        if all(row[k] == v for k, v in wanted.items()):
            key = row[area].strip()
            if key in out:
                raise ValueError(f'{table}: two figures for {key} ({wanted})')
            out[key] = float(row['Value']) if row['Value'] not in ('', '..') else None
    if not out:
        raise ValueError(f'{table}: no rows for {wanted}')
    return out
