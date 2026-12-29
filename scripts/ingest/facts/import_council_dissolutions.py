#!/usr/bin/env python3
"""The local authorities the Irish state dissolved: when, until when, and who took their place.

The owner's answer of 27 Dec 2026 to question 133: record a dissolution with its source and, where no source names the commissioner, say so.
The rows are data/facts/council-dissolutions.json. Most are the table "Local authorities dissolved in independent Ireland since 1922" (Matthew
Potter, The Municipal Revolution in Ireland, 2011, pp. 444-445), for the councils that Civgraph holds an institution of. Exact days, and the
names of commissioners, are from the page cited beside them. A body the table has and Civgraph does not is in `notHeld` of the same file.

Writes `dissolutions` of each institution in data/offices/offices.json, and the institutions and offices of `added`. A second run writes the
same file. The page of an office of the body shows them (scripts/build/build-office-pages.mjs).

  python scripts/ingest/facts/import_council_dissolutions.py [--write]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from council_facts import undated_office   # noqa: E402
from import_ulster_directories import OFFICES_FILE, dump   # noqa: E402

ROWS_FILE = os.path.join(HERE, '..', '..', '..', 'data', 'facts', 'council-dissolutions.json')


def main():
    with open(ROWS_FILE, encoding='utf-8') as fh:
        rows = json.load(fh)
    with open(OFFICES_FILE, encoding='utf-8') as fh:
        doc = json.load(fh)
    # "wicklow:image 48": an image is named in the title only, the page field takes a page number.
    cite = lambda key: {**rows['sources'][key.split(':')[0]], **({'page': key.split(':')[1]} if key.split(':')[1].isdigit() else {}),
                        'title': f"{rows['sources'][key.split(':')[0]]['title']}, {'p. ' if key.split(':')[1].isdigit() else ''}{key.split(':')[1]}"}
    known, offices = {i['id']: i for i in doc['institutions']}, {o['id'] for o in doc['offices']}
    for a in rows['added']:
        if a['institution']['id'] not in known:
            doc['institutions'].append(a['institution'])
            known[a['institution']['id']] = a['institution']
        if a['office']['id'] not in offices:
            doc['offices'].append(undated_office(a['office']['id'], a['office']['name'], a['institution']['id'], a['office']['kind']))
    for i in doc['institutions']:
        i.pop('dissolutions', None)
    for r in rows['dissolutions']:
        if r['institution'] not in known:
            sys.exit(f"FAIL: no institution {r['institution']}")
        entry = {k: r[k] for k in ('dissolved', 'restored', 'abolished', 'replacedBy', 'commissioners') if k in r}
        known[r['institution']].setdefault('dissolutions', []).append({**entry, 'citations': [cite(c) for c in r['cite']]})
    print(f"{len(rows['dissolutions'])} dissolutions of {len({r['institution'] for r in rows['dissolutions']})} bodies, "
          f"{sum(1 for r in rows['dissolutions'] if not r.get('commissioners') and r['replacedBy'] == 'commissioner')} with no commissioner named; {len(rows['notHeld'])} rows of the table not held")
    if '--write' in sys.argv:
        dump(OFFICES_FILE, doc)


if __name__ == '__main__':
    main()
