"""Count sidecars from ElectionsIreland.org's count pages (counts.cfm), for contests Civgraph holds
with first preferences only: the European elections and two presidential elections.

ElectionsIreland.org (Christopher Took and Seán Donnelly) is used with credit (owner, 29 Nov 2026).
Its count page gives each candidate's transfer at every count and, on the row after, the running
total at every count. This reads saved copies of those pages (fetched one at a time through the
Internet Archive's captures) and writes one sidecar per contest in the shape the election manifest
reads (data/elections/europe-counts/<date>/<file>.json, data/elections/president-counts/...):
every candidate's running total at each count, the count they were elected at, and a note naming
the page. A sidecar is written only when each running total is the last one plus that count's
transfer, and the first count's totals are the first preferences the contest already holds.

  python scripts/ingest/electionsireland/ei_count_sidecars.py URLS_TSV PAGES_DIR

URLS_TSV: one line per contest, "<contest file>\t<counts.cfm address>", in the order the pages
were saved as c01.html, c02.html, ...
"""
import datetime
import json
import os
import re
import sys

from bs4 import BeautifulSoup

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ROOTS = {'ireland-european': os.path.join('data', 'elections', 'europe-counts'),
         'ireland-president': os.path.join('data', 'elections', 'president-counts')}


def num(text):
    t = (text or '').replace(',', '').replace('+', '').strip()
    return float(t) if re.fullmatch(r'-?\d+(\.\d+)?', t) else None


def parse(html):
    """[(name, transfers by count, totals by count)] and the quota."""
    soup = BeautifulSoup(html, 'html.parser')
    trs = soup.find_all('tr')
    out = []
    for i, tr in enumerate(trs):
        link = tr.find('a', href=lambda h: h and 'candidate.cfm' in h)
        if not link or i + 1 >= len(trs):
            continue
        cells = [td.get_text(' ', strip=True) for td in tr.find_all('td')]
        transfers = [num(c) for c in cells[2:] if c]
        totals = [num(td.get_text(' ', strip=True)) for td in trs[i + 1].find_all('td')]
        totals = [t for t in totals if t is not None]
        out.append((link.get_text(' ', strip=True), [t for t in transfers if t is not None], totals))
    m = re.search(r'Quota:\s*([\d,]+)', soup.get_text(' ', strip=True))
    return out, (float(m.group(1).replace(',', '')) if m else None)


def norm(s):
    return re.sub(r'[^a-z]', '', (s or '').lower())


def main():
    urls = [line.rstrip('\n').split('\t') for line in open(sys.argv[1], encoding='utf-8') if '\t' in line]
    pages = sys.argv[2]
    written = []
    for n, (contest, url) in enumerate(urls, 1):
        page = os.path.join(pages, f'c{n:02d}.html')
        if not os.path.exists(page):
            continue
        html = open(page, encoding='utf-8', errors='replace').read()
        if 'Transfer of' not in html and 'Count Details' not in html:
            continue
        rows, quota = parse(html)
        contest = contest.replace('\\', '/')
        raw = json.load(open(os.path.join(REPO, contest), encoding='utf-8'))
        held = {norm(c['name']): c for c in raw.get('candidates') or []}
        body, date, fname = contest.split('/')[-3:]
        problems = []
        cands = []
        num_counts = max((len(t) for _, _, t in rows), default=0)
        for idx, (name, transfers, totals) in enumerate(rows, 1):
            c = held.get(norm(name))
            if c is None:
                problems.append(f'{name}: not in the contest file')
                continue
            first = (c.get('counts') or [None])[0] if c.get('first_pref') is None else c.get('first_pref')
            if totals and first is not None and abs(float(first) - totals[0]) > 0.5:
                problems.append(f'{name}: count 1 {totals[0]} but the file has {first}')
            # The transfers sit on the counts after the first, in order; an excluded or elected
            # candidate's row stops when their votes leave.
            for k in range(1, len(totals)):
                if k - 1 < len(transfers) and abs(totals[k - 1] + transfers[k - 1] - totals[k]) > 0.5:
                    problems.append(f'{name}: count {k + 1} total {totals[k]} is not {totals[k - 1]} + {transfers[k - 1]}')
                    break
            # Elected: the page's status, or a seat number (the import's fourth figure).
            seat = (c.get('counts') or [None] * 4)[3] if len(c.get('counts') or []) > 3 else None
            elected = str(c.get('status', '')).lower() in ('elected', 'made quota', 'deemed elected') or bool(seat)
            at = next((k + 1 for k, t in enumerate(totals) if quota and t >= quota), None) if elected else None
            if elected and at is None:
                at = len(totals)
            cands.append({'id': str(idx), 'name': c['name'], 'party': c.get('party', ''),
                          'counts': [int(t) if t == int(t) else t for t in totals],
                          'electedAt': at, 'lastCount': len(totals), 'status': 'Elected' if elected else 'Not Elected'})
        if problems or len(cands) != len(held):
            print(f'SKIP {contest}: {"; ".join(problems[:3]) or f"{len(cands)} of {len(held)} candidates on the page"}')
            continue
        out_dir = os.path.join(REPO, ROOTS[body], date)
        os.makedirs(out_dir, exist_ok=True)
        sidecar = {
            'schemaVersion': 1, 'source': 'ElectionsIreland.org (Christopher Took and Seán Donnelly)',
            'pageTitle': 'ElectionsIreland.org: Count Details', 'pageUrl': url,
            'electionDate': date, 'constituency': raw.get('constituency') or fname[:-5], 'numCounts': num_counts,
            'note': f'Every count from ElectionsIreland.org (Christopher Took and Seán Donnelly), Count Details for this contest ({url}), used with credit.',
            'importedAt': datetime.date.today().isoformat() + 'T00:00:00.000Z',
            'candidates': cands,
        }
        with open(os.path.join(out_dir, fname), 'w', encoding='utf-8', newline='\n') as fh:
            fh.write(json.dumps(sidecar, ensure_ascii=False, indent=1) + '\n')
        written.append(contest)
        print(f'wrote {ROOTS[body]}/{date}/{fname}: {len(cands)} candidates, {num_counts} counts')
    print(f'{len(written)} sidecars')


if __name__ == '__main__':
    main()
