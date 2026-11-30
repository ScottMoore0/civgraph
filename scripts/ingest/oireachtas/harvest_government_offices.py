#!/usr/bin/env python3
"""Harvest what build_government_tenures.py reads into .cache/oireachtas-governments/ (gitignored).

  houses-dail.json           the Dail terms (houseNo, dateRange) from the Oireachtas API
  dail-<n>.json              the members of the 28th Dail (1997) on, each membership with the offices
                             held during it (officeName, dateRange) and the member code
  seanad-<n>.json            the members of the 21st Seanad (1997) on, likewise (a senator can be a
                             Minister of State)
  debates/<date>.xml         the Dail Official Report of each sitting day that
                             data/offices/ie-government-official-report.json cites (tenures and corrections)
  divisions/<date>.json      the Dail divisions of each day a tenure there cites a division of

A file already in the cache is not fetched again (--refresh fetches everything). Requests are at
least two seconds apart and send no User-Agent.

  python scripts/ingest/oireachtas/harvest_government_offices.py [--refresh]
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CACHE = REPO / '.cache' / 'oireachtas-governments'
SUPPLEMENT = REPO / 'data' / 'offices' / 'ie-government-official-report.json'
API = 'https://api.oireachtas.ie/v1'
DEBATE_XML = 'https://data.oireachtas.ie/akn/ie/debateRecord/dail/{date}/debate/mul@/main.xml'
FIRST_DAIL, FIRST_SEANAD = 28, 21
DELAY = 2.0
_last = [0.0]


def fetch(url: str) -> bytes:
    wait = DELAY - (time.monotonic() - _last[0])
    if wait > 0:
        time.sleep(wait)
    request = urllib.request.Request(url, headers={'User-Agent': ''})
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
    debate_days = sorted({ref['date'] for t in supplement['tenures'] + supplement.get('corrections', []) for ref in t['debates']})
    division_days = sorted({ref['date'] for t in supplement['tenures'] for ref in t.get('divisions', [])})
    for day in debate_days:
        cached(CACHE / 'debates' / f'{day}.xml', DEBATE_XML.format(date=day), refresh)
    for day in division_days:
        cached(CACHE / 'divisions' / f'{day}.json',
               f'{API}/divisions?chamber_type=house&chamber=dail&date_start={day}&date_end={day}&limit=200', refresh)
    print(f'{len(numbers)} Dail terms, {len(debate_days)} debate days, {len(division_days)} division days in {CACHE}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
