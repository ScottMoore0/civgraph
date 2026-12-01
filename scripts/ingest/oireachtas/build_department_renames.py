#!/usr/bin/env python3
"""Join the titles of the Irish ministers into lineages: data/offices/offices.json `renames`, one entry
per Alteration of Name of Department and Title of Minister Order (irishstatutebook.ie), each with
the minister's title before and after, the day the order came into operation (or, where it names
none, the day it was made: dateBasis 'made'), and the order cited.

Each title stays its own office (ie-minister-for-<title>, the per-title records of
build_government_tenures.py and the Elliott & Flackes import); a rename names the office it
continues from and the office it continues as, where offices.json holds them (the office id of a
title no tenure holds is left out, the title kept). An order transfers no functions: a department
split or merged by a Transfer of Departmental Administration and Ministerial Functions Order is not
a rename and is not joined here.

Reads the orders harvest_government_offices.py caches (.cache/oireachtas-governments/statutes/:
the statutory instruments listed for each year, si-lists/<year>.html, and each order,
orders/<year>-<number>.html). Rewrites only the `renames` of offices.json.

  python scripts/ingest/oireachtas/build_department_renames.py [--check]
"""
from __future__ import annotations

import html
import json
import re
import sys
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
STATUTES = REPO / '.cache' / 'oireachtas-governments' / 'statutes'
OFFICES = REPO / 'data' / 'offices' / 'offices.json'
ORDER_URL = 'https://www.irishstatutebook.ie/eli/{year}/si/{number}/made/en/html'
LISTED = re.compile(r'<a href="/(\d{4})/en/si/(\d+)\.html">(.*?)</a>', re.S)
MONTHS = {m: i for i, m in enumerate(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
                                      'october', 'november', 'december'], 1)}
# the minister's title before and after: "... the Minister for X, is hereby altered, in the Irish
# language, to that of ... and, in the English language, to that of the Minister for Y."
MINISTER = re.compile(r'in the English language,? the Minister for (.+?),? is (?:hereby )?altered,?(?: in the Irish language,? to that of .+?'
                      r' and,?)? in the English lang\w*,? to that of the Minister for (.+?)\. ', re.S)
DEPARTMENT = re.compile(r'in the English language,? (?:the )?Department of (.+?),? is (?:hereby )?altered,?(?: in the Irish language,? to that of .+?'
                        r' and,?)? in the English lang\w*,? to that of (?:the )?Department of (.+?)\. ', re.S)
OPERATION = re.compile(r'comes? into operation on (?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: day of)? ([A-Z][a-z]+),?(?: (\d{4}))?')
# an order that names no day of coming into operation took effect when made
MADE = re.compile(r'GIVEN under [^.]{0,80}?(\d{1,2})(?:st|nd|rd|th)? ?(?:day of )?([A-Z][a-z]+),? (\d{4})')


def text_of(path: Path) -> str:
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', path.read_text(encoding='utf-8', errors='replace'))))


def fold(text: str) -> str:
    text = unicodedata.normalize('NFKD', str(text or '')).encode('ascii', 'ignore').decode('ascii').lower()
    return re.sub(r'[^a-z0-9]+', ' ', re.sub(r"[’'`.]", '', text)).strip()


def listed_orders() -> list[tuple[int, int, str]]:
    """(year, number, title) of every Alteration of Name order the year listings hold."""
    out = []
    for path in sorted((STATUTES / 'si-lists').glob('*.html')):
        for m in LISTED.finditer(path.read_text(encoding='utf-8', errors='replace')):
            title = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', m.group(3)))).strip().rstrip('.')
            if 'Alteration of Name of Department' in title:
                out.append((int(m.group(1)), int(m.group(2)), title))
    return sorted(set(out))


def office_id(title: str, have: set[str]) -> str | None:
    """The office of a minister's title, with or without a leading 'the' (the member records drop it)."""
    for name in (title, re.sub(r'^the ', '', title, flags=re.I)):
        candidate = 'ie-minister-for-' + fold(name).replace(' ', '-')
        if candidate in have:
            return candidate
    return None


def read_order(year: int, number: int, title: str) -> dict:
    path = STATUTES / 'orders' / f'{year}-{number}.html'
    if not path.exists():
        sys.exit(f'FAIL: {path.name} not in the cache: run harvest_government_offices.py')
    text = text_of(path)
    m = MINISTER.search(text) or DEPARTMENT.search(text)
    if not m:
        sys.exit(f'FAIL: {title}: no altered title found')
    op = OPERATION.search(text)
    basis = 'operation'
    if not op or op.group(2).lower() not in MONTHS:
        op, basis = MADE.search(text), 'made'
    if not op or op.group(2).lower() not in MONTHS:
        sys.exit(f'FAIL: {title}: no day of coming into operation or of making found')
    day = f"{int(op.group(3) or year):04d}-{MONTHS[op.group(2).lower()]:02d}-{int(op.group(1)):02d}"
    tidy = lambda s: re.sub(r'\s+', ' ', s).strip()  # noqa: E731
    return {'fromName': f'Minister for {tidy(m.group(1))}', 'toName': f'Minister for {tidy(m.group(2))}', 'date': day,
            **({'dateBasis': 'made'} if basis == 'made' else {}),
            'citations': [{'kind': 'official', 'title': f'{title} (S.I. No. {number} of {year})', 'publisher': 'Government of Ireland',
                           'url': ORDER_URL.format(year=year, number=number)}]}


def build(offices: dict) -> list[dict]:
    have = {o['id'] for o in offices['offices']}
    renames = []
    for year, number, title in listed_orders():
        r = read_order(year, number, title)
        old, new = office_id(r['fromName'][len('Minister for '):], have), office_id(r['toName'][len('Minister for '):], have)
        renames.append({'fromName': r['fromName'], **({'from': old} if old else {}), 'toName': r['toName'], **({'to': new} if new else {}),
                        'date': r['date'], **({'dateBasis': r['dateBasis']} if r.get('dateBasis') else {}), 'citations': r['citations']})
    return sorted(renames, key=lambda r: (r['date'], r['fromName']))


def main(argv: list[str]) -> int:
    offices = json.loads(OFFICES.read_text(encoding='utf-8'))
    renames = build(offices)
    joined = sum(1 for r in renames if r.get('from') and r.get('to'))
    print(f'{len(renames)} renames; {joined} join two offices offices.json holds, '
          f'{sum(1 for r in renames if bool(r.get("from")) != bool(r.get("to")))} one, the rest none')
    if '--check' in argv:
        return 0 if offices.get('renames') == renames else 1
    offices['renames'] = renames
    OFFICES.write_text(json.dumps(offices, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(f'wrote {OFFICES.relative_to(REPO)} renames')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
