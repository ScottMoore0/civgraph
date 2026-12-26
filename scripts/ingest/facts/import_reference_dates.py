#!/usr/bin/env python3
"""Load dates of birth and death a reference book prints for people Civgraph holds (data/elections/persons/reference-dates.json).

--set dib (w68-offices): the Dictionary of Irish Biography (2009), volumes 1, 2, 5, 6 and 8: people with no date on Civgraph, and one date
of 15 more (owner, 26 Dec 2026: "I approve"). The dates that disagree with Civgraph's are left out and listed.

--set whos-who (w68-offices): Who's Who, What's What and Where in Ireland (1973): the dates of birth of office-holders and elected members,
living or not (owner, 26 Dec 2026: "Show dates of birth"; the rule is birth_date_rule.py).

--set officials (w68-offices): dates of office-holders who never stood for election, from works published online (Wikipedia with a second
source, Hansard, History of Parliament, The Irish Times and others). Each row names its own work (source, of the rows' sources) and its
address. A living person's date that only Wikipedia or Wikidata gives is marked oneSource (owner, 26 Dec 2026: "Include them").

A date of the Dictionary that another work contradicts is cut to the part both share, or left out where they share nothing (note says so).

The rows were prepared outside the repository and read against the page images:
  {"people": {id: {entry, volume?, page or url, born?, died?, approx?, note?, elected?, checkedAgainst?}}, "also": {id: the same}, "sources"?: {id: work}}
A person of "people" gets an entry of his own. One of "also" has an entry from another work: the date joins it, with its own citation in the
entry's also (also: {"died": {source, entry, volume, page}}). elected names the election a member with no office held here was elected at.
An entry or date Civgraph already holds stops the step: nothing is replaced, but for "exact":
  {"exact": {id: {entry, volume, page, pages?, born?, died?, held: {field: "1849"}, heldBy: {field: work}, hopGives?, checkedAgainst?}}}
a day or month the book gives for a year (or month) Civgraph shows, which must begin with it. The date shown is then the book's; the entry's
also keeps what the first work gives (first), and preferOver names it.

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
    'officials': {'tag': 'officials-dates@w68-birth-dates'},   # each row its own work
}
FIELDS = ('born', 'died')
BY_FIELD = ('approx', 'bookGives', 'checkedAgainst', 'hopGives', 'preferOver')   # what an entry says of one of its dates
CITED = ('entry', 'url', 'revision', 'volume', 'page')   # where a work gives the date
DATE = re.compile(r'\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$')


def without(entry, tag):
    """An entry as it was before this set's fields joined it (also)."""
    mine = [f for f, a in (entry.get('also') or {}).items() if tag in a.get('facts', [])]
    if not mine:
        return entry
    also = {f: a for f, a in entry['also'].items() if f not in mine}
    # every key stays where it stands, so a second run writes the same file
    rest = {**entry, 'also': also, **{k: {f: v for f, v in entry[k].items() if f not in mine} for k in BY_FIELD if entry.get(k)}}
    rest = {k: v for k, v in rest.items() if k not in mine and v not in ({}, None)}
    for f in mine:   # a more exact date gives way to what the first work gave
        for k, v in (entry['also'][f].get('first') or {}).items():
            rest[k] = v if k in FIELDS else {**(rest.get(k) or {}), f: v}
    return rest


def ordered(entry):
    """One order of keys for an entry whose date was replaced, so a second run writes the same file."""
    entry = {k: {f: v[f] for f in FIELDS if f in v} if k in (*BY_FIELD, 'also') else v for k, v in entry.items()}
    return {**{k: entry[k] for k in ('source', *CITED, *FIELDS) if k in entry}, **dict(sorted((k, v) for k, v in entry.items() if k not in ('source', *CITED, *FIELDS)))}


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
    works = {this['source']: this['work']} if 'source' in this else rows['sources']

    def source(r):
        return this.get('source') or r['source']

    def check(pid, r):
        dates = [r[f] for f in FIELDS if r.get(f)]
        if not dates or not all(DATE.match(d) for d in dates):
            problems.append(f'{pid} {r["entry"]}: dates {dates}')
        if not str(r.get('page') or r.get('url') or '').strip():
            problems.append(f'{pid} {r["entry"]}: no page and no address')
        if source(r) not in works:
            problems.append(f'{pid} {r["entry"]}: no work {source(r)}')
        died = this.get('dead') or r.get('died') or (people.get(pid) or {}).get('died')
        if r.get('born') and not birth_date_allowed(died, pid in holders, r.get('elected')):
            problems.append(f'{pid} {r["entry"]}: a date of birth of a person who may be living, with no office and never elected')

    for pid, r in (rows.get('people') or {}).items():
        check(pid, r)
        if pid in people:
            problems.append(f'{pid} {r["entry"]}: has an entry from {people[pid]["source"]}')
        people[pid] = {'source': source(r), **{k: r[k] for k in (*CITED, *FIELDS, 'approx', 'checkedAgainst', 'matchedBy', 'note', 'elected', 'oneSource') if r.get(k)}, 'facts': [tag]}
    for pid, r in (rows.get('also') or {}).items():
        check(pid, r)
        entry = people.get(pid)
        if not entry or any(entry.get(f) for f in FIELDS if r.get(f)):
            problems.append(f'{pid} {r["entry"]}: no entry of another work without that date')
            continue
        cite = {'source': source(r), **{k: r[k] for k in (*CITED, 'matchedBy') if r.get(k)}, 'facts': [tag]}
        entry = {**entry, **{f: r[f] for f in FIELDS if r.get(f)}, 'also': {**(entry.get('also') or {}), **{f: cite for f in FIELDS if r.get(f)}}}
        for k in ('approx', 'checkedAgainst'):
            if r.get(k):
                entry[k] = {**(entry.get(k) or {}), **r[k]}
        people[pid] = entry
    for pid, r in (rows.get('exact') or {}).items():
        check(pid, r)
        fields = [f for f in FIELDS if r.get(f)]
        entry = people.get(pid) or {'source': source(r), **{k: r[k] for k in (*CITED, 'pages') if r.get(k)}, 'facts': [tag]}
        for f in fields:
            if not r[f].startswith(r['held'][f] + '-') or entry.get(f) not in (None, r['held'][f]):
                problems.append(f'{pid} {r["entry"]}: {f} {r[f]} is not a more exact {entry.get(f) or r["held"][f]}')
        said = {'preferOver': {f: f'{r["heldBy"][f]} gives {r["held"][f]}' for f in fields}, **{k: r.get(k) or {} for k in ('hopGives', 'checkedAgainst')}}
        for f in fields:
            first = {**({f: entry[f]} if entry.get(f) else {}), **{k: entry[k][f] for k in BY_FIELD if f in (entry.get(k) or {})}}
            if tag not in entry.get('facts', []):
                cite = {'source': source(r), **{k: r[k] for k in CITED if r.get(k)}, **({'page': r['pages'][f]} if r.get('pages') else {}), 'facts': [tag]}
                entry = {**entry, 'also': {**(entry.get('also') or {}), f: {**cite, **({'first': first} if first else {})}}}
            for k in BY_FIELD:
                value = {**{g: v for g, v in (entry.get(k) or {}).items() if g != f}, **({f: said[k][f]} if f in said.get(k, {}) else {})}
                entry = {**{g: v for g, v in entry.items() if g != k}, **({k: value} if value else {})}
            entry = {**entry, f: r[f]}
        entry = ordered(entry)
        people[pid] = entry
    if problems:
        sys.exit('FAIL:\n  ' + '\n  '.join(problems))
    for k, work in works.items():
        ref['sources'][k] = work if 'source' in this else ref['sources'].get(k, work)   # a work held keeps its entry
    ref['people'] = dict(sorted(people.items(), key=lambda kv: int(kv[0])))
    print(f"{len(rows.get('people') or {})} entries, {len(rows.get('also') or {})} dates added to entries of other works, {len(rows.get('exact') or {})} people with a more exact date")
    if a.write:
        dump(DATES_FILE, ref)


if __name__ == '__main__':
    main()
