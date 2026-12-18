#!/usr/bin/env python3
"""Load the Irish judicial terms of the w58-academic ledger (rank 32) into data/offices/tenures/academic-w59-judges.json.

An owner question of 18 Dec 2026 (w59-academic, droppable): the Lord Chancellors of Ireland and the Lords Justices
of Appeal in Chancery of 1852-77 that the journal article names, with the new office of Lord Justice of Appeal in
Chancery in Ireland. Joseph Napier's appointment of July 1866 is not filed: he withdrew his acceptance on 28 July
1866 and never sat (the article, p. 92). Four judges Civgraph does not hold are registered (906001-906004).

Each citation names its ledger row as `fact: "<row>@w59-judges"`, so the academic-ledger step (which strips the
ledger's own row ids from other tenure files before it rewrites them) leaves these alone.

  python scripts/ingest/facts/import_academic_judges.py --ledger <w58-academic-ledger.csv> [--write]
"""
import argparse
import csv
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
OUT_FILE = os.path.join(REPO, 'data', 'offices', 'tenures', 'academic-w59-judges.json')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
BLOCK = (906001, 906099)
TAG = '@w59-judges'

LJ = 'lord-justice-of-appeal-in-chancery-ireland'
LC = 'lord-chancellor-of-ireland'
CJ = 'chief-justice-of-the-irish-kings-bench'
REGISTER = {'906001': 'Maziere Brady', '906002': 'Francis Blackburne', '906003': 'Abraham Brewster', '906004': 'Jonathan Christian'}
HELD = {'123805': 'Joseph Napier, MP for Dublin University (the Commons record Civgraph holds)',
        '123803': 'James Whiteside, MP for Dublin University (the Commons record Civgraph holds)'}
HOW_NEW = 'registered by this step (a judge Civgraph does not hold; named in the cited article)'
# fact row -> (office, person, start, end, began, ended)
TERMS = {
    'r32-0002': (LC, '906002', None, '1852', None, None),
    'r32-0001': (LC, '906001', '1852', '1858-02', 'appointed', None),
    'r32-0003': (LJ, '906002', '1856-11', '1866-07', 'appointed', None),
    'r32-0004': (LC, '123805', '1858-02', '1859-06', 'appointed', None),
    'r32-0005': (LC, '906001', '1859-06', '1866-06', 'appointed', None),
    'r32-0006': (LC, '906002', '1866-07', '1867-03', 'appointed', 'resigned'),
    'r32-0008': (LJ, '906003', '1866-07', '1867-03', 'appointed', None),
    'r32-0009': (LC, '906003', '1867-03', None, 'appointed', None),
    'r32-0010': (LJ, '906004', '1867-03', '1877-12', 'appointed', 'office-abolished'),
    'r32-0011': (CJ, '123803', '1866-07', None, 'appointed', None),
}
NOT_FILED = {'r32-0007': "Joseph Napier's appointment as Lord Justice, July 1866: acceptance withdrawn 28 July 1866, never sat"}


def precision(d):
    return None if not d else {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--ledger', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    rows = {r['fact_id']: r for r in csv.DictReader(open(a.ledger, encoding='utf-8-sig')) if r['rank'] == '32'}
    missing = set(TERMS) - set(rows)
    if missing:
        sys.exit(f'FAIL: the ledger lacks {sorted(missing)}')
    from import_academic_ledger import ledger_citation   # noqa: E402
    from import_journal_offices import tenure_id   # noqa: E402

    def cite(fid):
        c = ledger_citation(rows[fid])
        c['fact'] = fid + TAG
        return c

    taken, tenures = set(), []
    for fid, (oid, pid, start, end, began, ended) in TERMS.items():
        t = {'id': None, 'personId': pid, 'officeId': oid, 'start': start, 'startPrecision': precision(start), 'end': end,
             'endPrecision': precision(end), 'began': began, 'ended': ended if end else None,
             'matchedBy': HELD.get(pid, HOW_NEW), 'citations': [cite(fid)]}
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or t['end'] or '', t['id']))
    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    if not any(o['id'] == LJ for o in off['offices']):
        off['offices'].append({'id': LJ, 'name': 'Lord Justice of Appeal in Chancery in Ireland', 'institution': 'irish-administration',
                               'jurisdiction': 'ireland', 'kind': 'judge', 'start': '1856', 'startPrecision': 'year', 'end': '1877',
                               'endPrecision': 'year', 'nameHistory': [], 'citations': [cite('r32-0003'), cite('r32-0010')],
                               'note': 'A judge of the Court of Appeal in Chancery in Ireland, set up in 1856 and ended by the Judicature Act of 1877.'})
    first = {}
    basis = {}
    for t in tenures:
        if t['personId'] in REGISTER:
            first.setdefault(t['personId'], t['citations'][0])
            basis.setdefault(t['personId'], set()).add(t['officeId'])
    persons = [{'personId': pid, 'key': REGISTER[pid].lower(), 'displayName': REGISTER[pid], 'aliases': [REGISTER[pid]],
                'officialPersonIds': [], 'basis': sorted(basis[pid]), 'citations': [dict(first[pid])]} for pid in sorted(REGISTER)]
    print(f'judges: {len(tenures)} tenures, {len(persons)} persons registered; not filed: {sorted(NOT_FILED)}')
    if not a.write:
        return
    dump(OFFICES_FILE, off)
    dump(OUT_FILE, {'schemaVersion': 1, 'description': (
        'Terms of the Lord Chancellors of Ireland, the Lords Justices of Appeal in Chancery in Ireland and one Chief Justice, '
        '1852-77, from the journal article the w58-academic ledger read (rank 32), each cited to its page. Written by '
        'scripts/ingest/facts/import_academic_judges.py (w59-academic, an owner question of 18 Dec 2026). Napier\'s withdrawn '
        'appointment of July 1866 is not filed.'), 'tenures': tenures})
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    others = [p for p in nc['persons'] if not (BLOCK[0] <= int(p['personId']) <= BLOCK[1])]
    clash = {p['key'] for p in others} & {p['key'] for p in persons}
    if clash:
        sys.exit(f'FAIL: registered already under another id: {sorted(clash)}')
    nc['persons'] = others + persons
    dump(NONCAND_FILE, nc)


if __name__ == '__main__':
    main()
