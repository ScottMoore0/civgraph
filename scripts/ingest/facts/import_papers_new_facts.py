#!/usr/bin/env python3
"""New facts of the stage-6 papers that fit a record the site has (owner approval of 23 Dec 2026; w64-papers).

From journal-articles-catalogue/stage6/import/new-facts-safest.csv and the facts read on page images: office terms, party
dates and life dates. Every row was looked at by hand; the tables below say which were taken, for which person, and
why he is the man (a namesake check: his seats or candidacies, never the name alone). Values as printed. What was not
taken is in the report of w64-papers: men the site does not hold, dates that differ from the held ones, census figures
(they need a record of area figures, which waits until after launch).

Writes (with --write), each row carrying TAG so that a second run writes the same files:
  data/offices/tenures/academic-papers.json       office terms
  data/elections/persons/non-candidate-persons.json   the viceroys the site lacked (949001-949004)
  data/elections/parties/party-events.json        party dates: new events, and citations on held ones they agree with
  data/elections/persons/reference-dates.json     dates of birth and death of people who had none
Run after papers-agreements, and belfast-gazette again after this step: it dates and cites some of these terms.

  python scripts/ingest/facts/import_papers_new_facts.py --stage6 DIR --images DIR [--write]
"""
import argparse
import collections
import json
import os
import re

from import_papers_agreements import EVENTS, PAGE, REPO, TAG, TENURES, academic, dump, load, read_rows, work_title

OUT_FILE = os.path.join(TENURES, 'academic-papers.json')
DATES_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'reference-dates.json')
PERSONS_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
NEW = TAG + '-new'

# office, person, start, end, ended, note, how he was matched, fact ids
OFFICES = [
    ('solicitor-general-for-ireland', '123988', '1852-12', None, None, None, 'M.P. for Athlone from 1847 to 1856', ['S0021121400001103#3']),
    ('solicitor-general-for-ireland', '124788', '1883', None, None, None, 'the Solicitor-General who stood at Mallow in January 1883', ['s0021121400021933#16']),
    ('solicitor-general-for-ireland', '123054', '1883-12', '1885', None, None, 'M.P. for County Londonderry from January 1884', ['s0021121400021933#14']),
    ('solicitor-general-for-ireland', '124786', '1885', '1885-11', None, None, 'the Conservative candidate for Monaghan in 1883', ['29740891#33', 's0021121400021933#37']),
    ('solicitor-general-for-ireland', '124108', '1901', '1905', None, None, "M.P. for Dublin St Stephen's Green and Dublin University", ['j.1750-0206.1997.tb00575.x#5']),
    ('attorney-general-for-ireland', '124788', '1884', None, None, None, 'the Solicitor-General who stood at Mallow in January 1883', ['s0021121400021933#17']),
    ('attorney-general-for-ireland', '123260', '1885', '1886', None, 'In office again from 1886 to 1887.', 'M.P. for Dublin University from 1885', ['s0021121400021933#6']),
    ('lord-chancellor-of-ireland', '124064', '1883-12-11', '1885-04-13', 'died', None, 'M.P. for Mallow from 1865 to 1870', ['s0021121400021933#22']),
    ('lord-chancellor-of-ireland', '124788', '1885-05', '1885-07', None, None, 'the Solicitor-General who stood at Mallow in January 1883', ['s0021121400021933#18']),
    ('lord-chancellor-of-ireland', '124788', '1886-02', '1886-06', None, None, 'the Solicitor-General who stood at Mallow in January 1883', ['s0021121400021933#35']),
    ('lord-chancellor-of-ireland', '124108', '1918', '1921', None, None, 'M.P. for Dublin University to 1916', ['j.1750-0206.1997.tb00575.x#8']),
    ('under-secretary-for-ireland', '123279', '1908', '1914', None, None, 'M.P. for Londonderry City from November 1914', ['eir.2016.0021#5']),
    ('surveyor-general-of-ireland', '908006', '1658', None, None, None, 'the member for Bandon and Kinsale in the Protectorate Parliaments', ['ehr%2Flxxxviii.cccxlvii.352#28']),
    ('ni-minister-of-labour', '103912', '1921', '1937', None, None, 'the later Prime Minister of Northern Ireland', ['tcbh%2Fhwm006#8']),
    ('ni-minister-of-labour', '103966', '1944-06-01', '1945-05-29', None, None, 'the leader of the Commonwealth Labour Party, M.P. for Willowfield', ['s0021121400034039#32']),
    ('ie-minister-for-industry-and-commerce', '101174', None, '1924-03', 'resigned', None, 'T.D. from 1918 to 1924', ['nhr.2014.0042#6']),
    ('ie-minister-for-industry-and-commerce', '103428', '1973', '1977', None, None, 'Labour T.D. for Dublin County North from 1969', ['01402389108424849#49']),
    ('ie-minister-for-finance', '100032', None, '1945-06', None, None, 'the President of Ireland from 25 June 1945', ['07907184.2012.734448#11']),
    ('ie-minister-for-finance', '112721', '1973', '1977', None, None, 'Fine Gael T.D. from 1959; printed as Richard Ryan', ['01402389108424849#51']),
    ('ie-minister-for-finance', '103637', '1987', None, None, None, 'Fianna Fáil T.D. for Sligo-Leitrim', ['07907184.2016.1271328#14']),
    ('ie-minister-without-portfolio', '100043', '1922-09', None, None, None, 'T.D. for Kerry from 1918', ['s0021121400013444#14']),
    ('ie-minister-without-portfolio', '100291', '1922-09', None, None, None, 'T.D. for Louth-Meath; printed as Eamon Duggan', ['s0021121400013444#15']),
    ('tanaiste', '100032', None, '1945-06', None, None, 'the President of Ireland from 25 June 1945', ['07907184.2012.734448#10']),
    ('tanaiste', '100053', '1954', '1957', None, None, 'the Labour leader', ['oxfordjournals.pa.a054450#22']),
    ('ceann-comhairle', '101274', '1989-06-29', None, None, 'Re-elected by 87 votes to 78.', 'T.D. for Tipperary South; printed as Sean Tracy', ['oxfordjournals.pa.a052258#17']),
    ('lord-mayor-dublin', '109385', '2020', None, None, None, 'Green councillor for Pembroke from 2019', ['07907184.2021.1929186#29']),
    ('sinn-fein-president', '105038', None, '1917-10-26', None, None, 'the founder of Sinn Féin', ['eir.2017.0027#2']),
    ('sinn-fein-vice-president', '105038', '1917-10', None, None, None, 'the founder of Sinn Féin', ['eir.2017.0027#3']),
    ('uup-leader', '49974', '2019-11', None, None, None, 'M.L.A. for South Antrim', ['1467-923X.12835#18', '07907184.2020.1816378#50']),
]

# Viceroys the site lacked (w68-citation-fixes, 26 Dec 2026). A term is printed by a paper and checked against another
# work; `others` are those works. Whitworth and Talbot: the paper prints 1813-18 and 1818-21, Haydn's list Talbot's
# appointment on 9 October 1817 and the History of Parliament his choice in 1817. So neither the end of the one nor the
# start of the other is given: only what all of them agree on, Whitworth in post in 1817 and Talbot in post by 1818.
PERSON_FROM, PERSON_TO = 949001, 949004
CHECKED = '@w68-viceroys'   # the works a paper's term was checked against
HOP = 'https://www.historyofparliamentonline.org/volume/'


def dib(volume, page, name):
    where = f"vol. {volume}, {'p.' if str(page).isdigit() else 'pp.'} {page}"
    return {'kind': 'book', 'title': f'Dictionary of Irish Biography (2009), {where}, “{name}”', 'publisher': 'Cambridge University Press for the Royal Irish Academy',
            'url': None, 'page': str(page), 'citation': f'Dictionary of Irish Biography (2009), {where}', 'fact': f"dib2009-v{volume}-p{str(page).replace('–', '-')}{CHECKED}"}


def hop(period, editor, member, slug):
    return {'kind': 'web', 'title': f'The History of Parliament: the House of Commons {period}, ed. {editor}, member biography: {member}',
            'publisher': 'History of Parliament Trust', 'url': f'{HOP}{period}/member/{slug}', 'fact': f'hop-{slug}{CHECKED}'}


def haydn(page):
    return {'kind': 'book', 'title': f'Joseph Haydn and Horace Ockerby, The Book of Dignities (London, 1890), p. {page}', 'publisher': 'W. H. Allen and Co.', 'url': None,
            'page': str(page), 'citation': f'Haydn, Book of Dignities (1890), p. {page}', 'fact': f'haydn1890-p{page}{CHECKED}'}


THORNE, FISHER = 'R. Thorne (1986)', 'D. R. Fisher (2009)'
VICEROYS = [
    {'office': 'lord-lieutenant-of-ireland', 'person': '949001', 'name': 'Charles Lennox, 4th Duke of Richmond', 'aliases': ['Duke of Richmond'],
     'start': '1807-04', 'end': '1813-08', 'facts': ['S0018246X00027436#37', 'nhr.2001.0029#18'],
     'others': [dib(5, 452, 'Charles Lennox'), hop('1790-1820', THORNE, 'LENNOX, Charles (1764-1819), of West Stoke, Suss.', 'lennox-charles-1764-1819')]},
    {'office': 'lord-lieutenant-of-ireland', 'person': '949002', 'name': 'Charles, Viscount Whitworth', 'aliases': ['Viscount Whitworth', 'Lord Whitworth'],
     'start': '1813', 'stillInPostOn': '1817', 'facts': ['nhr.2001.0029#19'],
     'others': [hop('1790-1820', THORNE, 'PEEL, Robert II (1788-1850), of Drayton Hall, Staffs.', 'peel-robert-ii-1788-1850'), haydn(557)]},
    {'office': 'lord-lieutenant-of-ireland', 'person': '949003', 'name': 'Charles Chetwynd, 2nd Earl Talbot', 'aliases': ['Earl Talbot', 'Lord Talbot'],
     'startBy': '1818', 'end': '1821', 'facts': ['nhr.2001.0029#20'],
     'others': [hop('1820-1832', FISHER, 'CHETWYND TALBOT, Henry John, Visct. Ingestre (1803-1868)', 'chetwynd-talbot-henry-1803-1868'), haydn(557)]},
    {'office': 'lord-deputy-of-ireland', 'person': '949004', 'name': 'Sir William Russell', 'aliases': ['Baron Russell of Thornhaugh'],
     'start': '1594-08-11', 'end': '1597-05-22', 'facts': ['27695431#7'], 'others': [dib(8, '667–669', 'Sir William Russell'), haydn(554)]},
]

# party, event type, date, related parties, note, fact ids
PARTY_EVENTS = [
    ('cumann-na-ngaedheal', 'convention', '1922-12-07', [], 'Preliminary conference at 5 Parnell Square, Dublin.', ['eir.2012.0017#1', 'nhr.2014.0042#1']),
    ('cumann-na-ngaedheal', 'founded', '1923-04-27', [], None, ['eir.2014.0019#1', '14662047408447211#7', 'oxfordjournals.pa.a054291#40', 'eir.2012.0017#1']),
    ('cumann-na-ngaedheal', 'merged-into', '1933-09-08', [('fine-gael', 'merged into')], None, ['eir.2014.0019#2']),
    ('irish-labour', 'founded', '1912', [], None, ['9781137444080#12', 'nhr.2017.0048#1', 'oxfordjournals.pa.a054291#42']),
    ('irish-labour', 'split', '1944-02', [], None, ['j.1467-9248.1970.tb00440.x#11']),
    ('farmers', 'founded', '1922', [], None, ['07907184.2010.518699#6']),
    ('national-centre-party-ireland', 'founded', '1933-01', [], None, ['07907184.2010.518699#3', 'ihs.2018.5#38']),
    ('national-centre-party-ireland', 'merged-into', '1933', [('fine-gael', 'merged into')], None, ['07907184.2010.518699#29']),
    ('commonwealth-labour-party', 'founded', '1942-12-19', [], None, ['s0021121400034039#23']),
    ('commonwealth-labour-party', 'dissolved', '1947', [], None, ['s0021121400034039#75']),
    ('united-irish-league', 'founded', '1898', [], None, ['s0021121400009445#1']),
    ('irish-parliamentary-party', 'reunited', '1900-01-30', [], None, ['s0021121400009445#7', 'oxfordjournals.pa.a052652#9']),
    ('uup', 'split', '1973-03', [('vanguard', 'split into')], None, ['1356347042000269738#34']),
    ('northern-ireland-women-s-coalition', 'founded', '1996-04-17', [], None, ['image:nhr.2002.0018|founded|1996-04-17']),
]
TYPES = {'founded': 'founded', 'dissolved': 'dissolved', 'merged': 'merged-into', 'split': 'split', 'renamed': 'renamed'}
# a party the comparison gave under a second id
SAME_PARTY = {'national-league-party': 'national-league', 'farmers-party-ireland': 'farmers'}
# rows whose date is not the held one, or that say another thing: left for the owner (the report lists them)
SET_ASIDE = {'g04281', 'g05908', 'g16909', 'g06598', 'g17032', 'g06287', 'g03747'}

# person: born, died, the seat or fact that shows he is the man, fact ids; approx: the article is unsure of the year
LIVES = [
    ('103487', '1951-06-27', None, 'the President of Ireland, 1997-2011', ['07907184.2012.734451#5']),
    ('122745', '1844', '1932', 'M.P. for South Galway and South Meath', ['1750-0206.12550#1', '1750-0206.12550#2']),
    ('109379', '1877', '1946', 'candidate for Dublin South in 1943; daughter of David Sheehy', ['1750-0206.12550#5', '1750-0206.12550#6']),
    ('125640', '1788-04-26', '1856-12-31', 'M.P. for County Monaghan, 1826-31', ['27695553#21', '27695553#22']),
    ('122741', None, '1917', 'M.P. for Kilkenny City from 1895', ['ihs.2018.5#25']),
    ('122779', None, '1921-12', 'M.P. for North Longford', ['nhr.2017.0035#20']),
    ('105978', None, '1942', 'M.P. for County Antrim from 1929', ['s0018246x11000094#49']),
    ('122812', None, '1905', 'M.P. for South Mayo and Cork City', ['s0021121400004077#31']),
    ('124293', None, '1915', 'returned for Tipperary in 1869', ['s0021121400004077#51']),
    ('122749', '1830', '1911-12-31', 'M.P. for West Clare, South Meath and South Fermanagh', ['s0021121400005393#1', 's0021121400005393#22']),
    ('123260', '1840', None, 'M.P. for Dublin University from 1885', ['s0021121400021933#1']),
    ('122984', '1845', None, 'M.P. for County and South Wexford, 1880-93', ['s0021121400023464#73']),
    ('104509', '1852', '1937', 'M.P. for Belfast South and Windsor; Minister of Finance', ['tcbh%2Fhwm006#22', 'tcbh%2Fhwm006#23']),
]
APPROXIMATE = {'122749': {'born': True}}


def precision(d):
    return None if not d else {4: 'year', 7: 'month', 10: 'day'}[len(d)]


def new_citation(row):
    c = academic(row)
    c['fact'] = row['fact_id'] + NEW
    return c


def tenures(facts):
    out = []
    for office, pid, start, end, ended, note, how, ids in OFFICES:
        t = {'id': f"{office}:{pid}:{start or 'to-' + end}", 'personId': pid, 'officeId': office, 'start': start, 'startPrecision': precision(start),
             'end': end, 'endPrecision': precision(end), 'began': None, 'ended': ended}
        if note:
            t['note'] = note
        t['matchedBy'] = how
        t['citations'] = [new_citation(facts[i]) for i in ids]
        out.append(t)
    return sorted(out, key=lambda t: (t['officeId'], t['start'] or t['end'], t['id']))


def viceroys(facts):
    """(tenures, registered persons) of VICEROYS."""
    terms, people = [], []
    for v in VICEROYS:
        start, end, by, still = (v.get(k) for k in ('start', 'end', 'startBy', 'stillInPostOn'))
        t = {'id': f"{v['office']}:{v['person']}:{start or 'by-' + by}", 'personId': v['person'], 'officeId': v['office'], 'start': start, 'startPrecision': precision(start),
             'end': end, 'endPrecision': precision(end), 'began': None, 'ended': None}
        if by:
            t['startBy'] = by
        if still:
            t['stillInPostOn'] = still
        t['matchedBy'] = 'registered by this step: the office and years as printed; no person on the site held it then'
        t['citations'] = [new_citation(facts[i]) for i in v['facts']] + v['others']
        terms.append(t)
        people.append({'personId': v['person'], 'key': v['name'].lower(), 'displayName': v['name'], 'aliases': [v['name'], *v['aliases']], 'officialPersonIds': [],
                       'basis': [v['office']], 'citations': t['citations']})
    return terms, people


def register(doc, people):
    """Put this step's block of persons in its place; everyone else's stays as it is."""
    mine = [i for i, p in enumerate(doc['persons']) if PERSON_FROM <= int(p['personId']) <= PERSON_TO]
    at = mine[0] if mine else len(doc['persons'])
    others = [p for p in doc['persons'] if not PERSON_FROM <= int(p['personId']) <= PERSON_TO]
    doc['persons'] = others[:at] + people + others[at:]


def compatible(a, b):
    return a.startswith(b) or b.startswith(a)


def add_events(doc, facts, safest):
    """New events, and the rows that agree with a held one cited on it. Returns (new, cited, rows left)."""
    doc['events'] = [e for e in doc['events'] if not all(str(c.get('fact') or '').endswith(NEW) for c in e['citations'])]
    for e in doc['events']:
        e['citations'] = [c for c in e['citations'] if not str(c.get('fact') or '').endswith(NEW)]
    by_id = {e['id']: e for e in doc['events']}
    used, new = set(), 0
    for party, kind, date, related, note, ids in PARTY_EVENTS:
        eid = f'{party}:{kind}:{date}'
        if eid not in by_id:
            e = {'id': eid, 'partyId': party, 'date': date, 'precision': precision(date), 'type': kind}
            if related:
                e['relatedParties'] = [{'partyId': p, 'relation': r} for p, r in related]
            if note:
                e['note'] = note
            e['citations'] = []
            doc['events'].append(e)
            by_id[eid] = e
            new += 1
        have = {c.get('url') for c in by_id[eid]['citations']}
        for i in ids:
            c = new_citation(facts[i])
            used.add(i)
            if c.get('url') not in have:
                by_id[eid]['citations'].append(c)
                have.add(c.get('url'))
    cited, left = 0, []
    for r in safest:
        if r['fact_type'] != 'party_fact' or r['fact_id'] in used:
            continue
        party = SAME_PARTY.get(r['civgraph_ids'].split(';')[0][6:], r['civgraph_ids'].split(';')[0][6:])
        kind = TYPES.get(r['event'])
        hits = [e for e in doc['events'] if e['partyId'] == party and e['type'] == kind and r['date'] and compatible(e['date'], r['date'])]
        if r['dup_group'] in SET_ASIDE or not hits:
            left.append(r)
            continue
        e = max(hits, key=lambda e: (len(e['date']) == len(r['date']), len(e['date'])))
        c = new_citation(r)
        if c.get('url') not in {x.get('url') for x in e['citations']}:
            e['citations'].append(c)
            cited += 1
    return new, cited, left


def add_lives(doc, facts):
    # an entry a later step has joined a fuller date to (dib-dates: also) stays as that step left it
    doc['people'] = {k: v for k, v in doc['people'].items() if v.get('batch') != TAG[1:] or v.get('also')}
    n = 0
    for pid, born, died, how, ids in LIVES:
        if pid in doc['people']:
            continue
        rows = [facts[i] for i in ids]
        doi = rows[0]['doi']
        key = f'journal:{doi}'
        if key not in doc['sources']:
            m = re.match(r"^(.*?)(?:, )?('.*'), (.*) \((\d{4})\)", work_title(rows[0]['citation']))
            doc['sources'][key] = {'title': f'{m.group(1)}, {m.group(2)}, {m.group(3)}', 'year': int(m.group(4)), 'doi': doi}
        e = {'source': key, 'entry': rows[0]['person']}
        if born:
            e['born'] = born
        if died:
            e['died'] = died
        if pid in APPROXIMATE:
            e['approx'] = APPROXIMATE[pid]
        e['page'] = rows[0]['page']
        if len(rows) > 1 and rows[0]['page'] != rows[1]['page']:
            e['pages'] = {'born': rows[0]['page'], 'died': rows[1]['page']}
        e['matchedBy'] = f'the seat or part the article gives: {how}'
        e['facts'] = ids
        e['batch'] = TAG[1:]
        doc['people'][pid] = e
        n += 1
    doc['people'] = dict(sorted(doc['people'].items(), key=lambda kv: int(kv[0])))
    return n


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--stage6', required=True)
    ap.add_argument('--images', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    facts = {r['fact_id']: r for r in read_rows(a.stage6, 'facts.csv')}
    images = read_rows(a.images, 'facts.csv')
    for name in [i for e in PARTY_EVENTS for i in e[5] if i.startswith('image:')]:
        work, event, date = name[6:].split('|')
        facts[name] = next(r for r in images if r['fname'] == work + '.pdf' and r['event'] == event and r['date'] == date)
    read = {r['fact_id']: r for r in images}
    for i in [i for v in VICEROYS for i in v['facts'] if i not in facts]:
        facts[i] = read[i]
    safest = [{**facts[r['fact_id']], **r} for r in read_rows(os.path.join(a.stage6, 'import'), 'new-facts-safest.csv')]
    lords, people = viceroys(facts)
    terms = sorted(tenures(facts) + lords, key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'], t['id']))
    persons = load(PERSONS_FILE)
    register(persons, people)
    events = load(EVENTS)
    new, cited, left = add_events(events, facts, safest)
    dates = load(DATES_FILE)
    lives = add_lives(dates, facts)
    print(f'{len(terms)} office terms; {new} new party events and {cited} citations on held ones; {lives} people with life dates')
    for g, rows in sorted(collections.Counter((r['civgraph_ids'], r['event'], r['date'], r['value']) for r in left).items()):
        print('  not taken:', *g, f'({rows})')
    if not all(PAGE.fullmatch(facts[i]['page']) for o in OFFICES for i in o[7]):
        raise SystemExit('FAIL: an office term without a page')
    if not a.write:
        return
    dump(OUT_FILE, {'schemaVersion': 1, 'description': 'Office terms from the academic papers of stage 6 (607 journal articles and chapters the owner holds, read 23 December 2026): '
                    'the Irish law officers and Under-Secretaries, ministers, party offices, mayors and viceroys the site did not hold, at the dates the paper prints. Facts only, each cited to the '
                    'paper and page. Written by scripts/ingest/facts/import_papers_new_facts.py. Schema: data/schemas/tenures.schema.json.', 'tenures': terms})
    dump(PERSONS_FILE, persons)
    dump(EVENTS, events)
    dump(DATES_FILE, dates)


if __name__ == '__main__':
    main()
