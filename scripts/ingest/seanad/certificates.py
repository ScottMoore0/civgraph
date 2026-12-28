"""The Seanad counts read from the returning officers' certificates
and the official result volumes (data/elections/seanad-certificates.json, 1960 to 2015), written as source-checked fixes (batch
seanad-certificates-2026-12-07) over the winners-only contest files. A contest is written only when
every count adds up to the valid poll, the quota is the Droop quota and the elected are exactly the
members already held. It takes the place of ElectionsIreland.org's first preferences
(ei_seanad_fills.py) where the contest had them.

  python scripts/ingest/seanad/certificates.py [DATE ...]     (election folders; every one without)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from official_counts import check_sheet

REPO = Path(__file__).resolve().parents[3]
FIXES = REPO / 'data' / 'elections' / 'corrections' / 'source-checked-fixes.json'
BATCH = 'seanad-certificates-2026-12-07'
REPLACES = {BATCH, 'ei-seanad-2026-11-29'}
DESCRIPTION = ("Seanad general elections of 1973 to 1997 and the by-elections of 1960, 1979, 1988, 1996, 1997, 1998, 2000, 2001 and 2015: full counts from the returning officers' certificates of the result of the poll and the official result volumes, "
               'as published by the Houses of the Oireachtas (data/elections/seanad-certificates.json): every contest of 1997 and of 1993 (the universities from the official result volume), every '
               'contest of 1989 (the panels from the official result volume) and the University of Dublin in 1973, 1981, 1982, 1983 and 1987.')


def count_rows(sheet: dict, held: dict[str, dict]) -> list[dict]:
    """Rows as build_seanad.py writes them: an elected candidate's to the last count, any other's to the last they were in."""
    rows = []
    for c in sorted(sheet['candidates'], key=lambda c: -c['totals'][0]):
        ours = held.get(c['candidateId'])
        first, _, last = c['name'].rpartition(' ')
        totals = c['totals']
        for n, total in enumerate(totals):
            status = 'Elected' if n + 1 == c.get('electedAt') else 'Excluded' if not c.get('electedAt') and n + 1 == len(totals) else ''
            row = {
                'Candidate_Id': c['candidateId'], 'Count_Number': str(n + 1),
                'Firstname': ours['Firstname'] if ours else first, 'Surname': ours['Surname'] if ours else last, 'candidateName': c['name'],
                'Party_Name': c['party'], 'Candidate_First_Pref_Votes': str(totals[0]),
                'Transfers': str(total - totals[n - 1]) if n else '', 'Total_Votes': str(total),
                'Status': status, 'Occurred_On_Count': str(c.get('electedAt') or len(totals)),
            }
            if c['sourcePersonId']:
                row['source_person_id'] = c['sourcePersonId']
            rows.append(row)
    before = 0
    for n, total in enumerate(sheet['nonTransferable']):
        if n and (total or before):
            rows.append({'Candidate_Id': 'nontransferable', 'Count_Number': str(n + 1), 'Firstname': 'Non-transferable', 'Surname': '', 'candidateName': 'Non-transferable',
                         'Party_Name': 'Non-transferable', 'Candidate_First_Pref_Votes': '0', 'Transfers': str(total - before), 'Total_Votes': str(total), 'Status': '', 'Occurred_On_Count': ''})
        before = total
    return rows


def record(file: str, sheet: dict) -> dict:
    check_sheet(file, sheet)
    panel = sheet['unit'] != 'papers'
    group = json.loads((REPO / file).read_text(encoding='utf-8'))['Constituency']['countGroup']
    held = {r['Candidate_Id']: r for r in group}
    elected = {c['candidateId']: c['name'] for c in sheet['candidates'] if c.get('electedAt')}
    if elected != {i: r['candidateName'] for i, r in held.items()}:
        raise SystemExit(f'FAIL: {file}: the elected are not the members held')
    if sheet['quota'] != sheet['validPoll'] // (sheet['seats'] + 1) + 1:
        raise SystemExit(f'FAIL: {file}: the quota is not the Droop quota')
    info = {'Candidates_Recorded': '', 'Valid_Poll': sheet['validPoll'], 'Quota': sheet['quota'],
            **({} if panel else {'Total_Electorate': sheet.get('electorate'), 'Spoiled': sheet.get('spoiled'), 'Total_Poll': sheet.get('totalPoll')})}
    ops = [{'op': 'set', 'path': f'Constituency.countInfo.{k}', 'value': str(v)} for k, v in info.items() if v is not None]
    papers = sheet['validPoll'] // 1000
    if panel:
        ops.append({'op': 'set', 'path': 'countSourceNote', 'value':
                    f'Each valid ballot paper is valued at 1,000 so that fractions of a vote can be transferred (Seanad Electoral (Panel Members) Act '
                    f"1947): {papers:,} valid papers make a valid poll of {sheet['validPoll']:,}, and every figure is a value, not a number of papers. "
                    f'The small value lost to fractions at some counts is in no row.'})
        if sheet.get('electorate'):
            ops.append({'op': 'set', 'path': 'electorateNote', 'value':
                        f"{sheet['electorate']:,} electors: the members of the incoming Dáil, the outgoing Seanad and the city and county councils (Seanad Electoral (Panel Members) Act 1947, s. 44)."})
    ops.append({'op': 'replaceCountRows', 'rows': count_rows(sheet, held)})
    volume = 'Stationery Office' in sheet['source']['title']
    counts = len(sheet['nonTransferable'])
    others = len(sheet['candidates']) - len(elected)
    reason = [f"Held from the Houses of the Oireachtas member list with the {len(elected)} member{'s' * (len(elected) > 1)} elected; {f'all {counts} counts' if counts > 1 else 'the one count'} and the {others} other "
              f"candidate{'s are' if others > 1 else ' are'} from {'the official result volume' if volume else "the returning officer's certificate"}, where every count adds up to the valid poll and the same {len(elected)} {'are' if len(elected) > 1 else 'is'} elected."]
    if sheet.get('electionsIreland'):
        reason.append("It prints no parties: the other candidates' are ElectionsIreland.org's.")
    else:
        reason.append('It prints no parties, so the other candidates have none.' if others > 1 else 'It prints no parties, so the other candidate has none.')
    for c in sheet['candidates']:
        if c.get('eiFirstPreference') is not None:
            reason.append(f"ElectionsIreland.org gives {c['name']} {c['eiFirstPreference']} first preferences; the certificate gives {c['totals'][0] // (1000 if panel else 1)}.")
        if c.get('identity') and c['printed'] != c['name']:
            reason.append(f"{c['printed']} is {c['name']}: {c['identity']}.")
    if sheet.get('note'):
        reason.append(sheet['note'])
    out = {'batch': BATCH, 'sourceFile': file, 'category': 'gap-fill', 'source': {**sheet['source'], 'kind': 'official'}, 'reason': ' '.join(reason), 'operations': ops}
    if sheet.get('alsoSource'):
        out['additionalSources'] = [{**sheet['alsoSource'], 'kind': 'official'}]
    if sheet.get('electionsIreland'):
        out.setdefault('additionalSources', []).append({'title': f"ElectionsIreland.org: Seanad {sheet['election'][:4]}, {sheet['contest']}",
                                     'publisher': 'ElectionsIreland.org (Christopher Took and Seán Donnelly)', 'url': sheet['electionsIreland'], 'accessed': sheet.get('electionsIrelandAccessed', '2026-12-07')})
    return out


def main() -> None:
    wanted = set(sys.argv[1:])
    contests = json.loads((REPO / 'data' / 'elections' / 'seanad-certificates.json').read_text(encoding='utf-8'))['contests']
    fixes = json.loads(FIXES.read_text(encoding='utf-8'))
    records = fixes['records']
    fixes['batches'][BATCH] = DESCRIPTION
    for file, sheet in contests.items():
        if wanted and sheet['election'] not in wanted:
            continue
        new = record(file, sheet)
        at = next((i for i, r in enumerate(records) if r['sourceFile'] == file), None)
        if at is None:
            # Beside the other Seanad fills.
            at = max(i for i, r in enumerate(records) if r['batch'] in REPLACES) + 1
            records.insert(at, new)
        elif records[at]['batch'] in REPLACES:
            records[at] = new
        else:
            raise SystemExit(f"FAIL: {file} already has a correction record ({records[at]['batch']})")
        print(f"{sheet['election']} {sheet['contest']}: {len(sheet['candidates'])} candidates, {len(sheet['nonTransferable'])} counts")
    with open(FIXES, 'w', encoding='utf-8', newline='\n') as fh:
        fh.write(json.dumps(fixes, indent=2, ensure_ascii=True) + '\n')


if __name__ == '__main__':
    main()
