#!/usr/bin/env python3
"""When a set of categories can be mapped, which of them leads, and a median from age groups.
Usage: python scripts/ingest/census/category_maps_test.py"""
import unittest

import pandas as pd

import build_average_maps as averages
import build_category_maps as maps
from category_counts import Found, checked


def found(rows, total, missing=None, printed=True):
    counts = pd.DataFrame(rows, columns=['Catholic', 'Presbyterian', 'ReligionNotStated'], dtype=float)
    base = pd.Series(total, dtype=float)
    return checked(Found('T', 'ks', 'people', counts, base if missing is None else base - pd.Series(missing), None if missing is None else pd.Series(missing), printed), base)


def drawn(f):
    names = pd.DataFrame({'Geography': [f'area {i}' for i in f.counts.index]}, index=f.counts.index)
    return maps.figures(f, 'religion', names)


class Sets(unittest.TestCase):
    def test_an_area_that_does_not_add_up_is_left_out_and_listed(self):
        f = found([[60, 30, 10], [60, 30, 10]], [100, 101])
        self.assertEqual(f.unequal, [1])
        out = drawn(f)
        self.assertEqual(out[maps.LEADER].tolist(), ['Catholic', ''])
        self.assertTrue(out.loc[1, [maps.SHARE, 'Catholic', maps.TOTAL]].isna().all())

    def test_a_blank_is_nought_only_where_the_rest_make_up_the_printed_total(self):
        f = found([[60, None, 40], [60, None, 30]], [100, 100])
        self.assertEqual((f.proven, f.blank), ([0], [1]))
        self.assertEqual(f.counts.loc[0, 'Presbyterian'], 0)
        # With no printed total nothing proves it.
        self.assertEqual(found([[60, None, 40]], [100], printed=False).blank, [0])

    def test_a_dash_with_a_printed_percentage_hides_people(self):
        counts = pd.DataFrame([[60, None, 40], [60, None, 40]], columns=['Catholic', 'Presbyterian', 'ReligionNotStated'], dtype=float)
        total = pd.Series([100, 100], dtype=float)
        percentages = pd.DataFrame([[60, 0, 40], [58.3, 2.9, 38.8]], columns=counts.columns)
        f = checked(Found('T', 'ks', 'people', counts, total), total, percentages)
        self.assertEqual((f.proven, f.blank), ([0], [1]))

    def test_not_stated_is_in_the_total_and_never_leads_and_a_tie_names_both(self):
        out = drawn(found([[20, 10, 70], [40, 40, 20]], [100, 100]))
        self.assertEqual(out[maps.LEADER].tolist(), ['Catholic', 'Catholic|Presbyterian'])
        self.assertEqual(out[maps.SHARE].tolist(), [20.0, 40.0])

    def test_nobody_has_no_answer(self):
        out = drawn(found([[0, 0, 0]], [0]))
        self.assertEqual((out.loc[0, maps.LEADER], pd.isna(out.loc[0, maps.SHARE])), ('', True))


class Medians(unittest.TestCase):
    def median(self, **people):
        counts = pd.DataFrame([[people.get(f'a{age}', 0) for age in (0, 1, 2, 20, 25, 85)]], columns=[0, 1, 2, 20, 25, 85], dtype=float)
        return averages.estimated_median(counts).iloc[0]

    def test_inside_a_band_the_people_are_evenly_spread(self):
        # 100 people from 20 to 24: the fiftieth is at 22.5, so 22 in completed years.
        self.assertEqual(self.median(a20=100), 22)
        self.assertEqual(self.median(a0=50, a1=0, a20=60), 20)

    def test_a_single_year_is_that_year(self):
        self.assertEqual(self.median(a0=10, a1=80, a20=10), 1)

    def test_nobody_a_blank_and_the_open_band_have_no_median(self):
        self.assertTrue(pd.isna(self.median()))
        self.assertTrue(pd.isna(self.median(a85=9, a0=1)))
        self.assertTrue(pd.isna(self.median(a20=float('nan'), a0=5)))


if __name__ == '__main__':
    unittest.main()
