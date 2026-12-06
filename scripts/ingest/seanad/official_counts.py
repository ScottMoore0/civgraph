"""The Seanad contests whose count is read from the Houses of the Oireachtas result volume
(data/elections/seanad-official-counts.json), because IrelandElection.com's count does not add up:
University of Dublin 2002 and the Cultural and Educational Panel 2016. build_seanad.py writes them
in place of IrelandElection.com's count; the candidates' person ids (and a panel's parties) are
IrelandElection.com's, matched by surname and first initial.
"""
from __future__ import annotations

import json
from pathlib import Path


def load(repo: Path) -> dict[str, dict]:
    doc = json.loads((repo / 'data' / 'elections' / 'seanad-official-counts.json').read_text(encoding='utf-8'))
    for key, sheet in doc['contests'].items():
        check_sheet(key, sheet)
    return doc['contests']


def check_sheet(key: str, sheet: dict) -> None:
    """Every count's totals, the non-transferable and the value lost to fractions make the valid poll."""
    lost = sheet.get('fractionsLost') or [0] * len(sheet['nonTransferable'])
    for n, papers in enumerate(sheet['nonTransferable']):
        total = papers + lost[n] + sum(c['totals'][n] for c in sheet['candidates'] if n < len(c['totals']))
        if total != sheet['validPoll']:
            raise SystemExit(f"FAIL: seanad-official-counts.json {key}: count {n + 1} adds up to {total}, not {sheet['validPoll']}")
    if sum(1 for c in sheet['candidates'] if c.get('electedAt')) != sheet['seats']:
        raise SystemExit(f'FAIL: seanad-official-counts.json {key}: the elected do not fill the seats')


def as_parsed(ie: dict, sheet: dict, fold) -> dict:
    """IrelandElection.com's parsed contest with the official count in it."""
    def who(name: str) -> tuple[str, str]:
        # "M. L. Guéret" and "Seosamh Ó Ceallaigh": the first initial and the surname's last word.
        words = fold(name.replace('.', '. ')).split()
        return words[0][:1], words[-1]
    theirs = {who(c['name']): c for c in ie['candidates']}
    if len(theirs) != len(ie['candidates']) or {who(c['name']) for c in sheet['candidates']} != set(theirs):
        raise SystemExit(f"FAIL: {sheet['election']} {sheet['contest']}: the official sheet's candidates are not IrelandElection.com's")
    candidates = []
    for c in sheet['candidates']:
        ours = theirs[who(c['name'])]
        totals = c['totals']
        candidates.append({
            'name': c['name'], 'party': sheet.get('party') or ours['party'], 'first_pref': totals[0], 'counts': totals,
            'transfers': [None] + [totals[n] - totals[n - 1] for n in range(1, len(totals))],
            'elected': bool(c.get('electedAt')), 'elected_at_count': c.get('electedAt'),
            'source_person_id': '' if c['name'] in sheet.get('noIeId', []) else ours.get('source_person_id'),
        })
    return {**ie, 'quota': sheet['quota'], 'seats': sheet['seats'], 'valid': None, 'electorate': sheet['electorate'],
            'spoilt': sheet.get('spoiled'), 'candidates': candidates}


def finish(data: dict, sheet: dict, house: dict, panel: bool) -> dict:
    """The contest file's source, notes and non-transferable rows, from the official sheet."""
    official = sheet['source']
    data['source_url'] = official['url']
    data['source'] = {
        'title': official['title'], 'publisher': official['publisher'], 'url': official['url'], 'kind': official['kind'], 'accessed': official['accessed'],
        'check': (f"Read from the official result sheet: at every count the candidates' totals, the non-transferable"
                  f"{' value and the value lost to fractions' if panel else ' votes'} add up to the valid poll. The {sheet['seats']} winners are those the Houses of the "
                  f"Oireachtas lists as members of the {house['showAs']} for this {'panel' if panel else 'constituency'}. IrelandElection.com, whose count does not "
                  f"add up, gives the candidates' person ids{' and parties' if panel else ''}."),
    }
    if sheet.get('partyNote'):
        data['partyNote'] = sheet['partyNote']
    rows = data['Constituency']['countGroup']
    before = 0
    for n, total in enumerate(sheet['nonTransferable']):
        if n and (total or before):
            rows.append({'Candidate_Id': 'nontransferable', 'Count_Number': str(n + 1), 'Firstname': 'Non-transferable', 'Surname': '', 'candidateName': 'Non-transferable',
                         'Party_Name': 'Non-transferable', 'Candidate_First_Pref_Votes': '0', 'Transfers': str(total - before), 'Total_Votes': str(total), 'Status': '', 'Occurred_On_Count': ''})
        before = total
    return data
