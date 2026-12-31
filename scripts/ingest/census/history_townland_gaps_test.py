#!/usr/bin/env python3
"""The readings made to fill gaps, on their printed lines. Usage: python scripts/ingest/census/history_townland_gaps_test.py"""
import collections
import json
from pathlib import Path
import tempfile
import unittest

import history_townland_gaps as gaps
import history_townlands as T
from history_townlands_test import line

GAZ = {'1': {'name': 'Rathdrumin', 'parish': 'Rath'}, '2': {'name': 'Mallow', 'parish': 'Mallow'}}


def entry(**given):
    return {'book': '1891', 'page': 1, 'y': 100, 'label': 'Rathdrumin', 'id': '1', 'sheet': 's1', 'readings': [], 'in_note': [], **given}


class Gaps(unittest.TestCase):
    def take(self, books, *entries, then=None):
        n = collections.Counter()
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'Louth.json').write_text(json.dumps(entries), encoding='utf-8')
            gaps.take(folder, 'Louth', books, GAZ, n, T.Row.by_eye)
            for in_parts in then or ():
                gaps.lines_of_1881(folder, 'Louth', books.setdefault('1881', []), T.Row.by_eye, in_parts, n)
        return n

    def test_two_readings_alike_stand_and_one_does_not(self):
        for readings, stands in (([{'val': [12, 5, 0]}] * 2, True), ([{'val': [12, 5, 0]}], False), ([{'val': [12, 5, 0]}, {'val': [13, 5, 0]}], False)):
            r = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {'p1891': 7})
            self.take({'1891': [r]}, entry(readings=readings))
            self.assertEqual(r.settle('val')[1], stands)

    def test_a_figure_given_in_a_note_with_another_place_is_left_out(self):
        r = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {'p1891': 7})
        self.take({'1891': [r]}, entry(in_note=['p1891']))
        self.assertEqual(r.settle('p1891'), (None, False, 'joint'))

    def test_acres_under_a_letter_are_in_the_other_line(self):
        a, b = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {}), line('1891', '1', 'Rathdrumin', 'Rath', None, {}, y=300)
        self.take({'1891': [a, b]}, entry(y=300, in_note=['area']))
        self.assertEqual(b.reads, {})

    def test_a_line_found_to_be_the_townlands_takes_the_place_of_the_one_it_had(self):
        a, b = line('1891', '1', 'Rathdrum', 'Rath', (9, 0, 0), {}), line('1891', '', 'Rathdrumin', 'Rath', (40, 0, 0), {}, y=300)
        self.take({'1891': [a, b]}, entry(y=300, place='printed name and acres'))
        self.assertEqual((a.id, b.id, b.match), ('', '1', gaps.BY_HAND))

    def test_a_line_cut_a_row_out_gives_way_to_the_one_read_by_eye(self):
        a = line('1891', '1', 'Rathdrumin', 'Rath', (9, 0, 0), {'p1891': 99})
        books = {'1891': [a]}
        self.take(books, entry(new=True, instead=[a.y], readings=[{'p1891': 7}] * 2, place='printed name and acres'))
        self.assertEqual([(r.id, r.settle('p1891')[:2], r.town) for r in books['1891']], [('1', (7, True), False)])

    def test_a_figure_the_program_misread_gives_way_to_two_readings(self):
        for misread, stands in ((['area'], True), ([], False)):
            r = line('1891', '1', 'Rathdrumin', 'Rath', (46, 0, 0), {})
            r.area_ok = True
            self.take({'1891': [r]}, entry(readings=[{'area': [40, 0, 0]}] * 2, misread=misread))
            self.assertEqual(r.settle('area')[1], stands)

    def test_acres_the_book_misprints_or_nobody_can_make_out_are_shown_as_unclear(self):
        for mark in ('misprint', 'unsettled'):
            r = line('1901', '1', 'Rathdrumin', 'Rath', (342, 0, 0), {})
            self.take({'1901': [r]}, entry(book='1901', readings=[{'area': [342, 0, 0]}] * 2, **{mark: ['area']}))
            self.assertEqual(r.settle('area')[:2], ((342, 0, 0), False))

    def test_only_the_figures_the_program_has_otherwise_are_dropped(self):
        r = line('1891', '1', 'Rathdrumin', 'Rath', (46, 0, 0), {'p1881': 7, 'p1891': 1})
        self.take({'1891': [r]}, entry(readings=[{'p1881': 7, 'p1891': 11}], misread='where unlike'))
        self.assertEqual((r.settle('p1881')[:2], r.settle('p1891')[:2]), ((7, True), (11, False)))

    def test_a_figure_read_beside_its_name_stands_though_the_people_are_in_doubt(self):
        for partial, stands in ((False, True), (True, False)):
            r = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {'p1891': 7})
            self.take({'1891': [r]}, entry(readings=[{'val': [12, 5, 0]}] * 2, beside_name=['val']))
            r.doubt, r.partial = True, partial
            self.assertEqual((r.settle('val')[1], r.settle('p1891')[1]), (stands, False))

    def test_a_line_looked_at_anew_drops_every_earlier_reading(self):
        r = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {})
        r.reads['readM'] = r.reads['readM2'] = {'val': ((13, 5, 0), False)}
        self.take({'1891': [r]}, entry(readings=[{'val': [18, 5, 0]}] * 2, misread=['val'], anew=['val']))
        self.assertEqual(r.settle('val')[:2], ((18, 5, 0), True))

    def test_a_line_not_found_changes_nothing(self):
        r = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {})
        self.assertEqual(self.take({'1891': [r]}, entry(y=7, readings=[{'p1891': 3}]))['gaps: line not found'], 1)
        self.assertEqual(r.reads, {})

    def test_a_line_is_found_by_its_acres_where_the_page_gives_no_place(self):
        a, b = (line('1891', '1', 'Rathdrumin', 'Rath', area, {}, y=0) for area in ((40, 2, 0), (9, 0, 0)))
        self.take({'1891': [a, b]}, entry(y=0, acres=9, readings=[{'val': [12, 5, 0]}] * 2))
        self.assertEqual((a.reads, b.settle('val')[:2]), ({}, ((12, 5, 0), True)))

    def test_the_townlands_own_line_comes_before_the_same_line_read_again(self):
        a, b = (line('1891', i, 'Rathdrumin', 'Rath', (9, 0, 0), {}, y=0) for i in ('', '1'))
        self.take({'1891': [a, b]}, entry(y=0, acres=9, readings=[{'val': [12, 5, 0]}] * 2))
        self.assertEqual((a.reads, b.settle('val')[:2]), ({}, ((12, 5, 0), True)))

    def test_the_second_line_of_a_townland_in_two_parishes_leaves_the_first(self):
        for second, kept in ((True, '1'), (False, '')):
            a, b = line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {}), line('1891', '', 'Rathdrumin', 'Mallow', (9, 0, 0), {}, y=300)
            self.take({'1891': [a, b]}, entry(y=300, place='its printed name', second=second))
            self.assertEqual((a.id, b.id), (kept, '1'))

    def test_an_asterisk_in_the_book_of_1911_says_the_other_line_has_the_acres_and_the_value(self):
        for book, value in (('1911', 12.25), ('1901', None)):
            a, b = line(book, '1', 'Rathdrumin', 'Rath', (40, 0, 0), {}), line(book, '', 'Rathdrumin', 'Rathe', None, {}, y=300)
            self.take({book: [a, b]}, entry(book=book, readings=[{'val': [12, 5, 0]}] * 2, place='its printed name', second=True),
                      entry(book=book, y=300, readings=[{f'p{book}': 7}] * 2, in_note=['area', 'val'], place='its printed name', second=True))
            self.assertEqual([b.id, T.land({book: [a, b]}, book, 'area')[0], T.land({book: [a, b]}, book, 'val')[0]], ['1', 40, value])

    def test_the_second_line_read_before_is_not_counted_twice(self):
        a, b = line('1891', '1', 'Rathdrumin', 'Mallow', (9, 0, 0), {}, y=0), line('1891', '', 'Rathdrumin', 'Mallow', (9, 0, 0), {}, y=300)
        books = {'1891': [a, b]}
        self.take(books, entry(y=300, place='its printed name', second=True))
        self.assertEqual([(r.id, r.y) for r in books['1891']], [('1', 300)])

    def test_a_line_of_another_place_is_taken_off(self):
        a, b = line('1891', '1', 'Rathdrum', 'Rath', (9, 0, 0), {}), line('1891', '1', 'Rathdrumin', 'Rath', (40, 0, 0), {}, y=300)
        books = {'1891': [a, b]}
        n = self.take(books, entry(label='Rathdrum', off='another townland'))
        self.assertEqual((books['1891'], n["gaps: another place's lines taken off"]), ([b], 1))

    def test_an_islands_line_read_twice_is_one(self):
        a, b = line('1891', '1', 'Rath Island', 'Rath', (9, 0, 0), {}), line('1891', '', 'Rath', '', (9, 0, 0), {}, y=0)
        books = {'1891': [a, b]}
        self.take(books, entry(label='Rath Island', whole='an island printed by its name'))
        self.assertEqual((books['1891'], a.whole), ([a], True))

    def test_a_line_of_the_1881_book_is_added_but_not_for_a_townland_in_parts(self):
        books = {'1891': []}
        self.take(books, entry(book='1881', y=0, readings=[{'p1861': 31}, {'p1861': 31}], nil=[1871]), then=[{'1'}, set()])
        self.assertEqual([(r.id, r.settle('p1861')[:2], r.nil) for r in books['1881']], [('1', (31, True), {1871})])

    def test_a_dot_read_by_eye_is_nobody_where_the_townland_was_empty_before_or_after(self):
        nought = lambda people, nil=(1861, 1871), **cells: T.no_count({f'Population_{y}': v for y, v in zip(T.YEARS, people)}, self.dots(nil, cells))
        self.assertEqual(nought((86, 40, 0, 0, 0, 0, 0, 0)), [1881, 1891, 1901, 1911])
        self.assertEqual(nought((86, 40, 0, 0, 9, 9, 9, 9)), [])
        self.assertEqual(nought((86, 40, 0, 0, 33, 9, 9, 9)), [1861, 1871])     # 40 before, 33 after: counted elsewhere, for all we know
        self.assertEqual(nought((86, 40, 0, 0, 9, 9, 9, 9), nil=()), [1861, 1871])
        self.assertEqual(nought((86, 40, 0, 0, 9, 9, 9, 9), p1861=(None, True)), [1861])

    @staticmethod
    def dots(nil, cells):
        r = T.Row.by_eye('1881', 'gap1', '1', 'Rathdrumin', 'Rath', 1, cells)
        r.nil = {*nil}
        return {'1881': [r]}

    def of_the_volume(self, proved, second, county=None):
        volumes, n = {}, collections.Counter()
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'Louth.json').write_text(json.dumps([entry(book='1861', y=0, parish='Rath', readings=[{'p1851': 30, 'p1861': 21}, second], proved=proved)]), encoding='utf-8')
            gaps.lines_of_volumes(folder, 'Louth', volumes, T.Row.by_eye, set(), n)
        own = dict(volumes)
        if county:                      # one reading of the 1891 book
            own['1891'] = [T.Row.by_eye('1891', 'a', '1', 'Rathdrumin', 'Rath', 1, {'p1861': (county, False)})]
        return T.figure(own, 1861, 'p', {})

    def test_a_figure_of_a_volume_stands_if_the_page_proves_it_and_no_book_has_another(self):
        alike = {'p1851': 30, 'p1861': 21}
        self.assertEqual(self.of_the_volume(['p1861'], alike), (21, True))
        self.assertEqual(self.of_the_volume(['p1861'], alike, county=21), (21, True))
        self.assertEqual(self.of_the_volume(['p1861'], alike, county=27), (27, False))
        self.assertFalse(self.of_the_volume([], alike)[1])

    def test_two_readings_of_a_volume_that_differ_give_nothing(self):
        volumes = {}
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'Louth.json').write_text(json.dumps([entry(book='1861', y=0, parish='Rath', readings=[{'p1861': 21}, {'p1861': 27}], proved=[])]), encoding='utf-8')
            gaps.lines_of_volumes(folder, 'Louth', volumes, T.Row.by_eye, set(), collections.Counter())
        self.assertEqual(volumes['1861'][0].values, {})

    def test_a_dot_proved_in_a_volume_is_nobody_unless_people_stood_on_both_sides(self):
        for after, unlikely in ((4, []), (40, [1861])):
            r = T.Row.by_eye('1861', 'volume', '1', 'Horse Island', 'Rath', 1, {})
            r.proved = {'p1861'}
            p = {f'Population_{y}': '' for y in T.YEARS} | {'Population_1851': 30, 'Population_1861': 0, 'Population_1871': after}
            self.assertEqual(T.no_count(p, {'1861': [r]}), unlikely)

    def test_a_sudden_change_printed_on_the_line_read_by_eye_is_no_doubt(self):
        county = T.Row.by_eye('1851', 'a', '1', 'Rathdrumin', 'Rath', 1, {'p1851': (489, False)})
        p = {f'Population_{y}': '' for y in T.YEARS} | {'Population_1851': 489, 'Population_1861': 0}
        for read, doubted in ({'p1851': (489, False), 'p1861': (0, False)}, set()), ({'p1861': (0, False)}, {1861}):
            by_eye = T.Row.by_eye('1881', 'gap1', '1', 'Rathdrumin', 'Rath', 1, read)
            self.assertEqual(T.sudden({'1851': [county], '1881': [by_eye]}, p, [], late={1861}), doubted)

    def test_a_line_held_twice_is_counted_once(self):
        def line(y, people, area=(6, 1, 6)):
            r = T.Row.by_eye('1891', f'sheet {y}', '1', 'Booey', 'Cong', 1, {'area': (area, False), 'p1891': (people, False)})
            r.y = y
            return r
        for again, kept in ((line(0, 0), 1), (line(0, 5), 2), (line(0, 0, (6, 1, 7)), 2), (line(9, 0), 2)):
            rows = [line(4291, 0), again]
            T.one_line_held_twice({'1891': rows})
            self.assertEqual(sum(r.id == '1' for r in rows), kept)

    def test_a_line_read_in_a_second_copy_cites_that_copy(self):
        held, second, other = (T.Row.by_eye('1891', 'gap1', '1', 'Court', 'Kildimo', page, {}) for page in (47, 48, 9))
        second.copy_page, other.printed_in = 588, 'clare'
        self.assertEqual(T.pages_of('limerick', '1891', [held, second]), '1891:47 1891b:588')
        self.assertEqual(T.pages_of('limerick', '1891', [other]), '1891@clare:9')

    def test_another_places_line_of_the_1881_images_is_taken_off(self):
        a = T.Row.by_eye(gaps.IMAGES, 'volume', '1', 'Rathdrum', 'Rath', 352, {})
        volumes = {gaps.IMAGES: [a]}
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / 'Louth.json').write_text(json.dumps([entry(book=gaps.IMAGES, y=0, off='another townland')]), encoding='utf-8')
            gaps.lines_of_volumes(folder, 'Louth', volumes, T.Row.by_eye, set(), collections.Counter())
        self.assertEqual(volumes, {gaps.IMAGES: []})

    def test_acres_cut_a_row_out_are_given_back(self):
        def line(book, y, i, area, people=9):
            r = T.Row.by_eye(book, 'sheet', i, 'Drumogher', 'Armagh', 24, {'area': (area, False), 'val': ((341, 10, 0), False), 'p1891': (people, False)})
            r.y = y
            return r
        own, above, below = (191, 3, 34), (404, 1, 8), (265, 3, 9)
        for in_1891, beside, now in ((own, own, own), (own, below, above), (above, own, above)):
            rows = [line('1901', 10, '2', above), line('1901', 50, '', beside)]
            T.acres_a_line_out({'1901': rows, '1891': [line('1891', 7, '2', in_1891)]}, {'2': 192})
            self.assertEqual(rows[0].settle('area')[0], now)
            self.assertEqual(rows[0].settle('val')[0], (341, 10, 0))
        # a line whose people are others' is another townland's altogether
        rows = [line('1901', 10, '2', above, people=30), line('1901', 50, '', own)]
        T.acres_a_line_out({'1901': rows, '1891': [line('1891', 7, '2', own)]}, {'2': 192})
        self.assertEqual(rows[0].settle('area')[0], above)
        # the wrong acres of one book are not carried to the books that have them right, where the row beside owns them
        right, beside = line('1891', 7, '2', (190, 0, 0)), line('1891', 9, '3', above)
        T.acres_a_line_out({'1901': [line('1901', 10, '2', above), line('1901', 50, '3', above)], '1891': [right, beside]}, {'2': 192})
        self.assertEqual(right.settle('area')[0], (190, 0, 0))
        # nor where the map is with the acres the line has
        right = line('1891', 7, '2', own)
        T.acres_a_line_out({'1901': [line('1901', 10, '2', above)], '1891': [right, line('1891', 9, '', above)]}, {'2': 192})
        self.assertEqual(right.settle('area')[0], own)


if __name__ == '__main__':
    unittest.main()
