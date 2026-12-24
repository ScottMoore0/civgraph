#!/usr/bin/env python3
"""Which printed lines are a townland's, and when a figure stands: cases from the books.
Usage: python scripts/ingest/census/history_townlands_test.py"""
import unittest

import history_townland_readings as readings
import history_townlands as T


def line(book, i, label, parish, area, people, page=1, y=100, ded='', val=None, passed=True):
    r = T.Row(book, {'page': page, 'y': y, 'label': label, 'parish': parish, 'ded': ded, 'values': people, 'kind': 'townland', 'arith': 'ok'},
              {'townland_id': i, 'match': 'exact'}, None, passed)
    r.area, r.area_ok, r.val, r.val_ok = area, area is not None, val, val is not None
    return r


def place(books, gaz, sizes):
    full = {i: {'id': i, 'name': n, 'parish': p, 'barony': '', 'lon': '0', 'lat': '0'} for i, (n, p) in gaz.items()}
    T.own_lines(books, full, sizes)
    return {b: [(r.label, r.id) for r in rows] for b, rows in books.items()}


class OwnLines(unittest.TestCase):
    def test_a_townland_in_two_parishes_is_the_sum_of_its_lines(self):
        a = line('1851', '1', 'Derryreel', 'Clondahorky', (786, 0, 37), {'p1841': 135, 'p1851': 126}, 21)
        b = line('1851', '1', 'Derryreel', 'Raymunterdoney', (738, 1, 16), {'p1841': 238, 'p1851': 242}, 29)
        place({'1851': [a, b]}, {'1': ('Derryreel', 'Clondahorky')}, {'1': 1532.4})
        self.assertEqual(T.total([r for r in (a, b) if r.id == '1'], 'p1841')[:2], (373, True))

    def test_one_line_of_such_a_townland_is_not_the_townland(self):
        a = line('1851', '1', 'Derryreel', 'Clondahorky', (786, 0, 37), {'p1841': 135, 'p1851': 126}, 21)
        b = line('1851', '1', 'Derryreel', 'Raymunterdoney', (738, 1, 16), {'p1841': 238, 'p1851': 242}, 29)
        c = line('1891', '1', 'Derryreel', 'Raymunterdoney', (738, 1, 16), {'p1851': 242, 'p1861': 185}, 47)
        place({'1851': [a, b], '1891': [c]}, {'1': ('Derryreel', 'Clondahorky')}, {'1': 1532.4})
        self.assertEqual(c.id, '')

    def test_a_neighbour_of_a_like_name_is_not_added(self):
        a = line('1911', '1', 'Crossdall', 'Tynan', (485, 2, 37), {'p1911': 108, 'p1901': 125, 'p1891': 137}, 24)
        b = line('1911', '1', 'Crosshane', 'Tynan', (466, 3, 39), {'p1911': 96, 'p1901': 108, 'p1891': 145}, 17)
        place({'1911': [a, b]}, {'1': ('Crossdall', 'Tynan')}, {'1': 484.4})
        self.assertEqual((a.id, b.id), ('1', ''))

    def test_two_townlands_of_one_name_keep_their_own_lines(self):
        a = line('1851', '1', 'Ballintlea', 'Kilnahue', (237, 3, 22), {'p1841': 44, 'p1851': 45}, 31)
        b = line('1851', '1', 'Ballintlea', 'Taghmon', (280, 1, 2), {'p1841': 38, 'p1851': 32}, 45)
        place({'1851': [a, b]}, {'1': ('Ballintlea', 'Kilnahue'), '2': ('Ballintlea', 'Taghmon')}, {'1': 238.2, '2': 280.9})
        self.assertEqual((a.id, b.id), ('1', '2'))

    def test_acres_that_cannot_be_the_townlands(self):
        a = line('1901', '1', 'Beladd', 'Borris', (118103, 0, 0), {'p1901': 564}, 5)
        place({'1901': [a]}, {'1': ('Beladd', 'Borris')}, {'1': 247.8})
        self.assertEqual(a.id, '')


    def test_the_people_of_a_bracket_of_lines(self):
        a = line('1901', '1', 'Coolyhane', 'Macroom', (2714, 3, 0), {'p1901': 3016, 'p1891': 3449, 'p1881': 3793}, 116)
        b = line('1891', '1', 'Coolyhane', 'Macroom', (288, 1, 1), {'p1891': 74, 'p1881': 72}, 147)
        a.reads = {'readM': {'area': ((2714, 3, 0), True), 'p1901': (3016, False)}}
        place({'1891': [b], '1901': [a]}, {'1': ('Coolyhane', 'Macroom')}, {'1': 287})
        self.assertEqual((a.id, b.id), ('', '1'))


class Figures(unittest.TestCase):
    def reads(self, program, **eyes):
        r = line('1891', '1', 'X', 'Y', None, {'p1861': program} if program is not None else {}, passed=False)
        r.reads = {k: {'p1861': (v, False)} for k, v in eyes.items()}
        return r.settle('p1861')[:2]

    def test_two_readings_that_agree_stand(self):
        self.assertEqual(self.reads(318, read=318), (318, True))
        self.assertEqual(self.reads(38, read=318, read2=318), (318, True))

    def test_one_reading_or_two_that_differ_do_not(self):
        self.assertEqual(self.reads(None, readM=12), (12, False))
        self.assertFalse(self.reads(38, read=318)[1])

    def test_a_total_does_not_outvote_a_second_reading(self):
        r = line('1891', '1', 'X', 'Y', None, {'p1861': 38}, passed=True)
        self.assertTrue(r.settle('p1861')[1])
        r.reads = {'read': {'p1861': (318, False)}}
        self.assertFalse(r.settle('p1861')[1])

    def test_a_figure_for_several_lines_is_no_townlands(self):
        c = readings.cells('1901', '12 0 0', '14 } 9', '} 20 0 0')
        self.assertEqual((c['p1881'], c['p1891'], c['p1901'], c['val'][1]), ((14, False), (None, True), (9, False), True))
        r = line('1901', '1', 'X', 'Y', None, {'p1891': 0})
        r.reads = {'readM': c}
        self.assertEqual(r.settle('p1891')[:2], (None, False))

    def test_a_valuation_run_together_is_taken_apart_by_the_other_books(self):
        self.assertEqual(readings.ran_together((18615, 0, 0), .5, 372), (186, 15, 0))
        self.assertIsNone(readings.ran_together((186, 0, 0), .5, 372))
        self.assertTrue(T.same_figure('val', (186, 15, 0), (18615, 0, 0)))

    def test_a_nought_between_people_is_withheld(self):
        p = {f'Population_{y}': v for y, v in zip(T.YEARS, (102, 78, 82, 0, 0, 0, 0, 35))}
        self.assertEqual(T.no_count(p, {}), [1871, 1881, 1891, 1901])
        p = {f'Population_{y}': v for y, v in zip(T.YEARS, (5, 0, 0, 0, 0, 0, 0, 0))}
        self.assertEqual(T.no_count(p, {}), [])


if __name__ == '__main__':
    unittest.main()
