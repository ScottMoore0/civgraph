#!/usr/bin/env python3
"""Which printed lines are a townland's, and when a figure stands: cases from the books.
Usage: python scripts/ingest/census/history_townlands_test.py"""
import csv
import json
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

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

    def test_two_lines_read_on_their_pages_are_both_kept(self):
        for read, kept in ((True, ('1', '1')), (False, ('1', ''))):
            a = line('1851', '1', 'Ballybricken, East', 'Inch', (185, 2, 12), {'p1841': 108, 'p1851': 45}, 6)
            b = line('1851', '1', 'Ballybricken, East', 'Caherelly', (31, 2, 7), {'p1841': 54, 'p1851': 11}, 4)
            c = line('1881', '1', 'Ballybricken, East', 'Inch', None, {'p1841': 108, 'p1851': 45, 'p1881': 20}, 245)
            b.two_lines = read
            place({'1851': [a, b], '1881': [c]}, {'1': ('Ballybricken East', 'Inch')}, {'1': 185.6})
            self.assertEqual((a.id, b.id), kept)

    def test_two_lines_read_on_their_pages_are_not_another_places(self):
        # Ballinra: of the 1901 book only one of the two had been found, so no year agreed with it
        for read, kept in ((True, ('1', '1')), (False, ('', ''))):
            a = line('1911', '1', 'Ballinra', 'Ballyvalloo', None, {'p1891': 22, 'p1901': 19, 'p1911': 11}, 27)
            b = line('1911', '1', 'Ballinra', 'Castle-Ellis', None, {'p1891': 29, 'p1901': 28, 'p1911': 24}, 27)
            c = line('1901', '1', 'Ballinra', 'Castle-Ellis', None, {'p1881': 28, 'p1891': 30, 'p1901': 27}, 28)
            d = line('1891', '1', 'Ballinra', 'Castle-Ellis', None, {'p1881': 28, 'p1891': 30}, 18)
            a.two_lines = b.two_lines = read
            T.another_places_lines({'1911': [a, b], '1901': [c], '1891': [d]}, {'1': {'name': 'Ballinra', 'parish': 'Castle-Ellis', 'county_parishes': []}}, {})
            self.assertEqual((a.id, b.id), kept)

    def test_a_part_said_to_be_all_of_the_townland_is_kept(self):
        for whole, kept in ((True, '1'), (False, '')):
            a = line('1851', '1', 'Moneymore, part of', 'St. Peter', (518, 3, 13), {'p1841': 240, 'p1851': 224}, 7)
            a.whole, a.paired, a.named = whole, True, True
            place({'1851': [a]}, {'1': ('Moneymore', 'St. Peter')}, {'1': 710.3})
            self.assertEqual(a.id, kept)

    def test_the_rest_of_a_townland_is_looked_for(self):
        a = line('1851', '1', 'Drumart', 'Loughgall', (92, 3, 11), {'p1841': 147, 'p1851': 69}, 14)
        b = line('1851', '', 'Drumart', 'Grange', (88, 2, 13), {'p1841': 13, 'p1851': 37}, 12)
        place({'1851': [a, b]}, {'1': ('Drumart', 'Loughgall')}, {'1': 180})
        self.assertEqual((a.id, b.id), ('1', '1'))

    def test_a_townland_in_three_parishes(self):
        a = line('1891', '1', 'Garrane', 'Aghnameadle', (293, 2, 38), {'p1891': 39, 'p1881': 55}, 38)
        b = line('1891', '', 'Garrane', 'Latteragh', (171, 1, 19), {'p1891': 17, 'p1881': 18}, 42)
        c = line('1891', '', 'Garrane', 'Templederry', (51, 1, 16), {'p1891': 9, 'p1881': 17}, 43)
        place({'1891': [a, b, c]}, {'1': ('Garrane', 'Aghnameadle')}, {'1': 517.3})
        self.assertEqual({a.id, b.id, c.id}, {'1'})

    def test_a_misread_name_yields_to_the_people_of_another_book(self):
        a = line('1891', '1', 'Avdree', '', (323, 3, 35), {'p1891': 138, 'p1881': 173}, 19)
        b = line('1891', '1', 'Ardree', 'Tankardstown', (476, 1, 7), {'p1891': 64, 'p1881': 48}, 21)
        c = line('1901', '1', 'Ardree', 'Ardree', (323, 3, 35), {'p1901': 122, 'p1891': 138, 'p1881': 173}, 13, ded='Skerries')
        d = line('1901', '1', 'Ardree', 'Tankardstown', (476, 1, 7), {'p1901': 35, 'p1891': 64, 'p1881': 48}, 13, 300, ded='Skerries')
        place({'1891': [a, b], '1901': [c, d]}, {'1': ('Ardree', 'Tankardstown')}, {'1': 798.6})
        self.assertEqual([r.id for r in (a, b, c, d)], ['1'] * 4)

    def test_an_empty_line_of_a_like_name_proves_nothing(self):
        a = line('1851', '1', 'Carn', 'Conry', (733, 3, 27), {'p1841': 264, 'p1851': 118}, 6)
        b = line('1851', '1', 'Cartron', 'Conry', (58, 0, 2), {'p1841': 3, 'p1851': 0}, 5)
        c = line('1891', '1', 'Carn', 'Conry', (733, 3, 27), {'p1851': 118, 'p1861': 90}, 14)
        place({'1851': [a, b], '1891': [c]}, {'1': ('Carn', 'Conry')}, {'1': 790})
        self.assertEqual((a.id, b.id), ('1', ''))

    def test_two_loose_lines_are_not_joined_where_one_will_do(self):
        a = line('1851', '', 'Cam', 'Kilbixy', (733, 3, 27), {'p1841': 264, 'p1851': 118}, 26)
        b = line('1851', '', 'Cartron', 'Conry', (58, 0, 2), {'p1841': 3, 'p1851': 0}, 5)
        a.eye_name = 'Carn'
        c = line('1891', '1', 'Carn', 'Conry', (734, 0, 23), {'p1851': 118, 'p1861': 92}, 39)
        place({'1851': [a, b], '1891': [c]}, {'1': ('Carn', 'Conry')}, {'1': 732})
        self.assertEqual((a.id, b.id), ('1', ''))

    def test_an_urban_district_is_no_townland(self):
        a = line('1911', '1', 'Portrush Urban District', 'Ballywillin', (231, 2, 35), {'p1911': 2107, 'p1901': 1941}, 62)
        place({'1911': [a]}, {'1': ('Portrush', 'Ballywillin')}, {'1': 232})
        self.assertEqual(a.id, '')

    def test_the_same_part_in_two_books_confirms_nothing(self):
        a = line('1891', '1', 'Farlistown', 'Templemichael', (708, 2, 31), {'p1881': 86, 'p1891': 80}, 80)
        b = line('1891', '', 'Farlistown', 'Dunderrow', (35, 0, 9), {'p1881': 10, 'p1891': 13}, 90)
        c = line('1911', '1', 'Farlistown', 'Templemichael', (743, 3, 0), {'p1891': 80, 'p1911': 35}, 60)
        place({'1891': [a, b], '1911': [c]}, {'1': ('Farlistown', 'Templemichael')}, {'1': 743.8})
        self.assertTrue(b.id == '1' or a.partial and c.partial)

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


class SameGround(unittest.TestCase):
    GAZ, SIZE = {'1': ('Ballykeel', 'Aghagallon')}, {'1': 300}

    def test_acres_two_books_print_alike_are_the_townlands(self):
        a = line('1851', '1', 'Ballykeel', 'Aghagallon', (220, 1, 36), {'p1841': 112, 'p1851': 127})
        b = line('1891', '1', 'Ballykeel', 'Aghagallon', (220, 1, 36), {'p1851': 127, 'p1891': 60})
        place({'1851': [a], '1891': [b]}, self.GAZ, self.SIZE)
        self.assertTrue(a.sound and b.sound and not a.doubt)

    def test_a_part_of_a_townland_is_not_made_sound(self):
        for label in ('Ballykeel, pt. of', 'Ballykeel, partof', 'Ballykeel, pi, of', 'Ballykeel, partot'):
            a = line('1851', '1', label, 'Aghagallon', (220, 1, 36), {'p1841': 112, 'p1851': 127})
            b = line('1891', '1', label, 'Aghagallon', (220, 1, 36), {'p1851': 127, 'p1891': 60})
            place({'1851': [a], '1891': [b]}, self.GAZ, self.SIZE)
            self.assertFalse(a.sound or b.sound, label)

    def test_a_row_read_one_line_off_is_not_made_sound(self):
        a = line('1891', '1', 'Ballard', 'Ballykine', (483, 0, 10), {'p1881': 72, 'p1891': 61})
        b = line('1901', '1', 'Ballard', 'Ballykine', (483, 0, 10), {'p1881': 39, 'p1891': 23, 'p1901': 10})
        c = line('1911', '1', 'Ballard', 'Ballykine', (483, 0, 10), {'p1891': 61, 'p1901': 55, 'p1911': 55})
        place({'1891': [a], '1901': [b], '1911': [c]}, {'1': ('Ballard', 'Ballykine')}, {'1': 600})
        self.assertEqual((a.sound, b.sound, c.sound), (True, False, True))

    def test_a_neighbours_people_do_not_stand_against_two_other_books(self):
        a = line('1891', '1', 'Dernamanagh', 'Offerlane', (117, 0, 2), {'p1881': 0, 'p1891': 0})
        b = line('1901', '1', 'Dernamanagh', 'Offerlane', (117, 0, 2), {'p1881': 10, 'p1891': 8, 'p1901': 8})
        c = line('1911', '1', 'Dernamanagh', 'Offerlane', (117, 0, 2), {'p1891': 0, 'p1901': 0, 'p1911': 0})
        place({'1891': [a], '1901': [b], '1911': [c]}, {'1': ('Dernamanagh', 'Offerlane')}, {'1': 117})
        self.assertEqual((bool(a.doubt), bool(b.doubt), bool(c.doubt)), (False, True, False))

    def test_a_line_of_nobodys_goes_to_the_townland_of_its_people(self):
        a = line('1851', '', 'Foulkstown', 'Fethard', (300, 0, 0), {'p1841': 80, 'p1851': 64})
        b = line('1891', '1', 'Foulkstown', 'Fethard', (300, 1, 24), {'p1851': 64, 'p1891': 20})
        place({'1851': [a], '1891': [b]}, {'1': ('Foulkstown', 'Fethard')}, {'1': 300})
        self.assertEqual(a.id, '1')
        a = line('1851', '', 'Foulkstown', 'Fethard', (300, 0, 0), {'p1841': 80, 'p1851': 65})
        b = line('1891', '1', 'Foulkstown', 'Clonmel', (90, 1, 24), {'p1851': 64, 'p1891': 20})
        T.placed_by_people({'1851': [a], '1891': [b]}, {'1': {'id': '1', 'name': 'Foulkstown', 'parish': 'Fethard'}}, {'1': 300})
        self.assertEqual(a.id, '')

    def test_misread_acres_do_not_keep_a_line_from_its_place(self):
        for label, parish, acres, people, found in (('Gower North', 'Killaloe', 30, {'p1851': 14, 'p1891': 42}, '1'), ('Gower North', 'Killaloe', 30, {'p1891': 42}, ''), ('Gower North', 'Tulla', 30, {'p1851': 14, 'p1891': 42}, ''),
                                                    ('Gower', 'Killaloe', 30, {'p1851': 14, 'p1891': 42}, ''), ('Gower North', 'Killaloe', 1200, {'p1851': 14, 'p1891': 42}, '')):
            a = line('1891', '', label, parish, (acres, 1, 24), people)
            b = line('1901', '1', 'Gower North', 'Killaloe', (319, 1, 24), {'p1891': 42, 'p1901': 40})
            c = line('1851', '1', 'Gower North', 'Killaloe', (319, 1, 24), {'p1841': 9, 'p1851': 14})
            T.placed_by_people({'1851': [c], '1891': [a], '1901': [b]}, {'1': {'id': '1', 'name': 'Gower North', 'parish': 'Killaloe', 'county_parishes': {'Killaloe', 'Tulla'}}}, {'1': 319})
            self.assertEqual(a.id, found)

    def test_a_line_that_lost_its_name_is_found_by_acres_and_people(self):
        for area, people, found in (((330, 0, 32), {'p1851': 14, 'p1891': 42}, '1'), ((330, 0, 32), {'p1851': 15, 'p1891': 42}, ''), ((328, 0, 0), {'p1851': 14, 'p1891': 42}, '')):
            a = line('1891', '', 'Upper', 'Kilkeel', area, people)
            b = line('1901', '1', 'Glenloughan Upper', 'Kilkeel', (330, 0, 32), {'p1891': 42, 'p1901': 40})
            c = line('1851', '1', 'Glenloughan Upper', 'Kilkeel', (330, 0, 32), {'p1841': 9, 'p1851': 14})
            T.placed_by_acres_and_people({'1851': [c], '1891': [a], '1901': [b]}, {'1': {'id': '1', 'name': 'Glenloughan Upper', 'parish': 'Kilkeel'}})
            self.assertEqual(a.id, found)


class Volumes(unittest.TestCase):
    """The 1861 and 1871 volumes, whose copies can show one digit for another, only bear a figure out; the 1881 book's images are sound."""

    def volume(self, book, first, second=None):
        r = T.Row.by_eye(book, 'volume', '1', 'X', 'Y', 1, {})
        r.reads, r.values, r.second = {}, first, second or {}
        return [r]

    def test_one_reading_of_one_volume_settles_nothing(self):
        self.assertEqual(T.figure({'1861': self.volume('1861', {'p1861': 38})}, 1861, 'p', {}), (None, False))

    def images(self, first, second=None):
        return {T.IMAGES: self.volume(T.IMAGES, first, second)}

    def test_the_two_volumes_by_themselves_settle_nothing(self):
        a, b = self.volume('1861', {'p1851': 38}, {'p1851': 38}), self.volume('1871', {'p1851': 38}, {'p1851': 38})
        self.assertEqual(T.figure({'1861': a}, 1851, 'p', {}), (None, False))
        self.assertEqual(T.figure({'1861': a, '1871': b}, 1851, 'p', {}), (None, False))

    def test_the_1881_book_read_twice_settles_it_unless_another_book_differs(self):
        twice = self.images({'p1851': 38}, {'p1851': 38})
        self.assertEqual(T.figure(twice, 1851, 'p', {}), (38, True))
        self.assertEqual(T.figure(self.images({'p1851': 38}), 1851, 'p', {}), (None, False))
        self.assertEqual(T.figure(self.images({'p1851': 38}, {'p1851': 33}), 1851, 'p', {}), (None, False))
        self.assertEqual(T.figure({**twice, '1861': self.volume('1861', {'p1851': 38})}, 1851, 'p', {}), (38, True))
        self.assertEqual(T.figure({**twice, '1861': self.volume('1861', {'p1851': 33}, {'p1851': 33})}, 1851, 'p', {}), (None, False))

    def test_against_the_1881_book_the_figure_two_books_agree_on_is_kept(self):
        twice = self.images({'p1851': 38}, {'p1851': 38})
        both = {b: self.volume(b, {'p1851': 33}, {'p1851': 33}) for b in ('1861', '1871')}
        self.assertEqual(T.figure({**twice, **both}, 1851, 'p', {}), (33, True))
        held = {'1851': [line('1851', '1', 'X', 'Y', None, {'p1851': 38}, passed=False)]}
        self.assertEqual(T.figure({**held, **twice, '1861': both['1861']}, 1851, 'p', {}), (38, True))
        self.assertEqual(T.figure({**held, **twice, **both}, 1851, 'p', {}), (38, False))

    def test_the_1881_book_by_eye_and_by_machine_is_one_book(self):
        eye = {'1881': [T.Row.by_eye('1881', 'book of 1881', '1', 'X', 'Y', 1, {'p1851': (38, False)})]}
        self.assertEqual(T.figure({**eye, **self.images({'p1851': 38})}, 1851, 'p', {}), (38, True))
        self.assertEqual(T.figure({**eye, **self.images({'p1851': 33})}, 1851, 'p', {}), (38, False))

    def test_a_volume_bears_out_a_figure_the_county_book_left_open(self):
        held = [line('1891', '1', 'X', 'Y', None, {'p1861': 38}, passed=False)]
        self.assertEqual(T.figure({'1891': held}, 1861, 'p', {}), (38, False))
        self.assertEqual(T.figure({'1891': held, '1861': self.volume('1861', {'p1861': 38})}, 1861, 'p', {}), (38, True))
        self.assertEqual(T.figure({'1891': held, '1871': self.volume('1871', {'h1861': 7})}, 1861, 'p', {}), (38, False))

    def test_any_reading_that_differs_leaves_it_open(self):
        held = [line('1891', '1', 'X', 'Y', None, {'p1861': 33}, passed=False)]
        both = {'1861': self.volume('1861', {'p1861': 38}), '1871': self.volume('1871', {'p1861': 38})}
        self.assertEqual(T.figure({'1891': held, **both}, 1861, 'p', {}), (33, False))
        self.assertEqual(T.figure({'1861': self.volume('1861', {'p1861': 38}, {'p1861': 33}), '1871': both['1871']}, 1861, 'p', {}), (None, False))
        sure = [line('1891', '1', 'X', 'Y', None, {'p1861': 33}, passed=True)]
        self.assertEqual(T.figure({'1891': sure, **both}, 1861, 'p', {}), (33, True))

    def test_beside_a_sharp_change_the_volumes_figure_gives_way(self):
        p = {f'Population_{y}': '' for y in T.YEARS} | {'Population_1861': 31, 'Population_1881': 6}
        mine = {'1861': self.volume('1861', {'p1851': 70, 'p1861': 31}, {'p1861': 31}), '1901': [line('1901', '1', 'X', 'Y', None, {'p1881': 6, 'p1891': 14})]}
        self.assertEqual(T.sudden(mine, p, [], late={1861}), {1861})
        self.assertEqual(T.sudden(mine, p, [], lambda a, b: True, late={1861}), set())

    def test_a_lone_reading_of_a_volume_casts_no_doubt(self):
        p = {f'Population_{y}': '' for y in T.YEARS} | {'Population_1851': 33, 'Population_1861': 124}
        mine = {'1851': [line('1851', '1', 'X', 'Y', None, {'p1851': 33})], '1891': [line('1891', '1', 'X', 'Y', None, {'p1861': 124})], '1861': self.volume('1861', {'p1861': 128})}
        self.assertEqual(T.sudden(mine, p, [], lambda a, b: True), set())

    def two(self, one, other):
        rows = [T.Row.by_eye('1861', 'volume', i, 'X', 'Y', 1, {}) for i in '12']
        for r, v in zip(rows, (one, other)):
            r.reads, r.values, r.second = {}, v, dict(v)
        return {'1861': rows}

    def test_two_lines_taken_for_each_other_change_places_in_every_book(self):
        gaz = {i: {'id': i, 'name': 'Mullyera', 'parish': 'Y', 'barony': '', 'lon': '0', 'lat': '0'} for i in '12'}
        vols = self.two({'p1851': 55, 'p1861': 49}, {'p1851': 27, 'p1861': 24})
        a, b = (line('1891', i, 'Mullyera', 'Y', None, v) for i, v in (('1', {'p1851': 27, 'p1861': 24, 'p1881': 17, 'p1891': 12}), ('2', {'p1851': 55, 'p1861': 49, 'p1881': 21, 'p1891': 10})))
        c, d = line('1901', '1', 'Mullyera', 'Y', None, {'p1881': 17, 'p1891': 12, 'p1901': 12}), line('1911', '2', 'Mullyera', 'Y', None, {'p1891': 10, 'p1901': 15, 'p1911': 15})
        out = T.put_right_by_volumes({'1891': [a, b], '1901': [c], '1911': [d]}, vols, gaz)
        self.assertEqual((len(out), a.id, b.id, c.id, d.id), (4, '2', '1', '2', '1'))

    def test_a_line_stays_where_its_printed_name_says(self):
        gaz = {i: {'id': i, 'name': n, 'parish': 'Y', 'barony': '', 'lon': '0', 'lat': '0'} for i, n in (('1', 'Annaduff Glebe'), ('2', 'Annaduff'))}
        vols = self.two({'p1851': 187, 'p1861': 133}, {'p1851': 108, 'p1861': 89})
        r = line('1891', '1', 'Annaduff Glebe', 'Y', None, {'p1851': 108, 'p1861': 89})
        self.assertEqual(T.put_right_by_volumes({'1891': [r]}, vols, gaz), [])

    def test_a_line_counted_again_or_misread_is_not_another_townlands(self):
        vols = self.two({'p1851': 877, 'p1861': 708}, {'p1851': 27, 'p1861': 24})
        printed = {'2': [{'p1851': 27, 'p1861': 24}]}
        r = line('1891', '1', 'X', 'Y', None, {'p1851': 877, 'p1861': 896})
        self.assertEqual(T.let_go({'1891': [r]}, T.settled_by_volumes(vols), printed, {}), [])
        r = line('1891', '1', 'X', 'Y', None, {'p1851': 870, 'p1861': 896})
        self.assertEqual(T.let_go({'1891': [r]}, T.settled_by_volumes(vols), printed, {}), [])

    def test_houses_that_are_the_next_lines_are_left_out(self):
        def vol(i, v):
            r = self.volume('1861', {'h1861': v}, {'h1861': v})[0]
            r.id = i
            return r
        vols = {'1861': [vol('1', 13), vol('2', 7)]}
        a, b = line('1891', '1', 'A', 'Y', None, {'h1861': 7, 'p1861': 71}, y=100), line('1891', '2', 'B', 'Y', None, {'h1861': 7}, y=150)
        self.assertEqual(T.houses_a_line_out({'1891': [a, b]}, vols), [a])
        self.assertEqual((a.values, b.values), ({'h1861': None, 'p1861': 71}, {'h1861': 7}))
        c = line('1891', '1', 'A', 'Y', None, {'h1861': 12}, y=100)
        self.assertEqual(T.houses_a_line_out({'1891': [c, b]}, vols), [])

    def test_a_figure_printed_once_for_several_lines_stays_out(self):
        r = T.Row.by_eye('1891', 'eye', '1', 'X', 'Y', 1, {'p1861': (38, True)})
        self.assertEqual(T.figure({'1891': [r], '1861': self.volume('1861', {'p1861': 38}, {'p1861': 38})}, 1861, 'p', {}), (None, False))


class SecondReader(unittest.TestCase):
    HOUSES = {'h1841': 26, 'hi1841': 25, 'hu1841': 1, 'hb1841': 0}

    def test_houses_both_machines_read_stand(self):
        r = line('1851', '1', 'X', 'Y', None, {**self.HOUSES, 'p1841': 144}, passed=False)
        self.assertFalse(T.total([r], 'h1841')[1])
        r.second = dict(self.HOUSES)
        self.assertTrue(T.total([r], 'h1841')[1])
        r.second['hi1841'] = 23
        self.assertFalse(T.total([r], 'h1841')[1])

    def test_a_total_does_not_carry_a_figure_the_second_reader_sees_otherwise(self):
        r = line('1851', '1', 'X', 'Y', None, {**self.HOUSES, 'p1841': 144}, passed=True)
        r.second = {'h1841': 36, 'p1841': 114}
        self.assertFalse(T.total([r], 'h1841')[1] or r.settle('p1841')[1])
        r.second = {'p1841': 144}
        self.assertTrue(r.settle('p1841')[1])

    def test_a_line_in_doubt_is_not_made_sure_by_it(self):
        r = line('1851', '1', 'X', 'Y', None, dict(self.HOUSES), passed=False)
        r.second, r.doubt = dict(self.HOUSES), True
        self.assertFalse(T.total([r], 'h1841')[1])

    def test_houses_two_readers_saw_alike(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / 'lines').mkdir()
            eyes = {'hi1841': 7, 'hu1841': 1, 'hb1841': 0, 'h1841': 8, 'p1841': 40}
            for other, stands in ((eyes, True), ({**eyes, 'hi1841': 6}, False)):
                r = line('1851', '1', 'X', 'Y', None, {'h1841': 3}, passed=False)
                x = {'part': 1, 'page': 1, 'y': 100, 'label': 'X', 'joint': [], 'readings': [eyes, other]}
                (Path(d) / 'lines' / 'Clare-1851.json').write_text(json.dumps([x]), encoding='utf-8')
                readings.read_again({'1851': [r]}, Path(d), 'Clare')
                self.assertEqual((T.total([r], 'h1841')[1], r.settle('p1841')[:2]), (stands, (40, True)))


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

    def test_eyes_do_not_outvote_a_total_or_a_broken_digit(self):
        r = line('1891', '1', 'Dooneens', 'Aghabulloge', None, {'p1871': 98}, passed=True)
        r.reads = {k: {'p1871': (93, False)} for k in ('readD', 'readD2', 'readM')}
        self.assertFalse(r.settle('p1871')[1])
        self.assertFalse(self.reads(78, readM=73, readM2=73)[1])
        self.assertTrue(self.reads(76, readM=70, readM2=70)[1])

    def test_a_figure_for_several_lines_is_no_townlands(self):
        c = readings.cells('1901', '12 0 0', '14 } 9', '} 20 0 0')
        self.assertEqual((c['p1881'], c['p1891'], c['p1901'], c['val'][1]), ((14, False), (None, True), (9, False), True))
        r = line('1901', '1', 'X', 'Y', None, {'p1891': 0})
        r.reads = {'readM': c}
        self.assertEqual(r.settle('p1891')[:2], (None, False))

    def test_houses_printed_once_for_several_lines_are_blank(self):
        # Dairylands, Antrim: 518 people and 83 houses in 1851 for it and four other townlands together; 20 houses of its own in 1871
        def own():
            return {'1': {'1851': [line('1851', '1', 'Dairylands', '', None, {'p1851': 518, 'h1851': 83, 'hi1851': 80})],
                          T.IMAGES: [line(T.IMAGES, '1', 'Dairylands', '', None, {'p1851': 518, 'h1851': 83, 'h1871': 20})]}}
        bracket = {'county': 'Antrim', 'townlands': {'1': 'Dairyland', '2': 'Straid'}, 'years': [1841, 1851, 1861]}
        books = own()
        self.assertEqual(T.figure(books['1'], 1851, 'h', {}), (83, True))
        self.assertEqual(T.printed_for_several(books, 'Antrim', [bracket]), ['2'])
        for kind in ('p', 'h', 'hi'):
            self.assertEqual(T.figure(books['1'], 1851, kind, {}), (None, False))
        self.assertEqual(T.total(books['1'][T.IMAGES], 'h1871')[0], 20)
        books = own()
        self.assertEqual(T.printed_for_several(books, 'Down', [bracket]), [])       # another county's
        self.assertEqual(T.figure(books['1'], 1851, 'h', {}), (83, True))

    def test_a_bracket_on_the_people_is_on_the_houses(self):
        r = line('1851', '1', 'Rath-beg', '', None, {'p1841': 158, 'h1841': 25, 'h1851': 11})
        r.reads = {'read': {'p1841': (158, True), 'p1851': (78, False)}}
        self.assertIsNone(T.total([r], 'h1841'))
        self.assertEqual(T.total([r], 'h1851')[0], 11)
        r.reads['read2'] = {'p1841': (158, False)}      # one reader is enough
        self.assertIsNone(T.total([r], 'h1841'))

    def test_the_list_of_brackets(self):
        for b in json.loads(T.JOINT.read_text(encoding='utf-8')):
            self.assertTrue(b['county'] and b['printed'] and len(b['townlands']) > 1, b)
            self.assertTrue(set(b['years']) <= set(T.YEARS), b)

    def test_a_valuation_run_together_is_taken_apart_by_the_other_books(self):
        self.assertEqual(readings.ran_together((18615, 0, 0), .5, 372), (186, 15, 0))
        self.assertIsNone(readings.ran_together((186, 0, 0), .5, 372))
        self.assertTrue(T.same_figure('val', (186, 15, 0), (18615, 0, 0)))

    def test_an_unlikely_count_of_houses_needs_two_books(self):
        self.assertTrue(T.unlikely_houses(160, 10) and T.unlikely_houses(4, 3))
        self.assertFalse(T.unlikely_houses(150, 10) or T.unlikely_houses(2, 2) or T.unlikely_houses(5, 3))
        a = line('1891', '1', 'X', 'Y', None, {'h1891': 2, 'p1891': 60})
        b = line('1901', '1', 'X', 'Y', None, {'h1891': 2, 'p1891': 60})
        self.assertTrue(T.two_books_alike({'1891': [a], '1901': [b]}, 1891, 2, 60))
        self.assertFalse(T.two_books_alike({'1891': [a]}, 1891, 2, 60))

    def test_inhabited_houses_that_lost_a_ten(self):
        self.assertTrue(T.lost_a_ten(62, 12, 2) and T.lost_a_ten(80, 16, 6) and T.lost_a_ten(17, 2, 1))
        self.assertTrue(T.lost_a_ten(None, 14, 4) and not T.lost_a_ten(None, 14, 12) and not T.lost_a_ten(None, 2, 1))
        self.assertFalse(T.lost_a_ten(171, 52, 42) or T.lost_a_ten(62, 12, 12) or T.lost_a_ten(40, 2, 2))

    def test_a_sharp_change_another_book_contradicts_is_in_doubt(self):
        a = line('1851', '1', 'Doon Lower', 'Kilcummin', (116, 0, 19), {'p1841': 13, 'p1851': 154})
        p = {'Population_1841': 13, 'Population_1851': 154, 'Population_1861': 12, **{f'Population_{y}': '' for y in T.YEARS[3:]}}
        for told, found in (({'p1861': 12}, set()), ({'p1851': 6, 'p1861': 12}, {1851})):
            b = line('1891', '1', 'Doon Lower', 'Kilcummin', (116, 0, 19), told)
            self.assertEqual(T.sudden({'1851': [a], '1891': [b]}, p, [], lambda j, k: True), found)

    def test_a_nought_between_people_is_withheld(self):
        p = {f'Population_{y}': v for y, v in zip(T.YEARS, (102, 78, 82, 0, 0, 0, 0, 35))}
        self.assertEqual(T.no_count(p, {}), [1871, 1881, 1891, 1901])
        p = {f'Population_{y}': v for y, v in zip(T.YEARS, (5, 0, 0, 0, 0, 0, 0, 0))}
        self.assertEqual(T.no_count(p, {}), [])

    def test_an_islands_valuation_given_with_anothers_leaves_its_noughts(self):
        p = {f'Population_{y}': v for y, v in zip(T.YEARS, (3, 3, 3, 3, 3, 0, 3, 3))}
        for whole, withheld in ((True, []), (False, [1891])):
            r = line('1891', '1', 'Rath Island', 'Rath', (9, 0, 0), {})
            r.whole, r.reads = whole, {'gap1': {'val': (None, True), 'p1891': (0, False)}}
            self.assertEqual(T.no_count(p, {'1891': [r]}), withheld)

    def test_an_island_printed_by_its_name_stands_whatever_its_shore(self):
        for whole, stands in ((True, True), (False, False)):
            a, b = line('1901', '1', 'Rath Island', 'Rath', (2, 0, 0), {}), line('1891', '1', 'Rath Island', 'Rath', (2, 0, 0), {})
            a.whole = whole
            a.partial = b.partial = True
            T.whole_islands({'1901': [a], '1891': [b]})
            self.assertEqual((T.far_off(b, 9), b.sound and not b.partial), (not stands, stands))


class DrawnAgain(unittest.TestCase):
    """The shapes that draw a place the maps have already drawn (townland-second-shapes.json)."""

    def test_the_list_names_a_place_once_and_never_another_second_shape(self):
        for county, shapes in T.SECOND.items():
            for i, key in shapes.items():
                other, whole = key[3:].rsplit('-', 1)
                self.assertNotEqual((other, whole), (county, i))
                self.assertNotIn(whole, T.SECOND.get(other, {}), key)

    def test_a_line_on_the_piece_goes_to_the_whole_townland(self):
        with patch.object(T, 'SECOND', {'dublin': {'9': 'tl-dublin-1', '8': 'tl-meath-1'}}):
            a, d = (line('1851', i, 'Merrion', 'Donnybrook', (197, 1, 39), {'p1851': 725}) for i in '98')
            full = line('1891', '9', 'Merrion', 'Donnybrook', (197, 1, 39), {'p1891': 7, 'p1881': 5}, page=2)
            thin, elsewhere = (line('1891', '1', 'Merrion', 'Donnybrook', (197, 1, 39), {}, page=n) for n in (2, 3))
            for held, kept in ((thin, full), (elsewhere, elsewhere)):
                own = {'9': {'1851': [a], '1891': [full]}, '1': {'1891': [held]}, '8': {'1851': [d]}}
                self.assertEqual(T.onto_the_whole(own, 'dublin'), 2 if kept is full else 1)
                self.assertEqual(own['1'], {'1891': [kept], '1851': [a]})

    def test_a_second_shape_has_the_places_row_marked_with_its_key(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(T, 'SECOND', {'meath': {'9': 'tl-dublin-1'}}):
            out = Path(folder)
            for county, i, name in (('dublin', '1', 'Quay'), ('meath', '2', 'Trim')):
                for table in T.TABLES:
                    T.write(out / f'{county}-{table}.csv', [{'Id': i, **({'Pages': '1851:4 1891@louth:7'} if table == 'about' else {'Geography': name}), 'Same_ground_as': ''}])
            T.second_shapes(out, ['meath'])
            rows = lambda table: list(csv.DictReader((out / f'meath-{table}.csv').read_text(encoding='utf-8').splitlines()))
            self.assertEqual([(r['Id'], r['Geography'], r['Same_ground_as']) for r in rows('land')], [('9', 'Quay', 'tl-dublin-1'), ('2', 'Trim', '')])
            self.assertEqual(rows('about')[0]['Pages'], '1851@dublin:4 1891@louth:7')
            self.assertEqual(len((out / 'dublin-land.csv').read_text(encoding='utf-8').splitlines()), 2)


class PartsByBook(unittest.TestCase):
    """A townland that some books print whole and today's maps draw in two counties (townland-parts-by-book.json)."""
    BY_BOOK = {'galway': {'9': {'of': 'tl-roscommon-1', 'books': ['1851']}}}

    def test_the_ground_of_a_book_is_that_of_all_the_shapes_it_prints(self):
        with patch.object(T, 'BY_BOOK', self.BY_BOOK):
            self.assertEqual(T.ground_by_book({'Galway': {'9': 140}, 'Roscommon': {'1': 85}}), {'Roscommon': {'1': {'1851': 140}}})

    def test_the_part_has_the_figures_of_those_books_only(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(T, 'BY_BOOK', self.BY_BOOK):
            out = Path(folder)
            for county, i, full in (('galway', '9', False), ('roscommon', '1', True)):
                for table in T.TABLES:
                    figures = {'people': {'Population_1851': 84, 'Population_1861': 57, 'Change_1841_1911_pct': 3, 'Unclear': '1841 1861'}, 'houses': {'Houses_1851': 13, 'Unclear': ''},
                               'land': {'Acres_1851': 224, 'Acres_1891': 84, 'Unclear': 'area 1851, area 1891'}, 'about': {'Males_1851': 40, 'Pages': '1851:4 1891:7'}}[table]
                    base = {'Id': i, **({} if table == 'about' else {'Geography': 'Kilgarve', 'Parish': 'Creagh', 'County': county.title()})}
                    T.write(out / f'{county}-{table}.csv', [{**base, **{k: v if full else '' for k, v in figures.items()}, 'Part_of': '', 'Shared_with': ''}])
            for _ in range(2):      # twice gives the same
                T.parts_by_book(out, ['roscommon'])
            read = lambda county, table: next(csv.DictReader((out / f'{county}-{table}.csv').read_text(encoding='utf-8').splitlines()))
            row = read('galway', 'people')
            self.assertEqual([row[c] for c in ('Population_1851', 'Population_1861', 'Change_1841_1911_pct', 'Unclear', 'Part_of', 'Shared_with')], ['84', '', '', '1841', 'tl-roscommon-1', 'Kilgarve (Roscommon; 1841 to 1851 only)'])
            row = read('galway', 'land')
            self.assertEqual([row[c] for c in ('Acres_1851', 'Acres_1891', 'Unclear')], ['224', '', 'area 1851'])
            self.assertEqual(read('galway', 'about')['Pages'], '1851@roscommon:4')
            self.assertEqual([read('roscommon', 'people')[c] for c in ('Population_1861', 'Part_of', 'Shared_with')], ['57', '', 'Kilgarve (Galway; 1841 to 1851 only)'])

    def test_a_later_book_does_not_answer_for_the_whole_of_1891(self):
        line = lambda **figures: SimpleNamespace(values={}, reads={'1': figures})
        mine = {'1891': [line(p1891=718)], '1901': [line(p1891=42, p1901=40)]}
        whole = {'1891': 529, '1901': 246, '1911': 246}
        self.assertEqual(T.keep_to_their_ground(dict(mine), whole)['1901'][0].reads, {'1': {'p1901': 40}})
        self.assertEqual(T.keep_to_their_ground(dict(mine), {**whole, '1891': 246})['1901'][0].reads, {'1': {'p1891': 42, 'p1901': 40}})

    def test_every_part_is_drawn_once_and_is_no_piece_of_another_kind(self):
        for county, parts in T.BY_BOOK.items():
            for i, part in parts.items():
                self.assertNotIn(i, {**T.PIECES.get(county, {}), **T.SECOND.get(county, {})})
                self.assertTrue(part['books'] and set(part['books']) <= set(T.BOOKS))


class PageOfALine(unittest.TestCase):
    """A sheet the readers had was pasted from blocks of several pages: which page a line of it is on."""
    KEYS = [{'page': p, 'y': y, 'part': 1, 'v': {'persons1841': a, 'persons1851': b}} for p, y, a, b in
            ((30, 100, '11', '12'), (30, 150, '13', '14'), (30, 900, '15', '16'), (14, 200, '17', '18'), (14, 1200, '0', '0'))]

    def pages(self, text, stem='Louth-1851-003'):
        at = readings.pages_of_lines(text, self.KEYS, stem, '1851')
        return [at.get(n, (0, None))[1] for n, x in enumerate(text.splitlines()) if '|' in x]

    def test_the_blocks_are_cut_where_the_page_or_the_place_on_it_changes(self):
        self.assertEqual(readings.blocks_of(self.KEYS, 'Louth-1851-003'), [(1, 30), (1, 30), (1, 14), (1, 14)])
        self.assertEqual(readings.blocks_of([{'page': 9, 'y': 1, 'v': {}}], 'Dublin-1901-7070'), [(2, 9)])

    def test_a_mark_for_every_block_gives_every_line_its_page(self):
        text = 'A|1 0 0|11 12|1 0 0\nB|1 0 0|13 14|1 0 0\n---\nC|1 0 0|15 16|1 0 0\n---\nD|1 0 0|17 18|1 0 0\n---\nE|1 0 0|0 0|1 0 0'
        self.assertEqual(self.pages(text), [30, 30, 30, 14, 14])

    def test_a_last_block_with_no_line_still_counts(self):
        text = 'A|1 0 0|11 12|1 0 0\n---\nC|1 0 0|15 16|1 0 0\n---\nD|1 0 0|0 0|1 0 0\n---'
        self.assertEqual(self.pages(text), [30, 30, 14])

    def test_a_mark_left_out_leaves_a_line_between_two_pages_untold(self):
        text = 'A|1 0 0|11 12|1 0 0\nC|1 0 0|15 16|1 0 0\n---\nX|1 0 0|0 0|1 0 0\n---\nD|1 0 0|17 18|1 0 0'
        self.assertEqual(self.pages(text), [30, 30, None, 14])

    def test_the_first_readers_page_serves_the_second(self):
        first = [('Blakestown', {'area': ((101, 3, 6), False)}, (1, 19))]
        self.assertEqual(readings.page_in_first('Blakestown', {'area': ((101, 3, 6), False)}, first), (1, 19))
        self.assertIsNone(readings.page_in_first('Clonsilla', {'area': ((101, 3, 6), False)}, first))

    def test_a_page_of_the_second_riding_is_cited_as_the_second_file(self):
        rows = [T.Row.by_eye('1851', 'readM', '1', 'Toor-more', 'X', 4, {'printed_on': (part, 29)}) for part in (1, 2)]
        self.assertEqual(T.pages_of('Cork', '1851', rows), '1851:29 1851b:29')
        self.assertEqual(T.pages_of('Galway', '1851', rows[1:]), '1851:29')


class Pieces(unittest.TestCase):
    """A townland drawn in pieces and printed in one line (find_townland_pieces.py)."""

    def found(self, printed, drawn=(100, 60), name='Part of Abbey', land=()):
        import find_townland_pieces as F
        row = lambda name, people: {'Geography': name, 'Parish': 'X', 'Same_ground_as': '', 'Population_1841': people}
        acres = lambda a, **more: {**{f'Acres_{b}': '' for b in F.BOOKS}, 'Acres_1891': a, 'Unclear': '', **more}
        return [(i, whole, what) for i, whole, _, _, what in F.pieces_of({'1': row('Abbey', '20'), '2': row(name, '')}, {'1': acres(printed, **dict(land)), '2': acres('')}, {'1': drawn[0], '2': drawn[1]}, {})]

    def test_a_piece_is_taken_where_the_printed_acres_are_those_of_all_the_pieces(self):
        self.assertEqual(self.found('158'), [('2', '1', 'fits')])
        self.assertEqual(self.found('100'), [('2', '1', 'acres do not fit')])
        self.assertEqual(self.found(''), [('2', '1', 'no acres printed')])

    def test_acres_in_doubt_count_only_where_two_books_print_them(self):
        self.assertEqual(self.found('158', land={'Unclear': 'area 1891'})[0][2], 'no acres printed')
        self.assertEqual(self.found('158', land={'Unclear': 'area 1891', 'Acres_1901': '158'})[0][2], 'fits')

    def test_the_acres_of_the_book_nearest_the_map_are_asked(self):
        self.assertEqual(self.found('190', land={'Acres_1911': '159'})[0][2], 'fits')

    def test_a_shape_of_another_name_is_taken_only_if_listed_and_if_it_fits(self):
        import find_townland_pieces as F
        row = lambda name, people: {'Geography': name, 'Parish': 'Rath', 'Same_ground_as': '', 'Population_1891': people, 'Unclear': ''}
        acres = lambda a: {**{f'Acres_{b}': '' for b in F.BOOKS}, 'Acres_1891': a, 'Unclear': ''}
        for printed, found in (('100', 'fits'), ('80', 'acres do not fit')):
            got = list(F.pieces_of({'1': row('Abbey', '20'), '2': row('Abbey (Detached Portion)', '')}, {'1': acres(printed), '2': acres('')}, {'1': 80, '2': 20}, {'2': '1'}))
            self.assertEqual([(x[0], x[1], x[4]) for x in got], [('2', '1', found)])

    def test_a_place_that_is_not_named_a_part_is_left(self):
        self.assertEqual(self.found('158', name='Abbey'), [])


class HousesThatAddUp(unittest.TestCase):
    def test_houses_stand_where_both_readings_have_all_four_and_they_add_up(self):
        r = T.Row.by_eye('1851', 'gap1', '1', 'Merrion T.', 'Donnybrook', 14, {})
        good = {'h1841': 84, 'hi1841': 72, 'hu1841': 12, 'hb1841': 0}
        T.readings.houses_that_add_up(r, [{**good, 'p1841': 523, 'h1851': 134}, {**good, 'h1851': 134}])
        self.assertEqual((r.houses_by_eye, r.values['h1841'], 'h1851' in r.values), ({'1841'}, 84, False))
        r = T.Row.by_eye('1851', 'gap1', '1', 'Merrion T.', 'Donnybrook', 14, {})
        T.readings.houses_that_add_up(r, [{**good, 'hu1841': 11}] * 2)
        self.assertEqual(r.houses_by_eye, set())


class GroundMoved(unittest.TestCase):
    """People of 1861 to 1881 have a rate only where the books of 1851 and 1891 print much the same ground."""

    def test_the_acres_of_both_books_are_compared(self):
        self.assertTrue(T.ground_moved({'1851': (224.5, True), '1891': (84.0, True)}))
        self.assertFalse(T.ground_moved({'1851': (109.0, True), '1891': (100.0, True)}))

    def test_acres_not_sure_or_not_read_say_nothing(self):
        self.assertFalse(T.ground_moved({'1851': (224.5, False), '1891': (84.0, True)}))
        self.assertFalse(T.ground_moved({'1851': (None, False), '1891': (84.0, True)}))
        self.assertFalse(T.ground_moved({'1891': (84.0, True)}))


if __name__ == '__main__':
    unittest.main()
