#!/usr/bin/env python3
"""Load the party leader terms of the w58-academic ledger (rank 3) into data/offices/tenures/academic-w59-leaders.json.

An owner question of 18 Dec 2026 (w59-academic, droppable): the leaders of Fianna Fail before 1966, Fine Gael before
1965 and Labour before 1977 that Marsh (1993), Table 1, lists and Civgraph does not hold, at the year the table gives,
and the two Fine Gael presidents its note names (a new office: Fine Gael's president and the leader of its
parliamentary party were different people in 1933-34 and 1944-59). Three years the text layer garbles are read with
a second source: de Valera from 1926 (the party was founded in 1926; the table prints 1925), W. T. Cosgrave from 1933
and Dillon from 1959 (elected 21 October 1959). Rows that agree with a held term are not repeated.

Each citation names its ledger row as `fact: "<row>@w59-leaders"`, so the academic-ledger step leaves these alone.

  python scripts/ingest/facts/import_academic_leaders.py --ledger <w58-academic-ledger.csv> [--write]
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
OUT_FILE = os.path.join(REPO, 'data', 'offices', 'tenures', 'academic-w59-leaders.json')
TAG = '@w59-leaders'
FF, FG, LAB, FGP = 'fianna-fail-leader', 'fine-gael-leader', 'irish-labour-leader', 'fine-gael-president'
PARL = 'Leader of the parliamentary party only (Marsh 1993, Table 1).'
WIKI = lambda title: {'kind': 'web', 'title': f'Wikipedia, "{title}"', 'url': 'https://en.wikipedia.org/wiki/' + title.replace(' ', '_'), 'accessed': '2026-12-18'}
# fact row -> (office, person, start, end, note, second sources for a year the text layer garbles)
TERMS = {
    'r03-0001': (FF, '112666', '1926', '1959', None, [WIKI('Leader of Fianna Fáil')]),
    'r03-0002': (FF, '112669', '1959', '1966', None, []),
    'r03-0006': (FG, '100052', '1933', '1944', PARL, [WIKI('Leader of Fine Gael')]),
    'r03-0007': (FG, '100194', '1944', '1944', PARL, []),
    'r03-0008': (FG, '100044', '1944', '1948', None, []),
    'r03-0009': (FG, '100062', '1948', '1957', PARL + ' Printed as "Declan Costello".', []),
    'r03-0010': (FG, '100045', '1959', '1965', None, [WIKI('Leader of Fine Gael')]),
    'r03-0015': (LAB, '113157', '1922', '1927', None, []),
    'r03-0016': (LAB, '100792', '1927', '1932', None, []),
    'r03-0017': (LAB, '100053', '1932', '1960', None, []),
    'r03-0018': (LAB, '100279', '1960', '1977', None, []),
    'r03-0022': (FGP, '103251', '1933', '1934', None, []),
    'r03-0023': (FGP, '100044', '1944', None, None, []),
}
HOW = 'the person the w58-academic ledger joined on name, party and the seats held in the period'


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
    rows = {r['fact_id']: r for r in csv.DictReader(open(a.ledger, encoding='utf-8-sig')) if r['rank'] == '3'}
    if set(TERMS) - set(rows):
        sys.exit(f'FAIL: the ledger lacks {sorted(set(TERMS) - set(rows))}')
    from import_academic_ledger import ledger_citation   # noqa: E402
    from import_journal_offices import tenure_id   # noqa: E402
    taken, tenures = set(), []
    for fid, (oid, pid, start, end, note, second) in TERMS.items():
        c = ledger_citation(rows[fid])
        c['fact'] = fid + TAG
        t = {'id': None, 'personId': pid, 'officeId': oid, 'start': start, 'startPrecision': precision(start), 'end': end,
             'endPrecision': precision(end), 'began': None, 'ended': None}
        if note:
            t['note'] = note
        t['matchedBy'] = HOW
        t['citations'] = [c] + [dict(s, fact=fid + TAG) for s in second]
        t['id'] = tenure_id(t, taken)
        tenures.append(t)
    tenures.sort(key=lambda t: (t['officeId'], t['start'] or '', t['id']))
    off = json.load(open(OFFICES_FILE, encoding='utf-8'))
    if not any(o['id'] == FGP for o in off['offices']):
        off['offices'].append({'id': FGP, 'name': 'President, Fine Gael', 'institution': 'party-fine-gael', 'jurisdiction': 'ireland',
                               'kind': 'party-president', 'partyId': 'fine-gael', 'start': None, 'startPrecision': None, 'end': None,
                               'endPrecision': None, 'nameHistory': [], 'citations': [dict(ledger_citation(rows['r03-0022']), fact='r03-0022' + TAG)]})
    print(f'leaders: {len(tenures)} tenures')
    if a.write:
        dump(OFFICES_FILE, off)
        dump(OUT_FILE, {'schemaVersion': 1, 'description': (
            'Party leader terms of Fianna Fáil, Fine Gael and Labour that Civgraph did not hold, and two Fine Gael presidents, '
            'from Marsh (1993), Table 1, the w58-academic ledger rank 3, at the year the table gives; a year the text layer '
            'garbles is read with a second source, cited beside it. Written by scripts/ingest/facts/import_academic_leaders.py '
            '(w59-academic, an owner question of 18 Dec 2026).'), 'tenures': tenures})


if __name__ == '__main__':
    main()
