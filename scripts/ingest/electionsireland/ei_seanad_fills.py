"""Seanad general elections held as winners only (1993, 1997): every candidate's first preference
from ElectionsIreland.org's panel pages, as source-checked fixes (batch ei-seanad-2026-11-29).

ElectionsIreland.org (Christopher Took and Seán Donnelly) is used with credit (owner, 29 Nov 2026).
Its result page for a panel gives each candidate's first preferences (ballot papers), the count
they were elected or excluded at, and their party. A contest is filled only when the page's
winners are exactly the members Civgraph already holds (from the Houses of the Oireachtas) and
their number is the seats. Panel figures are written as values (each paper valued at 1,000, as
the count does and as Civgraph's later Seanad counts are); university figures are papers.

  python scripts/ingest/electionsireland/ei_seanad_fills.py PAGES_DIR
PAGES_DIR holds s-<year>S-<cons>.html, saved from result.cfm?election=<year>S&cons=<cons>.
"""
import glob
import json
import os
import re
import sys
import unicodedata

from bs4 import BeautifulSoup

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
FIXES = os.path.join(REPO, 'data', 'elections', 'corrections', 'source-checked-fixes.json')
PREFIX = 'data/elections-source/data/elections/seanad-eireann/'
DATES = {'1993': '1993-02-17', '1997': '1997-09-17'}
BATCH = 'ei-seanad-2026-11-29'
PARTY = {'Fianna Fail': 'Fianna Fáil', 'Fine Gael': 'Fine Gael', 'Labour': 'Irish Labour', 'Independent': 'Independent',
         'Progressive Democrats': 'Progressive Democrats', 'Democratic Left': 'Democratic Left', 'Green Party': 'Green Party'}


def key(s):
    s = unicodedata.normalize('NFKD', s or '').encode('ascii', 'ignore').decode().lower()
    s = re.sub(r'\b(jnr|snr|\d+)\b', ' ', s)
    return re.sub(r'[^a-z]', '', s)


def surname(s):
    toks = [t for t in re.split(r'[\s-]+', re.sub(r'\b(Jnr|Snr|\d+)\b', ' ', s or '')) if t]
    return key(toks[-1]) if toks else ''


def parse(path):
    soup = BeautifulSoup(open(path, encoding='utf-8', errors='replace').read(), 'html.parser')
    text = soup.get_text(' ', strip=True)
    head = re.search(r'Seanad Election:.*?\d{4}\s+(.+?)\s+(\d+)\s+Seats\s+(\d+)\s+Candidates', text)
    rows = []
    for tr in soup.find_all('tr'):
        a = tr.find('a', href=lambda h: h and 'candidate.cfm' in h)
        if not a or tr.find('tr'):
            continue
        # The row's cells: [incumbent mark, name, ..., first preference (5), share, quotas, count (11),
        # status (13), seat (15)]; the link holds the name without ElectionsIreland's own suffixes.
        cells = [td.get_text(' ', strip=True) for td in tr.find_all('td')]
        if len(cells) < 14 or not re.fullmatch(r'[\d,]+', cells[5]):
            continue
        alt = next((i.get('alt', '') for i in tr.find_all('img') if 'Lozenge' in (i.get('alt') or '')), '')
        party = alt.replace('Lozenge', '').strip()
        name = a.get_text(' ', strip=True)
        fp = int(cells[5].replace(',', ''))
        count = re.sub(r'[()]', '', cells[11])
        status = cells[13]
        # The candidate's ElectionsIreland id (candidate.cfm?ID=): one per person, as the Dail rows carry it.
        ei = re.search(r'candidate\.cfm\?ID=(\d+)', a.get('href') or '')
        rows.append({'name': name, 'party': PARTY.get(party, party), 'fp': fp, 'count': count,
                     'elected': status in ('Made Quota', 'Elected', 'Deemed Elected'), 'ei': ei.group(1) if ei else ''})
    # Every candidate the page counts must have been read, or the valid poll would fall short.
    if not head or int(head.group(3)) != len(rows):
        return (None, None), rows
    return (head.group(1), int(head.group(2))), rows


def main():
    pages = sys.argv[1]
    fx = json.load(open(FIXES, encoding='utf-8'))
    fx['records'] = [r for r in fx['records'] if r.get('batch') != BATCH]
    fx['batches'][BATCH] = ('Seanad general elections of 1993 and 1997, held with the winners only: every candidate\'s first '
                            'preferences from ElectionsIreland.org (Christopher Took and Seán Donnelly), used with credit (owner, '
                            '29 Nov 2026), filled only where the page\'s winners are the members the Houses of the Oireachtas seat.')
    have = {r['sourceFile'] for r in fx['records']}
    done = 0
    for path in sorted(glob.glob(os.path.join(pages, 's-*S-*.html'))):
        m = re.search(r's-(\d{4})S-(\d+)\.html$', path)
        year, cons = m.group(1), m.group(2)
        (panel, seats), rows = parse(path)
        if not panel or not rows:
            print(f'skip {path}: not a result page')
            continue
        slug = re.sub(r'[^a-z]+', '-', panel.lower()).strip('-')
        file = f'{PREFIX}{DATES[year]}/{slug}.json'
        if not os.path.exists(os.path.join(REPO, file)):
            print(f'skip {year} {panel}: no contest file {slug}.json')
            continue
        raw = json.load(open(os.path.join(REPO, file), encoding='utf-8'))
        group = raw['Constituency']['countGroup']
        held = {surname(r['candidateName']): r for r in group}
        winners = [r for r in rows if r['elected']]
        if len(winners) != len(group) or {surname(w['name']) for w in winners} != set(held) or (seats and seats != len(group)):
            print(f'skip {year} {panel}: page winners {sorted(w["name"] for w in winners)} differ from the members held {sorted(r["candidateName"] for r in group)}')
            continue
        if file in have:
            print(f'skip {year} {panel}: already has a correction record')
            continue
        panel_vote = 'University' not in panel
        mult = 1000 if panel_vote else 1
        url = f'https://electionsireland.org/result.cfm?election={year}S&cons={cons}'
        ops = [{'op': 'set', 'path': 'Constituency.countInfo.Candidates_Recorded', 'value': ''},
               {'op': 'set', 'path': 'Constituency.countInfo.Valid_Poll', 'value': str(sum(r['fp'] for r in rows) * mult)}]
        if panel_vote:
            papers = sum(r['fp'] for r in rows)
            ops.append({'op': 'set', 'path': 'countSourceNote', 'value':
                        f'Each valid ballot paper is valued at 1,000 so that fractions of a vote can be transferred (Seanad Electoral '
                        f'(Panel Members) Act 1947): {papers:,} valid papers make a valid poll of {papers * 1000:,}, and every figure is a value, '
                        f'not a number of papers. Only the first count is on file.'})
        next_id = max(int(r.get('Candidate_Id') or 0) for r in group) + 1
        for r in rows:
            v = str(r['fp'] * mult)
            if r['elected']:
                h = held[surname(r['name'])]
                ops.append({'op': 'candidate', 'name': h['candidateName'],
                            'set': {'Candidate_First_Pref_Votes': v, 'Total_Votes': v, 'Occurred_On_Count': r['count']}})
            else:
                parts = r['name'].split()
                ops.append({'op': 'addCandidate', 'row': {
                    'Candidate_Id': str(next_id), 'Count_Number': '1', 'Firstname': ' '.join(parts[:-1]), 'Surname': parts[-1],
                    'candidateName': r['name'], 'Party_Name': r['party'], 'Candidate_First_Pref_Votes': v, 'Transfers': '',
                    'Total_Votes': v, 'Status': '', 'Occurred_On_Count': r['count'],
                    **({'source_person_id': f"ei:{r['ei']}"} if r['ei'] else {})}})
                next_id += 1
        fx['records'].append({'batch': BATCH, 'sourceFile': file, 'category': 'gap-fill',
                              'source': {'title': f'ElectionsIreland.org: Seanad {year}, {panel}', 'publisher': 'ElectionsIreland.org (Christopher Took and Seán Donnelly)',
                                         'url': url, 'accessed': '2026-11-29'},
                              'reason': f'Held with the {len(group)} members elected only; the {len(rows) - len(group)} other candidates and every first preference are added from ElectionsIreland.org, whose winners are the same.',
                              'operations': ops})
        done += 1
        print(f'fill {year} {panel}: {len(rows)} candidates')
    with open(FIXES, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(fx, indent=2, ensure_ascii=True) + '\n')
    print(f'{done} contests filled')


if __name__ == '__main__':
    main()
