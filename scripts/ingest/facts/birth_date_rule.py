"""Whose date of birth may be shown in full (owner, 26 Dec 2026: "Full birth dates for members of parliaments and assemblies, and for
councillors", then "Show dates of birth" for officials). One place for the rule: the importers of printed dates all ask it.

An office-holder (a tenure in data/offices/tenures/) or an elected member has the date as the source prints it, living or not. Of anyone
else with no known death (a candidate never elected and holding no office) no date of birth is taken from a book.
"""
import json
import os

REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')


def office_holders():
    """The ids of everyone with a tenure."""
    out = set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json'):
            with open(os.path.join(TENURES_DIR, f), encoding='utf-8') as fh:
                out |= {t['personId'] for t in json.load(fh)['tenures']}
    return out


def birth_date_allowed(died, holds_office, elected):
    """True when the printed date of birth may be shown in full."""
    return bool(died or holds_office or elected)
