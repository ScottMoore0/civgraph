#!/usr/bin/env python3
"""Load dates of birth and death a reference book prints for people Civgraph holds (data/elections/persons/reference-dates.json).

--set dib (w68-offices): the Dictionary of Irish Biography (2009), volumes 1, 2, 5, 6 and 8: people with no date on Civgraph, and one date
of 15 more (owner, 26 Dec 2026: "I approve"). The dates that disagree with Civgraph's are left out and listed.

--set whos-who (w68-offices): Who's Who, What's What and Where in Ireland (1973): the dates of birth of office-holders and elected members,
living or not (owner, 26 Dec 2026: "Show dates of birth"; the rule is birth_date_rule.py).

The rows were prepared outside the repository and read against the page images:
  {"people": {id: {entry, volume?, page, born?, died?, approx?, note?, elected?}}, "also": {id: the same}}
A person of "people" gets an entry of his own. One of "also" has an entry from another work: the date joins it, with its own citation in the
entry's also (also: {"died": {source, entry, volume, page}}). elected names the election a member with no office held here was elected at.
An entry or date Civgraph already holds stops the step: nothing is replaced.

Writes (with --write): data/elections/persons/reference-dates.json. A second run writes it byte for byte.
"""
import argparse
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from birth_date_rule import birth_date_allowed, office_holders   # noqa: E402
from import_limerick_mayors import DATES_FILE, dump, load   # noqa: E402

SETS = {
    'dib': {
        'tag': 'dib-dates@w68-offices',
        'source': 'dib-2009',
        'dead': True,   # the Dictionary has no life of a living person
        'work': {'title': 'James McGuire and James Quinn (eds), Dictionary of Irish Biography', 'edition': '9 volumes',
                 'publisher': 'Cambridge University Press for the Royal Irish Academy', 'year': 2009},
    },
    'whos-who': {
        'tag': 'whos-who-births@w68-offices',
        'source': 'whos-who-ireland-1973',
        'work': {'title': "Who's Who, What's What and Where in Ireland", 'publisher': 'Geoffrey Chapman, in association with The Irish Times', 'year': 1973},
    },
}
FIELDS = ('born', 'died')
DATE = re.compile(r'\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$')


def without(entry, tag):
    """An entry as it was before this set's fields joined it (also)."""
    mine = [f for f, a in (entry.get('also') or {}).items() if tag in a.get('facts', [])]
    if not mine:
        return entry
    also = {f: a for f, a in entry['also'].items() if f not in mine}
    approx = {f: v for f, v in (entry.get('approx') or {}).items() if f not in mine}
    out = {k: v for k, v in entry.items() if k not in mine and k not in ('also', 'approx')}
    return {**out, **({'approx': approx} if approx else {}), **({'also': also} if also else {})}


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--set', required=True, choices=sorted(SETS))
    ap.add_argument('--rows', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    this, rows, ref, holders = SETS[a.set], load(a.rows), load(DATES_FILE), office_holders()
    tag = this['tag']
    people = {k: without(e, tag) for k, e in ref['people'].items() if tag not in e.get('facts', [])}
    problems = []

    def check(pid, r):
        dates = [r[f] for f in FIELDS if r.get(f)]
        if not dates or not all(DATE.match(d) for d in dates):
            problems.append(f'{pid} {r["entry"]}: dates {dates}')
        if not str(r.get('page') or '').strip():
            problems.append(f'{pid} {r["entry"]}: no page')
        died = this.get('dead') or r.get('died') or (people.get(pid) or {}).get('died')
        if r.get('born') and not birth_date_allowed(died, pid in holders, r.get('elected')):
            problems.append(f'{pid} {r["entry"]}: a date of birth of a person who may be living, with no office and never elected')

    for pid, r in (rows.get('people') or {}).items():
        check(pid, r)
        if pid in people:
            problems.append(f'{pid} {r["entry"]}: has an entry from {people[pid]["source"]}')
        people[pid] = {'source': this['source'], **{k: r[k] for k in ('entry', 'volume', 'page', *FIELDS, 'approx', 'note', 'elected') if r.get(k)}, 'facts': [tag]}
    for pid, r in (rows.get('also') or {}).items():
        check(pid, r)
        entry = people.get(pid)
        if not entry or any(entry.get(f) for f in FIELDS if r.get(f)):
            problems.append(f'{pid} {r["entry"]}: no entry of another work without that date')
            continue
        cite = {'source': this['source'], **{k: r[k] for k in ('entry', 'volume', 'page') if r.get(k)}, 'facts': [tag]}
        entry = {**entry, **{f: r[f] for f in FIELDS if r.get(f)}, 'also': {**(entry.get('also') or {}), **{f: cite for f in FIELDS if r.get(f)}}}
        if r.get('approx'):
            entry['approx'] = {**(entry.get('approx') or {}), **r['approx']}
        people[pid] = entry
    if problems:
        sys.exit('FAIL:\n  ' + '\n  '.join(problems))
    ref['sources'][this['source']] = this['work']
    ref['people'] = dict(sorted(people.items(), key=lambda kv: int(kv[0])))
    print(f"{len(rows.get('people') or {})} entries, {len(rows.get('also') or {})} dates added to entries of other works")
    if a.write:
        dump(DATES_FILE, ref)


if __name__ == '__main__':
    main()
