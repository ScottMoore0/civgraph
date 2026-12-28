"""The counts behind the "Most common" maps: one complete set of categories a census and area type.

counts(grouping, place, census, area) reads a set of category_sets.py from the census files and
returns Found, or None where the census offices publish no such table for those areas. A figure is
the office's own or a sum of its own. A blank is never nought by itself: an area with any blank
category has no figure, and neither has one whose categories do not add up to the total its table
prints. NISRA's 2001 tables print a dash for nobody: it is read as nought only where the area's other
categories already make up the printed total and the table prints no percentage above nought for it
(KS15 does for 116 output areas, whose dash hides a few people: they are left out).
"""
import re
from dataclasses import dataclass, field

import pandas as pd

import build_ni_stats as ni
from category_sets import SETS
from ni_stats_commissioned import ELSEWHERE, commissioned_table
from ni_stats_sources import flexible_table, key_percentages, key_statistics, later_table, main_statistics

# Main Statistics serve these; the Flexible Table Builder the rest, unless the set says 'every'.
MAIN_AREAS = ('lgd', 'ward', 'settlement')


@dataclass
class Found:
    table: str
    kind: str
    of: str
    counts: pd.DataFrame          # a column a category, in the table's order
    total: pd.Series              # the shares are of this: those who answered in the Republic
    missing: pd.Series | None = None   # "not stated", where it is left out of the shares
    printed: bool = True          # whether the table prints a total to compare with
    unequal: list = field(default_factory=list)  # areas whose categories do not add up to it
    blank: list = field(default_factory=list)    # areas with a blank category
    proven: list = field(default_factory=list)   # areas whose blank is nought: the rest make up the printed total

    @property
    def usable(self):
        return ~self.counts.index.isin([*self.unequal, *self.blank]) & (self.total > 0).to_numpy(bool, na_value=False)


def ni_columns(frame, wanted, total):
    """The figures of a set, a column a category. Each pattern must match one of the frame's columns ("+": one or
    more, added up), and no column may serve two categories."""
    parts = {}
    for key, pattern in wanted.items():
        parts[key] = [c for c in frame.columns[1:] if c != total and re.search(pattern.lstrip('+'), c)]
        assert len(parts[key]) == 1 or parts[key] and pattern.startswith('+'), (key, pattern, parts[key], list(frame.columns[1:]))
    used = [c for names in parts.values() for c in names]
    assert len(set(used)) == len(used), used
    return pd.DataFrame({key: frame[names].sum(axis=1, skipna=False) for key, names in parts.items()}), used


def checked(found, total, percentages=None):
    """Marks the areas that cannot be used, and gives the figures of the rest."""
    if found.printed and found.missing is None:
        proven = found.counts.isna().any(axis=1) & found.counts.sum(axis=1).eq(total).fillna(False).astype(bool) & (total > 0).fillna(False).astype(bool)
        if percentages is not None:
            proven &= ~(found.counts.isna() & (percentages.reindex(found.counts.index) > 0)).any(axis=1)
        found.counts[proven] = found.counts[proven].fillna(0)
        found.proven = list(found.counts.index[proven])
    complete = found.counts.notna().all(axis=1) & total.notna()
    found.blank = list(found.counts.index[~complete])
    summed = found.counts.sum(axis=1) + (0 if found.missing is None else found.missing)
    found.unequal = list(found.counts.index[complete & (summed != total)])
    return found


def printed_ni(frame, wanted, table, kind, of, percentages=None):
    total = frame.columns[1]
    figures = ni_columns(frame, wanted, total)[0]
    shown = percentages() if percentages and figures.isna().any(axis=None) else None
    shown = None if shown is None or len(shown.columns) == 1 else ni_columns(shown, wanted, None)[0]
    return checked(Found(table, kind, of, figures, frame[total]), frame[total], shown)


def summed_ni(frame, table, kind, of):
    """A table without a total: the total is the sum of all its categories."""
    total = frame.sum(axis=1, skipna=False)
    return checked(Found(table, kind, of, frame, total, printed=False), total)


def whole_ni(frame, wanted, table, kind, of):
    """A table with no total, every one of whose columns is a category."""
    figures, used = ni_columns(frame, wanted, None)
    assert set(used) == set(frame.columns[1:]), (table, set(frame.columns[1:]) - set(used))
    return summed_ni(figures, table, kind, of)


def ni_counts(source, of, year, area):
    of = source.get('of', of)
    if year < 2021:
        if area in source.get('ct', {}):
            table, wanted = source['ct'][area]
            return whole_ni(later_table(table, table), wanted, table, 'ct', of)
        table, wanted = source['ks']
        if area in ni.LATER_AREAS or area == 'dea' and year == 2001 and table in ni.MISALIGNED:
            return None
        frame = key_statistics(year, table, area)
        return None if frame is None else printed_ni(frame, wanted, table.upper(), 'ks', of, lambda: key_percentages(year, table, area))
    if area == 'nra':
        if 'nra' not in source:
            return None
        table, wanted = source['nra']
        frame = commissioned_table(table, table)
        return whole_ni(frame[frame.index != ELSEWHERE], wanted, table, 'commissioned', of)
    if 'ms' in source and (area in source.get('main', MAIN_AREAS) or source.get('every')):
        table, wanted = source['ms']
        frame = main_statistics(table, area)
        return None if frame is None else printed_ni(frame, wanted, f'MS-{table.upper()}', 'ms', of)
    wanted = source.get('dz', source.get('ftb')) if area == 'dz' else source.get('ftb')
    if wanted is None or area not in ('lgd', 'dea', 'sdz', 'dz'):
        return None
    dataset, variable, ids, first = (*wanted, 1)[:4]
    frame, ids = flexible_table(dataset, variable, area), ids.split()
    codes = [str(n) for n in range(first, first + len(ids))]
    assert sorted(frame.columns) == sorted(codes), (variable, list(frame.columns), codes)
    return summed_ni(frame[codes].set_axis(ids, axis=1), f'Flexible Table Builder, {variable}', 'ftb', of)


def column(frame, names):
    return frame[names if isinstance(names, list) else [names]].sum(axis=1, skipna=False)


def roi_counts(source, of, frame):
    """`frame` is build_roi_saps.load()'s for the census and area type."""
    table, wanted, total, missing = source
    counts = pd.DataFrame({key: column(frame, names) for key, names in wanted.items()})
    if total is None:
        return summed_ni(counts, table, 'saps', of)
    away = column(frame, missing) if missing else None
    printed = column(frame, total)
    found = checked(Found(table, 'saps', of, counts, printed if away is None else printed - away, away), printed)
    return found


def leaders(row):
    """The categories with the largest count: more than one is an exact tie."""
    most = row.max()
    return [key for key, value in row.items() if value == most] if most > 0 else []


def counts(grouping, place, year, area, republic=None):
    spec = SETS[grouping]
    source = spec.get(place, {}).get(year)
    if source is None:
        return None
    if place == 'ni':
        return ni_counts(source, spec['of'], year, area)
    return roi_counts(source, spec.get('roiOf', spec['of']), republic[(str(year), area)])
