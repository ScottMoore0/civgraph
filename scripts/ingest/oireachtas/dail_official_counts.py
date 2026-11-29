"""Compare the Dail contests with the Houses of the Oireachtas results volumes, count by count.

Elections fix plan, Phase 2 steps 2.1 and 2.4 (owner approval of 29 Nov 2026). The volumes are listed
in data/elections/dail-official-volumes.json; their files are fetched from data.oireachtas.ie into a
folder outside the repository (--sources). Each count sheet (official_count_sheets.py) is matched to
the contest the records hold (the built election bundles, which carry every correction) by the
constituency and each candidate's first preferences, and then:

  * first preferences differ: nothing is written; the contest is listed for review;
  * the records' totals at every count agree with the sheet: a web-checked record (checked);
  * the records have no count beyond the first, or a count padded with the first preferences: a
    count sidecar from the sheet (data/elections/dail-wikipedia-counts/<date>/<file>, source "Houses
    of the Oireachtas"), and a web-checked record saying the counts were taken from it;
  * the records' later counts differ from the sheet: the sidecar is replaced by the sheet's, and the
    contest is listed with what differed.

The sidecar keeps the names, parties and identities the records already give each candidate: only
the figures come from the sheet. Facts and citations only.

    python scripts/ingest/oireachtas/dail_official_counts.py --sources <dir>            # report
    python scripts/ingest/oireachtas/dail_official_counts.py --sources <dir> --write    # write
"""
import argparse
import json
import os
import re
import sys
import unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
sys.path.insert(0, str(HERE))
from official_count_sheets import read_csv_volume, read_pdf_volume  # noqa: E402

_RP = __import__('runpy').run_path(str(REPO / 'scripts' / 'records' / 'paths.py'))
BUNDLES = Path(_RP['record_paths']()['ELECTION_BUNDLE_DIR'])
VOLUMES = REPO / 'data' / 'elections' / 'dail-official-volumes.json'
SIDECARS = REPO / 'data' / 'elections' / 'dail-wikipedia-counts'
WEB_CHECKED = REPO / 'data' / 'elections' / 'web-checked-sources.json'
REPORT = REPO / 'data' / 'elections' / 'dail-official-crosscheck.json'
BATCH = 'dail-official-counts-2026-11-29'
BATCH_NOTE = ('Dail contests 2002-2026 compared count by count with the Houses of the Oireachtas results '
              'volumes (data.oireachtas.ie): every candidate\'s first preferences and total at each count. '
              'Where the records had no counts after the first, or only the first preferences repeated, '
              'the counts were taken from the volume. Citations only.')
ACCESSED = '2026-11-29'
SOURCE = 'Houses of the Oireachtas'


def fold(text):
    text = unicodedata.normalize('NFKD', text or '')
    text = ''.join(ch for ch in text if not unicodedata.combining(ch))
    return re.sub(r'[^a-z]', '', text.lower().replace('’', "'"))


def ordinal(n):
    return {1: 'first', 2: 'second', 3: 'third'}.get(n, f'{n}th')


def plural(n, one, many):
    return f'{n:,} {one if n == 1 else many}'


def load_bundles(dates, folder=None):
    """{date: [contest]} from the built bundles: the figures the site shows."""
    out = {}
    for date in dates:
        f = Path(folder or BUNDLES) / f'dail-eireann__{date}.json'
        if not f.exists():
            continue
        doc = json.loads(f.read_text(encoding='utf-8'))
        out[date] = doc.get('results') or []
    return out


def our_totals(candidate):
    """The records' totals at each count, as a list (None where the candidate has none)."""
    counts = candidate.get('counts') or []
    if not counts:
        return [candidate.get('firstPrefs')]
    last = max(int(k['count']) for k in counts)
    seq = [None] * last
    for k in counts:
        seq[int(k['count']) - 1] = k.get('total')
    return seq


def match_contest(sheet, contests, hint=''):
    """The contest a sheet is for: by its heading or file name, then by the first preferences."""
    text = fold(sheet.get('heading', '') + ' ' + hint)
    fps = sorted(c['totals'][0] for c in sheet['candidates'])
    scored = []
    for contest in contests:
        ours = sorted(c.get('firstPrefs') or 0 for c in contest['candidates'] if not c.get('autoReturnedCeannComhairle'))
        name = fold(contest['constituency'])
        score = (2 if name and name in text else 0) + (3 if ours == fps else 0)
        if score:
            scored.append((score, len(name), contest))
    if not scored:
        return None
    scored.sort(key=lambda x: (-x[0], -x[1]))
    best = scored[0]
    return best[2] if best[0] >= 3 else None


def match_candidates(sheet_cands, contest):
    """[(sheet candidate, our candidate)] by first preferences, the surname deciding a tie."""
    ours = [c for c in contest['candidates'] if not c.get('autoReturnedCeannComhairle')]
    pairs, used = [], set()
    for sc in sheet_cands:
        fp = sc['totals'][0]
        same = [i for i, c in enumerate(ours) if i not in used and (c.get('firstPrefs') or 0) == fp]
        surname = fold(sc.get('surname') or sc.get('text', '').split(',')[0])
        if len(same) > 1:
            same = [i for i in same if surname and surname in fold(ours[i]['name'])] or same[:0]
        if len(same) != 1:
            return None, f'no single candidate with {fp:,} first preferences ({sc.get("text") or sc.get("surname")})'
        used.add(same[0])
        pairs.append((sc, ours[same[0]]))
    if len(used) != len(ours):
        missing = [c['name'] for i, c in enumerate(ours) if i not in used]
        return None, f'not on the sheet: {", ".join(missing)}'
    return pairs, None


def compare(pairs):
    """'agree', 'padded' (ours have no later counts) or 'differ' with the differences."""
    padded = all(len([v for v in our_totals(o) if v is not None]) <= 1
                 or len(set(v for v in our_totals(o) if v is not None)) == 1 for _, o in pairs)
    diffs = []
    for sc, o in pairs:
        theirs = sc['totals']
        mine = our_totals(o)
        n = max(len(theirs), len(mine))
        for k in range(1, n):
            a = theirs[k] if k < len(theirs) else None
            b = mine[k] if k < len(mine) else None
            # The volumes print an elected candidate's total (the quota once a surplus has gone) on
            # every later count; other sources leave those counts blank. Not a difference.
            if b is None and a is not None and o.get('elected') and k > 0 and a <= max(v or 0 for v in theirs[:k]):
                continue
            if a != b:
                diffs.append(f'{o["name"]} count {k + 1}: {b if b is not None else "-"} (sheet {a if a is not None else "-"})')
    if not diffs:
        return 'agree', []
    return ('padded' if padded else 'differ'), diffs


def sidecar(date, contest, pairs, sheet, volume, quota):
    counts = sheet['counts']
    valid = sheet['validPoll']
    cands = []
    for i, (sc, o) in enumerate(sorted(pairs, key=lambda p: -p[0]['totals'][0]), 1):
        totals = list(sc['totals']) + [None] * (counts - len(sc['totals']))
        last = max(k + 1 for k, v in enumerate(totals) if v is not None)
        elected = bool(o.get('elected'))
        reached = next((k + 1 for k, v in enumerate(totals) if v is not None and quota and v >= quota), None)
        status = 'Elected' if elected else ('Excluded' if last < counts else 'Not Elected')
        cands.append({
            # The records' own candidate id: official person ids are joined to a candidacy by it.
            'id': str(o.get('id') or i), 'name': o['name'], 'party': o.get('party') or '',
            'percentage': round(100 * totals[0] / valid, 2) if valid else None,
            'counts': totals,
            'electedAt': (reached or last) if elected else None,
            'lastCount': last, 'status': status,
        })
    pages = sheet.get('pages') or []
    where = '' if not pages else (f'p. {pages[0]}' if len(pages) == 1 else f'pp. {pages[0]}-{pages[-1]}')
    doc = {
        'schemaVersion': 1, 'source': SOURCE, 'pageTitle': volume['title'],
        'pageUrl': volume.get('url') or (volume.get('urls') or [None])[-1],
        'sectionTitle': f'Constituency of {contest["constituency"]}' + (f', {where}' if pages else ''),
        'electionDate': date, 'constituency': contest['constituency'], 'numCounts': counts,
        'importedAt': ACCESSED, 'batch': BATCH,
        'candidates': cands,
    }
    return doc


def note_misprints(sheet, pairs):
    """Short notes of totals the sheet prints wrongly, read from its own transfers."""
    notes = []
    for m in sheet.get('misprints') or []:
        name = pairs[m['row'] - 1][1]['name'] if m['row'] - 1 < len(pairs) else f'row {m["row"]}'
        notes.append(f"{name}'s total at the {ordinal(m['count'])} count as {m['printed']:,}; the transfers give {m['read']:,}")
    return notes


def sheets_for(volume, sources):
    if volume.get('files'):
        stem = volume['file']
        data = read_csv_volume(sources, stem)
        out = []
        for name, k in data.items():
            if k.get('error'):
                out.append({'heading': name, 'pages': [], 'error': k['error']})
                continue
            n = k['counts']
            cands = []
            for c in k['candidates'].values():
                seq, out_of_count = [], False
                for i in range(1, n + 1):
                    v = c['totals'].get(i)
                    # The CSV gives an excluded candidate 0 on the counts after the one that
                    # distributed their votes; the sheets print '-' there.
                    if i > 1 and v == 0 and (seq[-1] or 0) > 0 or out_of_count:
                        out_of_count = True
                        v = None
                    seq.append(v)
                # Elected candidates whose surplus was distributed keep the quota on later counts in
                # the CSV; excluded candidates have no rows after the count that distributed them.
                cands.append({'surname': c['surname'], 'first': c['first'], 'text': f'{c["surname"]}, {c["first"]}',
                              'totals': seq})
            out.append({'heading': name, 'pages': [], 'counts': n, 'validPoll': k['validPoll'],
                        'candidates': cands, 'quota': k['quota'], 'files': k['files']})
        return out
    path = Path(sources) / volume['file']
    if not path.exists():
        return [{'error': f'{volume["file"]} is not in {sources}', 'pages': []}]
    return read_pdf_volume(path)


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--sources', required=True, help='folder holding the files named in dail-official-volumes.json')
    ap.add_argument('--write', action='store_true', help='write sidecars, web-checked records and the report')
    ap.add_argument('--only', help='only volumes whose file name contains this')
    ap.add_argument('--bundles', help='election bundles to compare with (default: the records build); '
                                      'the build from before any sidecar of this batch, so a rerun compares like with like')
    args = ap.parse_args(argv)

    volumes = json.loads(VOLUMES.read_text(encoding='utf-8'))['volumes']
    if args.only:
        volumes = [v for v in volumes if args.only in v['file']]
    dates = sorted({d for v in volumes for d in v['dates']})
    bundles = load_bundles(dates, args.bundles)
    held = {h['file']: h for h in json.loads(VOLUMES.read_text(encoding='utf-8')).get('heldBack', [])}
    report, records, sidecars = [], [], {}
    for volume in volumes:
        sheets = sheets_for(volume, args.sources)
        contests = [c for d in volume['dates'] for c in bundles.get(d, [])]
        for sheet in sheets:
            row = {'volume': volume['file'], 'pages': sheet.get('pages')}
            if 'error' in sheet:
                report.append({**row, 'status': 'unread', 'reason': sheet['error']})
                continue
            contest = match_contest(sheet, contests, hint=volume['file'].replace('-', ' '))
            if not contest:
                report.append({**row, 'status': 'unmatched', 'heading': sheet.get('heading', '')[:120]})
                continue
            date = next(d for d in volume['dates'] if contest in bundles.get(d, []))
            src = contest.get('sourceFile') or ''
            rel = src.split('data/elections-source/data/elections/')[-1]
            row.update({'date': date, 'constituency': contest['constituency'], 'file': rel})
            pairs, why = match_candidates(sheet['candidates'], contest)
            if not pairs:
                report.append({**row, 'status': 'first-preferences-differ', 'reason': why})
                continue
            if contest.get('validPoll') and sheet['validPoll'] != contest['validPoll']:
                report.append({**row, 'status': 'valid-poll-differs', 'reason': f'{contest["validPoll"]:,} (sheet {sheet["validPoll"]:,})'})
                continue
            winners_sheet_ok = True
            verdict, diffs = compare(pairs)
            notes = note_misprints(sheet, pairs)
            sidecar_path = SIDECARS / date / Path(rel).name
            existing = json.loads(sidecar_path.read_text(encoding='utf-8')) if sidecar_path.exists() else None
            ours_from_volume = bool(existing and existing.get('batch') == BATCH)
            write_counts = (verdict in ('padded', 'differ') or ours_from_volume) and rel not in held
            if write_counts and sheet['counts'] > 1:
                doc = sidecar(date, contest, pairs, sheet, volume, contest.get('quota') or sheet.get('quota'))
                replaces = existing.get('replaces') if ours_from_volume else (existing or {}).get('source')
                if replaces:
                    doc['replaces'] = replaces
                sidecars[sidecar_path] = doc
            pages = sheet.get('pages') or []
            where = '' if not pages else (f' (p. {pages[0]})' if len(pages) == 1 else f' (pp. {pages[0]}-{pages[-1]})')
            n = sheet['counts']
            sheet_name = 'the count details file' if volume.get('files') else f'the results sheet{where}'
            compared = ['first preferences', 'valid poll']
            if n == 1:
                check = f'Every candidate\'s first preferences and the valid poll compared with {sheet_name}; all agree. The count ended at the first count.'
            elif rel in held:
                check = f'Every candidate\'s first preferences and the valid poll compared with {sheet_name}; all agree.'
            elif write_counts:
                check = (f'Every candidate\'s first preferences compared with {sheet_name}; all agree. '
                         f'The totals at all {n} counts are taken from it.')
                compared.append('totals at every count')
            else:
                check = f'Every candidate\'s first preferences and total at each of the {n} counts compared with {sheet_name}; all agree.'
                compared.append('totals at every count')
            if notes:
                check += ' The sheet prints ' + '; '.join(notes) + '.'
            records.append({
                'batch': BATCH, 'file': rel, 'title': volume['title'], 'publisher': SOURCE,
                'url': volume.get('url') or (volume.get('urls') or [None])[-1], 'accessed': ACCESSED,
                'kind': 'official', 'scope': 'this contest', 'checked': True,
                'compared': compared,
                'disagreements': [], 'check': check,
            })
            status = {'agree': 'agree', 'padded': 'counts-added', 'differ': 'counts-replaced'}[verdict]
            if rel in held:
                status = 'held-back'
                row['reason'] = held[rel]['reason']
            report.append({**row, 'status': status,
                           'counts': n, **({'differences': diffs[:12]} if verdict == 'differ' else {}),
                           **({'notes': notes} if notes else {})})
    summary = {}
    for r in report:
        summary[r['status']] = summary.get(r['status'], 0) + 1
    print(json.dumps(summary))
    for r in report:
        if r['status'] not in ('agree', 'counts-added'):
            print(r['status'], r.get('date', ''), r.get('constituency', ''), r.get('pages'), (r.get('reason') or '; '.join(r.get('differences', [])))[:300])
    if not args.write:
        return 0
    for path, doc in sidecars.items():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
    web = json.loads(WEB_CHECKED.read_text(encoding='utf-8'))
    files = {r['file'] for r in records}
    web['records'] = [r for r in web['records'] if not (r.get('batch') == BATCH and r['file'] in files)] + records
    web['records'] = [r for r in web['records'] if not (r.get('batch') == BATCH and r['file'] not in files and args.only is None)]
    if not any(b.get('id') == BATCH for b in web['batches']):
        web['batches'].append({'id': BATCH, 'note': BATCH_NOTE})
    WEB_CHECKED.write_text(json.dumps(web, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    prior = json.loads(REPORT.read_text(encoding='utf-8')).get('contests', []) if REPORT.exists() and args.only else []
    seen = {(r.get('volume'), tuple(r.get('pages') or [])) for r in report}
    merged = [r for r in prior if (r.get('volume'), tuple(r.get('pages') or [])) not in seen] + report
    merged.sort(key=lambda r: (r.get('date', ''), r.get('constituency', ''), r.get('volume', '')))
    counts = {}
    for r in merged:
        counts[r['status']] = counts.get(r['status'], 0) + 1
    REPORT.write_text(json.dumps({
        'schemaVersion': 1,
        'about': 'Each count sheet of the Oireachtas results volumes in dail-official-volumes.json against the Dail contest it is for '
                 '(scripts/ingest/oireachtas/dail_official_counts.py). agree: first preferences and every count agree; '
                 'counts-added: the counts are taken from the sheet (the records had none after the first); counts-replaced: the '
                 'sheet\'s counts replace different ones; first-preferences-differ, unread, unmatched: nothing written.',
        'batch': BATCH, 'counts': dict(sorted(counts.items())), 'contests': merged,
    }, ensure_ascii=False, indent=1) + '\n', encoding='utf-8', newline='\n')
    print(f'wrote {len(sidecars)} sidecars, {len(records)} web-checked records')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
