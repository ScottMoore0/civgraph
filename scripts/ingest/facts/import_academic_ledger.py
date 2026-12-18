#!/usr/bin/env python3
"""Facts from the first 34 academic works the owner holds, read by stream w58-academic (17 Dec 2026) into one
ledger (one row per fact: work, page, person, office, date, value, status against Civgraph); imported on the
owner's decisions of 18 Dec 2026 (stream w59-academic). Facts only, each cited to the work and page; no text of a
work is held.

Inputs (outside the repository):
  --ledger   the ledger (w58-academic-ledger.csv)
  --report   where every row taken and what became of it is written

Writes (with --write):
  data/elections/persons/reference-occupations.json
      the first occupation of each TD who had none, from the earliest How Ireland Voted volume of 2002, 2007, 2011
      and 2016 that lists them (Appendix 2: the book's own short phrase, cited to the volume and page); and, as
      extra entries dated to the volume's general election (asAt), the wordings those volumes give for a TD whose
      held occupation another volume words differently. Rows of this step carry the ledger fact id (source.fact)
      and are taken out first, so a second run writes the file again unchanged.
"""
import argparse
import collections
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
PERSONS = os.path.join(REPO, 'data', 'elections', 'persons')
OCC_FILE = os.path.join(PERSONS, 'reference-occupations.json')
REGISTRY = os.path.join(PERSONS, 'person_registry.json')
MERGES = os.path.join(PERSONS, 'person_id_merges.csv')

# How Ireland Voted volumes (ledger rank -> the book as cited, the year of its general election)
HIV = {
    '1': ({'title': 'How Ireland Voted 2002', 'author': 'Michael Gallagher, Michael Marsh and Paul Mitchell (eds)',
           'year': 2003, 'doi': '10.1057/9780230379046'}, '2002'),
    '8': ({'title': 'How Ireland Voted 2007: The Full Story of Ireland\'s General Election',
           'author': 'Michael Gallagher and Michael Marsh (eds)', 'year': 2008, 'doi': '10.1057/9780230597990'}, '2007'),
    '2': ({'title': 'How Ireland Voted 2011: The Full Story of Ireland\'s Earthquake Election',
           'author': 'Michael Gallagher and Michael Marsh (eds)', 'year': 2011, 'doi': '10.1057/9780230354005'}, '2011'),
    '23': ({'title': 'How Ireland Voted 2016: The Election that Nobody Won', 'author': 'Michael Gallagher and Michael Marsh (eds)',
            'year': 2016, 'doi': '10.1007/978-3-319-40889-7'}, '2016'),
}
# Phrases the volume prints over two lines, the second below the first-preference figure, which the ledger's
# parse cut at the line end (read again on the volumes' text layer, pages as cited): fact id -> the whole phrase
WRAPPED = {
    'r01-0039a': 'Chief executive of Federation of Transport Operators',   # HIV 2002 p. 252
    'r01-0042a': 'Manager of legislative affairs for US company',          # HIV 2002 p. 252
    'r01-0057a': 'Accountant, financial director of Fianna Fáil',          # HIV 2002 p. 253
    'r01-0088a': 'Journalist, programme manager with Esat Digifone',       # HIV 2002 p. 254
    'r08-0063a': 'Accountant, financial director of Fianna Fáil',          # HIV 2007 p. 240
    'r08-0118a': 'Pensions consultant and senior account executive',      # HIV 2007 p. 242
    'r02-0026a': 'Service design and development facilitator',            # HIV 2011 p. 305
}
FIRST_NOTE = 'no occupation held'
OTHER_NOTE = 'held occupation differs in wording or date'


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def read_ledger(path):
    return list(csv.DictReader(open(path, encoding='utf-8-sig')))


class Persons:
    """The person ids Civgraph holds now; a ledger id merged since is followed to the id kept."""

    def __init__(self):
        reg = json.load(open(REGISTRY, encoding='utf-8'))
        self.ids = {str(e['personId']) for e in reg['entities']}
        self.names = {str(e['personId']): e['displayName'] for e in reg['entities']}
        self.kept = {}
        if os.path.exists(MERGES):
            for r in csv.DictReader(open(MERGES, encoding='utf-8')):
                self.kept[r['drop'].strip()] = r['keep'].strip()

    def current(self, pid):
        pid = (pid or '').strip()
        seen = set()
        while pid and pid not in self.ids and pid in self.kept and pid not in seen:
            seen.add(pid)
            pid = self.kept[pid]
        return pid if pid in self.ids else None


def occupation_rows(rows, persons, report):
    """-> {person id: [row]} for the occupations this step adds."""
    order = {r: int(y) for r, (_, y) in HIV.items()}
    occ = [r for r in rows if r['rank'] in HIV and r['fact_type'] == 'person_fact' and r['value'].startswith('occupation:')]
    first = collections.defaultdict(list)
    other = []
    for r in occ:
        if r['status'] == 'new' and r['note'] == FIRST_NOTE:
            first[r['civgraph_person_id']].append(r)
        elif r['status'] == 'new' and r['note'].startswith(OTHER_NOTE):
            other.append(r)
        else:
            report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': f"not taken: {r['status']}"
                           + (' (the held occupation agrees)' if r['status'] == 'agrees' else ''), 'target': r['civgraph_person_id']})
    out = collections.defaultdict(list)

    def entry(r, dated):
        src, year = HIV[r['rank']]
        value = WRAPPED.get(r['fact_id']) or r['value'].split(':', 1)[1].strip()
        value = re.sub(r'\s+', ' ', value.replace('ﬁ ', 'fi').replace('ﬁ', 'fi').replace('ﬂ', 'fl'))
        if not value:
            sys.exit(f"FAIL: {r['fact_id']}: no occupation printed")
        e = {'value': value}
        if dated:
            e['asAt'] = year
        e['source'] = {**{k: src[k] for k in ('title', 'author', 'year')}, 'page': r['page'].strip(), 'doi': src['doi'], 'fact': r['fact_id']}
        return e

    for pid_printed, group in sorted(first.items()):
        pid = persons.current(pid_printed)
        if not pid:
            for r in group:
                report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': 'listed: the person id is not held', 'target': pid_printed})
            continue
        group.sort(key=lambda r: order[r['rank']])
        out[pid].append(entry(group[0], False))
        report.append({'fact': group[0]['fact_id'], 'section': 'occupation', 'result': 'added: first occupation (the earliest volume)', 'target': pid})
        for r in group[1:]:
            same = r['value'].split(':', 1)[1].strip().lower() == group[0]['value'].split(':', 1)[1].strip().lower()
            report.append({'fact': r['fact_id'], 'section': 'occupation',
                           'result': 'not taken: a later volume, the same phrase' if same
                           else 'listed: a later volume words the first occupation differently (for the owner)', 'target': pid})
    for r in sorted(other, key=lambda r: (r['civgraph_person_id'], order[r['rank']])):
        pid = persons.current(r['civgraph_person_id'])
        if not pid:
            report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': 'listed: the person id is not held', 'target': r['civgraph_person_id']})
            continue
        out[pid].append(entry(r, True))
        report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': 'added: another volume\'s wording, dated to its election', 'target': pid})
    return out


def write_occupations(add, mine):
    doc = json.load(open(OCC_FILE, encoding='utf-8'))
    people = {pid: [x for x in rows if (x.get('source') or {}).get('fact') not in mine] for pid, rows in doc['people'].items()}
    for pid, rows in add.items():
        people.setdefault(pid, []).extend(rows)
    doc['people'] = dict(sorted(((k, v) for k, v in people.items() if v), key=lambda kv: int(kv[0])))
    return doc


def write_report(path, report):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=['fact', 'section', 'result', 'target'])
        w.writeheader()
        for row in sorted(report, key=lambda x: (x['section'], x['result'], x['fact'])):
            w.writerow(row)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--ledger', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    rows = read_ledger(a.ledger)
    ids = [r['fact_id'] for r in rows]
    if len(ids) != len(set(ids)):
        sys.exit('FAIL: the ledger repeats a fact id')
    persons = Persons()
    report = []
    occ = occupation_rows(rows, persons, report)
    mine = set(ids)
    counts = collections.Counter(r['section'] + ': ' + r['result'].split(' (')[0] for r in report)
    for k, v in sorted(counts.items()):
        print(f'{v:5} {k}')
    print(f'occupations: {sum(len(v) for v in occ.values())} entries for {len(occ)} persons')
    write_report(os.path.join(a.report, 'academic-ledger.csv'), report)
    if not a.write:
        return
    dump(OCC_FILE, write_occupations(occ, mine))


if __name__ == '__main__':
    main()
