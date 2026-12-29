#!/usr/bin/env python3
"""Offices of the stage-5 journal extraction (owner's go of 12 Dec 2026, "import all staged facts", re-using
the journal-offices source class he approved on 3-5 Dec 2026): facts only, each cited to its author, title,
journal, volume, year, page and DOI; no text of an article is held.

Inputs (outside the repository):
  --stage5     journal-articles-catalogue/stage5: facts.csv and comparison.csv (the matcher's status and the review's
               verdict for each fact) of the 100 works extracted on 12 Dec 2026
  --catalogue  the articles' catalogue (catalogue.sqlite), for DOIs
  --records    a records build (its SQLite file): the persons Civgraph holds, to match by evidence
  --report     where every office fact and what became of it is written

Writes (with --write), after the journal-offices and journal-parties steps:
  data/offices/tenures/journal-stage5.json  new tenures: the front benches of Fianna Fail, Fine Gael, Labour and
      Sinn Fein, the chairs of Oireachtas and Northern Ireland Assembly committees, the Northern Ireland
      Executive from 1999, the Policing Board and the Parades Commission, the chairs of the Houses and party
      leaders, where Civgraph held no tenure of the office for the person at the time
  data/offices/offices.json                 the offices and institutions these need (added; one held is kept)
  every other tenure file                   a held tenure a fact agrees with (the matcher's "agrees", or a new
      fact that falls inside a held tenure) gains the article as a citation

Taken: high-confidence facts (and the few medium ones SETTLED names) whose office is mapped below and whose
person is joined on evidence (journal_offices_evidence.resolve: a seat in the period with the party; one id
or one namesake only). Not taken, each listed in the report with its reason: conflicts, medium and low
confidence, offices this import does not map (seats, clergy, UK offices, councils), persons Civgraph does not
hold (no person id is created) or cannot place, and Irish government offices from 26 June 1997 (the
Oireachtas records' years, ireland-governments.json). PLACED joins by hand, on the evidence it names, persons the
matcher could not place; LEADERSHIP places the party leadership changes the stage-5 party facts name only in their
text on the party's leader office (w55-stage5, 15 Dec 2026). Re-running is idempotent: the stage-5 office facts'
citations are taken off every tenure first and the file is written again.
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
from import_irish_parliament import Citations, clean_date, precision, slug  # noqa: E402
from import_journal_offices import dump, merge_into, overlaps, pad, segments, tenure_id  # noqa: E402
from journal_offices_evidence import Records, compatible, fold, name_tokens, party_key, resolve  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
OUT = 'journal-stage5.json'
GOVERNMENT_CUTOFF = '1997-06-26'   # Irish governments from this day are the Oireachtas records' (ireland-governments.json)
DESCRIPTION = (
    'Tenures from journal articles the owner holds (the stage-5 extraction of 100 works, 12 December 2026; owner\'s go '
    'of 12 December 2026, re-using the journal-offices source class approved 3-5 December 2026): the front benches of '
    'Fianna Fáil, Fine Gael, Labour and Sinn Féin, the chairs of Oireachtas and Northern Ireland Assembly committees, the '
    'Northern Ireland Executive from 1999, the Policing Board, the Parades Commission, the chairs of the Houses and '
    'party leaders. Most rest on a yearbook\'s list of the holders at a date (in post by that date). Facts only, each '
    'cited to the article and page. Written by scripts/ingest/facts/import_journal_stage5_offices.py. Schema: '
    'data/schemas/tenures.schema.json.')

INSTITUTIONS = [
    {'id': 'houses-of-the-oireachtas', 'name': 'Houses of the Oireachtas (joint committees)', 'kind': 'legislature', 'jurisdiction': 'ireland'},
    {'id': 'ni-policing-board', 'name': 'Northern Ireland Policing Board', 'kind': 'public-body', 'jurisdiction': 'northern-ireland'},
    {'id': 'parades-commission', 'name': 'Parades Commission for Northern Ireland', 'kind': 'public-body', 'jurisdiction': 'northern-ireland'},
]


def office(oid, name, institution, kind, jurisdiction='ireland', party=None, note=None):
    o = {'id': oid, 'name': name, 'institution': institution, 'jurisdiction': jurisdiction, 'kind': kind,
         'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}
    if party:
        o['partyId'] = party
    if note:
        o['note'] = note
    return o


FRONT = {'ff': ('fianna-fail', 'Fianna Fáil', 'party-fianna-fail'), 'fg': ('fine-gael', 'Fine Gael', 'party-fine-gael'),
         'lab': ('irish-labour', 'Labour Party', 'party-irish-labour'), 'sf': ('sinn-fein', 'Sinn Féin', 'party-sinn-fein')}
# Sinn Féin is one institution with dated jurisdictions (owner, 13 Dec 2026): its Dáil front bench offices are
# party-sinn-fein's (the Elliott & Flackes step's), each of jurisdiction ireland
PARTY_WORDS = {'ff': 'ff', 'fianna fail': 'ff', 'fg': 'fg', 'fine gael': 'fg', 'lab': 'lab', 'labour': 'lab', 'sf': 'sf', 'sinn fein': 'sf'}

# Northern Ireland Executive departments from 1999 (printed name, folded) -> office id suffix and name; the two
# offices the journal-offices step defined for 1999-2000 are kept
NI_DEPTS = {
    'agriculture and rural development': 'Agriculture and Rural Development',
    'culture, arts and leisure': 'Culture, Arts and Leisure',
    'education': 'Education',
    'employment and learning': 'Employment and Learning',
    'enterprise, trade and investment': 'Enterprise, Trade and Investment',
    'environment': 'the Environment',
    'finance and personnel': 'Finance and Personnel',
    'health, social services and public safety': 'Health, Social Services and Public Safety',
    'justice': 'Justice',
    'agriculture, environment and rural affairs': 'Agriculture, Environment and Rural Affairs',
    'communities': 'Communities',
    'economy': 'the Economy',
    'finance': 'Finance',
    'health': 'Health',
    'infrastructure': 'Infrastructure',
}
NI_HELD = {'regional development': 'ni-minister-for-regional-development', 'social development': 'ni-minister-for-social-development'}
NI_RESHAPE = '2016-05-25'   # the nine departments of 2016; before it 'Health' and 'Finance' are printed short for the old ones

# offices named as printed (folded, lower case) -> office id
DIRECT = {
    'ceann comhairle': 'ceann-comhairle', 'leas-cheann comhairle': 'leas-cheann-comhairle', 'leas-ceann comhairle': 'leas-cheann-comhairle',
    'cathaoirleach': 'cathaoirleach', 'cathaoirleach, seanad': 'cathaoirleach',
    'leas-chathaoirleach': 'leas-chathaoirleach', 'leas-chathaoirleach, seanad': 'leas-chathaoirleach',
    'leader of the seanad': 'seanad-leader',
    'taoiseach': 'taoiseach', 'tanaiste': 'tanaiste',
    'first minister': 'ni-first-minister', 'deputy first minister': 'ni-deputy-first-minister',
    'acting first minister': 'ni-first-minister', 'acting deputy first minister': 'ni-deputy-first-minister',
    'junior minister, ofmdfm': 'ni-junior-minister-ofmdfm', 'junior minister (executive office)': 'ni-junior-minister-ofmdfm',
    'secretary of state for northern ireland': 'secretary-of-state-ni',
    'lord mayor of dublin': 'lord-mayor-dublin', 'lord mayor of cork city': 'lord-mayor-cork',
    'chair, northern ireland policing board': 'ni-policing-board-chair', 'member, northern ireland policing board (chair)': 'ni-policing-board-chair',
    'vice chair, northern ireland policing board': 'ni-policing-board-vice-chair', 'vice chair, policing board': 'ni-policing-board-vice-chair',
    'member, northern ireland policing board (vice-chair)': 'ni-policing-board-vice-chair',
    'member, northern ireland policing board': 'ni-policing-board-member', 'political member, northern ireland policing board': 'ni-policing-board-member',
    'independent member, northern ireland policing board': 'ni-policing-board-member',
    'chair, parades commission': 'parades-commission-chair', 'member, parades commission': 'parades-commission-member',
    'chair, northern ireland affairs committee': 'uk-ni-affairs-committee-chair', 'chair, northern ireland affairs select committee': 'uk-ni-affairs-committee-chair',
    # party leaders
    'alliance deputy leader': 'alliance-deputy-leader', 'dup deputy leader': 'dup-deputy-leader', 'dup leader': 'dup-leader',
    'fianna fail leader': 'fianna-fail-leader', 'leader, fianna fail (opposition spokesperson taoiseach)': 'fianna-fail-leader',
    'leader, sinn fein (opposition spokesperson taoiseach)': 'sinn-fein-president', 'president, sinn fein': 'sinn-fein-president',
    'sinn fein president': 'sinn-fein-president', 'vice-president, sinn fein': 'sinn-fein-vice-president',
    'fine gael deputy leader': 'fine-gael-deputy-leader', 'leader, fine gael': 'fine-gael-leader', 'labour deputy leader': 'irish-labour-deputy-leader',
    'sdlp leader': 'sdlp-leader', 'uup leader': 'uup-leader',
}
NEW_OFFICES = {
    'leas-chathaoirleach': office('leas-chathaoirleach', 'Leas-Chathaoirleach of Seanad Éireann', 'seanad-eireann', 'deputy-speaker',
                                  note='The deputy chair of Seanad Éireann.'),
    'seanad-leader': office('seanad-leader', 'Leader of Seanad Éireann', 'seanad-eireann', 'leader-of-house',
                            note="The government's leader in Seanad Éireann."),
    'ni-junior-minister-ofmdfm': office('ni-junior-minister-ofmdfm', 'Junior Minister, Office of the First Minister and deputy First Minister (Northern Ireland Executive)',
                                        'ni-executive-1999', 'junior-minister', 'northern-ireland', note='The Executive Office from May 2016.'),
    'ni-policing-board-chair': office('ni-policing-board-chair', 'Chair of the Northern Ireland Policing Board', 'ni-policing-board', 'chair', 'northern-ireland'),
    'ni-policing-board-vice-chair': office('ni-policing-board-vice-chair', 'Vice-Chair of the Northern Ireland Policing Board', 'ni-policing-board', 'chair', 'northern-ireland'),
    'ni-policing-board-member': office('ni-policing-board-member', 'Member of the Northern Ireland Policing Board', 'ni-policing-board', 'member', 'northern-ireland'),
    'parades-commission-chair': office('parades-commission-chair', 'Chair of the Parades Commission for Northern Ireland', 'parades-commission', 'chair', 'northern-ireland'),
    'parades-commission-member': office('parades-commission-member', 'Member of the Parades Commission for Northern Ireland', 'parades-commission', 'member', 'northern-ireland'),
}
IE_GOVERNMENT = {'taoiseach', 'tanaiste'}
NI_OFFICES = {'ni-first-minister', 'ni-deputy-first-minister', 'ni-junior-minister-ofmdfm', 'ni-policing-board-chair',
              'ni-policing-board-vice-chair', 'ni-policing-board-member', 'parades-commission-chair', 'parades-commission-member',
              'alliance-deputy-leader', 'dup-deputy-leader', 'dup-leader', 'sdlp-leader', 'uup-leader'}
UK_OFFICES = {'secretary-of-state-ni', 'uk-ni-affairs-committee-chair'}

# offices this import does not map, and why (the first pattern that matches the folded office, institution)
NOT_MAPPED = [
    (r'\b(td|mla|mep|senator|mp)\b|member, northern ireland assembly|candidate, mep|^mep\b', 'a seat (held as an election result, not an office)'),
    (r'priest|vicar|incumbent|^rev\b|parish', 'a clerical office (out of scope)'),
    (r'alderman|sheriff of drogheda|mayor of drogheda', 'an office of Drogheda Corporation before 1840 (no office held; out of scope)'),
    (r'mayor/chair of district council|mayor of galway|mayor of cork county|cathaoirleach.*wicklow', 'a council chair this import does not map'),
    (r'oireachtas commission|independent monitoring commission', 'a commission this import does not map'),
    (r'foreign secretary|secretary of state for (exiting|work)|leader, liberal democrats|shadow|eldr|conservative|labour party \(uk', 'a British office (out of scope)'),
    (r'^minister$|cabinet minister|minister \(cabinet\)|minister \(foreign affairs\)|minister \(retiring', 'no office named'),
    (r'minister of state|under.?secretary|nio\b|northern ireland office', 'a Northern Ireland Office minister: the person is not one Civgraph holds'),
    (r'speaker', 'the Assembly Speaker (held as the Presiding Officer only to 2004): not mapped'),
    (r'deputy leader of the seanad|opposition leader in the seanad', 'a Seanad group office this import does not map'),
    (r'tuv leader', 'no TUV office is held'),
    (r'entitled to first minister', 'not a tenure of the office'),
]
# medium-confidence facts settled by a check against a second, independent source (w58-facts, 17 Dec 2026):
# fact id -> (second source key, what it shows). The second source is cited on the tenure beside the article.
# A medium fact the second source does not bear out (a different brief, a different date) stays out, listed.
ACCESSED = '2026-12-17'


def _wp(title, part):
    return {'kind': 'web', 'title': f'{title} (Wikipedia, {part})',
            'url': 'https://en.wikipedia.org/wiki/' + title.replace(' ', '_'), 'accessed': ACCESSED}


def _nia(pid):
    return {'kind': 'official', 'title': 'Northern Ireland Assembly open data: member roles',
            'publisher': 'Northern Ireland Assembly',
            'url': f'https://data.niassembly.gov.uk/members.asmx/GetMemberRolesByPersonId_JSON?personId={pid}',
            'accessed': ACCESSED}


def _oir(house):
    return {'kind': 'official', 'title': f'Houses of the Oireachtas open data: members of the {house} Dáil and their offices',
            'publisher': 'Houses of the Oireachtas',
            'url': f'https://api.oireachtas.ie/v1/members?chamber=dail&house_no={house}&limit=400', 'accessed': ACCESSED}


def _ukp(mid):
    return {'kind': 'official', 'title': 'UK Parliament Members API: government posts', 'publisher': 'UK Parliament',
            'url': f'https://members-api.parliament.uk/api/Members/{mid}/Biography', 'accessed': ACCESSED}


SECOND = {
    'fg2007': _wp('Front benches of Enda Kenny', '2007 reshuffle, in place until the 2010 reshuffle'),
    'lab2007': _wp('Front benches of Eamon Gilmore', 'front bench announced in 2007'),
    'ff2012': _wp('Front benches of Micheál Martin', '2012 reshuffle'),
    'sf2012': _wp('Front benches of Gerry Adams', 'reshuffle of 13 September 2012, in place until 2016'),
    's23': _wp('23rd Seanad', 'Leas-Chathaoirleach'),
    's24': _wp('24th Seanad', 'Leas-Chathaoirleach'),
}
_S = {  # fact id suffix -> (second source, what it shows)
    # FG front bench of 2007 (Kenny), as at 31 Dec 2008 and 31 Dec 2009
    '07907180902823870#2': ('fg2007', 'Enda Kenny, leader'),
    '07907180902823870#8': ('fg2007', 'Richard Bruton, Finance'),
    '07907180902823870#5': ('fg2007', 'Leo Varadkar, Enterprise'),
    '07907180902823870#14': ('fg2007', 'James Reilly, Health'),
    '07907180902823870#17': ('fg2007', 'Brian Hayes, Education'),
    '07907180902823870#20': ('fg2007', 'Jimmy Deenihan, Defence'),
    '07907180902823870#23': ('fg2007', 'Michael Creed, Agriculture, Fisheries and Food'),
    '07907180902823870#26': ('fg2007', 'Billy Timmins, Foreign Affairs'),
    '07907180902823870#29': ('fg2007', 'Simon Coveney, Communications, Energy and Natural Resources'),
    '07907180902823870#32': ('fg2007', 'Olivia Mitchell, Tourism, Culture and Sport'),
    '07907180902823870#35': ('fg2007', "Fergus O'Dowd, Transport"),
    '07907180902823870#38': ('fg2007', 'Phil Hogan, Environment, Heritage and Local Government'),
    '07907180902823870#42': ('fg2007', 'Michael Ring, Community and Gaeltacht Affairs'),
    '07907180902823870#45': ('fg2007', 'Olwyn Enright, Social Protection (Social and Family Affairs)'),
    '07907180902823870#11': ('fg2007', 'Charles Flanagan, Justice'),
    '07907181003703565#28': ('fg2007', 'Phil Hogan, Environment, Heritage and Local Government'),
    '07907181003703565#44': ('fg2007', 'Charles Flanagan, Justice'),
    # Labour front bench of 2007 (Gilmore)
    '07907180902823870#3': ('lab2007', 'Eamon Gilmore, leader'),
    '07907180902823870#9': ('lab2007', 'Joan Burton, Finance'),
    '07907180902823870#6': ('lab2007', 'Willie Penrose, Enterprise, Trade and Employment'),
    '07907180902823870#12': ('lab2007', 'Pat Rabbitte, Justice'),
    '07907180902823870#18': ('lab2007', 'Ruairi Quinn, Education and Science'),
    '07907180902823870#21': ('lab2007', "Brian O'Shea, Defence"),
    '07907180902823870#24': ('lab2007', 'Seán Sherlock, Agriculture and Food'),
    '07907180902823870#27': ('lab2007', 'Michael D. Higgins, Foreign Affairs'),
    '07907180902823870#30': ('lab2007', 'Liz McManus, Communications, Energy and Natural Resources'),
    '07907180902823870#33': ('lab2007', 'Mary Upton, Arts, Sport and Tourism'),
    '07907180902823870#36': ('lab2007', 'Tommy Broughan, Transport'),
    '07907180902823870#39': ('lab2007', 'Joanna Tuffy, Environment and Heritage'),
    '07907180902823870#43': ('lab2007', 'Jack Wall, Community and Rural Affairs'),
    '07907180902823870#46': ('lab2007', 'Róisín Shortall, Social and Family Affairs'),
    '07907181003703565#33': ('lab2007', 'Joan Burton, Finance'),
    '07907181003703565#36': ('lab2007', "Brian O'Shea, Defence"),
    '07907181003703565#41': ('lab2007', 'Tommy Broughan, Transport'),
    '07907181003703565#42': ('lab2007', 'Jack Wall, Community and Rural Affairs'),
    '07907181003703565#45': ('lab2007', 'Pat Rabbitte, Justice'),
    # Seanad Leas-Chathaoirligh
    '07907181003703565#69': ('s23', 'Paddy Burke, Leas-Chathaoirleach of the 23rd Seanad'),
    '07907184.2013.786567#84': ('s24', "Denis O'Donovan, Leas-Chathaoirleach of the 24th Seanad"),
    # FF front bench of 2012 (Martin)
    '07907184.2013.786567#17': ('ff2012', 'Dara Calleary, Enterprise, Jobs and Innovation'),
    '07907184.2013.786567#24': ('ff2012', 'Seán Ó Fearghaíl, Arts and Culture'),
    '07907184.2013.786567#31': ('ff2012', 'Barry Cowen, Environment'),
    '07907184.2013.786567#38': ('ff2012', 'Éamon Ó Cuív, Agriculture'),
    '07907184.2013.786567#48': ('ff2012', 'Timmy Dooley, Transport, Tourism and Sport'),
    # SF front bench of 2012 (Adams), as at 31 Dec 2013
    '07907184.2014.937908#4': ('sf2012', 'Seán Crowe, Foreign Affairs and Trade'),
    '07907184.2014.937908#7': ('sf2012', 'Pearse Doherty, Finance'),
    '07907184.2014.937908#10': ('sf2012', 'Mary Lou McDonald, Public Expenditure and Reform'),
    '07907184.2014.937908#13': ('sf2012', "Jonathan O'Brien, Education and Skills"),
    '07907184.2014.937908#17': ('sf2012', 'Peadar Tóibín, Enterprise, Jobs and Innovation'),
    '07907184.2014.937908#20': ('sf2012', 'Aengus Ó Snodaigh, Social Protection'),
    '07907184.2014.937908#24': ('sf2012', 'Sandra McLellan, Arts, Heritage, Tourism and Sport'),
    '07907184.2014.937908#31': ('sf2012', 'Brian Stanley, Environment, Community and Local Government'),
    '07907184.2014.937908#34': ('sf2012', 'Pádraig Mac Lochlainn, Justice, Equality and Defence'),
    '07907184.2014.937908#41': ('sf2012', 'Caoimhghín Ó Caoláin, Health and Children'),
    '07907184.2014.937908#45': ('sf2012', 'Caoimhghín Ó Caoláin, Health and Children'),
    '07907184.2014.937908#48': ('sf2012', 'Dessie Ellis, Transport and Housing'),
    # Northern Ireland Assembly committee chairs and the Executive
    '07907184.2012.675169#33': (_nia(193), 'Anna Lo, Chair of the Committee for the Environment, 16 May 2011 to 30 Mar 2016'),
    '07907184.2012.675169#35': (_nia(268), 'Paul Givan, Chair of the Committee for Justice, 16 May 2011 to 9 Dec 2014'),
    '07907184.2012.675169#36': (_nia(41), 'Michelle Gildernew, Chair of the Committee for Health, 16 May 2011 to 6 Feb 2012'),
    '07907184.2015.1059973#183': (_nia(60), 'Alex Maskey, Chair of the committee now named for Communities (Social Development), '
                                            '16 May 2011 to 30 Mar 2016'),
    '07907184.2017.1375712#27': (_nia(274), 'William Humphrey, Chair of the Committee for Infrastructure from 25 May 2016'),
    '07907180701527292#67': (_nia(53), 'Gerry Kelly, junior minister (OFMDFM) from 8 May 2007'),
    '07907184.2012.675172#59': (_nia(95), 'Peter Robinson, First Minister from 12 May 2011 (the term after the 2011 election)'),
    # Irish government
    '0261-3794%2882%2990225-6#3': (_oir(21), 'Charles J. Haughey, Taoiseach from 11 Dec 1979'),
    '0261-3794%2883%2990061-6#21': (_oir(24), 'Dick Spring, Tánaiste from 14 Dec 1982'),
}
SETTLED = {fid: (SECOND[k] if isinstance(k, str) else k, how) for fid, (k, how) in _S.items()}
# A start the article gives a day late, corrected where the UK Parliament data and a second, independent
# source agree (the owner's standing approval for dates two independent sources confirm, 3 Dec 2026; his
# question of 18 Dec 2026, w59-seats): fact id -> (start, the sources cited beside the article, the note).
START_CORRECTED = {
    '1364298042000232211#7': ('2002-10-24', [
        {'kind': 'official', 'title': 'UK Parliament Members API: government posts', 'publisher': 'UK Parliament',
         'url': 'https://members-api.parliament.uk/api/Members/546/Biography', 'accessed': '2026-12-18',
         'note': 'Secretary of State for Northern Ireland, 24 Oct 2002 to 6 May 2005'},
        {'kind': 'web', 'title': 'CAIN: Issues: Politics: Government: Secretaries of State', 'publisher': 'CAIN, Ulster University',
         'url': 'https://cain.ulster.ac.uk/issues/politics/secretary/tabgov.htm', 'accessed': '2026-12-18',
         'note': 'Paul Murphy (SoS) (24 Oct 2002 - 5 May 2005)'},
        {'kind': 'newspaper', 'title': "'Reaction to new NI Secretary is positive', The Irish Times, 25 Oct 2002",
         'publisher': 'The Irish Times', 'url': 'https://www.irishtimes.com/news/reaction-to-new-ni-secretary-is-positive-1.1101897',
         'accessed': '2026-12-18', 'note': 'Welsh Secretary until the morning of 24 Oct 2002, in Belfast as Northern Ireland Secretary that night'},
    ], 'Start 24 Oct 2002, as the UK Parliament data, CAIN and The Irish Times give it; the article gives 26 Oct 2002.'),
}
# a person the evidence matcher cannot reach (a registered non-candidate): fact person (folded) -> (id, evidence)
REGISTERED = {
    'paul murphy': ('900062', 'the Paul Murphy Civgraph registers as a Northern Ireland Office minister (Minister of State 1997-99), '
                              'the only one it holds in the Northern Ireland Office'),
    'richard needham': ('900051', 'the Richard Needham Civgraph registers as a Northern Ireland Office minister (Environment, '
                                  'Health and Social Services, Economic Development)'),
}

# persons the evidence matcher could not place (an Irish form of the name, a nickname, a hyphen, an independent,
# a councillor), placed by hand on the evidence given (w55-stage5, 15 Dec 2026): fact id -> (person id, evidence)
PLACED = {
    '07907184.2011.571950#41': ('119411', 'the Fine Gael senator Paddy Burke (Seanad candidacies of the period), '
                                          'Leas-Chathaoirleach of the Seanad 2007-11'),
    '07907184.2011.571950#57': ('100500', 'the Green Party TD Paul Gogarty (Dublin Mid-West 2007), the only TD of the name'),
    '07907184.2011.571950#67': ('103324', 'Jackie Healy-Rae, the independent TD for Kerry South (2007), the only TD of the name'),
    '07907184.2014.937908#49': ('100486', 'Micheál Martin (printed Michael Martin), leader of Fianna Fáil from 2011'),
    '07907184.2014.990959#43': ('101084', 'Christy Burke, the independent Dublin city councillor (2014 local election), '
                                          'the only councillor of the name'),
    '07907184.2015.1059973#10': ('15468', 'Gearóid Ó hEára, the Sinn Féin Belfast councillor (candidacies 1989-2015), '
                                          'a political member of the Board'),
    '07907184.2015.1059973#186': ('57442', 'William Hay, the Speaker (DUP MLA for Foyle), who chaired the Business Committee'),
    '07907184.2017.1395203#114': ('101205', 'Michael Healy-Rae, the independent TD for Kerry (2016), the only TD of the name'),
    '07907184.2018.1507700#170': ('101205', 'Michael Healy-Rae, the independent TD for Kerry (2016), the only TD of the name'),
    '07907184.2018.1507700#174': ('100775', 'Róisín Shortall, the Social Democrats TD for Dublin North-West (2016), '
                                            'the only TD of the name'),
    '07907184.2019.1594623#122': ('96241', 'John Blair, the Alliance MLA for South Antrim (2017), a political member of the Board'),
    '07907184.2017.1395203#123': ('100652', 'Caitríona Ní Chonghaile is the Irish form of Catherine Connolly, TD for Galway West '
                                            '(2016), who chaired the joint committee from 2016 (committee debate records)'),
    '07907184.2018.1507700#179': ('100652', 'Caitríona Ní Chonghaile is the Irish form of Catherine Connolly, TD for Galway West '
                                            '(2016), who chaired the joint committee from 2016 (committee debate records)'),
    '0790718042000336172#10': ('100645', 'Billy Timmins (printed Bill), the Fine Gael TD for Wicklow (1997-2007), '
                                         'the only Fine Gael TD of the surname'),
}

# Party leadership changes the stage-5 party facts give, naming the leader only in the text (the party-events
# step lists them), placed on the party's leader office (w55-stage5, 15 Dec 2026). fact id -> [(what, office id,
# person id, date, began/ended)]: 'C' cites the tenure (held or of this import) the date falls in; 'S' and 'E' give a
# start or an end: on a tenure of this import they set it, on a held tenure they are only cited (a held date is
# never changed here), and with no tenure a new one is written; 'P' shows the person in post on the date.
LEADERSHIP = {
    '00344890308523225#5': [('C', 'fine-gael-leader', '101212', '2002', None), ('C', 'fine-gael-leader', '101112', '2002', None)],
    '00344890308523225#7': [('C', 'irish-labour-leader', '102097', '2002', None), ('C', 'irish-labour-leader', '101230', '2002', None),
                            ('S', 'irish-labour-deputy-leader', '101979', '2002', 'elected')],
    '00344893.2011.596450#10': [('C', 'fianna-fail-leader', '103125', '2011-01-22', None), ('C', 'fianna-fail-leader', '100486', '2011-01', None)],
    '00344893.2015.1061043#32': [('C', 'irish-labour-leader', '101865', '2014-05', None)],
    '0261-3794%2882%2990225-6#12': [('C', 'irish-labour-leader', '112791', '1981-06', None), ('C', 'irish-labour-leader', '102023', '1981-06', None)],
    '0261-3794%2882%2990225-6#20': [('C', 'fianna-fail-leader', '100435', '1982-02-25', None)],
    '0261-3794%2883%2990061-6#16': [('C', 'irish-labour-leader', '102023', '1982-10', None), ('C', 'irish-labour-leader', '109067', '1982-10', None)],
    '0261-3794%2887%2990024-2#17': [('C', 'fine-gael-leader', '109291', '1987-03', None), ('C', 'fine-gael-leader', '103082', '1987-03', None)],
    '0261-3794%2891%2990047-v#8': [('C', 'fine-gael-leader', '103082', '1990-11', None)],
    '0790718042000311033#44': [('C', 'uup-leader', '84615', '2004-03-27', None)],
    '07907180701527292#47': [('S', 'pup-leader', '95738', '2007', None)],
    '07907180701768029#6': [('C', 'progressive-democrats-leader', '103522', '2006-09', None)],
    '07907184.2011.571950#82': [('C', 'fine-gael-leader', '101112', '2010-06-17', None)],
    '07907184.2011.571954#32': [('P', 'sdlp-leader', '97762', '2010', None)],
    '07907184.2012.675169#376': [('S', 'pup-leader', '101355', '2011-10-15', 'elected')],
    '07907184.2012.675169#377': [('S', 'sdlp-leader', '76322', '2011-11-05', 'elected'), ('E', 'sdlp-leader', '97762', '2011-11-05', None)],
    '07907184.2012.675170#7': [('C', 'fianna-fail-leader', '103125', '2011-01-18', None)],
    '07907184.2012.675170#8': [('C', 'fianna-fail-leader', '103125', '2011-01-22', None), ('C', 'fianna-fail-leader', '100486', '2011-01', None)],
    '07907184.2012.675172#37': [('S', 'uup-leader', '92128', '2010-09', None)],
    '07907184.2012.675172#38': [('S', 'sdlp-leader', '97762', '2010', None)],
    '07907184.2012.675172#40': [('E', 'pup-leader', '91884', '2011-06', 'resigned')],
    '07907184.2014.990959#40': [('C', 'irish-labour-leader', '101865', '2014-05', None), ('C', 'irish-labour-leader', '100702', '2014', None)],
    '07907184.2016.1255202#30': [('P', 'dup-leader', '57642', '2016-01', None)],
    '07907184.2016.1255202#31': [('S', 'uup-leader', '31065', '2012-03', None), ('E', 'uup-leader', '92128', '2012-03', None)],
    '07907184.2016.1255202#32': [('S', 'sdlp-leader', '24256', '2015-11', None), ('E', 'sdlp-leader', '76322', '2015-11', None)],
    '07907184.2017.1375712#296': [('S', 'alliance-leader', '51102', '2016-10-26', None)],
    '07907184.2018.1507700#158': [('C', 'fine-gael-leader', '101178', '2017-06', None), ('C', 'fine-gael-leader', '101112', '2017-06', None)],
    '07907184.2019.1594623#149': [('C', 'sinn-fein-president', '100204', '2018-02-10', None), ('C', 'sinn-fein-president', '27771', '2018-02-10', None)],
    '07907184.2021.1938360#72': [('S', 'irish-labour-leader', '100637', '2020-04-03', 'elected')],
    '07907184.2021.1938360#73': [('P', 'green-ie-leader', '100443', '2020-07-23', None)],
    '07907189808406588#13': [('C', 'irish-labour-leader', '102097', '1997', None)],
    '07907189808406589#19': [('C', 'irish-labour-leader', '109067', '1997-11', None)],
    '1364298042000232211#233': [('S', 'pup-leader', '43118', '2002-04', 'elected')],
    '13689880308413085#7': [('C', 'fine-gael-leader', '103373', '2001-01', None), ('C', 'fine-gael-leader', '101212', '2001', None)],
    's0261-3794%2803%2900037-4#10': [('C', 'fine-gael-leader', '103373', '2001', None), ('C', 'fine-gael-leader', '101212', '2001', None)],
    's0261-3794%2803%2900037-4#12': [('C', 'irish-labour-leader', '102097', '2002', None), ('C', 'irish-labour-leader', '101230', '2002', None)],
    'j.electstud.2011.10.010#12': [('C', 'fine-gael-leader', '101112', '2010-06', None)],
    'j.electstud.2011.10.010#5': [('C', 'fianna-fail-leader', '103114', '2008-05', None), ('C', 'fianna-fail-leader', '103125', '2008-05', None)],
    'j.electstud.2011.10.010#6': [('C', 'fianna-fail-leader', '103125', '2011-01-22', None), ('C', 'fianna-fail-leader', '100486', '2011-01', None)],
    'pa%2Fgsv031#16': [('S', 'uup-leader', '31065', '2012', None)],
}
LEADERSHIP_MATCHED = ('the party leader the article names (in its account of the party), joined to the one person Civgraph holds '
                      'of that name who stood for the party in the period')


# one committee printed several ways (folded, apostrophes dropped) -> the name used
COMMITTEE_NAMES = {
    'dail members interests': "Members' Interests of Dáil Éireann", 'members interests (dail committee)': "Members' Interests of Dáil Éireann",
    'members interests of dail eireann': "Members' Interests of Dáil Éireann",
    'members interests (seanad)': "Members' Interests of Seanad Éireann", 'members interests of seanad eireann': "Members' Interests of Seanad Éireann",
    'dail public accounts': 'Public Accounts', 'dail procedures and privileges': 'Procedure and Privileges (Dáil)',
    'seanad procedures and privileges': 'Procedure and Privileges (Seanad)', 'procedure and privileges (seanad)': 'Procedure and Privileges (Seanad)',
}


def committee_office(printed, inst, when):
    """('chair of a committee' office id, office) for an Oireachtas or Northern Ireland Assembly committee."""
    name = re.sub(r'^chair(man)?,\s*', '', printed.strip(), flags=re.I)
    if re.search(r'policing board|parades commission|northern ireland affairs|eldr', name, re.I):
        return None
    name = re.sub(r'^(joint committee on|assembly)\s+', '', name, flags=re.I)
    name = re.sub(r'\s+committee$', '', name, flags=re.I)
    name = re.sub(r'\s*&\s*', ' and ', name).strip()
    name = re.sub(r'^committee on\s+', '', name, flags=re.I)
    key = re.sub(r',\s*', ' ', fold(name).replace("'", ''))
    name = COMMITTEE_NAMES.get(key, name)
    if inst == 'Northern Ireland Assembly':
        name = re.sub(r'^and executive review$', 'Assembly and Executive Review', name, flags=re.I)
        return f'ni-assembly-committee-chair-{slug(name)}', office(
            f'ni-assembly-committee-chair-{slug(name)}', f'Chairperson, {name} Committee (Northern Ireland Assembly)', 'ni-assembly-1998', 'chair', 'northern-ireland')
    if inst in ('Oireachtas', 'Houses of the Oireachtas', 'Dail Eireann', 'Dáil Éireann'):
        return f'oireachtas-committee-chair-{slug(name)}', office(
            f'oireachtas-committee-chair-{slug(name)}', f'Chair, Oireachtas committee: {name}', 'houses-of-the-oireachtas', 'chair')
    return None


def frontbench(printed, party):
    """(office id, office) for a party's spokesperson on an area."""
    s = fold(printed)
    m = re.match(r'^opposition spokesperson \((.+)\),\s*(\w+)$', s) or None
    if m:
        area, p = m.group(1), m.group(2)
    else:
        m = re.match(r'^(fianna fail|fine gael|labour|sinn fein) spokesperson[,(]\s*(.+?)\)?$', s)
        if not m:
            return None
        p, area = m.group(1), m.group(2)
    key = PARTY_WORDS.get(p) or PARTY_WORDS.get(fold(party))
    if key not in FRONT:
        return None
    pid, pname, inst = FRONT[key]
    span = re.search(re.escape(area), s)
    area_print = printed[span.start():span.end()] if span else area
    area_print = re.sub(r'\s*&\s*', ' and ', area_print).strip()
    area_print = re.sub(r'^Tanaiste', 'Tánaiste', area_print)
    area_print = re.sub(r',\s*party leader$', '', area_print, flags=re.I)   # the leadership is a tenure of its own
    oid = f'{pid}-spokesperson-{slug(area_print.replace("&", "and"))}'
    return oid, office(oid, f'{pname} spokesperson on {area_print}', inst, 'opposition-spokesperson', party=pid,
                       note="A member of the party's front bench in opposition.")


def ni_minister(printed, when):
    s = fold(printed)
    m = re.match(r'^(?:minister|minister of|minister for)\s+(?:the\s+)?(.+?)(?:\s*\(ni executive\))?$', s)
    if not m:
        return None
    dept = m.group(1).replace(' & ', ' and ').strip()
    dept = re.sub(r'^(of|for)\s+(the\s+)?', '', dept)
    if dept in NI_HELD:
        return NI_HELD[dept], None
    if when and when < NI_RESHAPE:
        dept = {'health': 'health, social services and public safety', 'finance': 'finance and personnel'}.get(dept, dept)
    if dept not in NI_DEPTS:
        return None
    oid = f'ni-executive-minister-{slug(dept)}'
    return oid, office(oid, f'Minister of {NI_DEPTS[dept]} (Northern Ireland Executive)', 'ni-executive-1999', 'minister', 'northern-ireland')


def map_office(f):
    """-> (office id, office to add or None, scope) or (None, why, None)."""
    printed, inst = f['office'].strip(), f['institution'].strip()
    s = fold(printed)
    when = clean_date(f['start']) or clean_date(f['as_at']) or clean_date(f['end'])
    if s in DIRECT and not (s == 'cathaoirleach' and 'seanad' not in fold(inst)):
        oid = DIRECT[s]
        scope = 'nio' if oid in UK_OFFICES else 'ni' if oid in NI_OFFICES else 'party' if oid.endswith(('-leader', '-president')) \
            else 'cabinet' if oid in IE_GOVERNMENT else 'chairs'
        return oid, NEW_OFFICES.get(oid), scope
    if s.startswith('chair'):
        got = committee_office(printed, inst, when)
        if got:
            return got[0], got[1], 'ni' if got[0].startswith('ni-') else 'chairs'
    if 'spokesperson' in s:
        got = frontbench(printed, f['party'])
        if got:
            return got[0], got[1], 'frontbench'
    if inst in ('NI Executive', 'Northern Ireland Executive') or '(ni executive)' in s:
        got = ni_minister(printed, when)
        if got:
            return got[0], got[1], 'ni'
    for rx, why in NOT_MAPPED:
        if re.search(rx, s) or re.search(rx, fold(inst)):
            return None, why, None
    return None, 'an office this import does not map', None


def held_tenure_of(reason, held_by_key):
    """The held tenure the matcher found the fact agrees with ('office: name-slug-pid start-end', '?' for none)."""
    m = re.match(r'^([a-z0-9-]+): [a-z0-9-]*?-(\d+) (\S+)', reason or '')
    if not m:
        return None
    oid, pid, rng = m.group(1), m.group(2), m.group(3)
    cands = held_by_key.get((oid, pid), [])
    hits = [t for t in cands if rng == f"{t['start'] or t.get('startBy') or '?'}-{t['end'] or '?'}"]
    if not hits:
        # the tenure as the matcher saw it has since gained an end (or a start): the same start, or with no
        # start the same end
        hits = [t for t in cands if (t['start'] or t.get('startBy')) and rng.startswith(f"{t['start'] or t.get('startBy')}-")] \
            or [t for t in cands if rng.startswith('?-') and t['end'] and rng == f"?-{t['end']}"]
    return hits[0] if len(hits) == 1 else None


def on_day(t, day, held_by_key):
    """The person's term in the same office that a fact dated ``day`` belongs to: ``t`` unless the day is outside it
    and exactly one other term covers it. A yearbook's list for 2008 is no source for a term that ended in 2007."""
    def covers(x):
        s, e = x['start'] or '', x['end'] or ''
        return (not s or s[:len(day)] <= day[:len(s)]) and (not e or day[:len(e)] <= e[:len(day)])
    if not day or covers(t):
        return t
    others = [x for x in held_by_key.get((t['officeId'], t['personId']), []) if x is not t and x['start'] and covers(x)]
    return others[0] if len(others) == 1 else t


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--stage5', required=True)
    ap.add_argument('--catalogue')
    ap.add_argument('--records', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.report, exist_ok=True)

    facts = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(a.stage5, 'facts.csv'), encoding='utf-8-sig'))}
    rows = []
    for c in csv.DictReader(open(os.path.join(a.stage5, 'comparison.csv'), encoding='utf-8-sig')):
        if c['fact_type'] == 'office_holding':
            rows.append(dict(facts[c['fact_id']], status=c['final_status'] or c['status'], verdict=c['verdict'], reason=c['reason'],
                             listed=c['civgraph_person']))
    mine_facts = {r['fact_id'] for r in rows} | set(LEADERSHIP)
    cites = Citations(a.catalogue)

    def cite(fids):
        out, seen = [], set()
        for fid in fids:
            c = cites.article(facts[fid])
            extra = []
            if fid in SETTLED:
                second, how = SETTLED[fid]
                extra = [dict(second, fact=fid, note=f'second source checking a medium-confidence fact: {how}')]
            for c in [c] + extra:
                k = (c['title'], c.get('page'))
                if k not in seen:
                    seen.add(k)
                    out.append(c)
        return out

    rec = Records(a.records, REPO, exclude_tenure_files=(OUT,))
    off_doc = json.load(open(OFFICES_FILE, encoding='utf-8'))
    have_off = {o['id'] for o in off_doc['offices']}
    tenure_docs = {}
    for name in sorted(os.listdir(TENURES_DIR)):
        if name.endswith('.json') and name != OUT:
            doc = json.load(open(os.path.join(TENURES_DIR, name), encoding='utf-8'))
            for t in doc['tenures']:
                t['citations'] = [c for c in t['citations'] if c.get('fact') not in mine_facts]
            tenure_docs[name] = doc
    held = [t for d in tenure_docs.values() for t in d['tenures']]
    held_by_key = collections.defaultdict(list)
    for t in held:
        held_by_key[(t['officeId'], t['personId'])].append(t)
    taken = {t['id'] for t in held}
    report = []

    def note(f, result, target=''):
        report.append({'fact': f['fact_id'], 'status': f['status'], 'confidence': f['confidence'], 'person': f['person'],
                       'office': f['office'], 'date': f['start'] or f['as_at'] or f['end'], 'result': result, 'target': target})

    def add_cites(t, fids):
        have = {(c.get('title'), c.get('page')) for c in t['citations']}
        for c in cite(fids):
            if (c['title'], c.get('page')) not in have:
                t['citations'].append(c)
                have.add((c['title'], c.get('page')))

    # ---- 1. the facts the matcher found held: cited on the held tenure
    groups = collections.defaultdict(list)
    for f in rows:
        if f['status'] == 'conflicts':
            note(f, 'conflict: for the owner (' + (f['verdict'] or 'differs') + ')')
            continue
        if f['status'] == 'agrees':
            t = held_tenure_of(f['reason'], held_by_key)
            if t is not None:
                t = on_day(t, clean_date(f['as_at']), held_by_key)
                add_cites(t, [f['fact_id']])
                note(f, 'agrees: cited on the held tenure', t['id'])
            elif re.match(r'^elected (MEP )?in ', f['reason']):
                note(f, 'agrees with a held election result (a seat, not a tenure): not cited here', f['reason'].split(' in ', 1)[1])
            else:
                note(f, 'agrees: the held tenure was not found again (not cited)', f['reason'][:80])
            continue
        if f['status'] != 'new':
            note(f, 'not taken: ' + (f['status'] or 'no status'))
            continue
        if f['confidence'] == 'low':
            note(f, 'not taken: low confidence')
            continue
        if f['confidence'] != 'high' and f['fact_id'] not in SETTLED:
            note(f, 'not taken: medium confidence, not settled by a check')
            continue
        oid, extra, scope = map_office(f)
        if not oid:
            note(f, 'not taken: ' + extra)
            continue
        if extra and oid not in have_off:
            NEW_OFFICES.setdefault(oid, extra)
        party = fold(f['party'])
        if f['fact_id'] in PLACED:   # one group per placed person, however the name and party are printed
            groups[(oid, 'person ' + PLACED[f['fact_id']][0], '', scope)].append(f)
            continue
        groups[(oid, fold(f['person']), party, scope)].append(f)

    # ---- 2. new facts: joined to a person on evidence, then tenures
    new = []
    added_offices = {}
    for (oid, pkey, party, scope), gf in sorted(groups.items()):
        first = gf[0]
        dates = [d for f in gf for d in (clean_date(f['start']), clean_date(f['as_at']), clean_date(f['end'])) if d]
        if scope == 'cabinet' and dates and min(dates) >= GOVERNMENT_CUTOFF:
            for f in gf:
                note(f, "not taken: after 26 June 1997, the Oireachtas records' years (ireland-governments.json)")
            continue
        placed = next((PLACED[f['fact_id']] for f in gf if f['fact_id'] in PLACED), None)
        if placed:
            pid, how = placed
        elif scope == 'nio':
            got = REGISTERED.get(pkey)
            if not got:
                for f in gf:
                    note(f, 'listed: a person Civgraph does not hold (no person id is created)')
                continue
            pid, how = got
        else:
            listed = [p for p in first['listed'].split(';') if p]
            group = {'civgraph_person': listed[0] if len(listed) == 1 else '', 'person': first['person'], 'party': PARTY_LABEL.get(fold(first['party']), first['party'] or ''),
                     'office_key': oid}
            verdict, pid, cands, good, how, evidence = resolve(rec, group, [{'start': f['start'], 'end': f['end'], 'as_at': f['as_at']} for f in gf],
                                                               'ni' if scope == 'ni' else 'party' if scope == 'party' else 'frontbench')
            if not verdict.startswith('clear') and len(listed) == 1:
                again = one_listed(rec, listed[0], first, oid, [d for d in dates])
                if again:
                    verdict, pid, how = 'clear', listed[0], again
            if not verdict.startswith('clear'):
                for f in gf:
                    note(f, f'listed: person not placed ({verdict})', ';'.join(cands))
                continue
            how = (f'{verdict}; ' if verdict != 'clear' else '') + how.replace('stage-3', 'stage-5')
        oir = next((o.split(':', 1)[1] for o in (rec.person(pid) or {}).get('official', []) if o.startswith('oireachtas:')), None)
        matched = (f'placed by hand (w55-stage5): {how}' if placed
                   else f'name, party and membership in the period (Oireachtas member code {oir}); {how}' if oir
                   else f'name, party and membership in the period (the seats the records hold for the person); {how}' if scope != 'nio'
                   else how)
        gfacts = [{**f, 'note': f['note'] or ''} for f in gf]
        for seg in segments(gfacts):
            first_day = seg['start'] or seg['startBy'] or seg['end']
            if scope == 'cabinet' and first_day >= GOVERNMENT_CUTOFF:
                for fid in seg['facts']:
                    note(facts_by_id(gf, fid), "not taken: after 26 June 1997, the Oireachtas records' years (ireland-governments.json)")
                continue
            began = 'acting' if seg['acting'] else ('appointed' if seg['start'] else None)
            t = {'id': None, 'personId': pid, 'officeId': oid, 'start': seg['start'], 'startPrecision': precision(seg['start']),
                 'end': seg['end'], 'endPrecision': precision(seg['end']), 'began': began, 'ended': seg['ended'] if seg['end'] else None}
            if seg['startBy'] and not seg['start']:
                t['startBy'] = seg['startBy']
            if seg['still'] and not seg['end']:
                t['stillInPostOn'] = seg['still']
            t['matchedBy'] = matched
            t['citations'] = cite(seg['facts'])
            fixed = next((START_CORRECTED[fid] for fid in seg['facts'] if fid in START_CORRECTED), None)
            if fixed:
                t['start'], t['startPrecision'] = fixed[0], precision(fixed[0])
                t['citations'] += [dict(c) for c in fixed[1]]
                t['note'] = fixed[2]
            clash = [h for h in held_by_key.get((oid, pid), []) if overlaps(h, t) or inside_open(h, t)]
            if clash:
                add_cites(clash[0], seg['facts'])
                for fid in seg['facts']:
                    note(facts_by_id(gf, fid), 'agrees: inside a held tenure, cited on it', clash[0]['id'])
                continue
            mine = [h for h in new if h['personId'] == pid and h['officeId'] == oid and overlaps(h, t)]
            if mine:
                h = mine[0]
                old = h['id']
                merge_into(h, t)
                taken.discard(old)
                h['id'] = tenure_id(h, taken)
                for fid in seg['facts']:
                    note(facts_by_id(gf, fid), 'added: merged into a tenure of this import', h['id'])
                continue
            t['id'] = tenure_id(t, taken)
            new.append(t)
            if oid in NEW_OFFICES and oid not in have_off:
                added_offices[oid] = NEW_OFFICES[oid]
            for fid in seg['facts']:
                note(facts_by_id(gf, fid), 'added: tenure', t['id'])
        done = {r['fact'] for r in report}
        for f in gf:
            if f['fact_id'] not in done:
                note(f, 'not taken: no date the tenure can rest on')

    # ---- 2b. party leadership changes named in the text of the party facts (LEADERSHIP)
    leadership(facts, held_by_key, new, taken, cite, add_cites, report, have_off)

    # ---- 3. report and write
    for t in new:
        for oid in [t['officeId']]:
            if oid not in have_off and oid not in added_offices:
                sys.exit(f'FAIL: no office {oid}')
    with open(os.path.join(a.report, 'stage5-offices.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(report[0].keys()))
        w.writeheader()
        for row in sorted(report, key=lambda x: (x['result'].split(':')[0], x['result'], x['fact'])):
            w.writerow(row)
    counts = collections.Counter(r['result'].split(':')[0] + ': ' + r['result'].split(': ', 1)[1].split(' (')[0] if ': ' in r['result'] else r['result']
                                 for r in report)
    for k, v in sorted(counts.items()):
        print(f'{v:5} {k}')
    cited = sum(1 for d in tenure_docs.values() for t in d['tenures'] for c in t['citations'] if c.get('fact') in mine_facts)
    print(f'{len(new)} new tenures, {len(added_offices)} new offices; {cited} citations on held tenures')
    json.dump({'new_tenures': [t['id'] for t in new], 'new_offices': sorted(added_offices), 'by_result': dict(counts)},
              open(os.path.join(a.report, 'stage5-offices-summary.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    if not a.write:
        return
    have_inst = {i['id'] for i in off_doc['institutions']}
    used_inst = {o['institution'] for o in added_offices.values()}
    off_doc['institutions'] += [i for i in INSTITUTIONS if i['id'] not in have_inst and i['id'] in used_inst]
    # an office this step defines that no tenure uses any more (an earlier run's) is taken out again
    used = {t['officeId'] for d in tenure_docs.values() for t in d['tenures']} | {t['officeId'] for t in new}
    defined = set(NEW_OFFICES) | {oid for (oid, _, _, _) in groups}
    off_doc['offices'] = [o for o in off_doc['offices'] if o['id'] not in defined or o['id'] in used or not o['id'] in generated_ids(o)]
    off_doc['offices'] += [added_offices[k] for k in sorted(added_offices)]
    dump(OFFICES_FILE, off_doc)
    for name, doc in tenure_docs.items():
        dump(os.path.join(TENURES_DIR, name), doc)
    dump(os.path.join(TENURES_DIR, OUT), {'schemaVersion': 1, 'description': DESCRIPTION,
                                          'tenures': sorted(new, key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '', t['id']))})


PARTY_LABEL = {'ap': 'Alliance', 'apni': 'Alliance', 'alliance': 'Alliance', 'sinn fein': 'SF', 'sf': 'SF'}


def one_listed(rec, pid, fact, oid, dates):
    """The one id the stage-5 matcher listed, where the evidence matcher found no seat in the period with the
    party (a party office held from Westminster, a party printed short): taken when the forename and surname
    agree and the person holds a tenure of the office, or stood for the party within five years of the
    period in any body Civgraph holds."""
    p = rec.person(pid)
    if not p or not dates:
        return None
    a, b = name_tokens(fact['person']), name_tokens(p['name'])
    if len(a) < 2 or len(b) < 2 or a[-1] != b[-1] or not compatible(a[0], b[0]):
        return None
    y0, y1 = int(min(dates)[:4]), int(max(dates)[:4])
    if any(o == oid for o, *_ in rec.tenures.get(pid, [])):
        return f'the one id the stage-5 matcher listed, who holds a tenure of the office ({pid})'
    want = party_key(PARTY_LABEL.get(fold(fact['party']), fact['party'] or ''))
    if not want or want == 'independent':
        return None
    stood = sorted({(b_, d[:4]) for b_, d, pl, el, _ in p['cands'] if pl and y0 - 5 <= int(d[:4]) <= y1 + 5
                    and (want == party_key(pl) or want in party_key(pl))})
    if stood:
        return (f'the one id the stage-5 matcher listed, a candidate of the party in the period '
                f'({", ".join(f"{b_} {y}" for b_, y in stood[:3])})')
    return None


def generated_ids(o):
    """The ids this step defines: its NEW_OFFICES and the committee, front-bench and Executive offices it names."""
    if o['id'] in NEW_OFFICES or o['id'].startswith(('oireachtas-committee-chair-', 'ni-assembly-committee-chair-', 'ni-executive-minister-')):
        return {o['id']}
    if re.match(r'^(fianna-fail|fine-gael|irish-labour|sinn-fein)-spokesperson-', o['id']) and o.get('note') == "A member of the party's front bench in opposition.":
        return {o['id']}
    return set()


def leadership(facts, held_by_key, new, taken, cite, add_cites, report, have_off):
    """LEADERSHIP's start, end, in-post and cite entries, in date order, on the held tenures and this import's."""
    def contains(t, date):
        return pad(t['start'] or t.get('startBy')) <= pad(date, True) and pad(date) <= pad(t['end'], True)

    def say(fid, oid, pid, result, target=''):
        f = facts[fid]
        report.append({'fact': fid, 'status': 'new', 'confidence': f['confidence'], 'person': pid, 'office': oid,
                       'date': f['date'] or f['year'], 'result': result, 'target': target})

    order = {'E': 0, 'S': 1, 'P': 2, 'C': 2}
    ops = sorted(((pad(d), order[w], fid, w, oid, pid, d, how) for fid, entries in LEADERSHIP.items()
                  for w, oid, pid, d, how in entries), key=lambda x: x[:3])
    for _, _, fid, what, oid, pid, date, how in ops:
        if oid not in have_off:
            sys.exit(f'FAIL: no office {oid} (LEADERSHIP {fid})')
        mine = [t for t in new if t['officeId'] == oid and t['personId'] == pid]
        held = held_by_key.get((oid, pid), [])
        cands = held + mine
        if what in ('C', 'P'):
            hit = [t for t in cands if contains(t, date)]
            if hit:
                add_cites(hit[0], [fid])
                say(fid, oid, pid, 'agrees: party leadership, cited on the ' + ('held tenure' if hit[0] in held else 'tenure of this import'), hit[0]['id'])
                continue
            if what == 'C':
                say(fid, oid, pid, 'listed: party leadership: no tenure of the office held for the person at the date')
                continue
            t = new_leader(oid, pid, start_by=date, citations=cite([fid]))
        elif what == 'S':
            same = [t for t in cands if t['start'] and (t['start'].startswith(date) or date.startswith(t['start']))]
            later = [t for t in cands if not t['start'] and t.get('startBy') and pad(t['startBy'], True) >= pad(date)
                     and (not t['end'] or pad(t['end'], True) >= pad(date))]
            hit = (same or later)[:1]
            if hit and hit[0] in mine:
                t = hit[0]
                if not t['start'] or len(date) > len(t['start']):
                    t['start'], t['startPrecision'], t['began'] = date, precision(date), how or t['began']
                    t.pop('startBy', None)
                add_cites(t, [fid])
                say(fid, oid, pid, 'added: party leadership, the start of a tenure of this import', t['id'])
                continue
            if hit:
                add_cites(hit[0], [fid])
                say(fid, oid, pid, 'agrees: party leadership, cited on the held tenure (its start is not changed)', hit[0]['id'])
                continue
            t = new_leader(oid, pid, start=date, began=how, citations=cite([fid]))
        else:
            same = [t for t in cands if t['end'] and (t['end'].startswith(date) or date.startswith(t['end']))]
            open_ = [t for t in cands if not t['end'] and pad(t['start'] or t.get('startBy')) <= pad(date, True)]
            hit = (same or open_)[:1]
            if hit and hit[0] in mine:
                t = hit[0]
                if not t['end'] or len(date) > len(t['end']):
                    t['end'], t['endPrecision'], t['ended'] = date, precision(date), how
                    t.pop('stillInPostOn', None)
                add_cites(t, [fid])
                say(fid, oid, pid, 'added: party leadership, the end of a tenure of this import', t['id'])
                continue
            if hit:
                add_cites(hit[0], [fid])
                say(fid, oid, pid, 'agrees: party leadership, cited on the held tenure (its end is not changed)', hit[0]['id'])
                continue
            t = new_leader(oid, pid, end=date, ended=how, citations=cite([fid]))
        t['id'] = tenure_id(t, taken)
        new.append(t)
        say(fid, oid, pid, 'added: party leadership, a new tenure', t['id'])


def new_leader(oid, pid, start=None, end=None, start_by=None, began=None, ended=None, citations=()):
    t = {'id': None, 'personId': pid, 'officeId': oid, 'start': start, 'startPrecision': precision(start),
         'end': end, 'endPrecision': precision(end), 'began': began if start else None, 'ended': ended if end else None}
    if start_by:
        t['startBy'] = start_by
    t['matchedBy'] = LEADERSHIP_MATCHED
    t['citations'] = list(citations)
    return t


def inside_open(h, t):
    """A held tenure with no end that began on or before the first day the new one shows: the new fact falls
    inside it (an open held tenure is not taken to have ended)."""
    if h['end']:
        return False
    h0 = pad(h['start'] or h.get('startBy'))
    t0 = pad(t['start'] or t.get('startBy') or t['end'])
    return bool(h['start'] or h.get('startBy')) and h0 <= t0


def facts_by_id(gf, fid):
    return next(f for f in gf if f['fact_id'] == fid)


if __name__ == '__main__':
    main()
