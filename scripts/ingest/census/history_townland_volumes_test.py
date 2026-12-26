"""python -m unittest history_townland_volumes_test (from this folder)"""
import unittest

import history_townland_volumes as V


def place(i, name, parish, acres=(), **figures):
    return {'id': i, 'name': name, 'parish': parish, 'figures': figures, 'acres': list(acres), 'map': 0}


def row(label, acres=None, sure=1.0, **v):
    return {'page': 1, 'y': 0, 'n': 9, 'label': label, 'v': {m: [x, sure] for m, x in v.items()}, 'acres': [acres, 1.0] if acres else None}


class WhoseLine(unittest.TestCase):
    PLACES = {g['id']: g for g in (place('1', 'Aghalateeve', 'Kilbegnet', (434,), p1841=253, p1851=129, h1841=49), place('2', 'Ballyfinegan', 'Kilbegnet', (120,)),
                                   place('3', 'Boggauns', 'Kilbegnet', (416,), p1841=56, p1851=47, h1841=10), place('4', 'Ballyfinegan', 'Ballynakill', (77,)))}

    def test_a_line_by_its_figures_then_its_neighbour_by_name_parish_and_acres(self):
        rows = [row('Aghalateeve, .', p1841=253, p1851=129, h1841=49), row('Ballyfincgan, .', 120, p1841=20, p1851=20, h1841=4), row('Boggauns', p1841=56, p1851=47, h1841=10)]
        whose = V.by_figures(rows, self.PLACES)
        self.assertEqual(whose, {0: '1', 2: '3'})
        self.assertEqual(V.by_name(rows, whose, self.PLACES), {1: '2'})

    def test_other_acres_or_a_total_between_leave_it(self):
        rows = [row('Aghalateeve', p1841=253, p1851=129, h1841=49), row('Ballyfinegan', 300, p1841=20)]
        self.assertEqual(V.by_name(rows, V.by_figures(rows, self.PLACES), self.PLACES), {})
        rows = [rows[0], row('Total, .', p1841=900), row('Ballyfinegan', 120, p1841=20)]
        self.assertEqual(V.by_name(rows, V.by_figures(rows, self.PLACES), self.PLACES), {})

    def test_a_column_of_a_page_that_was_cut_wrongly_is_left_out(self):
        places = {str(i): {'figures': {'p1861': 50 + i, 'h1861': i}} for i in range(1, 6)}
        lines = {str(i): {'page': 1, 'label': 'X', 'first': {'p1861': 50 + i, 'h1861': 90 + i}, 'second': {'h1861': 90 + i}} for i in range(1, 6)}
        out, gone = V.without_misplaced_columns({'1861': lines}, places)
        self.assertEqual((gone, out['1861']['1']['first'], out['1861']['1']['second']), ([('1861', 1, 'h1861')], {'p1861': 51}, {}))
        self.assertEqual(V.without_misplaced_columns({'1861': lines, '1871': lines}, places)[1], [])
        lines['1']['first']['h1861'], lines['2']['first']['h1861'], lines['3']['first']['h1861'] = 1, 2, 3
        self.assertEqual(V.without_misplaced_columns({'1861': lines}, places)[1], [])

    def test_a_total_is_no_townland(self):
        self.assertEqual(V.by_figures([row('Total, .', p1841=253, p1851=129, h1841=49)], self.PLACES), {})


class WhatItSays(unittest.TestCase):
    def test_men_and_women_that_do_not_add_up_leave_the_people_out(self):
        self.assertEqual(V.line('1861', row('X', p1861=38, m1861=20, f1861=13))['first'], {})
        self.assertEqual(V.line('1861', row('X', p1861=38, m1861=20, f1861=18)), {'page': 1, 'label': 'X', 'first': {'p1861': 38}, 'second': {'p1861': 38}})

    def test_an_unsure_figure_counts_only_with_the_text(self):
        r = row('X', sure=.5, p1841=38, p1851=12)
        r['text'] = {'p1841': 38, 'p1851': 72}
        self.assertEqual(V.line('1871', r), {'page': 1, 'label': 'X', 'first': {'p1841': 38}, 'second': {'p1841': 38}})

    def test_the_other_reading_is_kept_where_it_differs(self):
        r = {**row('X', p1851=38), 'text': {'p1851': 33}}
        self.assertEqual(V.line('1861', r)['second'], {'p1851': 33})


if __name__ == '__main__':
    unittest.main()
