#!/usr/bin/env python3
"""The terms of Dáil Éireann as a registry: data/registries/legislature-terms.json, one entry per
Dáil (house number, polling day, first meeting, dissolution) with the divisions on the nomination
of a Taoiseach (or the election of a President of the Executive Council) at its opening, each
cited.

  house number      the Houses of the Oireachtas houses API (api.oireachtas.ie/v1/houses)
  first meeting     the Dáil Official Report: the first sitting day after the previous Dáil's last
                    (the debates index of the Oireachtas API)
  dissolution       the President's Proclamation dissolving the Dáil, which the Official Report of
                    the next Dáil's first sitting prints (dissolutionFrom 'proclamation'); where it
                    prints none (the early Dála, and the sitting Dáil) the end of the house's date
                    range in the houses API ('houses-api'), which is not always the dissolution:
                    for the 31st Dáil it is the day before the 32nd met
  polling day       the general election Civgraph holds for Dáil Éireann after the previous Dáil's
                    first meeting, on or before this one's (data/catalogue/catalogue.json; its key
                    kept in `election` so a page can link to it). The houses API's own start date
                    is the polling day for some Dála and the first meeting for others, so it is
                    used for neither
  opening divisions the Oireachtas API's divisions, on the sitting days from the first meeting
                    whose Official Report has a section on choosing the head of government, on
                    that question, up to the first carried

Reads what harvest_government_offices.py caches in .cache/oireachtas-governments/ (houses-dail.json,
terms/debates-<n>.json, debates/<first meeting>.xml, divisions/<date>.json).

  python scripts/ingest/oireachtas/build_dail_terms.py [--check]
"""
from __future__ import annotations

import html
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CACHE = REPO / '.cache' / 'oireachtas-governments'
OUT = REPO / 'data' / 'registries' / 'legislature-terms.json'
CATALOGUE = REPO / 'data' / 'catalogue' / 'catalogue.json'
ACCESSED = '2026-12-01'
OIREACHTAS = 'Houses of the Oireachtas'
SITTING_URL = 'https://www.oireachtas.ie/en/debates/debate/dail/{date}/'
# the debate of a division on choosing the head of government
HEAD_OF_GOVERNMENT = re.compile(r'Taoiseach|President of the Executive Council|Executive Council', re.I)
# a day whose Official Report has a section on choosing one: its divisions are read
OPENING_SECTION = re.compile(r'^(Nomination|Election|Appointment) of (the )?(Taoiseach|President of the Executive Council)', re.I)
WINDOW_DAYS = 200  # the opening of a Dáil is looked for this many days from the house's start
PROCLAMATION = re.compile(r'hereby dissolve D[aá]il [EÉ]ireann on (?:[A-Z][a-z]+day, )?the (\d{1,2})(?:st|nd|rd|th)? day of ([A-Z][a-z]+),? (\d{4})')
MONTHS = {m: i for i, m in enumerate(['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
                                      'november', 'december'], 1)}


def ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def houses() -> list[dict]:
    """(house, start, end) of every Dáil the houses API lists, oldest first."""
    doc = json.loads((CACHE / 'houses-dail.json').read_text(encoding='utf-8'))
    return sorted(({'house': int(h['house']['houseNo']), 'start': h['house']['dateRange']['start'][:10],
                    'end': (h['house']['dateRange'].get('end') or '')[:10] or None} for h in doc['results']), key=lambda h: h['house'])


def window(prev_end: str | None, start: str) -> tuple[str, str]:
    """The dates the harvest reads the debates index for: from the day after the previous house's end
    (or 400 days before the house's start, for the first) to WINDOW_DAYS after its start."""
    s = date.fromisoformat(start)
    first = date.fromisoformat(prev_end) + timedelta(days=1) if prev_end else s - timedelta(days=400)
    return first.isoformat(), (s + timedelta(days=WINDOW_DAYS)).isoformat()


def sitting_days(n: int) -> list[dict]:
    """The Dáil's sitting days in the window the harvest read for house n: date and top-level section titles."""
    path = CACHE / 'terms' / f'debates-{n}.json'
    if not path.exists():
        sys.exit(f'FAIL: {path.name} not in the cache: run harvest_government_offices.py')
    out = []
    for r in json.loads(path.read_text(encoding='utf-8'))['results']:
        d = r['debateRecord']
        titles = [s['debateSection']['showAs'].strip() for s in d.get('debateSections') or [] if not s['debateSection'].get('parentDebateSection')]
        out.append({'date': d['date'], 'titles': titles})
    return sorted(out, key=lambda d: d['date'])


def opening_days(days: list[dict]) -> list[str]:
    """The sitting days on which the Official Report has a section on choosing the head of government."""
    return [d['date'] for d in days if any(OPENING_SECTION.search(t) for t in d['titles'])]


def first_meetings(hs: list[dict]) -> list[str]:
    """Each Dáil's first sitting: the first day of its window after the previous house's end and first sitting."""
    out: list[str] = []
    for i, h in enumerate(hs):
        prev_end = hs[i - 1]['end'] if i else None
        after = [d['date'] for d in sitting_days(h['house']) if (not prev_end or d['date'] > prev_end) and (not out or d['date'] > out[-1])]
        if not after:
            sys.exit(f"FAIL: no sitting of the {ordinal(h['house'])} Dáil found after {prev_end}")
        out.append(after[0])
    return out


def proclaimed_dissolution(first_meeting: str) -> str | None:
    """The day the Proclamation printed in the Official Report of a first sitting dissolved the previous Dáil."""
    path = CACHE / 'debates' / f'{first_meeting}.xml'
    if not path.exists():
        sys.exit(f'FAIL: debates/{first_meeting}.xml not in the cache: run harvest_government_offices.py')
    text = re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', path.read_text(encoding='utf-8'))))
    m = PROCLAMATION.search(text)
    if not m or m.group(2).lower() not in MONTHS:
        return None
    return f'{int(m.group(3)):04d}-{MONTHS[m.group(2).lower()]:02d}-{int(m.group(1)):02d}'


def general_elections() -> list[dict]:
    """The general elections of Dáil Éireann Civgraph holds (the catalogue's election entries), oldest first."""
    found: dict[str, dict] = {}

    def walk(node):
        if isinstance(node, dict):
            if node.get('bodySlug') == 'dail-eireann' and node.get('kind') == 'general' and re.match(r'^\d{4}-\d{2}-\d{2}$', str(node.get('date') or '')):
                found.setdefault(node['key'], {'key': node['key'], 'date': node['date']})
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(json.loads(CATALOGUE.read_text(encoding='utf-8')))
    return sorted(found.values(), key=lambda e: e['date'])


def opening_divisions(n: int, days: list[str]) -> list[dict]:
    """The divisions on choosing the head of government on those days, in order, up to the first carried."""
    out = []
    for day in days:
        path = CACHE / 'divisions' / f'{day}.json'
        if not path.exists():
            sys.exit(f'FAIL: divisions/{day}.json not in the cache: run harvest_government_offices.py')
        rows = [r['division'] for r in json.loads(path.read_text(encoding='utf-8'))['results']]
        for d in sorted(rows, key=lambda d: int(re.sub(r'\D', '', d['voteId']) or 0)):
            if not HEAD_OF_GOVERNMENT.search(d['debate']['showAs']):
                continue
            t = d['tallies']
            question = re.sub(r'\s+', ' ', ((d.get('subject') or {}).get('showAs') or '')).strip()
            outcome = d.get('outcome') if d.get('outcome') in ('Carried', 'Lost', 'Agreed') else ''
            out.append({
                'division': f"oireachtas:dail/{n}/{day}/{d['voteId']}", 'date': day, 'debate': d['debate']['showAs'].strip().rstrip('.'),
                **({'question': question} if re.search(r'nominat|elect', question, re.I) else {}),
                'outcome': outcome, 'ta': (t.get('taVotes') or {}).get('tally') or 0, 'nil': (t.get('nilVotes') or {}).get('tally') or 0,
                'staon': (t.get('staonVotes') or {}).get('tally') or 0, 'url': d['uri'],
            })
            if outcome in ('Carried', 'Agreed'):
                return out
    return out


def build() -> dict:
    hs = houses()
    elections = general_elections()
    firsts = first_meetings(hs)
    terms = []
    for i, h in enumerate(hs):
        first = firsts[i]
        poll = [e for e in elections if (not i or e['date'] > firsts[i - 1]) and e['date'] <= first]
        term = {'house': h['house'], 'name': f"{ordinal(h['house'])} Dáil"}
        if poll:
            term['pollingDay'] = poll[-1]['date']
            term['election'] = poll[-1]['key']
        term['firstMeeting'] = first
        nxt = firsts[i + 1] if i + 1 < len(hs) else None
        proclaimed = proclaimed_dissolution(nxt) if nxt else None
        term['dissolution'] = proclaimed or h['end']
        term['dissolutionFrom'] = 'proclamation' if proclaimed else 'houses-api'
        votes = opening_divisions(h['house'], opening_days([d for d in sitting_days(h['house']) if d['date'] >= first]))
        if votes:
            term['openingDivisions'] = votes
        term['citations'] = [
            {'kind': 'official', 'title': f"{OIREACHTAS}, houses: the {ordinal(h['house'])} Dáil", 'publisher': OIREACHTAS,
             'url': f"https://data.oireachtas.ie/ie/oireachtas/house/dail/{h['house']}", 'accessed': ACCESSED},
            {'kind': 'official', 'title': f"Dáil Éireann debate, {first}: the first sitting of the {ordinal(h['house'])} Dáil", 'publisher': OIREACHTAS,
             'url': SITTING_URL.format(date=first), 'accessed': ACCESSED},
        ]
        if proclaimed:
            term['citations'].append({'kind': 'official', 'title': f"Dáil Éireann debate, {nxt}: the Proclamation dissolving the {ordinal(h['house'])} Dáil",
                                      'publisher': OIREACHTAS, 'url': SITTING_URL.format(date=nxt), 'accessed': ACCESSED})
        terms.append(term)
    return {
        'schemaVersion': 1,
        'description': ('The terms of the legislatures, by body: for Dáil Éireann each Dáil\'s house number, polling day, first '
                        'meeting and dissolution, and the divisions on the nomination of a Taoiseach (or the election of a President '
                        'of the Executive Council) at its opening, up to the first carried. House numbers from the Houses of the '
                        'Oireachtas houses API; first meetings from the Dáil Official Report; dissolutions from the Proclamation the '
                        'next first sitting prints, else the houses API; polling days from the general election Civgraph holds (its key '
                        'in election); divisions from the Oireachtas divisions API. Written by scripts/ingest/oireachtas/build_dail_terms.py. '
                        'Schema: packages/registries/schemas/legislature-terms.schema.json.'),
        'bodies': {'dail': {'name': 'Dáil Éireann', 'electionsBody': 'dail-eireann', 'terms': terms}},
    }


def main(argv: list[str]) -> int:
    doc = build()
    terms = doc['bodies']['dail']['terms']
    print(f"{len(terms)} Dáil terms; {sum(1 for t in terms if t.get('pollingDay'))} with a polling day; "
          f"{sum(1 for t in terms if t['dissolutionFrom'] == 'proclamation')} dissolutions from the Proclamation; "
          f"{sum(len(t.get('openingDivisions') or []) for t in terms)} opening divisions")
    if '--check' in argv:
        return 0 if OUT.exists() and json.loads(OUT.read_text(encoding='utf-8')) == doc else 1
    OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(f'wrote {OUT.relative_to(REPO)}')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
