#!/usr/bin/env python3
"""Harvest what build_government_tenures.py reads into .cache/oireachtas-governments/ (gitignored).

  houses-dail.json           the Dail terms (houseNo, dateRange) from the Oireachtas API
  dail-<n>.json              the members of the 28th Dail (1997) on, each membership with the offices
                             held during it (officeName, dateRange) and the member code
  seanad-<n>.json            the members of the 21st Seanad (1997) on, likewise (a senator can be a
                             Minister of State)
  debates/<date>.xml         the Dail Official Report of each sitting day that
                             data/offices/ie-government-official-report.json cites (tenures and corrections)
                             or data/offices/ie-government-appointments.json cites; a Seanad day it
                             cites as debates/seanad-<date>.xml
  divisions/<date>.json      the Dail divisions of each day a tenure there cites a division of
  terms/debates-<n>.json     the Dail debates index from the previous Dail's dissolution to 200 days
                             after each Dail's start, and divisions/<date>.json for each day there
                             with a section on choosing the Taoiseach (build_dail_terms.py reads them)
  statutes/si-lists/<year>.html   the statutory instruments of each year from 1924 (irishstatutebook.ie)
  statutes/orders/<year>-<number>.html   each Alteration of Name of Department and Title of Minister
                             Order those lists hold (build_department_renames.py reads them)

A file already in the cache is not fetched again (--refresh fetches everything). Requests are at
least two seconds apart and send only the library's default User-Agent.

  python scripts/ingest/oireachtas/harvest_government_offices.py [--refresh]
"""
from __future__ import annotations

import html
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CACHE = REPO / '.cache' / 'oireachtas-governments'
SUPPLEMENT = REPO / 'data' / 'offices' / 'ie-government-official-report.json'
APPOINTMENTS = REPO / 'data' / 'offices' / 'ie-government-appointments.json'
API = 'https://api.oireachtas.ie/v1'
DEBATE_XML = 'https://data.oireachtas.ie/akn/ie/debateRecord/{chamber}/{date}/debate/mul@/main.xml'
SI_LIST = 'https://www.irishstatutebook.ie/eli/{year}/si/'
SI_ORDER = 'https://www.irishstatutebook.ie/eli/{year}/si/{number}/made/en/print'
FIRST_SI_YEAR = 1924
FIRST_DAIL, FIRST_SEANAD = 28, 21
DELAY = 2.0
_last = [0.0]


def fetch(url: str) -> bytes:
    wait = DELAY - (time.monotonic() - _last[0])
    if wait > 0:
        time.sleep(wait)
    request = urllib.request.Request(url)
    with urllib.request.urlopen(request, timeout=60) as response:
        body = response.read()
    _last[0] = time.monotonic()
    return body


def cached(path: Path, url: str, refresh: bool) -> bytes:
    if path.exists() and not refresh:
        return path.read_bytes()
    body = fetch(url)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(body)
    print(f'fetched {url}', file=sys.stderr)
    return body


def main(argv: list[str]) -> int:
    refresh = '--refresh' in argv
    houses = json.loads(cached(CACHE / 'houses-dail.json', f'{API}/houses?chamber=dail&limit=100', refresh))
    numbers = sorted(int(h['house']['houseNo']) for h in houses['results'] if int(h['house']['houseNo']) >= FIRST_DAIL)
    for n in numbers:
        cached(CACHE / f'dail-{n}.json', f'{API}/members?chamber=dail&house_no={n}&limit=500', refresh)
    seanads = json.loads(cached(CACHE / 'houses-seanad.json', f'{API}/houses?chamber=seanad&limit=100', refresh))
    for n in sorted(int(h['house']['houseNo']) for h in seanads['results'] if FIRST_SEANAD <= int(h['house']['houseNo']) < 100):
        cached(CACHE / f'seanad-{n}.json', f'{API}/members?chamber=seanad&house_no={n}&limit=500', refresh)
    supplement = json.loads(SUPPLEMENT.read_text(encoding='utf-8'))
    appointed = json.loads(APPOINTMENTS.read_text(encoding='utf-8'))
    debate_days = sorted({(ref.get('chamber') or 'dail', ref['date'])
                          for t in supplement['tenures'] + supplement.get('corrections', []) + appointed['tenures'] for ref in t['debates']})
    division_days = sorted({ref['date'] for t in supplement['tenures'] for ref in t.get('divisions', [])})
    for chamber, day in debate_days:
        name = f'{day}.xml' if chamber == 'dail' else f'{chamber}-{day}.xml'
        cached(CACHE / 'debates' / name, DEBATE_XML.format(chamber=chamber, date=day), refresh)
    for day in division_days:
        cached(CACHE / 'divisions' / f'{day}.json',
               f'{API}/divisions?chamber_type=house&chamber=dail&date_start={day}&date_end={day}&limit=200', refresh)
    # the terms of the Dail: each one's opening sittings and the divisions on choosing the Taoiseach
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from build_dail_terms import houses as dail_houses, opening_days, sitting_days, window  # noqa: E402
    term_list = dail_houses()
    for i, h in enumerate(term_list):
        start, end = window(term_list[i - 1]['end'] if i else None, h['start'])
        cached(CACHE / 'terms' / f"debates-{h['house']}.json",
               f'{API}/debates?chamber_type=house&chamber=dail&date_start={start}&date_end={end}&limit=500', refresh)
        prev_end = term_list[i - 1]['end'] if i else None
        after = [d for d in sitting_days(h['house']) if not prev_end or d['date'] > prev_end]
        for day in opening_days(after):
            cached(CACHE / 'divisions' / f'{day}.json',
                   f'{API}/divisions?chamber_type=house&chamber=dail&date_start={day}&date_end={day}&limit=200', refresh)
        if after:  # the first sitting prints the Proclamation dissolving the previous Dail
            cached(CACHE / 'debates' / f"{after[0]['date']}.xml", DEBATE_XML.format(chamber='dail', date=after[0]['date']), refresh)
    orders = 0
    for year in range(FIRST_SI_YEAR, time.localtime().tm_year + 1):
        listing = cached(CACHE / 'statutes' / 'si-lists' / f'{year}.html', SI_LIST.format(year=year), refresh).decode('utf-8', 'replace')
        for m in re.finditer(r'<a href="/(\d{4})/en/si/(\d+)\.html">(.*?)</a>', listing, re.S):
            if 'Alteration of Name of Department' in html.unescape(re.sub(r'<[^>]+>', '', m.group(3))):
                cached(CACHE / 'statutes' / 'orders' / f'{m.group(1)}-{int(m.group(2))}.html',
                       SI_ORDER.format(year=m.group(1), number=int(m.group(2))), refresh)
                orders += 1
    print(f'{len(numbers)} Dail terms, {len(debate_days)} debate days, {len(division_days)} division days, '
          f'{orders} rename orders in {CACHE}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
