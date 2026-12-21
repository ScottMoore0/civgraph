#!/usr/bin/env python3
"""Facts from the first 34 academic works the owner holds, read by stream w58-academic (17 Dec 2026) into one
ledger (one row per fact: work, page, person, office, date, value, status against Civgraph); imported on the
owner's decisions of 18 Dec 2026 (stream w59-academic). Facts only, each cited to the work and page; no text of a
work is held.

Inputs (outside the repository):
  --ledger   the ledger (w58-academic-ledger.csv)
  --report   where every row taken and what became of it is written

Writes (with --write):
  data/elections/persons/reference-occupations.json
      the first occupation of each TD who had none, from the earliest How Ireland Voted volume of 2002, 2007, 2011
      and 2016 that lists them (Appendix 2: the book's own short phrase, cited to the volume and page); and, as
      extra entries dated to the volume's general election (asAt), the wordings those volumes give for a TD whose
      held occupation another volume words differently. Rows of this step carry the ledger fact id (source.fact)
      and are taken out first, so a second run writes the file again unchanged.
"""
import argparse
import collections
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
PERSONS = os.path.join(REPO, 'data', 'elections', 'persons')
OCC_FILE = os.path.join(PERSONS, 'reference-occupations.json')
REGISTRY = os.path.join(PERSONS, 'person_registry.json')
MERGES = os.path.join(PERSONS, 'person_id_merges.csv')

# How Ireland Voted volumes (ledger rank -> the book as cited, the year of its general election)
HIV = {
    '1': ({'title': 'How Ireland Voted 2002', 'author': 'Michael Gallagher, Michael Marsh and Paul Mitchell (eds)',
           'year': 2003, 'doi': '10.1057/9780230379046'}, '2002'),
    '8': ({'title': 'How Ireland Voted 2007: The Full Story of Ireland\'s General Election',
           'author': 'Michael Gallagher and Michael Marsh (eds)', 'year': 2008, 'doi': '10.1057/9780230597990'}, '2007'),
    '2': ({'title': 'How Ireland Voted 2011: The Full Story of Ireland\'s Earthquake Election',
           'author': 'Michael Gallagher and Michael Marsh (eds)', 'year': 2011, 'doi': '10.1057/9780230354005'}, '2011'),
    '23': ({'title': 'How Ireland Voted 2016: The Election that Nobody Won', 'author': 'Michael Gallagher and Michael Marsh (eds)',
            'year': 2016, 'doi': '10.1007/978-3-319-40889-7'}, '2016'),
}
# Phrases the volume prints over two lines, the second below the first-preference figure, which the ledger's
# parse cut at the line end (read again on the volumes' text layer, pages as cited): fact id -> the whole phrase
WRAPPED = {
    'r01-0039a': 'Chief executive of Federation of Transport Operators',   # HIV 2002 p. 252
    'r01-0042a': 'Manager of legislative affairs for US company',          # HIV 2002 p. 252
    'r01-0057a': 'Accountant, financial director of Fianna Fáil',          # HIV 2002 p. 253
    'r01-0088a': 'Journalist, programme manager with Esat Digifone',       # HIV 2002 p. 254
    'r08-0063a': 'Accountant, financial director of Fianna Fáil',          # HIV 2007 p. 240
    'r08-0118a': 'Pensions consultant and senior account executive',      # HIV 2007 p. 242
    'r02-0026a': 'Service design and development facilitator',            # HIV 2011 p. 305
}
FIRST_NOTE = 'no occupation held'
OTHER_NOTE = 'held occupation differs in wording or date'


def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def read_ledger(path):
    return list(csv.DictReader(open(path, encoding='utf-8-sig')))


class Persons:
    """The person ids Civgraph holds now; a ledger id merged since is followed to the id kept."""

    def __init__(self):
        reg = json.load(open(REGISTRY, encoding='utf-8'))
        self.ids = {str(e['personId']) for e in reg['entities']}
        self.names = {str(e['personId']): e['displayName'] for e in reg['entities']}
        self.kept = {}
        if os.path.exists(MERGES):
            for r in csv.DictReader(open(MERGES, encoding='utf-8')):
                self.kept[r['drop'].strip()] = r['keep'].strip()

    def current(self, pid):
        pid = (pid or '').strip()
        seen = set()
        while pid and pid not in self.ids and pid in self.kept and pid not in seen:
            seen.add(pid)
            pid = self.kept[pid]
        return pid if pid in self.ids else None


def occupation_rows(rows, persons, report):
    """-> {person id: [row]} for the occupations this step adds."""
    order = {r: int(y) for r, (_, y) in HIV.items()}
    occ = [r for r in rows if r['rank'] in HIV and r['fact_type'] == 'person_fact' and r['value'].startswith('occupation:')]
    first = collections.defaultdict(list)
    other = []
    for r in occ:
        if r['status'] == 'new' and r['note'] == FIRST_NOTE:
            first[r['civgraph_person_id']].append(r)
        elif r['status'] == 'new' and r['note'].startswith(OTHER_NOTE):
            other.append(r)
        else:
            report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': f"not taken: {r['status']}"
                           + (' (the held occupation agrees)' if r['status'] == 'agrees' else ''), 'target': r['civgraph_person_id']})
    out = collections.defaultdict(list)

    def entry(r, dated):
        src, year = HIV[r['rank']]
        value = WRAPPED.get(r['fact_id']) or r['value'].split(':', 1)[1].strip()
        value = re.sub(r'\s+', ' ', value.replace('ﬁ ', 'fi').replace('ﬁ', 'fi').replace('ﬂ', 'fl'))
        if not value:
            sys.exit(f"FAIL: {r['fact_id']}: no occupation printed")
        e = {'value': value}
        if dated:
            e['asAt'] = year
        e['source'] = {**{k: src[k] for k in ('title', 'author', 'year')}, 'page': r['page'].strip(), 'doi': src['doi'], 'fact': r['fact_id']}
        return e

    for pid_printed, group in sorted(first.items()):
        pid = persons.current(pid_printed)
        if not pid:
            for r in group:
                report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': 'listed: the person id is not held', 'target': pid_printed})
            continue
        group.sort(key=lambda r: order[r['rank']])
        out[pid].append(entry(group[0], False))
        report.append({'fact': group[0]['fact_id'], 'section': 'occupation', 'result': 'added: first occupation (the earliest volume)', 'target': pid})
        for r in group[1:]:
            same = r['value'].split(':', 1)[1].strip().lower() == group[0]['value'].split(':', 1)[1].strip().lower()
            report.append({'fact': r['fact_id'], 'section': 'occupation',
                           'result': 'not taken: a later volume, the same phrase' if same
                           else 'listed: a later volume words the first occupation differently (for the owner)', 'target': pid})
    for r in sorted(other, key=lambda r: (r['civgraph_person_id'], order[r['rank']])):
        pid = persons.current(r['civgraph_person_id'])
        if not pid:
            report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': 'listed: the person id is not held', 'target': r['civgraph_person_id']})
            continue
        out[pid].append(entry(r, True))
        report.append({'fact': r['fact_id'], 'section': 'occupation', 'result': 'added: another volume\'s wording, dated to its election', 'target': pid})
    return out


def write_occupations(add, mine):
    doc = json.load(open(OCC_FILE, encoding='utf-8'))
    people = {pid: [x for x in rows if (x.get('source') or {}).get('fact') not in mine] for pid, rows in doc['people'].items()}
    for pid, rows in add.items():
        people.setdefault(pid, []).extend(rows)
    doc['people'] = dict(sorted(((k, v) for k, v in people.items() if v), key=lambda kv: int(kv[0])))
    return doc


# ================================================================ yearbook offices (decisions 2 and 3)
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
NONCAND_FILE = os.path.join(PERSONS, 'non-candidate-persons.json')
OUT = 'academic-w59.json'
OUT_DESCRIPTION = (
    'Tenures from the first 34 academic works the owner holds, read by stream w58-academic (the Irish political data '
    'yearbooks of Irish Political Studies, 2001-2020, and the Northern Ireland Executive of 1999; owner\'s decisions '
    'of 18 December 2026): opposition front benches, Oireachtas and Northern Ireland Assembly committee chairs and '
    'deputy chairs, the Policing Board, the Parades Commission, Northern Ireland Office ministers, Secretaries of '
    'State and their shadows. A yearbook\'s list of the holders at a date gives "in post by" and "still in post on", '
    'never a start; a start or an end is taken only where the yearbook prints the day of the change. Tenures settled '
    'by two independent sources carry both. Facts only, each cited to the work and page. Written by '
    'scripts/ingest/facts/import_academic_ledger.py. Schema: data/schemas/tenures.schema.json.')
YEARBOOKS = {'4', '5', '6', '7', '9', '10', '11', '12', '13', '14', '15', '16', '17', '20', '21', '22', '27'}
REGISTER_FROM, REGISTER_TO = 905001, 905999   # this step's block of registered non-candidate ids

# Rows left out, each with the reason (decision 2): lists the w58 report found stale
STALE = {
    'r04-0083': 'the 2007 table keeps the 2006 row label (Harney as Tanaiste)',
}
STALE_PARADES_2000 = 'the NI 2006 yearbook prints the Parades Commission appointed in Feb 2000 under 31 Dec 2006 (stale list)'

# Persons the ledger leaves unplaced, settled by research (w59-academic, 18 Dec 2026): printed name -> person id
# and the evidence that the appointee is the candidate Civgraph holds
LINKED = {
    'Trevor Ringland': ('24673', 'the UCUNF candidate for Belfast East in 2010: his Policing Board appointment and his selection are '
                                 'in one biography (Wikipedia, Trevor Ringland, citing BBC News 24 Feb 2010); the Board lists him '
                                 'as an independent member 22 May 2007 to 23 May 2011 (nipolicingboard.org.uk, previous members)'),
    'Joe Hendron': ('29319', 'the SDLP MP for Belfast West 1992-97: the Irish Times of 30 Nov 2005 names the new commissioner as '
                             '"a former SDLP MP" who unseated Gerry Adams in 1992'),
    'Peter Osborne': ('54563', 'the Alliance councillor and candidate of 1993-2001: the Irish Times of 17 Feb 2000 names the new '
                               'commissioner as the chairman of the Alliance Party, and of 21 Dec 2010 the new chair as a former '
                               'Alliance councillor'),
    'Anne Monaghan': ('18127', "the Women's Coalition candidate of 2001-03: the Irish Times of 30 Nov 2005 names the new "
                               "commissioner as a former Women's Coalition election candidate (ARK: South Belfast 2003)"),
    'David Rose': ('18817', 'the PUP candidate of 2001-03: 4ni (May 2007) names the new Board member as the former PUP deputy '
                            'leader, who stood for the PUP in Holywood (2001) and North Down (2003)'),
    'Janet Gray': ('102267', 'the DUP councillor of 2014-19: the Department of Justice release of 11 Mar 2020 appointing her an '
                             'independent member states she sat on Lisburn & Castlereagh City Council 2014-2019 for the DUP'),
    'Joe Byrne': ('9951', 'the SDLP Omagh councillor and MLA: 4ni (May 2003) names him an SDLP Policing Board member'),
    'Michael Mates': ('900003', 'the Michael Mates Civgraph registers (chairman of the Northern Ireland Affairs Committee)'),
}
# Persons whose name Civgraph holds for a candidate of the era, not shown to be the same person: listed for the owner
HELD_BACK = {
    'Paul Hutchinson': 'a Labour candidate of the name stood in Athy, Kildare, in 2019; no source joins or parts them',
    'Kelly Andrews': 'the Green candidate of 2005 is probably the commissioner (a blog and a biography only)',
    'Brendan Duddy': 'the Derry independent candidate of 1973 is probably the Board member (no one source states both)',
    'John Cousins': 'an Alliance candidate of the name stood 1973-81; no source joins or parts them',
}
# Persons Civgraph does not hold, registered in this step's block (frozen: an id is never reused or moved).
# Where a candidate of the same name is held, research shows a different person (w59-academic, 18 Dec 2026):
# Frank McManus (a telecoms executive, not the Unity MP, a retired solicitor), Anne Connolly (NI Libraries; not the
# Kildare Fianna Fail councillor of 2019), Colin Kennedy (Mary Peters Trust; the release declares no political
# activity while the DUP councillor sat), Tom Frawley (the NI Ombudsman 2000-16; not the Limerick candidate of
# 1999), Paul Nolan (a Belfast researcher; not the Meath councillor).
REGISTER = {
    'Alison Scott McKinley': '905001',
    'Andrew Murrison': '905002',
    'Andrew Robathan': '905003',
    'Anne Connolly': '905004',
    'Anne Henderson': '905005',
    'Anne Marshall': '905006',
    'Barry Gilligan': '905007',
    'Ben Wallace': '905008',
    'Brandon Lewis': '905009',
    'Brian Kennaway': '905010',
    'Brian Rea': '905011',
    'Brian Rowntree': '905012',
    'Brice Dickson': '905013',
    'Carmel McKinney': '905014',
    'Catherine Pollock': '905015',
    'Catriona King': '905016',
    'Colin Kennedy': '905017',
    'Colm McKenna': '905018',
    'David Hanson': '905019',
    'David Lidington': '905020',
    'Deborah Watters': '905021',
    'Deirdre Blakely': '905022',
    'Deirdre MacBride': '905023',
    'Deirdre Toner': '905024',
    'Delia Close': '905025',
    'Derek Wilson': '905026',
    'Desmond Rea': '905027',
    'Doug Garrett': '905028',
    'Douglas Bain': '905029',
    'Edgar Jardine': '905030',
    'Eimear McAllister': '905031',
    'Frances McCartney': '905032',
    'Frances Nolan': '905033',
    'Frank McManus': '905034',
    'Graham Forbes': '905035',
    'Hugo Swire': '905036',
    'Ivan Lewis': '905037',
    "Joan O'Hagan": '905038',
    'Joelle Black': '905039',
    'Laurence Robertson': '905040',
    'Lord Rooker': '905041',
    'Louise Haigh': '905042',
    'Madeleine Alessandri': '905043',
    'Maria Eagle': '905044',
    'Marian Cree': '905045',
    'Mary McKee': '905046',
    'Michael Atkinson': '905047',
    'Michael Wardlow': '905048',
    'Mike Penning': '905049',
    'Owen Paterson': '905050',
    'Paul Goggins': '905051',
    'Paul Nolan': '905052',
    'Pauline McCabe': '905053',
    'Peter Hain': '905054',
    'Rena Sheppard': '905055',
    'Robin Percival': '905056',
    'Robin Walker': '905057',
    'Roger Poole': '905058',
    'Roisín McGlone': '905059',
    'Rosaleen Moore': '905060',
    'Ryan Feeney': '905061',
    'Sarah Havlin': '905062',
    'Shaun Woodward': '905063',
    'Simon Hoare': '905064',
    'Stuart MacDonnell': '905065',
    'Suneil Sharma': '905066',
    'Theresa Villiers': '905067',
    'Tom Frawley': '905068',
    'Vernon Coaker': '905069',
    'Vilma Patterson': '905070',
    'Wendy Osborne': '905071',
}
DISPLAY = {'Lord Rooker': ('Jeff Rooker', ['Lord Rooker', 'Jeff Rooker'])}

# Rows whose words were read off a poor print and which waited on the page image. Stream w59-page-images read the
# images (18 Dec 2026); its list (--page-checks: fact_id, verdict) lets a confirmed row in. Four deputy chairs of
# O'Flynn 2003, p. 88 were paired with the line below theirs; the image gives the committee, set here. The row of the
# Presiding Officer there is not on the page. (Owner decision B7, 20 Dec 2026; stream w60-data.)
PAGE_CORRECTED = {
    'r21-0049': 'ni-assembly-committee-deputy-chair-business',
    'r21-0051': 'ni-assembly-committee-deputy-chair-committee-of-the-centre',
    'r21-0053': 'ni-assembly-committee-deputy-chair-public-accounts',
    'r21-0055': 'ni-assembly-committee-deputy-chair-standards-and-privileges',
}
PAGE_NOT_THERE = {'r21-0047': 'the page names Lord Alderdice only as chair of the Business Committee'}
# A row the text layer lost, read on the same image: the ledger row it is modelled on -> what differs
PAGE_ADDED = {
    'r21-p88-audit': ('r21-0055', {'person_as_printed': 'Billy Hutchinson', 'civgraph_person_id': '101355', 'office_id': 'ni-assembly-committee-deputy-chair-audit',
                                   'value': 'Deputy Chairperson; party PUP'}),
}

COMMITTEE = {   # slug -> committee name, for the deputy chairs the NI yearbooks print under "NI Assembly committee"
    'agriculture-and-rural-development': 'Agriculture and Rural Development', 'assembly-and-executive-review': 'Assembly and Executive Review',
    'audit': 'Audit', 'business': 'Business', 'committee-of-the-centre': 'Committee of the Centre', 'culture-arts-and-leisure': 'Culture, Arts and Leisure',
    'education': 'Education', 'employment-and-learning': 'Employment and Learning', 'enterprise-trade-and-investment': 'Enterprise, Trade and Investment',
    'environment': 'Environment', 'finance-and-personnel': 'Finance and Personnel',
    'health-social-services-and-public-safety': 'Health, Social Services and Public Safety',
    'office-of-the-first-minister-and-deputy-first-minister': 'Office of the First Minister and deputy First Minister',
    'procedures': 'Procedures', 'public-accounts': 'Public Accounts', 'regional-development': 'Regional Development',
    'social-development': 'Social Development', 'standards-and-privileges': 'Standards and Privileges',
    'infrastructure': 'Infrastructure', 'ad-hoc-bill-of-rights': 'Ad Hoc Committee on a Bill of Rights',
    'ad-hoc-covid-19-response': 'Ad Hoc Committee on the COVID-19 Response', 'chairpersons-liaison-group': "Chairpersons' Liaison Group",
}
INSTITUTIONS = [{'id': 'parades-commission', 'name': 'Parades Commission for Northern Ireland', 'kind': 'public-body', 'jurisdiction': 'northern-ireland'}]
FRONT_NOTE = "A member of the party's front bench in opposition."
PARTY_FRONT = {'fianna-fail': ('Fianna Fáil', 'party-fianna-fail'), 'fine-gael': ('Fine Gael', 'party-fine-gael'),
               'sinn-fein': ('Sinn Féin', 'party-sinn-fein'), 'irish-labour': ('Labour Party', 'party-irish-labour')}
SPOKES_AREA = {'brexit': 'Brexit', 'tanaiste': 'Tánaiste', 'whip': 'Whip', 'taoiseach': 'Taoiseach',
               'communications-and-natural-resources': 'Communications and Natural Resources',
               'environment-heritage-and-local-government': 'Environment, Heritage and Local Government',
               'regional-development-and-emigrant-affairs': 'Regional Development and Emigrant Affairs'}


def office(oid, name, institution, kind, jurisdiction='ireland', party=None, note=None):
    o = {'id': oid, 'name': name, 'institution': institution, 'jurisdiction': jurisdiction, 'kind': kind,
         'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}
    if party:
        o['partyId'] = party
    if note:
        o['note'] = note
    return o


def define_office(oid, printed):
    """The office a ledger row needs that offices.json does not hold, or exit."""
    fixed = {
        'parades-commission-member': office(oid, 'Member of the Parades Commission for Northern Ireland', 'parades-commission', 'member', 'northern-ireland'),
        'parades-commission-chair': office(oid, 'Chair of the Parades Commission for Northern Ireland', 'parades-commission', 'chair', 'northern-ireland'),
        'parades-commission-vice-chair': office(oid, 'Vice-Chair of the Parades Commission for Northern Ireland', 'parades-commission', 'chair', 'northern-ireland'),
        'ni-policing-board-chair': office(oid, 'Chair of the Northern Ireland Policing Board', 'ni-policing-board', 'chair', 'northern-ireland'),
        'ni-policing-board-vice-chair': office(oid, 'Vice-Chair of the Northern Ireland Policing Board', 'ni-policing-board', 'chair', 'northern-ireland'),
        'uk-shadow-secretary-of-state-ni': office(oid, 'Shadow Secretary of State for Northern Ireland', 'uk-house-of-commons', 'opposition-spokesperson',
                                                  'united-kingdom', note="The Official Opposition's spokesperson on Northern Ireland."),
        'nio-permanent-secretary': office(oid, 'Permanent Secretary, Northern Ireland Office', 'northern-ireland-office', 'civil-service-head', 'united-kingdom'),
        'seanad-deputy-leader': office(oid, 'Deputy Leader of Seanad Éireann', 'seanad-eireann', 'leader-of-house', note="The government's deputy leader in Seanad Éireann."),
        'oireachtas-committee-vice-chair-implementation-of-the-good-friday-agreement': office(
            oid, 'Vice-Chair, Oireachtas committee: Implementation of the Good Friday Agreement', 'houses-of-the-oireachtas', 'chair'),
        'oireachtas-committee-chair-british-irish-parliamentary-assembly-co-chair': office(
            oid, 'Co-Chair, British-Irish Parliamentary Assembly (Oireachtas members)', 'houses-of-the-oireachtas', 'chair'),
    }
    if oid in fixed:
        return fixed[oid]
    m = re.match(r'^(fianna-fail|fine-gael|sinn-fein|irish-labour)-spokesperson-(.+)$', oid)
    if m and m.group(2) in SPOKES_AREA:
        pname, inst = PARTY_FRONT[m.group(1)]
        if m.group(2) == 'whip':
            return office(oid, f'{pname} Whip (front bench)', inst, 'party-chief-whip', party=m.group(1), note=FRONT_NOTE)
        return office(oid, f'{pname} spokesperson on {SPOKES_AREA[m.group(2)]}', inst, 'opposition-spokesperson', party=m.group(1), note=FRONT_NOTE)
    m = re.match(r'^ni-assembly-committee-(deputy-chair|chair)-(.+)$', oid)
    if m and m.group(2) in COMMITTEE:
        c = COMMITTEE[m.group(2)]
        c = c if c.startswith(('Ad Hoc', 'Committee of', "Chairpersons'")) else f'{c} Committee'
        role = 'Deputy Chairperson' if m.group(1) == 'deputy-chair' else 'Chairperson'
        return office(oid, f'{role}, {c} (Northern Ireland Assembly)', 'ni-assembly-1998', 'chair', 'northern-ireland')
    if oid.startswith('oireachtas-committee-chair-'):
        name = re.sub(r'\s*\(co-chair\)$', '', printed.strip())
        name = re.sub(r'^Chair, Oireachtas committee:\s*', '', name)
        return office(oid, f'Chair, Oireachtas committee: {name}', 'houses-of-the-oireachtas', 'chair')
    sys.exit(f'FAIL: no definition for the new office {oid} ({printed})')


def ledger_citation(r):
    c = {'kind': 'academic', 'title': r['citation'].strip()}
    page = re.sub(r'\s', '', r['page'].replace('–', '-'))
    page = page.split(',')[0]
    if re.match(r'^[0-9ivxlc]+(-[0-9ivxlc]+)?$', page):
        c['page'] = page
    if r['doi']:
        c['url'] = 'https://doi.org/' + r['doi'].strip()
    c['fact'] = r['fact_id']
    return c


def office_rows(rows, persons, report, confirmed=frozenset()):
    """The yearbook office rows this step takes, each with its office id, person id and role offices; the rest are
    reported with the reason."""
    out = []
    for r in rows:
        if r['rank'] not in YEARBOOKS or r['fact_type'] != 'office_holding':
            continue
        def skip(why):
            report.append({'fact': r['fact_id'], 'section': 'office', 'result': why, 'target': r['office_id']})
        if r['fact_id'] in PAGE_NOT_THERE:
            skip('not taken: not on the page (' + PAGE_NOT_THERE[r['fact_id']] + ')')
            continue
        if r['status'] != 'new':
            if r['status'] != 'agrees' and r['fact_id'] not in RESEARCHED_FACTS:
                skip(f"not taken: {r['status']}")
            continue
        if 'image-check' in r['text_basis'] and r['fact_id'] not in confirmed and r['fact_id'] not in PAGE_CORRECTED and r['fact_id'] not in PAGE_ADDED:
            skip('not taken: waits on the page image')
            continue
        if r['fact_id'] in STALE:
            skip('not taken: a stale list (' + STALE[r['fact_id']] + ')')
            continue
        if r['rank'] == '15' and 'parades-commission' in r['office_id']:
            skip('not taken: ' + STALE_PARADES_2000)
            continue
        oid = PAGE_CORRECTED.get(r['fact_id']) or r['office_id'].replace('NEW:', '').strip()
        if not oid and r['office_or_body'].strip() == 'Procedure and Privileges (Dáil)':
            oid = 'oireachtas-committee-chair-procedure-and-privileges-dail'
        if not oid or oid.startswith('('):
            skip('not taken: no office')
            continue
        printed = r['person_as_printed'].strip()
        pid_printed = r['civgraph_person_id'].strip()
        how = None
        if pid_printed and not pid_printed.isdigit():
            skip(f'listed: the ledger leaves the person unsure ({pid_printed})')
            continue
        if pid_printed:
            pid = persons.current(pid_printed)
            how = 'the person the w58-academic ledger joined on name, party and the seats held in the period'
        elif printed in LINKED:
            pid, how = LINKED[printed]
            pid = persons.current(pid) or (pid if pid.startswith('9') else None)
            how = f'placed by research (w59-academic): {how}'
        elif printed in HELD_BACK:
            skip('listed: person not placed (' + HELD_BACK[printed] + ')')
            continue
        elif printed in REGISTER:
            pid = REGISTER[printed]
            how = 'registered by this step (a person Civgraph does not hold; named in the cited yearbook)'
        else:
            skip('listed: person not placed')
            continue
        if not pid:
            skip(f'listed: the person id {pid_printed} is not held')
            continue
        role = (r['value'] or '').split(';')[0].strip().lower()
        offices = [oid]
        if oid in ('parades-commission-member', 'ni-policing-board-member'):
            body = 'parades-commission' if oid.startswith('parades') else 'ni-policing-board'
            if re.match(r'^vice[- ]?chair', role):
                offices.append(f'{body}-vice-chair')
            elif re.match(r'^chair', role):
                offices.append(f'{body}-chair')
        out.append((r, pid, how, offices))
    return out


def as_fact(r):
    """A ledger row in the shape segments() reads."""
    ev, d = r['event'].strip(), r['date_or_as_at'].strip()
    f = {'fact_id': r['fact_id'], 'confidence': 'high', 'start': '', 'end': '', 'as_at': '', 'note': r['note']}
    if ev in ('start', 'member of Commission appointed'):
        f['start'] = d
    elif ev in ('end', 'left office'):
        f['end'] = d
    else:
        f['as_at'] = d
    return f


# ================================================================ corrections on two sources (decision 4)
# Tenures settled by two independent sources (the owner's standing approval of 3 Dec 2026), w59-academic research
# of 18 Dec 2026. Each is written whole by this step; the ledger rows it settles are cited on it (facts), as is a
# stage-5 tenure it takes over (take_over: its citations are carried here, and it is taken out of journal-stage5.json,
# which journal-stage5-offices writes before this step runs).
WEB = {
    'nia-minutes-2008-06-10': {'kind': 'official', 'title': 'Northern Ireland Assembly, Minutes of Proceedings, Tuesday 10 June 2008 (the Speaker on the Ministers who took up office on Monday 9 June 2008)',
                               'publisher': 'Northern Ireland Assembly', 'url': 'https://archive.niassembly.gov.uk/minutes/2007mandate/minutes/080610.htm', 'accessed': '2026-12-18'},
    'cain-ministers-2007-11': {'kind': 'web', 'title': 'CAIN, Northern Ireland Executive: Ministers 2007-2011', 'publisher': 'CAIN, Ulster University',
                               'url': 'https://cain.ulster.ac.uk/issues/politics/executive/2007-2011_ministers.html', 'accessed': '2026-12-18'},
    'nia-ministers-archive': {'kind': 'official', 'title': 'Northern Ireland Assembly (archive), Ministers of the Northern Ireland Executive, with notes on changes', 'publisher': 'Northern Ireland Assembly',
                              'url': 'https://archive.niassembly.gov.uk/members/minister.htm', 'accessed': '2026-12-18'},
    'nia-speaker-2009-06-30': {'kind': 'official', 'title': "Northern Ireland Assembly, Speaker's statement, 30 June 2009 (ministerial resignations and appointments, with immediate effect)",
                               'publisher': 'Northern Ireland Assembly', 'url': 'https://archive.niassembly.gov.uk/Speakers_Office/press/so030809.htm', 'accessed': '2026-12-18'},
    'nia-or-2009-07-07': {'kind': 'official', 'title': 'Northern Ireland Assembly, Official Report, 7 July 2009 (the resignations and appointments that took effect on 30 June 2009)',
                          'publisher': 'Northern Ireland Assembly', 'url': 'https://archive.niassembly.gov.uk/record/reports2008/090707.htm', 'accessed': '2026-12-18'},
    'nia-or-1999-11-29': {'kind': 'official', 'title': 'New Northern Ireland Assembly, Official Report, 29 November 1999 (resolution that Seamus Mallon hold office as Deputy First Minister (Designate); division 71 to 28)',
                          'publisher': 'Northern Ireland Assembly', 'url': 'https://www.niassembly.gov.uk/assembly-business/official-report/reports-99-00/29-november-1999', 'accessed': '2026-12-18'},
    'cain-chronology-1999': {'kind': 'web', 'title': 'CAIN, A Chronology of the Conflict: 1999 (15 July and 29 November 1999)', 'publisher': 'CAIN, Ulster University',
                             'url': 'https://cain.ulster.ac.uk/othelem/chron/ch99.htm', 'accessed': '2026-12-18'},
    'nia-or-2001-07-02': {'kind': 'official', 'title': 'Northern Ireland Assembly, Official Report, 2 July 2001 (the First Minister resigned by letter of 1 July 2001; the Deputy First Minister ceased to hold office)',
                          'publisher': 'Northern Ireland Assembly', 'url': 'https://archive.niassembly.gov.uk/record/reports/010702.htm', 'accessed': '2026-12-18'},
    'cain-chronology-2001': {'kind': 'web', 'title': 'CAIN, A Chronology of the Conflict: 2001 (1 July 2001)', 'publisher': 'CAIN, Ulster University',
                             'url': 'https://cain.ulster.ac.uk/othelem/chron/ch01.htm', 'accessed': '2026-12-18'},
    'nipb-previous-members': {'kind': 'official', 'title': 'Northern Ireland Policing Board, Previous Policing Board members', 'publisher': 'Northern Ireland Policing Board',
                              'url': 'https://www.nipolicingboard.org.uk/previous-policing-board-members', 'accessed': '2026-12-18'},
    'nipb-annual-report-2011-12': {'kind': 'official', 'title': 'Northern Ireland Policing Board, Annual Report and Accounts 2011-12, p. 9 (membership from 24 May 2011)', 'publisher': 'Northern Ireland Policing Board',
                                   'url': 'https://www.nipolicingboard.org.uk/files/nipolicingboard/media-files/nipb-annual-report-201112.pdf', 'accessed': '2026-12-18'},
    'nipb-annual-report-2013-14': {'kind': 'official', 'title': 'Northern Ireland Policing Board, Annual Report and Accounts 2013-14, p. 9 (members: Trevor Lunn 1/4/13 - 1/10/13)', 'publisher': 'Northern Ireland Policing Board',
                                   'url': 'https://www.nipolicingboard.org.uk/files/nipolicingboard/media-files/nipb-annual-report-201314.pdf', 'accessed': '2026-12-18'},
    'nia-minutes-2016-05-12': {'kind': 'official', 'title': 'Northern Ireland Assembly, Minutes of Proceedings, 12 May 2016 (Arlene Foster and Martin McGuinness nominated and the pledge of office affirmed)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://www.niassembly.gov.uk/assembly-business/minutes-of-proceedings/session-2016-2017/12-may-2016', 'accessed': '2026-12-20'},
    'cain-ministers-2016-21': {'kind': 'web', 'title': 'CAIN, Northern Ireland Executive: Ministers 2016-2021',
        'publisher': 'CAIN, Ulster University', 'url': 'https://cain.ulster.ac.uk/issues/politics/executive/2016-2021_ministers.html', 'accessed': '2026-12-20'},
    'sos-statement-2017-01-10': {'kind': 'official', 'title': 'Secretary of State for Northern Ireland, oral statement to the House of Commons on the political situation in Northern Ireland, 10 January 2017 (the deputy First Minister resigned on 9 January; the First Minister ceased to hold office)',
        'publisher': 'Northern Ireland Office', 'url': 'https://www.gov.uk/government/speeches/secretary-of-state-statement-on-political-situation-in-northern-ireland', 'accessed': '2026-12-20'},
    'irish-times-2017-01-09': {'kind': 'newspaper', 'title': 'The Irish Times, "Northern Ireland on election footing as Martin McGuinness resigns as Deputy First Minister" (9 January 2017)',
        'publisher': 'The Irish Times', 'url': 'https://www.irishtimes.com/news/politics/northern-ireland-on-election-footing-as-martin-mcguinness-resigns-as-deputy-first-minister-1.2930300', 'accessed': '2026-12-20'},
    'nia-procedures-members': {'kind': 'official', 'title': 'Northern Ireland Assembly (archive), Committee on Procedures: membership (Lord Browne replaced Lord Morrow as Chairperson on 13 April 2010)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://archive.niassembly.gov.uk/procedures/2007mandate/procedures_mem.htm', 'accessed': '2026-12-20'},
    'nia-procedures-report-2010': {'kind': 'official', 'title': 'Northern Ireland Assembly (archive), Committee on Procedures, End of Session Report 2009-10 (the change of Chairperson)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://archive.niassembly.gov.uk/procedures/2007mandate/reports/end_of_session_report_0910.htm', 'accessed': '2026-12-20'},
    'nia-minutes-2020-01-14': {'kind': 'official', 'title': 'Northern Ireland Assembly, Minutes of Proceedings, Tuesday 14 January 2020 (the Speaker confirmed the appointment of Mr Paul Givan as Chairperson of the Committee for Justice)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://www.niassembly.gov.uk/assembly-business/minutes-of-proceedings/session-2019-20/tuesday-14-january-2020', 'accessed': '2026-12-21'},
    'nia-minutes-2021-06-14': {'kind': 'official', 'title': 'Northern Ireland Assembly, Minutes of Proceedings, Monday 14 June 2021 (Mr Paul Givan resigned as Chairperson of the Committee for Justice, with immediate effect; Mr Mervyn Storey nominated to the vacancy)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://www.niassembly.gov.uk/assembly-business/minutes-of-proceedings/session-2020---2021/monday-14-june-2021', 'accessed': '2026-12-21'},
    'nia-justice-membership-2017-22': {'kind': 'official', 'title': 'Northern Ireland Assembly, Committee for Justice 2017-2022: membership (with effect from 14 June 2021 Mr Mervyn Storey replaced Mr Paul Givan as Chairperson)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://www.niassembly.gov.uk/assembly-business/committees/2017-2022/justice/membership/', 'accessed': '2026-12-21'},
    'nia-open-data-givan-roles': {'kind': 'official', 'title': 'Northern Ireland Assembly open data: member roles of Paul Givan (Committee for Justice, Committee Chair, 14 January 2020 to 14 June 2021)',
        'publisher': 'Northern Ireland Assembly', 'url': 'https://data.niassembly.gov.uk/members.asmx/GetMemberRolesByPersonId_JSON?personId=268', 'accessed': '2026-12-21'},
    'irish-examiner-2005-06-24': {'kind': 'newspaper', 'title': 'Irish Examiner, "Empey wins UUP leadership battle" (24 June 2005: elected that night, 321 votes to 287, to take over from David Trimble)',
        'publisher': 'Irish Examiner', 'url': 'https://www.irishexaminer.com/news/arid-30208688.html', 'accessed': '2026-12-20'},
    'irish-times-2005-06-25': {'kind': 'newspaper', 'title': 'The Irish Times, "Empey elected new leader of the UUP" (25 June 2005: elected the night before, 321 votes to 287)',
        'publisher': 'The Irish Times', 'url': 'https://www.irishtimes.com/news/empey-elected-new-leader-of-the-uup-1.460046', 'accessed': '2026-12-20'},
    'irish-times-2005-05-08': {'kind': 'newspaper', 'title': 'The Irish Times, "Trimble\'s \'tremendous contribution\' praised" (8 May 2005: his resignation announced on 7 May, to take effect at the Ulster Unionist Council)',
        'publisher': 'The Irish Times', 'url': 'https://www.irishtimes.com/news/trimble-s-tremendous-contribution-praised-1.1312174', 'accessed': '2026-12-20'},
}
STAGE5_NI_2016 = {'kind': 'academic', 'title': "'Northern Ireland 2016', Irish Political Studies 32(4) (2017), pp. 523-549", 'page': '523',
                  'url': 'https://doi.org/10.1080/07907184.2017.1375712', 'fact': '07907184.2017.1375712#1'}
STAGE5_FOSTER_ENV = {'kind': 'academic', 'title': "McEvoy, Joanne, 'The Northern Ireland Assembly Election 2007', Irish Political Studies 22(3) (2007), pp. 367-381",
                     'page': '378', 'url': 'https://doi.org/10.1080/07907180701527292', 'fact': '07907180701527292#62'}
STAGE5_MALLON = [
    {'kind': 'academic', 'title': "Mitchell, Paul; O'Leary, Brendan; Evans, Geoffrey, 'The 2001 elections in Northern Ireland: moderating 'extremists' and the squeezing of the moderates', Representation 39(1) (2002), pp. 23-36",
     'page': '23', 'url': 'https://doi.org/10.1080/00344890208523211', 'fact': '00344890208523211#19'},
    {'kind': 'academic', 'title': "Cochrane, Feargal, 'The 2001 Westminster election in Northern Ireland', Irish Political Studies 16(1) (2001), pp. 179-189",
     'page': '179', 'url': 'https://doi.org/10.1080/07907180108406638', 'fact': '07907180108406638#50'},
]
HOW_NI = 'the Executive Minister named in the Assembly record and CAIN (Civgraph holds the MLA: the seats of the period)'
RESEARCHED = [
    # Arlene Foster, Environment: the held start (stage 5) with the end both records give
    {'person': '57642', 'office': 'ni-executive-minister-environment', 'start': '2007-05-08', 'end': '2008-06-09', 'began': 'appointed', 'ended': 'resigned',
     'web': ['cain-ministers-2007-11', 'nia-ministers-archive'], 'carried': [STAGE5_FOSTER_ENV], 'how': HOW_NI},
    # Arlene Foster, Enterprise, Trade and Investment, to the Executive appointed after the 2011 election (held from 2011-05)
    {'person': '57642', 'office': 'ni-executive-minister-enterprise-trade-and-investment', 'start': '2008-06-09', 'end': '2011-05-16', 'began': 'appointed', 'ended': 'term-ended',
     'web': ['nia-minutes-2008-06-10', 'cain-ministers-2007-11', 'nia-ministers-archive'], 'facts': ['r16-0007', 'r22-0010', 'r20-0013'], 'how': HOW_NI},
    # Sammy Wilson, Environment, then Finance and Personnel from 30 June 2009 (the yearbook's 1 July is the day after)
    {'person': '96356', 'office': 'ni-executive-minister-environment', 'start': '2008-06-09', 'end': '2009-06-30', 'began': 'appointed', 'ended': 'resigned',
     'web': ['nia-minutes-2008-06-10', 'cain-ministers-2007-11', 'nia-speaker-2009-06-30', 'nia-or-2009-07-07'], 'facts': ['r16-0008', 'r22-0019'], 'how': HOW_NI},
    {'person': '96356', 'office': 'ni-executive-minister-finance-and-personnel', 'start': '2009-06-30', 'end': '2011-05-16', 'began': 'appointed', 'ended': 'term-ended',
     'web': ['nia-speaker-2009-06-30', 'nia-or-2009-07-07', 'cain-ministers-2007-11'], 'facts': ['r22-0020', 'r20-0015'], 'how': HOW_NI},
    # Seamus Mallon, held to 15 July 1999: the Assembly resolved on 29 Nov 1999 that he hold the office; he ceased with
    # the First Minister's resignation of 1 July 2001 (takes over the stage-5 tenure in post by 2001)
    {'person': '54816', 'office': 'ni-deputy-first-minister', 'start': '1999-11-29', 'end': '2001-07-01', 'began': 'elected', 'ended': None,
     'note': 'Ceased to hold office with the First Minister\'s resignation (Northern Ireland Act 1998, s. 16(7)).',
     'web': ['nia-or-1999-11-29', 'cain-chronology-1999', 'nia-or-2001-07-02', 'cain-chronology-2001'], 'facts': ['r27-0011'], 'carried': STAGE5_MALLON,
     'how': 'Seamus Mallon, SDLP MLA for Newry and Armagh, named in the Assembly record'},
    # Trevor Lunn, an earlier term on the Policing Board (the held tenure from 2014 is a second)
    {'person': '23244', 'office': 'ni-policing-board-member', 'start': '2011-05-24', 'end': '2013-10-01', 'began': 'appointed', 'ended': None,
     'web': ['nipb-previous-members', 'nipb-annual-report-2011-12', 'nipb-annual-report-2013-14'], 'facts': ['r12-0033'],
     'how': 'Trevor Lunn, Alliance MLA for Lagan Valley, a political member named in the Board\'s records'},
    # (the three below: w60-data, 20 Dec 2026)
    # Arlene Foster and Martin McGuinness after the 2016 election: both took the pledge of office on 12 May 2016; the joint
    # office fell with Mr McGuinness's resignation at 5 pm on 9 January 2017
    {'person': '57642', 'office': 'ni-first-minister', 'start': '2016-05-12', 'end': '2017-01-09', 'began': 'appointed', 'ended': None,
     'note': "Ceased to hold office with the deputy First Minister's resignation (Northern Ireland Act 1998, s. 16B(2)).",
     'web': ['nia-minutes-2016-05-12', 'cain-ministers-2016-21', 'sos-statement-2017-01-10', 'irish-times-2017-01-09'], 'carried': [STAGE5_NI_2016],
     'how': 'Arlene Foster, DUP MLA for Fermanagh and South Tyrone, named in the Assembly record'},
    {'person': '6976', 'office': 'ni-deputy-first-minister', 'start': '2016-05-12', 'end': '2017-01-09', 'began': 'appointed', 'ended': 'resigned',
     'web': ['nia-minutes-2016-05-12', 'cain-ministers-2016-21', 'sos-statement-2017-01-10', 'irish-times-2017-01-09'],
     'how': 'Martin McGuinness, Sinn Féin MLA for Foyle, named in the Assembly record'},
    # The chair of the Committee on Procedures from 13 April 2010: the yearbook prints "John Browne"; the Assembly names Lord Browne
    {'person': '57185', 'office': 'ni-assembly-committee-chair-procedures', 'start': '2010-04-13', 'end': None, 'began': 'appointed', 'ended': None, 'still': '2010-12-31',
     'web': ['nia-procedures-members', 'nia-procedures-report-2010'], 'facts': ['r20-0046', 'r20-0052'],
     'how': "Wallace Browne (Lord Browne of Belmont), DUP MLA for Belfast East, whom the Assembly's record names; the yearbook prints John Browne"},
    # Paul Givan's second term as chair of the Committee for Justice, after the Assembly returned in January 2020; he
    # resigned on 14 June 2021, three days before he became First Minister (owner, 21 Dec 2026; w60-data). The
    # yearbook's 2020 row is cited here, not on his first term (2011-14), which it had been read into.
    {'person': '98200', 'office': 'ni-assembly-committee-chair-justice', 'start': '2020-01-14', 'end': '2021-06-14', 'began': 'appointed', 'ended': 'resigned',
     'web': ['nia-minutes-2020-01-14', 'nia-minutes-2021-06-14', 'nia-justice-membership-2017-22', 'nia-open-data-givan-roles'], 'facts': ['r17-0051'],
     'how': "Paul Givan, DUP MLA for Lagan Valley, named in the Assembly's record"},
]
# Held tenures of the journal steps completed by two independent sources (w60-data, 20 Dec 2026): tenure id -> what is
# set or dropped, and the sources cited on it. Applied after those steps, which write the tenure without it.
COMPLETED = {
    'uup-leader:84615:1995-09-08': {'set': {'end': '2005-06-24', 'endPrecision': 'day', 'ended': 'resigned'}, 'drop': ['stillInPostOn'],
                                    'web': ['irish-examiner-2005-06-24', 'irish-times-2005-06-25', 'irish-times-2005-05-08']},
    'uup-leader:24489:by-2007-03': {'set': {'start': '2005-06-24', 'startPrecision': 'day', 'began': 'elected'}, 'drop': ['startBy'],
                                    'web': ['irish-examiner-2005-06-24', 'irish-times-2005-06-25']},
    # in post on 31 Dec 2016 is said on the tenure from 12 May 2016
    'ni-first-minister:57642:2016-01': {'drop': ['stillInPostOn'], 'web': []},
}


def complete_held(tenures):
    for t in tenures:
        x = COMPLETED.get(t['id'])
        if not x:
            continue
        t.update(x.get('set', {}))
        for k in x.get('drop', []):
            t.pop(k, None)
        t['citations'] += [dict(WEB[k], fact=f'w59-academic:{k}') for k in x['web']]


RESEARCHED_FACTS = {f for x in RESEARCHED for f in x.get('facts', [])}
TAKE_OVER = {'ni-executive-minister-environment:57642:2007-05-08': 0, 'ni-deputy-first-minister:54816:by-2001': 4}


def researched_tenures():
    out = []
    for i, x in enumerate(RESEARCHED):
        t = {'id': None, 'personId': x['person'], 'officeId': x['office'], 'start': x['start'], 'startPrecision': precision(x['start']),
             'end': x.get('end'), 'endPrecision': precision(x.get('end')), 'began': x.get('began'), 'ended': x.get('ended')}
        if x.get('still'):
            t['stillInPostOn'] = x['still']
        if x.get('note'):
            t['note'] = x['note']
        t['matchedBy'] = x['how']
        t['citations'] = [dict(WEB[k], fact=f'w59-academic:{k}') for k in x['web']] + [dict(c) for c in x.get('carried', [])]
        out.append(t)
    return out


def precision(date):
    return None if not date else {4: 'year', 7: 'month', 10: 'day'}[len(date)]


def build_tenures(taken_rows, rows_by_id, mine):
    """-> (offices doc, {tenure file: doc}, new tenures, persons registered, report rows)."""
    from import_journal_offices import merge_into, overlaps, segments, tenure_id   # noqa: E402 (heavy imports, only here)
    from import_journal_stage5_offices import inside_open   # noqa: E402
    report = []
    off_doc = json.load(open(OFFICES_FILE, encoding='utf-8'))
    have_off = {o['id'] for o in off_doc['offices']}
    tenure_docs = {}
    for name in sorted(os.listdir(TENURES_DIR)):
        if name.endswith('.json') and name != OUT:
            doc = json.load(open(os.path.join(TENURES_DIR, name), encoding='utf-8'))
            doc['tenures'] = [t for t in doc['tenures'] if t['id'] not in TAKE_OVER]
            for t in doc['tenures']:
                t['citations'] = [c for c in t['citations'] if c.get('fact') not in mine]
            complete_held(doc['tenures'])
            tenure_docs[name] = doc
    held = [t for d in tenure_docs.values() for t in d['tenures']]
    gov_ids = {t['id'] for t in tenure_docs.get('ireland-governments.json', {'tenures': []})['tenures']}
    taken = {t['id'] for t in held}
    researched = researched_tenures()
    for t in researched:
        t['id'] = tenure_id(t, taken)
    held_by_key = collections.defaultdict(list)
    for t in held + researched:
        held_by_key[(t['officeId'], t['personId'])].append(t)

    def add_cites(t, fids):
        have = {(c.get('title'), c.get('page')) for c in t['citations']}
        for fid in fids:
            c = ledger_citation(rows_by_id[fid])
            if (c['title'], c.get('page')) not in have:
                t['citations'].append(c)
                have.add((c['title'], c.get('page')))

    for x, t in zip(RESEARCHED, researched):
        add_cites(t, x.get('facts', []))
        for fid in x.get('facts', []):
            report.append({'fact': fid, 'section': 'office', 'result': 'added: settled by two independent sources (researched tenure)', 'target': t['id']})

    groups = collections.defaultdict(list)
    how_of = {}
    for r, pid, how, offices in taken_rows:
        for oid in offices:
            groups[(oid, pid)].append(r)
            how_of[(oid, pid)] = how
    new, added_offices = [], {}
    for (oid, pid), rs in sorted(groups.items()):
        if oid not in have_off and oid not in added_offices:
            added_offices[oid] = define_office(oid, rs[0]['office_or_body'])
        facts = [as_fact(r) for r in rs]
        for seg in segments(facts):
            t = {'id': None, 'personId': pid, 'officeId': oid, 'start': seg['start'], 'startPrecision': precision(seg['start']),
                 'end': seg['end'], 'endPrecision': precision(seg['end']), 'began': 'appointed' if seg['start'] else None,
                 'ended': seg['ended'] if seg['end'] else None}
            if seg['startBy'] and not seg['start']:
                t['startBy'] = seg['startBy']
            if seg['still'] and not seg['end']:
                t['stillInPostOn'] = seg['still']
            t['matchedBy'] = how_of[(oid, pid)]
            t['citations'] = []
            add_cites(t, seg['facts'])
            if set(seg['facts']) <= RESEARCHED_FACTS:
                # already cited on the researched tenure that settles them (above), not on an older open term
                continue
            clash = [h for h in held_by_key.get((oid, pid), []) if overlaps(h, t) or inside_open(h, t)]
            gov = [h for h in held_by_key.get((oid, pid), []) if h['id'] in gov_ids and gov04_overlap(h, t)]
            if gov and not clash:
                # an Irish government tenure whose day of appointment is unknown (no start) is read by
                # the GOV-04 test of ie-governments.test.mjs as open back to the start; a row dated within a
                # year before its in-post-by date is the same term (cited on it), an earlier one is not filed
                h = gov[0]
                row_date = t['start'] or t.get('startBy') or t['end'] or ''
                if h.get('startBy') and row_date and int(h['startBy'][:4]) - int(row_date[:4]) <= 1:
                    clash = [h]
                else:
                    for fid in seg['facts']:
                        report.append({'fact': fid, 'section': 'office', 'result': 'not taken: before a government tenure whose start is not known', 'target': h['id']})
                    continue
            if clash:
                add_cites(clash[0], seg['facts'])
                for fid in seg['facts']:
                    report.append({'fact': fid, 'section': 'office', 'result': 'agrees: inside a held tenure, cited on it (its dates not changed)', 'target': clash[0]['id']})
                continue
            same = [h for h in new if h['personId'] == pid and h['officeId'] == oid and overlaps(h, t)]
            if same:
                h = same[0]
                taken.discard(h['id'])
                merge_into(h, t)
                h['id'] = tenure_id(h, taken)
                for fid in seg['facts']:
                    report.append({'fact': fid, 'section': 'office', 'result': 'added: merged into a tenure of this step', 'target': h['id']})
                continue
            t['id'] = tenure_id(t, taken)
            new.append(t)
            for fid in seg['facts']:
                report.append({'fact': fid, 'section': 'office', 'result': 'added: tenure', 'target': t['id']})
        done = {x['fact'] for x in report}
        for r in rs:
            if r['fact_id'] not in done:
                report.append({'fact': r['fact_id'], 'section': 'office', 'result': 'not taken: no date the tenure can rest on', 'target': oid})
    new = researched + new
    # the registered persons this step's tenures name
    first_cite = {}
    basis = collections.defaultdict(set)
    for t in new:
        if REGISTER_FROM <= int(t['personId']) <= REGISTER_TO:
            basis[t['personId']].add(t['officeId'])
            first_cite.setdefault(t['personId'], t['citations'][0])
    by_id = {v: k for k, v in REGISTER.items()}
    persons = []
    for pid in sorted(basis):
        printed = by_id[pid]
        display, aliases = DISPLAY.get(printed, (printed, [printed]))
        persons.append({'personId': pid, 'key': re.sub(r'[^a-z ]', '', fold(display)).strip(), 'displayName': display,
                        'aliases': aliases, 'officialPersonIds': [], 'basis': sorted(basis[pid]),
                        'citations': [{k: v for k, v in first_cite[pid].items()}]})
    return off_doc, tenure_docs, new, added_offices, persons, report


def gov04_overlap(g, o):
    """The GOV-04 test of ie-governments.test.mjs: does tenure o overlap government tenure g?"""
    o_end = o['end'] or o.get('stillInPostOn') or o.get('startBy') or o['start'] or '9999'
    return ((o['start'] or o.get('startBy') or '0000') < (g['end'] or '9999') and (g['start'] or '0000') <= o_end
            and (g['start'] or '0000') != o['end'])


def fold(text):
    import unicodedata
    text = unicodedata.normalize('NFKD', text or '')
    return ''.join(c for c in text if not unicodedata.combining(c)).replace('\u2019', "'").lower().strip()


def write_offices(off_doc, tenure_docs, new, added_offices, persons):
    have_inst = {i['id'] for i in off_doc['institutions']}
    used_inst = {o['institution'] for o in added_offices.values()}
    off_doc['institutions'] += [i for i in INSTITUTIONS if i['id'] not in have_inst and i['id'] in used_inst]
    have = {o['id'] for o in off_doc['offices']}
    off_doc['offices'] += [added_offices[k] for k in sorted(added_offices) if k not in have]
    dump(OFFICES_FILE, off_doc)
    for name, doc in tenure_docs.items():
        dump(os.path.join(TENURES_DIR, name), doc)
    dump(os.path.join(TENURES_DIR, OUT), {'schemaVersion': 1, 'description': OUT_DESCRIPTION,
                                          'tenures': sorted(new, key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '', t['id']))})
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    others = [p for p in nc['persons'] if not (REGISTER_FROM <= int(p['personId']) <= REGISTER_TO)]
    clash = {p['key'] for p in others} & {p['key'] for p in persons}
    if clash:
        sys.exit(f'FAIL: registered already under another id: {sorted(clash)}')
    nc['persons'] = others + persons
    dump(NONCAND_FILE, nc)


def write_report(path, report):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=['fact', 'section', 'result', 'target'])
        w.writeheader()
        for row in sorted(report, key=lambda x: (x['section'], x['result'], x['fact'])):
            w.writerow(row)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--ledger', required=True)
    ap.add_argument('--page-checks', required=True, help='the rows read again on the page images (checked-rows.csv)')
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    rows = read_ledger(a.ledger)
    by_fact = {r['fact_id']: r for r in rows}
    rows += [dict(by_fact[model], fact_id=fid, **differs) for fid, (model, differs) in PAGE_ADDED.items()]
    with open(a.page_checks, encoding='utf-8-sig', newline='') as fh:
        confirmed = {r['fact_id'] for r in csv.DictReader(fh) if r['verdict'] == 'confirmed'}
    ids = [r['fact_id'] for r in rows]
    if len(ids) != len(set(ids)):
        sys.exit('FAIL: the ledger repeats a fact id')
    persons = Persons()
    report = []
    occ = occupation_rows(rows, persons, report)
    mine = set(ids) | {f'w59-academic:{k}' for k in WEB}
    rows_by_id = {r['fact_id']: r for r in rows}
    taken_rows = office_rows(rows, persons, report, confirmed)
    off_doc, tenure_docs, new, added_offices, registered, rep2 = build_tenures(taken_rows, rows_by_id, mine)
    report += rep2
    print(f'offices: {len(new)} tenures, {len(added_offices)} new offices, {len(registered)} persons registered')
    counts = collections.Counter(r['section'] + ': ' + r['result'].split(' (')[0] for r in report)
    for k, v in sorted(counts.items()):
        print(f'{v:5} {k}')
    print(f'occupations: {sum(len(v) for v in occ.values())} entries for {len(occ)} persons')
    write_report(os.path.join(a.report, 'academic-ledger.csv'), report)
    if not a.write:
        return
    dump(OCC_FILE, write_occupations(occ, mine))
    write_offices(off_doc, tenure_docs, new, added_offices, registered)


if __name__ == '__main__':
    main()
