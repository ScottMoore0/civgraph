"""Shared by the history_*.py scripts: read a CSO PxStat table (JSON-stat) and write a CSV.

The held copies of the CSO tables are the PxStat mirror (CC BY 4.0, CSO); CSO_PXSTAT_DIR names its folder.
"""
import csv
import itertools
import json
import math
import os
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
DERIVED = REPO / 'data/census/derived'
PXSTAT = Path(os.environ.get('CSO_PXSTAT_DIR', ''))


def cube(table):
    """{(code, code, ...): value} for a PxStat table, its dimension ids and {dimension: {code: label}}."""
    data = json.loads((PXSTAT / table[:3] / f'{table}.json').read_text(encoding='utf8'))
    data = data.get('dataset', data)
    labels, codes = {}, []
    for dim in data['id']:
        category = data['dimension'][dim]['category']
        order = category.get('index') or list(category['label'])
        order = order if isinstance(order, list) else sorted(order, key=order.get)
        codes.append(order)
        labels[dim] = {code: category['label'][code] for code in order}
    values = data['value']
    if isinstance(values, dict):
        values = [values.get(str(i)) for i in range(math.prod(data['size']))]
    return dict(zip(itertools.product(*codes), values)), data['id'], labels


def by_area(table, **fixed):
    """{area code: {statistic label: value}} with the dimensions in `fixed` held at a label; and {code: area label}.

    The area is the one dimension that is not the statistic, the census year or fixed.
    """
    values, dims, labels = cube(table)
    area = [d for d in dims if d != 'STATISTIC' and not d.startswith('TLIST') and d not in fixed]
    assert len(area) == 1, (table, area)
    at, stat = dims.index(area[0]), dims.index('STATISTIC')
    held = {dims.index(d): label for d, label in fixed.items()}
    out = {}
    for key, value in values.items():
        if all(labels[dims[i]][key[i]] == label for i, label in held.items()):
            out.setdefault(key[at], {})[labels['STATISTIC'][key[stat]]] = value
    return out, labels[area[0]]


def whole(value):
    """A count as an int; blank stays None."""
    return None if value is None or value == '' else int(round(float(value)))


def share(part, total, places=2):
    """part as a percentage of total, or None."""
    return None if part is None or not total else round(100 * part / total, places)


def change(before, after, places=1):
    """The percentage change from before to after, or None."""
    return None if not before or after is None else round(100 * (after - before) / before, places)


def write_csv(name, rows):
    DERIVED.mkdir(parents=True, exist_ok=True)
    with open(DERIVED / name, 'w', encoding='utf8', newline='') as f:
        out = csv.DictWriter(f, list(rows[0]), lineterminator='\n')
        out.writeheader()
        out.writerows({k: '' if v is None else v for k, v in row.items()} for row in rows)
    print(f'{name}: {len(rows)} rows, {(DERIVED / name).stat().st_size / 1024:.0f} KB')
