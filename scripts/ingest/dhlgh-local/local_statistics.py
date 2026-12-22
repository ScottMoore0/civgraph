"""The Department of Housing's statistics of the local elections of 1934 to 1967
(data/elections/roi-local-department-statistics.json): check the transcription, and compare each
council's figures with the electoral areas Civgraph holds for the same round.

The Department gives each county council's and county borough's electorate and poll, not each
electoral area's. So a council's figures can be compared only with the sum of the areas held here,
and they say nothing about any one area: each contest of the council is given the Department's
statistics as a citation for the group of contests it belongs to (scope "same section"), never
marked checked. Its note says "Partly checked" where a council total agrees exactly with the sum of
the areas held here, and what was compared; a figure that differs where the valid polls agree (so
the areas held are the whole council) is listed as a disagreement. No figure on file is changed.

The check: every column of each round's county councils and county boroughs is summed against the
total printed with it. KNOWN lists the totals the Department's own rows do not reach, with the
difference; any other mismatch stops the run.

  python scripts/ingest/dhlgh-local/local_statistics.py           check and compare
  python scripts/ingest/dhlgh-local/local_statistics.py --write   also write the citations
"""
import json
import os
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
STATS = os.path.join(REPO, 'data', 'elections', 'roi-local-department-statistics.json')
WEB_CHECKED = os.path.join(REPO, 'data', 'elections', 'web-checked-sources.json')
ELECTIONS = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections')
BATCH = 'w52-housing-local-stats-2026-12-10'
BATCH_NOTE = ("Republic of Ireland local elections of 1934 to 1967: each council's electorate and poll from the "
              "Department of Housing, Local Government and Heritage's statistics (open data portal, CC BY-SA 4.0; "
              "data/elections/roi-local-department-statistics.json), compared with the sum of the electoral areas held here "
              "(scripts/ingest/dhlgh-local/local_statistics.py). Council totals only, so no contest is marked checked. "
              "Owner approval of 10 Dec 2026, stream w52-housing-elections; 1934, 1955 and 1960 added with their contests, w60-roi-locals.")
PUBLISHER = 'Department of Housing, Local Government and Heritage (data.gov.ie / opendata.housing.gov.ie)'

# (year, printed total, field) -> printed total less the sum of the rows, where the Department's
# own rows do not reach the total it prints with them.
KNOWN = {
    # The sheet Overall leaves Dublin county borough (269,646 electors, poll 138,942) out of the total.
    (1934, 'county boroughs', 'electorate'): -269646,
    (1934, 'county boroughs', 'poll'): -138942,
    # The sheet Overall prints 1,338,709; the rows sum to 1,308,709.
    (1942, 'county councils', 'electorate'): 30000,
    # Tipperary S.R. is read as 41,664 (third digit faint); the printed total is one less than the sum.
    (1960, 'county councils', 'electorate'): -1,
}
FIELDS = ('seats', 'electorate', 'poll', 'votesCast', 'invalid', 'validPoll')

# Civgraph's council names -> the Department's row (kind, name), where they are not "<name> County Council".
COUNCILS = {
    'Laois County Council': ('county', 'Laoighis'),
    'Tipperary North Riding County Council': ('county', 'Tipperary N.R.'),
    'Tipperary South Riding County Council': ('county', 'Tipperary S.R.'),
    'Dublin City Council': ('county-borough', 'Dublin'),
    'Cork City Council': ('county-borough', 'Cork'),
    'Limerick City Council': ('county-borough', 'Limerick'),
    'Waterford City Council': ('county-borough', 'Waterford'),
    'Galway City Council': ('borough-or-urban-district', 'Galway'),
}


def n(value):
    return f'{value:,}'


def check_totals(rounds):
    """Every summed column against its printed total; returns the lines to print, exits on a new mismatch."""
    lines, bad = [], []
    for r in rounds:
        for t in r['printedTotals']:
            if 'sumOf' not in t:
                continue
            rows = [x for x in r['rows'] if x['kind'] in t['sumOf']]
            for field in FIELDS:
                if field not in t:
                    continue
                total = sum(x.get(field) or 0 for x in rows)
                diff = t[field] - total
                known = KNOWN.get((r['year'], t['what'], field))
                status = 'agrees' if diff == 0 else ('known' if known == diff else 'MISMATCH')
                lines.append(f"{r['year']} {t['what']} {field}: rows {n(total)}, printed {n(t[field])} ({status})")
                if status == 'MISMATCH':
                    bad.append(lines[-1])
        for x in r['rows']:
            if 'votesCast' in x and x['votesCast'] != x['invalid'] + x['validPoll']:
                bad.append(f"{r['year']} {x['name']}: votes cast {x['votesCast']} is not invalid {x['invalid']} + valid {x['validPoll']}")
    for (year, what, field), diff in KNOWN.items():
        if not any(line.startswith(f'{year} {what} {field}:') and '(known)' in line for line in lines):
            bad.append(f'KNOWN entry {year} {what} {field} ({diff}) no longer applies')
    if bad:
        print('\n'.join(bad), file=sys.stderr)
        sys.exit(1)
    return lines


def held(election):
    """The contests on file for a round, by council: [(file, constituency, meta)]."""
    folder = os.path.join(ELECTIONS, *election.split('/'))
    with open(os.path.join(folder, '_index.json'), encoding='utf-8') as fh:
        index = json.load(fh)
    out = {}
    for entry in index:
        with open(os.path.join(folder, entry['file']), encoding='utf-8') as fh:
            contest = json.load(fh)
        out.setdefault(entry['council'], []).append((f"{election}/{entry['file']}", entry['name'], contest.get('meta') or {}))
    return out


def department_row(r, council):
    kind, name = COUNCILS.get(council, ('county', council.replace(' County Council', '')))
    return next((x for x in r['rows'] if x['kind'] == kind and x['name'] == name), None)


def compare(r, council, contests):
    """The comparison of one council: (check text, compared, disagreements, partly).

    A council's areas are taken to be all held here when one of its totals (valid poll, votes cast,
    or an electorate every area has) is exactly the sum of theirs; only then is another total that
    differs a disagreement.
    """
    row = department_row(r, council)
    if row is None:
        raise SystemExit(f"{r['year']}: no Department row for {council}")
    count = len(contests)
    areas = f'the {count} areas held here' if count > 1 else 'the one area held here'

    def total(key):
        values = [m.get(key) for _, _, m in contests]
        return sum(v for v in values if v), sum(1 for v in values if not v)
    electorate, no_electorate = total('electorate')
    total_poll, no_total = total('total_poll')
    valid, no_valid = total('valid_poll')
    poll_key = 'validPoll' if 'validPoll' in row else 'poll'
    poll_word = 'valid poll' if poll_key == 'validPoll' else 'poll'
    # (what, Department figure, sum here, sentence if equal, sentence if not, disagreement label)
    pairs = []
    if row.get(poll_key) is not None and not no_valid:
        d = row[poll_key]
        pairs.append((f'{poll_word} (council total)', d, valid,
                      f'its {poll_word} of {n(d)} is the sum of the valid polls of {areas}',
                      f'its {poll_word} is {n(d)}; the valid polls of {areas} sum to {n(valid)}', poll_word))
    if 'votesCast' in row and not no_total:
        d = row['votesCast']
        gap = d - total_poll
        pairs.append(('votes cast (council total)', d, total_poll,
                      f'its {n(d)} votes cast are the sum of their total polls',
                      f"its votes cast ({n(d)}) are {n(abs(gap))} {'more' if gap > 0 else 'fewer'} than their total polls ({n(total_poll)})", 'votes cast'))
    notes = []
    if row.get('electorate') is not None:
        d = row['electorate']
        if no_electorate:
            has = 'none of them has' if no_electorate == count else f"{count - no_electorate} of them {'has' if count - no_electorate == 1 else 'have'}"
            notes.append(f'its electorate is {n(d)}, and {has} an electorate here')
        else:
            gap = d - electorate
            pairs.append(('electorate (council total)', d, electorate, f'its electorate of {n(d)} is the sum of theirs',
                          f"its electorate ({n(d)}) is {n(abs(gap))} {'more' if gap > 0 else 'fewer'} than theirs ({n(electorate)})", 'electorate'))
    if 'votesCast' in row and not no_valid and row['votesCast'] == valid and row.get('validPoll') != valid:
        notes.append(f"the valid polls held here sum to its votes cast ({n(row['votesCast'])}), not to its valid poll")
    complete = any(d == here for _, d, here, _, _, _ in pairs)
    agree = [yes for _, d, here, yes, _, _ in pairs if d == here]
    differ = [no for _, d, here, _, no, _ in pairs if d != here]
    disagreements = [f'{label}: Department {n(d)}, sum of the areas here {n(here)}' for _, d, here, _, _, label in pairs if complete and d != here]
    compared = [what for what, _, _, _, _, _ in pairs]
    label = council if row['kind'] != 'borough-or-urban-district' else f"{row['name']} urban district (in its table of borough and urban district councils)"
    head = f"The Department gives only the totals of {label}, not each area's"
    clauses = agree + differ + notes
    body = '; '.join(clauses)
    body = body[0].upper() + body[1:]
    if agree:
        return f'Partly checked: {head}. {body}.', compared, disagreements, True
    return (f'Not checked: {head}. {body}. Whether every area of the council is held here is not known from this source.',
            compared, disagreements, False)


def round_contests(r):
    """The contests on file for a Department round, by council. In 1934, 1955 and 1960 the councils
    polled on different days, so the round (no `election`) is every polling day held of its year."""
    if r.get('election'):
        return held(r['election'])
    days = sorted(d for d in os.listdir(os.path.join(ELECTIONS, 'ireland-local')) if d.startswith(f"{r['year']}-"))
    out = {}
    for day in days:
        for council, contests in held(f'ireland-local/{day}').items():
            out.setdefault(council, []).extend(contests)
    return out


def records(rounds):
    out, summary = [], []
    for r in rounds:
        src = r['source']
        for council, contests in sorted(round_contests(r).items()):
            text, compared, disagreements, partly = compare(r, council, contests)
            summary.append(f"{r['year']} {council} ({len(contests)} areas): {text}")
            for file, _, _ in contests:
                out.append({
                    'batch': BATCH, 'file': file, 'title': src['title'], 'publisher': PUBLISHER, 'url': src['portalPage'],
                    'accessed': src['accessed'], 'kind': 'official', 'scope': 'same section', 'checked': False,
                    'compared': compared, 'disagreements': disagreements, 'check': text,
                })
    return out, summary


def replace_in_place(items, ours, fresh):
    """Put fresh where this step's entries first stood (at the end the first time), so a second run changes nothing."""
    at = next((i for i, x in enumerate(items) if ours(x)), None)
    rest = [x for x in items if not ours(x)]
    if at is None:
        return rest + fresh
    return rest[:at] + fresh + rest[at:]


def main():
    with open(STATS, encoding='utf-8') as fh:
        rounds = json.load(fh)['rounds']
    for line in check_totals(rounds):
        print(line)
    new, summary = records(rounds)
    print('\n'.join(summary))
    print(f'{len(new)} citations for {len({x["file"] for x in new})} contests')
    if '--write' in sys.argv:
        with open(WEB_CHECKED, encoding='utf-8') as fh:
            doc = json.load(fh)
        doc['batches'] = replace_in_place(doc['batches'], lambda b: b['id'] == BATCH, [{'id': BATCH, 'note': BATCH_NOTE}])
        doc['records'] = replace_in_place(doc['records'], lambda x: x.get('batch') == BATCH, new)
        with open(WEB_CHECKED, 'w', encoding='utf-8', newline='\n') as fh:
            fh.write(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')
        print(f'wrote {len(new)} records to {os.path.relpath(WEB_CHECKED, REPO)}')


if __name__ == '__main__':
    main()
