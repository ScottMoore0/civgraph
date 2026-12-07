#!/usr/bin/env python3
"""Import the full count sheets of the Dail general elections and by-elections of 1973-97 from
the official volumes, Election Results and Transfer of Votes (Dail Eireann, Stationery Office).

Reads the page OCR that dail_sheets_ocr.py caches, pairs each count-sheet page with the
contest file it belongs to (by its candidates' first preferences), and closes each sheet by its
own arithmetic (dail_sheets_solve.py). Figures read by eye from a page image, for sheets the
OCR could not close alone, are in oireachtas-dail-sheet-checks.json (corrections folder): each
replaces the OCR's reading of one cell, and the sheet must still close.

Only sheets whose every count closes one way are written:
  oireachtas-dail-count-sheets.json   every count, transfer and non-transferable figure, with
                                      volume and PDF page; the provenance build cites it
  dail-wikipedia-counts/<date>/<file> the count sidecar the election manifest reads (the
                                      sidecars' folder holds every Dail count source, as Gallagher's do)
A sheet that does not close is listed in the report with the reason, for checking by eye.

Sheets transcribed whole by eye (dail_sheet_transcripts.py, oireachtas-dail-sheet-transcripts/)
replace the OCR's reading of their contest. --transcripts-only imports those alone and keeps every
other record as it is, so it needs no OCR cache.

  python scripts/ingest/oireachtas/import_dail_count_sheets.py [--transcripts-only] [--cache C] [--report R] [vol ...]

Rights: Oireachtas (Open Data) PSI Licence, CC BY 4.0 terms; attribution Houses of the
Oireachtas. Figures only.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from dail_sheets_volumes import VOLUMES, DEFAULT_CACHE, volume_url  # noqa: E402
import dail_sheets_read as read  # noqa: E402
import dail_sheets_solve as solve  # noqa: E402
import dail_sheet_transcripts as transcripts  # noqa: E402

ROOT = Path.cwd()
SOURCE = ROOT / 'data' / 'elections-source' / 'data' / 'elections' / 'dail-eireann'
SIDECARS = ROOT / 'data' / 'elections' / 'dail-wikipedia-counts'
OUT = ROOT / 'data' / 'elections' / 'oireachtas-dail-count-sheets.json'
CHECKS = ROOT / 'data' / 'elections' / 'corrections' / 'oireachtas-dail-sheet-checks.json'
FIXES = ROOT / 'data' / 'elections' / 'corrections' / 'source-checked-fixes.json'
TRANSCRIPTS = ROOT / 'data' / 'elections' / 'oireachtas-dail-sheet-transcripts'
IMPORTED = {'ocr-arithmetic': '2026-11-29', 'ocr-arithmetic+eye': '2026-11-29', 'eye': '2026-12-06'}
TITLE = 'Election Results and Transfer of Votes'


def contests_for(vol: str, byelection: bool):
    v = VOLUMES[vol]
    if byelection:
        if not v['byes']:
            return []
        dates = [d.name for d in sorted(SOURCE.iterdir()) if v['byes'][0] <= d.name <= v['byes'][1]]
    else:
        dates = [v['general']]
    out = []
    for d in dates:
        for f in sorted(glob.glob(str(SOURCE / d / '*.json'))):
            if not f.endswith('_index.json'):
                out.append((d, os.path.basename(f), json.loads(Path(f).read_text(encoding='utf-8'))))
    return out


def candidates_of(doc):
    # counts is [first preferences, share of quota, count elected, order of election (members only)].
    # A general-election file's final_count is the order of election for a winner; below 1 (a
    # share of the quota, or 0) for everyone else. A by-election file says so in status.
    returned = {i: str(c.get('status') or '') in ('Elected', 'Made Quota') for i, c in enumerate(doc['candidates'])}
    return [{'name': c['name'], 'first_pref': c.get('first_pref'), 'returned': returned[i],
             'elected': (c.get('final_count') or 0) >= 1 or returned[i],
             'party': c.get('party'), 'order': (c.get('counts') or [])[3:4]} for i, c in enumerate(doc['candidates'])]


def page_score(page, doc):
    fps = [((r['cells'].get(0) or [None])[0] or {}).get('digits') for r in page['rows'] if r['name'] not in ('NON-TRANSFERABLE', 'TOTAL')]
    fps = [f for f in fps if f]
    hit = 0
    for c in doc['candidates']:
        v = c.get('first_pref')
        if v is not None and any((solve.compat(f, v) is not None and solve.compat(f, v) <= 1) for f in fps):
            hit += 1
    return hit / max(1, len(doc['candidates']))


def solve_volume(vol: str, cache: str, checks: dict):
    layout = VOLUMES[vol]['layout']
    out = []
    pages = sorted(glob.glob(os.path.join(cache, 'page', vol, 'p*.tsv')))
    for f in pages:
        pno = int(os.path.basename(f)[1:4])
        page = read.parse_page(cache, vol, pno, layout)
        if not page.get('rows') or 'cons' not in page['header']:
            continue
        head = (page.get('headline') or '') + ' ' + (page['header'].get('headline') or '')
        bye = 'BYE' in head.upper() or 'pollingDay' in page['header']
        best = None
        for d, fn, doc in contests_for(vol, bye):
            sc = page_score(page, doc)
            if best is None or sc > best[0]:
                best = (sc, d, fn, doc)
        base = {'vol': vol, 'page': pno, 'printedConstituency': page['header'].get('cons')}
        if not best or best[0] < 0.5:
            out.append({**base, 'status': 'unmatched'})
            continue
        sc, d, fn, doc = best
        chk = checks.get(f'{vol}/{pno}') or []
        if chk:
            solve.apply_checks(page, chk, layout)
        r = solve.solve(page, candidates_of(doc), quota=(doc.get('meta') or {}).get('quota'), layout=layout)
        out.append({**base, 'date': d, 'file': fn, 'status': 'ok' if not r['fails'] else 'unsolved',
                    'method': 'ocr-arithmetic+eye' if chk else 'ocr-arithmetic', 'checks': len(chk),
                    'fails': r['fails'], 'notes': r['notes'], 'result': r, 'header': page['header']})
    return out


def contest_doc(date: str, file: str, rosters={}):
    """The contest's source file, with the candidates a source-checked fix put in place of an incomplete list."""
    if not rosters:
        rosters['read'] = None
        for fix in json.loads(FIXES.read_text(encoding='utf-8'))['records']:
            for op in fix.get('operations') or []:
                if op['op'] == 'replaceCandidates':
                    rosters[fix['sourceFile']] = op['candidates']
    path = SOURCE / date / file
    doc = json.loads(path.read_text(encoding='utf-8'))
    return {**doc, 'candidates': rosters.get(path.relative_to(ROOT).as_posix()) or doc['candidates']}


def read_transcripts(vols):
    out = []
    for s in transcripts.load(TRANSCRIPTS):
        if s['vol'] not in vols:
            continue
        doc = contest_doc(s['date'], s['file'])
        r = transcripts.solve(s, candidates_of(doc), doc.get('meta') or {})
        status = 'left out' if s['leftOut'] else 'unsolved' if r['fails'] else 'ok'
        out.append({'vol': s['vol'], 'page': s['pdfPage'] - 1, 'date': s['date'], 'file': s['file'], 'status': status,
                    'method': 'eye', 'leftOut': s['leftOut'], 'fails': r['fails'], 'notes': r['notes'], 'result': r})
    return out


def printed_name(raw: str) -> str:
    s = re.sub(r'^[^A-Za-z*]+', '', raw)
    m = re.match(r"^(\*?[^,]+,[^()]*(\([^)]*\))?)", s)
    return re.sub(r'[\s.]+$', '', (m.group(1) if m else s)).strip()


def record(r, doc):
    res = r['result']
    K = res['K']
    cands = []
    for c in res['candidates']:
        counts = c['counts']
        last = max((i for i, v in enumerate(counts) if v is not None), default=0) + 1
        elected = c['electedAt'] is not None
        cands.append({
            'name': c['cand'], 'printedName': c.get('printedExact') or (None if c.get('garbled') else printed_name(c['printedName'])),
            'outgoing': bool(c['outgoing']), 'counts': counts, 'transfers': c['transfers'],
            'electedAt': c['electedAt'], 'lastCount': last,
            'status': 'Elected' if elected else ('Excluded' if last < K else 'Not Elected'),
        })
    rec = {
        'date': r['date'], 'file': f"dail-eireann/{r['date']}/{r['file']}", 'constituency': doc.get('constituency'),
        'volume': VOLUMES[r['vol']]['file'], 'pdfPage': r['page'] + 1,
        'validPoll': res['validPoll'], 'quota': res['quota'], 'seats': res['seats'], 'numCounts': K,
        'method': r['method'], 'candidates': cands,
        'nonTransferable': [None] + [v or 0 for v in res['nonTransferable'][1:]],
    }
    diffs = [n for n in r['notes'] if n.startswith('first preference of') or n.startswith('valid poll') or n.startswith('order of election')]
    if diffs:
        rec['differsFromSourceFile'] = diffs
    return rec


def sidecar(rec, vol, doc):
    party = {c['name']: c.get('party') for c in doc['candidates']}
    title = f'Dáil Éireann, {TITLE}'
    return {
        'schemaVersion': 1, 'source': 'Houses of the Oireachtas', 'pageTitle': title,
        'pageUrl': f"{volume_url(vol)}#page={rec['pdfPage']}", 'pages': f"PDF p. {rec['pdfPage']}",
        'sectionTitle': f"{VOLUMES[vol]['file']}, PDF p. {rec['pdfPage']}",
        'electionDate': rec['date'], 'constituency': rec['constituency'], 'numCounts': rec['numCounts'],
        'importedAt': IMPORTED[rec['method']],
        'meta': {'valid_poll': rec['validPoll'], 'quota': rec['quota'], 'seats': rec['seats']},
        'nonTransferable': rec['nonTransferable'],
        'candidates': [{
            'id': str(i + 1), 'name': c['name'], 'party': party.get(c['name']),
            **({'printedName': c['printedName']} if c['printedName'] else {}),
            'counts': c['counts'], 'electedAt': c['electedAt'], 'lastCount': c['lastCount'], 'status': c['status'],
        } for i, c in enumerate(rec['candidates'])],
    }


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--cache', default=DEFAULT_CACHE)
    ap.add_argument('--report', default=None, help='write every page\'s outcome here (JSON)')
    ap.add_argument('--transcripts-only', action='store_true', help='import the sheets transcribed by eye; keep every other record')
    ap.add_argument('vols', nargs='*', default=list(VOLUMES))
    a = ap.parse_args()
    checks = json.loads(CHECKS.read_text(encoding='utf-8')).get('pages', {}) if CHECKS.exists() else {}
    results = []
    for vol in [] if a.transcripts_only else a.vols:
        rs = solve_volume(vol, a.cache, checks)
        results += rs
        print(f"{vol}: {sum(r['status'] == 'ok' for r in rs)} closed, {sum(r['status'] == 'unsolved' for r in rs)} unsolved, "
              f"{sum(r['status'] == 'unmatched' for r in rs)} pages unmatched", flush=True)
    by_eye = read_transcripts(a.vols)
    eye_files = {(r['date'], r['file']) for r in by_eye}
    results = [r for r in results if (r.get('date'), r.get('file')) not in eye_files] + by_eye
    for r in by_eye:
        for f in ([f"LEFT OUT: {r['leftOut']}"] if r['leftOut'] else r['fails']) + r['notes']:
            print(f"{r['vol']} p. {r['page'] + 1} {r['date']}/{r['file']}: {f}")
    print(f"transcribed by eye: {sum(r['status'] == 'ok' for r in by_eye)} closed, {sum(r['status'] != 'ok' for r in by_eye)} not")
    prior_doc = json.loads(OUT.read_text(encoding='utf-8')) if OUT.exists() else {'records': []}
    prior_eye = {(r['date'], os.path.basename(r['file'])) for r in prior_doc['records'] if r['method'] == 'eye'}
    # a sheet that no longer closes must not keep the sidecar an earlier run wrote for it
    run_dates = {v['general'] for v in (VOLUMES[x] for x in a.vols)}
    for x in a.vols:
        if VOLUMES[x]['byes']:
            run_dates |= {d.name for d in SOURCE.iterdir() if VOLUMES[x]['byes'][0] <= d.name <= VOLUMES[x]['byes'][1]}
    for f in SIDECARS.glob('*/*.json'):
        if a.transcripts_only and (f.parent.name, f.name) not in eye_files | prior_eye:
            continue
        if f.parent.name in run_dates and json.loads(f.read_text(encoding='utf-8')).get('source') == 'Houses of the Oireachtas':
            f.unlink()
    # one sheet per contest: two pages claiming one contest are both left out
    by_file = {}
    for r in results:
        if r['status'] == 'ok':
            by_file.setdefault((r['date'], r['file']), []).append(r)
    records = []
    for (d, fn), rs in sorted(by_file.items()):
        if len(rs) != 1:
            for r in rs:
                r['status'] = 'unsolved'
                r['fails'] = ['two pages matched this contest']
            continue
        r = rs[0]
        vol = r['vol']
        doc = contest_doc(d, fn)
        rec = record(r, doc)
        records.append(rec)
        side = SIDECARS / d / fn
        if side.exists():
            prior = json.loads(side.read_text(encoding='utf-8'))
            if prior.get('source') != 'Houses of the Oireachtas':
                print(f'kept existing sidecar {side.relative_to(ROOT)} ({prior.get("source")})')
                continue
        side.parent.mkdir(parents=True, exist_ok=True)
        side.write_text(json.dumps(sidecar(rec, vol, doc), indent=2, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    doc = {
        'schemaVersion': 1,
        'description': ('Full count sheets of Dail general elections and by-elections, 1973-97, read from the official '
                        'volumes Election Results and Transfer of Votes (Dail Eireann; Stationery Office, Dublin) as scanned '
                        'by the Oireachtas Library. Each sheet was read by OCR and kept only where every count closes by its '
                        'own arithmetic (results = previous result + transfer; transfers and non-transferable papers = votes '
                        'given away; first count = valid poll); method ocr-arithmetic+eye marks sheets where some figures '
                        'were read by eye from the page (oireachtas-dail-sheet-checks.json), and eye marks sheets transcribed '
                        'whole by eye (oireachtas-dail-sheet-transcripts/), under the same arithmetic. Arrays per candidate are indexed '
                        'by count; null after a candidate is excluded. differsFromSourceFile lists figures where the sheet '
                        'and the imported ElectionsIreland file disagree: the sheet is the official figure.'),
        'source': {'publisher': 'Houses of the Oireachtas', 'title': TITLE,
                   'licence': 'Oireachtas (Open Data) PSI Licence (CC BY 4.0 terms)',
                   'licenceUrl': 'https://www.oireachtas.ie/en/open-data/license/',
                   'volumes': {VOLUMES[v]['file']: volume_url(v) for v in VOLUMES}},
        'method': 'scripts/ingest/oireachtas/import_dail_count_sheets.py',
        'counts': {'contests': len(records), 'checkedByEye': sum(r['method'] != 'ocr-arithmetic' for r in records)},
        'records': records,
    }
    # merge with records of volumes not re-run this time, and with every record no transcript replaces
    if a.transcripts_only or set(a.vols) != set(VOLUMES):
        files = {VOLUMES[v]['file'] for v in a.vols}
        old = [r for r in prior_doc['records'] if r['volume'] not in files
               or (a.transcripts_only and (r['date'], os.path.basename(r['file'])) not in eye_files | prior_eye)]
        doc['records'] = sorted(old + records, key=lambda r: (r['date'], r['file']))
        doc['counts'] = {'contests': len(doc['records']), 'checkedByEye': sum(r['method'] != 'ocr-arithmetic' for r in doc['records'])}
    OUT.write_text(json.dumps(doc, indent=1, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')
    print(f"wrote {doc['counts']['contests']} contests -> {OUT.relative_to(ROOT)}")
    if a.report:
        slim = [{k: v for k, v in r.items() if k not in ('result',)} for r in results]
        Path(a.report).write_text(json.dumps(slim, indent=1, ensure_ascii=False), encoding='utf-8')


if __name__ == '__main__':
    main()
