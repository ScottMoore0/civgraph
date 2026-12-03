"""Turn compare_ark.py's report into web-check records (data/elections/web-checked-sources.json,
batch ark-2026-11-29) and a list of the disagreements for review.

One record per compared contest that has no ARK web-check yet: checked where every figure
compared agrees, otherwise not checked, with what differed (ARK's figure and Civgraph's). ARK's
results are used with credit (owner, 29 Nov 2026); nothing is copied but the figures compared.

Left out of the comparison, and listed for review instead: contests whose candidates mostly do not
pair (not the same contest), and an ARK figure under half or over twice Civgraph's (a garbled
sheet cell or a dropped digit on one side), so a note never rests on a misread cell. Names paired
only on an equal vote are spellings, not figures: listed for review, not noted.

  python scripts/ingest/ark/ark_web_checks.py COMPARE_JSON ARK_STATE_JSON [REVIEW_TSV]
"""
import csv
import json
import os
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
WEB = os.path.join(REPO, 'data', 'elections', 'web-checked-sources.json')
PREFIX = 'data/elections-source/data/elections/'
BATCH = 'ark-2026-11-29'
PUBLISHER = 'ARK Northern Ireland Elections (Nicholas Whyte)'
BODY = {'local': 'Local government election', 'assembly': 'Assembly election', 'westminster': 'Westminster election',
        'convention': 'Constitutional Convention election', 'forum': 'Forum election', 'european': 'European election'}
FIELD = {'electorate': 'electorate', 'total_poll': 'total poll', 'valid_poll': 'valid poll', 'quota': 'quota', 'seats': 'seats'}
NOTE = ('Northern Ireland contests 1922-2024 compared figure by figure with ARK Northern Ireland Elections (Nicholas Whyte): '
        'its per-contest count spreadsheets (1973-2011) and its result pages, as fetched on 27-29 Oct 2026. Compared where ARK '
        'gives them: candidates, first preferences (votes), the stage totals, who was elected (where ARK marks it), the '
        'electorate, total poll, valid poll, quota and seats. checked is true where every compared figure agrees; otherwise '
        'the check says what differed. ARK\'s results are used with credit (owner, 29 Nov 2026). Figures and citations only.')


def plausible(a, c):
    a, c = abs(float(a)), abs(float(c))
    return c == 0 or a == 0 or 0.5 <= a / c <= 2


def fmt(v):
    v = float(v)
    return f'{int(v):,}' if v == int(v) else f'{v:,.2f}'


def title_of(r):
    if r.get('page_title'):
        return r['page_title']
    pages = r.get('ark_pages') or []
    for p in pages if isinstance(pages, list) else []:
        if isinstance(p, dict) and p.get('title'):
            return p['title']
    area = r.get('area') or ''
    council = f"{r['council']}: " if r.get('council') and r['council'] not in area else ''
    kind = 'by-election' if r.get('by_election') else BODY.get(r['body'], 'election')
    sheet = ' (count spreadsheet)' if str(r.get('ark_url') or '').lower().endswith(('.xls', '.xlsx')) else ''
    return f"{BODY.get(r['body'], 'Election').split(' election')[0]} {kind if r.get('by_election') else 'election'} {r.get('year')}: {council}{area}{sheet}"


def main():
    compare = json.load(open(sys.argv[1], encoding='utf-8'))
    state = json.load(open(sys.argv[2], encoding='utf-8'))['urls']
    review_path = sys.argv[3] if len(sys.argv) > 3 else os.path.join(REPO, 'tmp', 'scratch', 'ark-disagreements.tsv')
    web = json.load(open(WEB, encoding='utf-8'))
    web['records'] = [x for x in web['records'] if x.get('batch') != BATCH]
    have = {(x['file'], x['url']) for x in web['records'] if 'ark.ac.uk' in str(x.get('url'))}
    have_file = {x['file'] for x in web['records'] if 'ark.ac.uk' in str(x.get('url'))}
    review = []
    added = checked = 0
    for r in compare['contests']:
        file = r['sourceFile'][len(PREFIX):]
        url = r.get('ark_url')
        dis = r.get('disagreements') or {}
        gaps = r.get('gaps') or {}
        for k, v in dis.items():
            review.append([r['ark_id'], file, k, json.dumps(v, ensure_ascii=False), url])
        for k, v in gaps.items():
            review.append([r['ark_id'], file, 'gap:' + k, json.dumps(v, ensure_ascii=False), url])
        if 'not_the_same_contest' in dis or not url or (file, url) in have or file in have_file:
            continue
        done = r.get('compared') or []
        compared, differs = ['candidate names'], []
        for k, label in FIELD.items():
            if k not in done:
                continue
            if k in dis:
                if plausible(dis[k]['ark'], dis[k]['civgraph']):
                    compared.append(label)
                    differs.append(f"{label}: ARK {fmt(dis[k]['ark'])}, here {fmt(dis[k]['civgraph'])}")
            else:
                compared.append(label)
        if 'first_preferences' in done:
            compared.append('votes' if r['body'] == 'westminster' else 'first preferences')
        for x in dis.get('first_preferences', []):
            if plausible(x['ark'], x['civgraph']):
                differs.append(f"{x['name']}: ARK {fmt(x['ark'])}, here {fmt(x['civgraph'])}")
        st = dis.get('stage_totals') or []
        st = [x for x in st if plausible(x['ark'], x['civgraph'])]
        if 'stage_totals' in done:
            compared.append('stage totals')
        if st:
            first = st[0]
            more = f' and {len(st) - 1} more' if len(st) > 1 else ''
            differs.append(f"stage totals: {first['name']} at stage {first['stage']} ARK {fmt(first['ark'])}, here {fmt(first['civgraph'])}{more}")
        if 'elected' in done:
            compared.append('who was elected')
            el = dis.get('elected')
            if el:
                differs.append('elected: ' + '; '.join(
                    [f'ARK marks {n}' for n in el['ark_only']] + [f'here {n}' for n in el['civgraph_only']]))
        only = dis.get('candidates_only_in_civgraph') or []
        if only:
            differs.append('not in ARK: ' + ', '.join(only))
        for g in gaps.get('candidates', []):
            differs.append(f"ARK also lists {g['name']} ({g.get('party') or 'no party'}) {fmt(g['first_pref']) if g.get('first_pref') is not None else ''}".rstrip())
        ok = not differs
        what = ', '.join(compared)
        check = (f"Compared {what} ({r['candidates']} candidates) with ARK's {'count spreadsheet' if str(url).lower().endswith(('.xls', '.xlsx')) else 'result page'} for this contest. "
                 + ('All agree.' if ok else f"Differs: {'; '.join(differs)}."))
        fetched = (state.get(url) or {}).get('fetched', '2026-10-29')[:10]
        web['records'].append({'batch': BATCH, 'file': file, 'title': title_of(r), 'publisher': PUBLISHER, 'url': url,
                               'accessed': fetched, 'kind': 'results-compilation', 'scope': 'this contest', 'checked': ok,
                               'compared': compared, 'disagreements': differs, 'check': check})
        added += 1
        checked += ok
    if not any(b.get('id') == BATCH for b in web['batches']):
        web['batches'].append({'id': BATCH, 'note': NOTE})
    with open(WEB, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(web, indent=1, ensure_ascii=False) + '\n')
    with open(review_path, 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh, delimiter='\t')
        w.writerow(['ark_contest', 'civgraph_file', 'what', 'detail', 'ark_source'])
        w.writerows(review)
    print(f'{added} web-check records ({checked} checked, {added - checked} with differences); {len(review)} review rows -> {review_path}')


if __name__ == '__main__':
    main()
