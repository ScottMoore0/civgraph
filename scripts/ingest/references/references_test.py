#!/usr/bin/env python3
"""Cases for the reference reader. Every citation here is invented.
Usage: python scripts/ingest/references/references_test.py"""
import os, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from classes import find_all
from held import classmap
from parse import classify
from refs_norm import norm, surname
from split import clean
import re

DOC = frozenset(["PRONI", "NAI", "TNA", "NLI", "BL", "TCD"])
def files(t): return [(x["repo"], x["norm"], x["certainty"].split(":")[0]) for x in find_all(t, DOC) if x["cls"] == "archive"]


class ArchiveNumbers(unittest.TestCase):
    def one(self, printed, repo, normal, certainty="certain"): self.assertEqual(files(printed), [(repo, normal, certainty)], printed)

    def test_the_usual_forms(self):
        self.one("PRONI, D/9999/14", "PRONI", "D/9999/14"); self.one("PRONI CAB 9C/22/1", "PRONI", "CAB/9/C/22/1")
        self.one("NAI, DTS9876.", "NAI", "DT/S9876"); self.one("NAI, D/TS 9876B", "NAI", "DT/S9876B"); self.one("NAI, DT S99/7/310", "NAI", "DT/S99/7/310")
        self.one("NAI, DT, S 9876A", "NAI", "DT/S9876A"); self.one("NAI, S 9876 A. Name to B. Name", "NAI", "DT/S9876"); self.one("NAI, DT S9876/A/2", "NAI", "DT/S9876A2"); self.one("P.R.O., C.O. 904/23", "TNA", "CO/904/23")

    def test_a_manuscript_number_is_read_whole(self):
        self.one("NLI, MS 761, pp. 2-3", "NLI", "MS 761"); self.one("NLI, MS 7618/48", "NLI", "MS 7618/48")
        self.one("NLI, MS 45, 948/2, a letter", "NLI", "MS 45948/2", "likely")

    def test_a_piece_number_after_a_space_or_a_comma(self):
        self.one("TNA, WO 35 179.", "TNA", "WO/35/179", "likely"); self.one("PRO, CAB 27, 522, first meeting", "TNA", "CAB/27/522", "likely")

    def test_a_date_after_a_class_is_not_a_piece(self):
        self.one("TNA, HO 45, 12 May 1920", "TNA", "HO/45"); self.one("TNA, HO 45, 1922", "TNA", "HO/45")

    def test_thousands_with_a_comma(self):
        self.one("PRONI, D/999/14,640).", "PRONI", "D/999/14640", "likely"); self.one("NAI, S 10,618 a file", "NAI", "DT/S10618")
        self.one("PRONI, CAB/4/813,825", "PRONI", "CAB/4/813")

    def test_a_folio_is_not_part_of_the_number(self):
        self.one("BL, Add. MS 40771,133)", "BL", "Add MS 40771"); self.one("BL, Add. MS 44,269, f. 2", "BL", "Add MS 44269")

    def test_digits_that_run_on_are_doubtful(self):
        self.one("NLI, MS 864513: a letter", "NLI", "MS 86451", "doubtful")


class Text(unittest.TestCase):
    def test_digits_hidden_in_private_codes(self):
        self.assertEqual(clean("".join(chr(0xF730 + int(d)) for d in "1921")), "1921")

    def test_dates_that_lost_their_space(self):
        self.assertEqual(clean("1Feb. 1900 and July1900"), "1 Feb. 1900 and July 1900")


class Works(unittest.TestCase):
    def test_a_book(self):
        w = classify("A. N. Author, A History of Somewhere (Dublin, 1950), p. 4.", "footnote", DOC, None)
        self.assertEqual((w["cls"], w["w"]["year"], surname(w["w"]["authors"])), ("book", "1950", "author"))

    def test_normal_form(self): self.assertEqual(norm("Ireland’s Église: A–B"), norm("Irelands Eglise A B") if norm("Ireland’s") == "irelands" else "ireland s eglise a b")


class Held(unittest.TestCase):
    SERIES = [dict(cls="census", rx=re.compile("Ireland"), source="early", how="census cited", to=1911), dict(cls="census", rx=re.compile("Ireland"), source="late", how="census cited", **{"from": 1912})]
    def test_by_year(self):
        self.assertEqual(classmap("census", "Ireland", "census 1901", self.SERIES), [("early", "census cited")])
        self.assertEqual(classmap("census", "Ireland", "census 1926", self.SERIES), [("late", "census cited")])
        self.assertEqual(classmap("census", "Ireland", "census", self.SERIES), [])


if __name__ == "__main__": unittest.main()
