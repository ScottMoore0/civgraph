#!/usr/bin/env python3
"""Offices from the journal articles the owner holds privately (owner approvals of 4 Dec 2026): facts only,
each cited to its author, title, journal, volume, year, page and DOI; no text of an article is held.

Inputs (staged extractions, outside the repository):
  --stage3            journal-articles-catalogue/stage3: the Irish political data yearbooks (Irish Political Studies,
                      EJPR Political Data Yearbook) 1988-2020 (facts.csv, import/office-tenures.csv,
                      import/party-facts.csv)
  --irish-parliament  journal-articles-catalogue/stage3-irish-parliament (the folder or its facts.csv): the national offices of the Kingdom of
                      Ireland, the rows the Irish Parliament import (import_irish_parliament.py) left aside
  --stage4            journal-articles-catalogue/stage4: the OCR'd articles (Hayton IHS 22, Kearney IHS 9,
                      McCracken IHS 3 before 1801; McColgan IHS 20 on the Provisional Government of 1922)
  --catalogue         the articles' catalogue (catalogue.sqlite), for DOIs
  --records           a records build (its SQLite file): the persons Civgraph holds, to match by evidence
  --decisions         the filled list of unclear person matches (unclear-persons.csv): the stage-4 seats name
                      men it registers (SEATS, 'decided'), so the import cannot run without it
  --id-map            the owner-approved merges of registered persons (old id -> surviving id)
  --report            where the review lists are written (unclear persons, links, new persons, held rows)

Writes (with --write):
  data/offices/tenures/journal-articles.json         Irish governments 1988-97 (Ministers, Ministers of
      State, the chairs of the Houses), opposition front benches, the NI Executive of 1999-2000, party
      leaders, the Provisional Government of 1922, and the tenures of other files these sources refine
      (moved here under their published ids, their first citation kept; see MOVES)
  data/offices/tenures/irish-parliament-offices.json  the national offices of Ireland before 1801, the
      Privy Council of Ireland, and the seats and Speakers of the stage-4 articles
  data/offices/offices.json                           the offices and institutions these need (added; an
      office another import writes is left as it is)
  data/elections/persons/non-candidate-persons.json   persons Civgraph did not hold, registered from 902001
      (ids stay with a person from run to run; the Irish Parliament import keeps them)
  data/elections/parties/party-events.json            party foundings and launches

A person is joined to the one Civgraph holds on evidence (docs/facts-model.md): a group of a yearbook's lists
whose stage-3 match names more than one candidate id is never imported without the owner's decision
(owner, 4 Dec 2026); the others are checked against the records build (a seat won in the period, the party).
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
from import_irish_parliament import (Citations, clean_date, constituency_display, name_key,  # noqa: E402
                                     precision, resolve_constituency, slug, year)
from ef_offices import PARTY_JURISDICTION_PERIODS  # noqa: E402
from journal_offices_evidence import Records, fold, resolve  # noqa: E402
import journal_offices_national as nat  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
NONCAND_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'non-candidate-persons.json')
EVENTS_FILE = os.path.join(REPO, 'data', 'elections', 'parties', 'party-events.json')
OUT_MODERN = 'journal-articles.json'
OUT_PREUNION = 'irish-parliament-offices.json'
FIRST_ID = 902001          # this import's block of registered ids (the Irish Parliament import stays below it)
GOVERNMENT_CUTOFF = '1997-06-26'   # the governments from this day are the Oireachtas records' (ireland-governments.json)

CONSTITUTION = {'kind': 'official', 'title': 'Bunreacht na hÉireann, Article 28.11.2', 'publisher': 'Government of Ireland',
                'url': 'https://www.irishstatutebook.ie/eli/cons/en/html'}

# ---------------------------------------------------------------- offices
INSTITUTIONS = [
    {'id': 'ie-provisional-government-1922', 'name': 'Provisional Government of Ireland (1922)', 'kind': 'government', 'jurisdiction': 'ireland'},
    {'id': 'ni-executive-1999', 'name': 'Northern Ireland Executive (from 1999)', 'kind': 'government', 'jurisdiction': 'northern-ireland'},
    {'id': 'irish-privy-council', 'name': 'Privy Council of Ireland (to 1922)', 'kind': 'government', 'jurisdiction': 'ireland'},
    {'id': 'party-green-ie', 'name': 'Green Party / Comhaontas Glas', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'green-ie',
     'jurisdictions': PARTY_JURISDICTION_PERIODS['green-ie']},
    {'id': 'party-social-democrats', 'name': 'Social Democrats', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'social-democrats'},
]


def office(oid, name, institution, kind, jurisdiction='ireland', party=None, note=None, end=None):
    o = {'id': oid, 'name': name, 'institution': institution, 'jurisdiction': jurisdiction, 'kind': kind,
         'start': None, 'startPrecision': None, 'end': end, 'endPrecision': precision(end), 'nameHistory': [], 'citations': []}
    if party:
        o['partyId'] = party
    if note:
        o['note'] = note
    return o


PG = 'ie-provisional-government-1922'
NEW_OFFICES = [
    office('ie-minister-for-communications', 'Minister for Communications (Ireland)', 'ie-government', 'minister'),
    office('ie-minister-for-energy', 'Minister for Energy (Ireland)', 'ie-government', 'minister'),
    office('ie-minister-for-the-gaeltacht', 'Minister for the Gaeltacht (Ireland)', 'ie-government', 'minister'),
    office('ie-minister-for-tourism-and-transport', 'Minister for Tourism and Transport (Ireland)', 'ie-government', 'minister'),
    office('ie-minister-for-tourism-transport-and-communications', 'Minister for Tourism, Transport and Communications (Ireland)', 'ie-government', 'minister'),
    office('cathaoirleach', 'Cathaoirleach of Seanad Éireann', 'seanad-eireann', 'speaker', note='The chair of Seanad Éireann, elected by its members.'),
    office('leas-cheann-comhairle', 'Leas-Cheann Comhairle', 'dail-eireann', 'deputy-speaker', note='The deputy chair of Dáil Éireann.'),
    office('fianna-fail-seanad-chief-whip', 'Chief Whip of Fianna Fáil in the Seanad', 'party-fianna-fail', 'party-chief-whip', party='fianna-fail'),
    office('irish-labour-deputy-leader', 'Deputy Leader, Labour Party', 'party-irish-labour', 'party-deputy-leader', party='irish-labour'),
    office('green-ie-leader', 'Leader, Green Party / Comhaontas Glas', 'party-green-ie', 'party-leader', party='green-ie'),
    office('social-democrats-co-leader', 'Co-leader, Social Democrats', 'party-social-democrats', 'party-leader', party='social-democrats'),
    office('ni-minister-for-regional-development', 'Minister for Regional Development (Northern Ireland Executive)', 'ni-executive-1999', 'minister', 'northern-ireland'),
    office('ni-minister-for-social-development', 'Minister for Social Development (Northern Ireland Executive)', 'ni-executive-1999', 'minister', 'northern-ireland'),
    office(f'{PG}-chairman', 'Chairman of the Provisional Government (1922)', PG, 'head-of-government'),
    office(f'{PG}-minister-for-finance', 'Minister for Finance (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-for-home-affairs', 'Minister for Home Affairs (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-for-economic-affairs', 'Minister for Economic Affairs (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-for-agriculture', 'Minister for Agriculture (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-for-education', 'Minister for Education (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-for-local-government', 'Minister for Local Government (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-for-labour', 'Minister for Labour (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-minister-without-portfolio', 'Minister without Portfolio (Provisional Government, 1922)', PG, 'minister'),
    office(f'{PG}-postmaster-general', 'Postmaster General (Provisional Government, 1922)', PG, 'official'),
]

# a stage-3 office key -> the offices it is (two where one person held two offices under one title)
OFFICE_MAP = {
    'ie-minister-for-agriculture': ['ie-minister-for-agriculture-and-food'],  # printed "Agriculture and Food"
    'ie-minister-for-arts-culture-and-gaeltacht': ['ie-minister-for-arts-culture-and-the-gaeltacht'],
    'ie-minister-for-arts-culture-gaeltacht': ['ie-minister-for-arts-culture-and-the-gaeltacht'],
    'ie-minister-for-defence-and-for-marine': ['ie-minister-for-defence', 'ie-minister-for-the-marine'],
    'ie-minister-for-defence-and-marine': ['ie-minister-for-defence', 'ie-minister-for-the-marine'],
    'ie-minister-for-environment': ['ie-minister-for-the-environment'],
    'ie-minister-for-marine': ['ie-minister-for-the-marine'],
    'ie-minister-for-gaeltacht': ['ie-minister-for-the-gaeltacht'],
    'tanaiste-minister-for-foreign-affairs': ['tanaiste', 'ie-minister-for-foreign-affairs'],
    'cathaoirleach-of-seanad': ['cathaoirleach'],
    'chief-whip-ff-seanad': ['fianna-fail-seanad-chief-whip'],
    'minister-of-regional-development-ni-executive': ['ni-minister-for-regional-development'],
    'minister-of-social-development-ni-executive': ['ni-minister-for-social-development'],
    'deputy-leader-fianna-fail': ['fianna-fail-deputy-leader'],
    'deputy-leader-fine-gael': ['fine-gael-deputy-leader'],
    'secretary-of-state-for-northern-ireland': ['secretary-of-state-ni'],
}
# keys this import does not take from the groups, and why
GROUP_SKIP = {
    'ie-minister-for-economic-development': 'doubtful in the source (STAGE3.md); left out',
    'leader-fine-gael': 'a party leader: taken with the party facts (PARTY)',
    'president-ulster-unionist-party': 'a refinement of a tenure Civgraph holds (MOVES)',
    'opp:': 'no area printed', 'opp:spokespersons': 'no area printed', 'opp:northern': 'a UK party\'s front bench (out of scope)',
    'secretary-of-state-for-northern-ireland': 'Peter Mandelson: no person Civgraph holds; registered (see the new persons)',
}
ELECTED = {'ceann-comhairle', 'cathaoirleach', 'leas-cheann-comhairle', 'president-of-ireland'}
SCOPE = {'IE: cabinet': 'cabinet', 'IE: Ministers of State': 'mos', 'IE: AG / whip / chairs of houses': 'chairs',
         'NI: Assembly / Executive': 'ni', 'NI: Secretary of State': 'ni', 'opposition front bench': 'frontbench', 'party offices': 'party'}
FRONT_PARTY = {'FG': ('fine-gael', 'Fine Gael', 'party-fine-gael'), 'FF': ('fianna-fail', 'Fianna Fáil', 'party-fianna-fail'),
               'Lab': ('irish-labour', 'Labour Party', 'party-irish-labour')}


def frontbench_office(group):
    m = re.search(r'\(([^)]*)\)', group['office_as_printed'])
    party = FRONT_PARTY.get(group['party'])
    if not m or not party:
        return None
    area = re.sub(r'\s+', ' ', m.group(1)).strip()
    area = re.sub(r'^Tanaiste', 'Tánaiste', area)
    area = re.sub(r',\s*party leader$', '', area)   # the leadership is a tenure of its own (the party office)
    oid = f'{party[0]}-spokesperson-{slug(fold(area).replace("&", "and"))}'
    return office(oid, f'{party[1]} spokesperson on {area}', party[2], 'opposition-spokesperson', party=party[0],
                  note='A member of the party\'s front bench in opposition.')


# ---------------------------------------------------------------- tenures Civgraph holds that these sources refine
# Each is moved from the file that first gave it into journal-articles.json under its published id, its own
# citations kept and these added. 'set' holds the fields the sources give.
MOVES = [
    {'id': 'taoiseach:100435:1989-07-12', 'set': {'end': '1992-02-11'}, 'constitution': True,
     'facts': ['07907189008406481#1', '07907189308406519#21'],
     'note': 'In office until his successor was appointed on 11 February 1992 (Bunreacht na hÉireann, Article 28.11.2).'},
    {'id': 'taoiseach:103373:1994-12-15', 'set': {'end': '1997-06-26'}, 'constitution': True,
     'facts': ['07907189508406552#67', '07907189808406595#77'],
     'note': 'In office until his successor was appointed on 26 June 1997 (Bunreacht na hÉireann, Article 28.11.2).'},
    {'id': 'tanaiste:109755:1989', 'set': {'start': '1990-11-13', 'end': '1993-01-12', 'began': 'appointed'}, 'constitution': True,
     'facts': ['07907189108406491#34', 'j.1475-6765.1993.tb00398.x#19', '07907189308406519#3', '07907189408406534#2'],
     'note': 'Reappointed on 11 February 1992; in office until his successor was appointed on 12 January 1993 (Bunreacht na hÉireann, Article 28.11.2).'},
    {'id': 'president-of-ireland:110017:1990-12-03', 'set': {'end': '1997-09-12', 'ended': 'resigned'},
     'facts': ['07907189708406579#85', '07907189808406595#81']},
    {'id': 'secretary-of-state-ni:900061:1997-05', 'set': {'start': '1997-05-03', 'began': 'appointed'},
     'facts': ['07907189808406595#55', '07907189808406595#50']},
    {'id': 'ni-first-minister:84615:1998-07-01', 'set': {'stillInPostOn': '2000-02-03'}, 'facts': ['07907180108406647#119']},
    # owner question 8, settled by research (4 Dec 2026): the yearbook's day agrees with the UK Parliament members
    # database (members-api.parliament.uk, government posts); a day the two do not agree on is not taken
    {'id': 'nio-minister-finance:900049:1993-06', 'set': {'start': '1993-06-25', 'began': 'appointed'}, 'facts': ['07907189408406534#52'],
     'note': 'Day of appointment as in the UK Parliament members database (Minister of State, Northern Ireland Office, 25 June 1993).'},
    {'id': 'nio-minister-education:900055:1992-04', 'set': {'end': '1993-05-27'}, 'facts': ['07907189408406534#55'],
     'note': 'Day the office ended as in the UK Parliament members database (Parliamentary Under-Secretary, Northern Ireland Office, to 27 May 1993).'},
    {'id': 'nio-minister-economic-development:900053:1992-04', 'set': {'start': '1992-04-14', 'began': 'appointed'}, 'facts': ['07907189308406519#56'],
     'note': 'Day of appointment as in the UK Parliament members database (Minister of State, Northern Ireland Office, 14 April 1992).'},
    {'id': 'nio-minister-environment:900053:1992-04', 'set': {'start': '1992-04-14', 'began': 'appointed'}, 'facts': ['07907189308406519#56'],
     'note': 'Day of appointment as in the UK Parliament members database (Minister of State, Northern Ireland Office, 14 April 1992).'},
    # owner question 1: Civgraph's day (23 May 1992; Elliott and Flackes, the Derry Journal, the News Letter) is kept; the
    # yearbooks' days are kept beside it, cited
    {'id': 'workers-party-leader:3288:1992-05-23', 'set': {}, 'facts': ['07907189308406519#101', '07907189408406534#91'],
     'note': 'Irish Political Data 1992 dates her choice as president at the ard-fheis to 24 May 1992; Irish Political Data 1993 has her appointed president on 13 November 1993, when a special delegate conference approved a new constitution.'},
    {'id': 'uuc-president:900075:1990', 'set': {'end': '2000-08-09', 'ended': 'died'}, 'facts': ['07907180108406647#133', '07907180108406647#144']},
    # party leaders (stage-3 party facts)
    {'id': 'fine-gael-leader:103082:1987-03', 'set': {'end': '1990-11-13', 'ended': 'resigned'}, 'facts': ['07907189108406491#57', '07907189108406491#60']},
    {'id': 'fine-gael-leader:103373:1990-11-20', 'set': {'end': '2001-01-31'},
     'facts': ['07907189108406491#59', '07907189408406534#49', '07907180108406647#139', '07907180412331333098#85', '07907180412331333098#83'],
     'note': 'Removed as leader by the parliamentary party; he had survived a leadership challenge on 23 November 2000.'},
    {'id': 'irish-labour-leader:102097:1997', 'set': {'start': '1997-11-13', 'began': 'elected', 'end': '2002'},
     'facts': ['07907189808406595#116', 'j.0304-4130.2003.00123.x#5'],
     'note': 'Elected 37 votes to 27 over Brendan Howlin; succeeded in 2002 by Pat Rabbitte, elected by a ballot of the members.'},
    {'id': 'progressive-democrats-leader:102001:1993-10-12', 'set': {'end': '2006-09-11', 'ended': 'resigned'},
     'facts': ['07907189408406534#88', 'j.1475-6765.1994.tb00454.x#36', 'j.1475-6765.2007.00743.x#3'],
     'note': 'Elected by the party\'s TDs, 7 votes to 3.'},
    {'id': 'sinn-fein-president:27771:1983', 'set': {'stillInPostOn': '1997-05-19'}, 'facts': ['07907189708406579#95', '07907189808406595#128']},
    {'id': 'uup-leader:84615:1995-09-08', 'set': {'stillInPostOn': '2000-03-25'},
     'facts': ['07907189608406568#93', '07907189808406595#125', '07907180108406647#138'],
     'note': 'Elected 466 votes to 333 over John Taylor; kept the leadership against Martin Smyth at the Ulster Unionist Council on 25 March 2000.'},
    {'id': 'uup-deputy-leader:80677:1995', 'set': {'stillInPostOn': '1997-06-04'}, 'facts': ['07907189808406595#125']},
]

# a tenure a group stage 3 found held does not hold: Haughey's government of 1987-89 (Civgraph has his of 1989)
EXTRA = [
    {'office': 'taoiseach', 'person': '100435', 'start': '1987-03-10', 'end': '1989-07-12', 'began': 'appointed',
     'facts': ['07907188908406468#1', '07907188908406468#37', '07907189008406481#1'], 'how': 'the Taoiseach of 1989 Civgraph holds',
     'note': 'Appointed again on 12 July 1989.'},
]

# party leaders the party facts add (person ids checked against the records build: the Oireachtas member code)
PARTY = [
    {'office': 'fianna-fail-leader', 'person': '103125', 'end': '2011-01-22', 'ended': 'resigned', 'facts': ['j.2047-8852.2012.00016.x#10'],
     'note': 'Stepped down as party leader and stayed on as Taoiseach.'},
    {'office': 'fine-gael-leader', 'person': '101212', 'start': '2001-02-09', 'began': 'elected', 'end': '2002-05', 'ended': 'resigned',
     'facts': ['07907180412331333098#86', '07907180412331333098#84', 'j.0304-4130.2003.00123.x#3'], 'note': 'Elected 44 votes to 28 over Enda Kenny.'},
    {'office': 'fine-gael-leader', 'person': '101112', 'start': '2002', 'began': 'elected', 'stillInPostOn': '2010-06',
     'facts': ['j.0304-4130.2003.00123.x#4', 'j.1475-6765.2011.02026.x#6'], 'note': 'Survived a confidence motion of the parliamentary party in June 2010.'},
    {'office': 'irish-labour-deputy-leader', 'person': '100647', 'start': '1997-11-13', 'began': 'elected', 'facts': ['07907189808406595#117']},
    {'office': 'irish-labour-leader', 'person': '101230', 'start': '2002', 'began': 'elected', 'end': '2007', 'ended': 'resigned',
     'facts': ['j.0304-4130.2003.00123.x#5', 'j.1475-6765.2008.00796.x#7'], 'note': 'Elected by a ballot of the members, 2,128 votes to 1,311 for Brendan Howlin.'},
    {'office': 'irish-labour-leader', 'person': '101865', 'start': '2007', 'began': 'elected', 'end': '2014-05', 'ended': 'resigned',
     'facts': ['j.1475-6765.2008.00796.x#7', '2047-8852.12092#20'], 'note': 'Unopposed.'},
    {'office': 'irish-labour-leader', 'person': '100702', 'start': '2014-07-04', 'facts': ['2047-8852.12092#21']},
    {'office': 'progressive-democrats-leader', 'person': '103522', 'start': '2006-09-11', 'began': 'elected', 'end': '2007',
     'facts': ['j.1475-6765.2007.00743.x#3', 'j.1475-6765.2008.00796.x#6'], 'note': 'Unopposed; succeeded after losing his Dáil seat at the 2007 general election.'},
    {'office': 'progressive-democrats-leader', 'person': '102001', 'start': '2007', 'began': 'acting', 'end': '2008-04',
     'facts': ['j.1475-6765.2008.00796.x#6', 'j.1475-6765.2009.01860.x#11'], 'note': 'Acting leader.'},
    {'office': 'progressive-democrats-leader', 'person': '101086', 'start': '2008-04', 'began': 'elected', 'facts': ['j.1475-6765.2009.01860.x#11']},
    {'office': 'social-democrats-co-leader', 'person': '112689', 'end': '2016-09-05', 'ended': 'resigned', 'facts': ['2047-8852.12162#3']},
    {'office': 'social-democrats-co-leader', 'person': '100775', 'startBy': '2016-09-05', 'facts': ['2047-8852.12162#3']},
    {'office': 'social-democrats-co-leader', 'person': '100434', 'startBy': '2016-09-05', 'facts': ['2047-8852.12162#3']},
    {'office': 'green-ie-leader', 'person': '101296', 'end': '2007', 'ended': 'resigned', 'facts': ['j.1475-6765.2008.00796.x#4']},
    {'office': 'green-ie-leader', 'person': '104993', 'start': '2007-07', 'began': 'elected', 'facts': ['j.1475-6765.2008.00796.x#5'],
     'note': 'Elected by the members with 65 per cent of the vote.'},
]
# the party facts these do not take, and why (each is in the report)
PARTY_NOT = {
    '07907189608406568#95': 'a UK party (out of scope)', '07907189508406552#95': 'a UK party (out of scope)',
}
EVENTS = [
    {'party': 'aontu', 'type': 'founded', 'date': '2019', 'fact': '2047-8852.12284#2'},
    {'party': 'democratic-left', 'type': 'founded', 'date': '1992', 'fact': 'j.1475-6765.1993.tb00398.x#41'},
    # Nora Bennis's National Party, split from Justin Barrett's of 2016 (owner approved 5 Dec 2026, w41-offices-merges)
    {'party': 'national-party-1995', 'type': 'founded', 'date': '1995-12', 'fact': '07907189608406568#101'},
    {'party': 'national-party-1995', 'type': 'launched', 'date': '1996-02', 'fact': '07907189708406579#87'},
    {'party': 'renua', 'type': 'launched', 'date': '2015-03-13', 'fact': '2047-8852.12127#1'},
    {'party': 'social-democrats', 'type': 'launched', 'date': '2015-07-15', 'fact': '2047-8852.12127#4'},
]
EVENTS_NOT = {
    'j.1475-6765.1993.tb00398.x#43': 'Christian Centrist Party: not a party Civgraph holds',
    '07907189808406595#121': 'a government (Fianna Fáil-Progressive Democrats), not a party',
    '07907189308406519#96': 'New Agenda, the provisional name of Democratic Left: Civgraph has its renaming of 28 Mar 1992',
    '2047-8852.12053#4': 'Reform Alliance: a parliamentary group, not a party',
    '07907189508406552#104': 'Solidarity (Nora Bennis, 1994): not a party Civgraph holds',
    '2047-8852.12053#1': 'United Left (2013): not a party Civgraph holds',
    '07907189308406519#104': 'Women\'s Alliance Party: not a party Civgraph holds',
}

# ---------------------------------------------------------------- the Provisional Government of 1922 (McColgan, IHS 20, p. 326 n. 41)
PG_FACT = 's0021121400024299#'
PG_ROWS = [  # fact, office, person (the Dáil member Civgraph holds; the Oireachtas member code confirms the initials)
    (7, 'chairman', '102255'), (8, 'minister-for-finance', '102255'), (9, 'minister-for-home-affairs', '100291'),
    (10, 'minister-for-economic-affairs', '100724'), (11, 'minister-for-agriculture', '102060'), (12, 'minister-for-education', '100043'),
    (13, 'minister-for-local-government', '100052'), (14, 'minister-for-labour', '101174'), (15, 'minister-without-portfolio', '100504'),
    (16, 'postmaster-general', '100460'),
]
PG_NOTES = {7: 'The Provisional Government took office and held its first meeting on 16 January 1922.',
            16: 'Appointed, the source notes, without being a member of the Provisional Government.'}

# ---------------------------------------------------------------- the seats and Speakers of the stage-4 articles before 1801
K, H, M = 's0021121400028534#', 's0021121400024901#', 's0021121400034817#'
UNION_END = {'end': '1800-12-31', 'ended': 'office-abolished'}
B, P = '1750-0206.12438#', '1750-0206.12531#'   # the Parliamentary History appendices (stage3-irish-parliament)
SEATS = [
    {'facts': [K + '4', K + '3'], 'person': '901394', 'seat': 'Maryborough', 'start': '1734', 'end': '1760',
     'evidence': 'the only person Civgraph holds as Warner Westenra, member for Maryborough by 18 March 1736'},
    {'facts': [K + '11'], 'new': 'William Henry Dawson', 'seat': 'Portarlington', 'start': '1733', 'end': '1760'},
    {'facts': [K + '13', K + '42'], 'new': 'Bartholomew William Gilbert', 'seat': 'Maryborough', 'start': '1755',
     'note': 'Seated when the return of John Pigott at the by-election of November 1755 was voided.'},
    {'facts': [K + '17', K + '22', K + '25', K + '45', K + '51', K + '98'], 'new': 'John Parnell', 'aliases': ['Sir John Parnell'],
     'seat': 'Maryborough', 'start': '1761-12-15', 'end': '1782', 'ended': 'died', 'note': 'Seated on petition when the return of Eyre Coote was voided.'},
    {'facts': [K + '18', K + '37', K + '99'], 'new': 'William Gilbert', 'seat': 'Maryborough', 'start': '1761',
     'note': 'Died in the seat before the writ of 16 January 1764 for the vacancy.'},
    {'facts': [K + '19', K + '100'], 'new': 'John Pigott', 'seat': 'Banagher', 'start': '1761',
     'note': 'Died in the seat before the writ of 19 December 1763 for the vacancy.'},
    {'facts': [K + '21', K + '53', K + '23', K + '52'], 'new': 'Hunt Walsh', 'seat': 'Maryborough', 'start': '1764', 'stillInPostOn': '1768',
     'note': 'Re-elected at the general election of 1768.'},
    {'facts': [K + '24', K + '46', K + '27', K + '48'], 'new': 'John Tydd', 'seat': 'Maryborough', 'start': '1776', 'stillInPostOn': '1782',
     'note': 'Elected again in 1782.'},
    {'facts': [K + '28', K + '49'], 'union': 'Sir John Parnell', 'seat': 'Maryborough', 'start': '1783'},
    {'facts': [K + '30'], 'union': 'Sir John Parnell', 'seat': "County Queen's County", 'startBy': '1800', **UNION_END},
    {'facts': [K + '29', K + '50'], 'union': 'Charles Henry Coote', 'seat': 'Maryborough', 'start': '1783'},
    {'facts': [K + '31'], 'union': 'Charles Henry Coote', 'seat': "County Queen's County", 'startBy': '1800', **UNION_END},
    {'facts': [K + '32', K + '114'], 'person': '900563', 'seat': 'Maryborough', 'startBy': '1800', **UNION_END,
     'evidence': 'the only person Civgraph registers as Henry Parnell (Henry Brooke Parnell, a member of the Irish House of Commons 1797-1800 whose seat it did not record)'},
    {'facts': [K + '33'], 'new': 'Eyre Coote', 'aliases': ['General Eyre Coote'], 'seat': 'Maryborough', 'startBy': '1800', **UNION_END},
    {'facts': [K + '34', K + '36', K + '17'], 'new': 'Eyre Coote', 'seat': 'Maryborough', 'start': '1761', 'end': '1761-12-15',
     'note': 'Declared elected; the return was voided on petition on 15 December 1761 and John Parnell seated. Not the Eyre Coote who sat for Maryborough at the Union (his nephew).'},
    {'facts': [H + '32'], 'person': '901284', 'seat': 'Naas', 'start': '1713',
     'evidence': 'the only person Civgraph holds as Theobald Bourke, member for Naas (in post by 14 October 1721)'},
    {'facts': [M + '7', M + '4'], 'new': 'Charles Daly', 'seat': 'County Galway', 'startBy': '1753',
     'note': 'His return was petitioned against in 1753; the petition was withdrawn.'},
    {'facts': [M + '8', M + '4'], 'new': 'Robert French', 'seat': 'County Galway', 'startBy': '1753',
     'note': 'His return was petitioned against in 1753; the petition was withdrawn.'},
    # owner question 5, settled by research (4 Dec 2026)
    {'facts': [M + '6'], 'person': '901421', 'seat': 'County Armagh', 'start': '1753',
     'note': "The Speaker's party petitioned against the return; the petition failed by one vote.",
     'evidence': "decided by research (two sources): Wikipedia, 'William Brownlow (1726-1794)': first elected for County Armagh in 1753, holding the seat until his death, and returned also for Strabane in 1768; David Large's list of 1769 (the source of 901421) has him returned for County Armagh and Strabane. 901419 and 901420 are his father (in the House in 1721 and 1736)"},
    # owner question 4: two sources agree with the article (1782); Civgraph's source (1776) is kept beside it
    {'facts': [K + '26'], 'person': '901006', 'seat': 'Maryborough', 'start': '1782',
     'note': 'Elected in 1782 as successor to Sir John Parnell (the article; Wikipedia\'s list of members, from Johnston-Liik, agrees). Civgraph\'s other source has him member for Maryborough from 1776.',
     'evidence': 'the member for Maryborough Civgraph holds as Richard FitzPatrick (901006)'},
    # owner question 6: the Dictionary of National Biography and Wikipedia agree with the article; Hughes's list does not name him
    {'facts': [K + '83'], 'decided': 'Charles Moore, 6th Earl of Drogheda', 'office': 'chief-secretary-ireland', 'start': '1764', 'began': 'appointed',
     'note': 'Secretary to the Lord Lieutenant (Northumberland). The Dictionary of National Biography has him secretary from 1763; Hughes\'s list of Chief Secretaries does not name him.',
     'evidence': "decided by research (two sources): Dictionary of National Biography, 'Moore, Charles (1730-1822)': secretary to the lord-lieutenant on Northumberland's appointment in 1763; Wikipedia, 'Charles Moore, 1st Marquess of Drogheda': served as Chief Secretary"},
    # Speakers of the Irish House of Commons
    {'facts': [H + '13'], 'person': '900740', 'office': 'irish-commons-speaker', 'start': '1710', 'end': '1713',
     'evidence': 'of the two persons Civgraph registers as John Forster, the only one in the House then (member for Dublin City 1703-14; the other sat in 1768)'},
    {'facts': [H + '14', H + '15', H + '16'], 'person': '900175', 'office': 'irish-commons-speaker', 'start': '1713-11-25',
     'note': 'Elected 131 votes to 127 over Sir Richard Levinge on the opening day of the Parliament.',
     'evidence': 'the Speaker of 1703 Civgraph holds (person 900175), whom the article names as the whig leader'},
    {'facts': [M + '10'], 'person': '900779', 'office': 'irish-commons-speaker', 'start': '1756',
     'evidence': 'the Speaker Civgraph holds in office in 1758 (person 900779)'},
    # w41-ip-research (owner approval of 5 Dec 2026: the stage-4 rows that fit the Irish Parliament model)
    {'facts': [K + '41', K + '42'], 'with': 'John Pigott', 'seat': 'Maryborough', 'start': '1755-11', 'end': '1755-12-17',
     'note': 'Returned at the by-election of November 1755 on the death of William Wall; declared not duly elected on '
             '17 December 1755, when Bartholomew William Gilbert was seated.',
     'evidence': "the same article's John Pigott, member for Banagher from 1761"},
    {'facts': [H + '12'], 'decided': 'Sir Richard Cox', 'office': 'chief-justice-of-the-irish-kings-bench', 'startBy': '1712',
     'stillInPostOn': '1713',
     'note': "The article names him Chief Justice, in office 1712-13, without naming the court. The Dictionary of National "
             "Biography ('Cox, Richard (1650-1733)') and Wikipedia ('Sir Richard Cox, 1st Baronet') both have him Lord Chief "
             "Justice of the Queen's Bench for Ireland, appointed in 1711 and removed in 1714.",
     'evidence': "Sir Richard Cox, 1st Baronet (1650-1733), registered by this import (decided by research, 4 Dec 2026); the court "
                 "is the Queen's Bench in two sources: Dictionary of National Biography (1885-1900), 'Cox, Richard (1650-1733)' "
                 "(appointed chief justice of the queen's bench 1711, removed on Anne's death); Wikipedia, 'Sir Richard Cox, 1st "
                 "Baronet' (Lord Chief Justice of the Queen's Bench for Ireland 1711-1714)"},
    {'facts': [M + '45'], 'person': '900217', 'office': 'irish-revenue-commissioner', 'start': '1755', 'began': 'appointed',
     'note': 'Given a place at the revenue board in 1755, when Henry Boyle was restored as Chancellor of the Exchequer.',
     'evidence': "the same article's Arthur Hill, Chancellor of the Exchequer 1754-55 (person 900217)"},
    # members whose seat the article does not state: the Irish Parliament import's seat-not-recorded office
    {'facts': [H + '33'], 'new': 'John Staunton', 'office': 'irish-commons-member', 'start': '1713',
     'note': "The article names him returned for Galway in 1713 without saying borough or county. Wikipedia's list of "
             "members has him member for Galway borough from 1703, declared not duly elected in 1715."},
    {'facts': [H + '30'], 'new': 'Sir Redmond Everard', 'office': 'irish-commons-member', 'start': '1713',
     'note': "The article names him returned in Tipperary at the general election of 1713; the defeated whig's petition "
             "failed. Wikipedia's list of members has him member for Fethard (County Tipperary) 1713-15."},
    # w41-ip-research follow-up: the Queen's and King's County rows the Irish Parliament import could not map (w41-tooling's
    # list); joined to a held man only where two sources agree, and stage3-irish-parliament facts cited
    {'facts': [K + '12', P + '126'], 'new': 'Ephraim Dawson', 'seat': "County Queen's County", 'start': '1715', 'end': '1746-08',
     'ended': 'died', 'died': '1746',
     'note': "Kearney names him the first of his family to sit for Queen's County or one of its boroughs, from 1715; the 1721 "
             "division list has him member for Queen's County. Lodge (1789, vol. 3, Portarlington) has him chosen for the county "
             "at the accession of George I and sitting until his death on 23 August 1746; Wikipedia has 27 August 1746."},
    {'facts': [B + '732'], 'person': '900768', 'seat': "County King's County", 'start': '1713', 'end': '1714',
     'evidence': "the same printed entry (Appendix 2, p. 336) as his Philipstown seat, which the Irish Parliament import "
                 "registered as 900768; Wikipedia's list of members has John Moore, 1st Baron Moore, for King's County from 1713"},
    {'facts': ['s0021121400016825#86'], 'person': '900724', 'seat': "County Queen's County", 'startBy': '1769-05-19',
     'note': "Returned for both Queen's County and Portarlington (a double return, list no. 75). Wikipedia's list of members "
             "has him member for Queen's County from 1768.",
     'evidence': "the same list entry (no. 75, a double return) as his Portarlington seat (person 900724); Lodge (1789, vol. 3, "
                 "Portarlington) and Wikipedia both have John Dawson, later 1st Earl of Portarlington, sitting for Portarlington "
                 "and then for Queen's County"},
    {'facts': [B + '149'], 'new': 'Sir Francis Blundell', 'seat': "County King's County", 'start': '1692', 'end': '1707',
     'ended': 'died', 'born': '1643', 'died': '1707'},
    {'facts': [P + '124'], 'new': 'Dudley Cosby', 'seat': "County Queen's County", 'startBy': '1721-10-14',
     'note': "Wikipedia's list of members has him member for Queen's County from 1703."},
    {'facts': ['S0021121400001140#158'], 'new': 'Richard Warburton', 'seat': "County Queen's County", 'startBy': '1736-03-18',
     'note': "Wikipedia's list of members has Richard Warburton (1696-1771) member for Queen's County from 1729; another "
             "Richard Warburton (person 901042) sat for Ballynakill 1727-47."},
    {'facts': ['S0021121400001140#77'], 'new': 'Colley Lyons', 'seat': "County King's County", 'startBy': '1736-03-18',
     'note': "Wikipedia's list of members has him member for King's County from 1727."},
    # w42-ip-mcgrath (owner approval of 5 Dec 2026, item 10: McGrath's 1640-41 dictionary, facts and citations only)
    {'facts': ['02606755.2020.1851475#33'], 'person': '901227', 'seat': "County Queen's County", 'startBy': '1634',
     'note': "McGrath's dictionary of the 1640-41 Commons has him the second member for Queen's County in 1634 (vol. 2, "
             "p. A21); the heading of its entry for him prints the 1634 seat as King's County (vol. 1, p. 119), but its "
             "appendix names the King's County members of 1634 as Terence Coughlan and Sir William Colley (vol. 2, p. A14).",
     'evidence': "decided by research (w42-ip-mcgrath, 5 Dec 2026): McGrath's dictionary of the 1640-41 Commons (TCD PhD "
                 "thesis, 1997, hdl.handle.net/2262/77206) has one entry for Sir Piers Crosbie (Crosby, Cosby) (1590-1646), "
                 "member for Gowran from 1641 (person 901227), the privy councillor whose opposition to Wentworth in the "
                 "1634 Parliament it describes (vol. 1, pp. 119-120), and its appendix stars him as the Queen's County "
                 "member of 1634 who sat again in 1640-41 (vol. 2, p. A21); Wikipedia, 'Piers Crosby', has the same man "
                 "(1590-1646), privy councillor, returned for Queen's County in 1634"},
]
# w41-ip-research: a death the stage-4 articles give for a person this import registers (person id -> fact, year)
LIFE = {'902022': (K + '98', '1782'), '902090': (M + '56', '1755')}
# the stage-4 seat and office rows before 1801 not taken, and why (in the report)
SEATS_NOT = {
    K + '1': 'agrees: William Wall, member for Maryborough 1713-1755, is held (person 901503)',
    K + '5': 'conflict, settled by research: the article has Robert Pigott in the seat to 1734 (inferred from Westenra\'s succession); Civgraph (901089) has him to his death in 1730, and Wikipedia\'s list of members (from Johnston-Liik) has Warner Westenra returned in 1730: Civgraph\'s date is kept',
    K + '20': 'low confidence (the article cannot say which John Rochfort)',
    K + '35': 'low confidence (dates read from a garbled footnote)',
    H + '31': 'agrees: Thomas Bellew, member for Mullingar from 1713, is held (person 901299)',
    H + '34': 'agrees: Henry Maxwell, member for Killybegs 1713-1714, is held (person 900585)',
    M + '9': 'agrees: Henry Boyle, Speaker 1733-1756, is held (person 900560)',
    M + '36': 'agrees: Lord George Sackville, Chief Secretary from 15 December 1750, is held (person 900850)',
    M + '37': 'agrees: Henry Seymour Conway, Chief Secretary from 2 April 1755, is held (person 900597)',
    H + '10': 'agrees: Sir John Stanley, Chief Secretary from 22 September 1713, is held (person 901210)',
    K + '89': 'low confidence',
}


# ---------------------------------------------------------------- helpers
def dump(path, doc):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
        fh.write('\n')


def pad(date, end=False):
    if not date:
        return '9999-12-31' if end else '0000-01-01'
    return date + ('-12-31' if end else '-01-01')[len(date) - 4:] if len(date) < 10 else date


def known_end(t):
    """The last day a source shows the tenure running: its end, or else the last day it was seen in post."""
    return t.get('end') or t.get('stillInPostOn') or t.get('startBy') or t.get('start')


def span(t):
    """The days a source shows a tenure covering (an open one only as far as it was last seen in post)."""
    return pad(t.get('start') or t.get('startBy') or t.get('end')), pad(known_end(t), True)


def overlaps(a, b):
    """Two tenures share a day the sources show them both running; one ending the day the other begins
    (a successor's appointment) is not a share."""
    a0, a1 = span(a)
    b0, b1 = span(b)
    if (a.get('end') and a1 == b0) or (b.get('end') and b1 == a0):
        return False
    return a0 <= b1 and b0 <= a1


def merge_into(h, t):
    """A second group of the same person and office the sources show at the same time (a Minister of State
    listed under two responsibilities, a title printed two ways): one tenure, every citation kept."""
    h['citations'] += [c for c in t['citations'] if c not in h['citations']]
    if t['start'] and not h['start'] and h.get('startBy') and t['start'] <= h['startBy']:
        h['start'], h['startPrecision'], h['began'] = t['start'], t['startPrecision'], t['began']
        del h['startBy']
    elif not h['start'] and h.get('startBy') and t.get('startBy') and t['startBy'] < h['startBy']:
        h['startBy'] = t['startBy']
    if t['end'] and not h['end']:
        h['end'], h['endPrecision'], h['ended'] = t['end'], t['endPrecision'], t['ended']
        h.pop('stillInPostOn', None)
    if not h['end']:
        seen = max(d for d in (h.get('stillInPostOn'), t.get('stillInPostOn'), t.get('startBy'), t['start']) if d) \
            if any((h.get('stillInPostOn'), t.get('stillInPostOn'), t.get('startBy'), t['start'])) else None
        if seen and nat.before(h['start'] or h['startBy'], seen):
            h['stillInPostOn'] = seen
    if t.get('note') and t['note'] not in (h.get('note') or ''):
        h['note'] = f"{h['note']} {t['note']}" if h.get('note') else t['note']
        ordered = {k: h.pop(k) for k in list(h) if k in ('matchedBy', 'citations')}
        h.update(ordered)


def tenure_id(t, taken):
    base = f"{t['officeId']}:{t['personId']}:{t['start'] or ('by-' + t['startBy'] if t.get('startBy') else 'to-' + t['end'])}"
    tid, n = base, 2
    while tid in taken:
        tid = f'{base}:{n}'
        n += 1
    taken.add(tid)
    return tid


def new_tenure(oid, pid, start=None, end=None, start_by=None, still=None, began=None, ended=None, note=None, matched=None, citations=()):
    t = {'id': None, 'personId': pid, 'officeId': oid, 'start': start, 'startPrecision': precision(start), 'end': end,
         'endPrecision': precision(end), 'began': began, 'ended': ended if end else None}
    if start_by and not start:
        t['startBy'] = start_by
    if still and not end:
        t['stillInPostOn'] = still
    if note:
        t['note'] = note
    if matched:
        t['matchedBy'] = matched
    t['citations'] = list(citations)
    return t


class Cite:
    """One citation per article page, each naming the first fact it rests on."""

    def __init__(self, catalogue, facts):
        self.c = Citations(catalogue)
        self.facts = facts

    def __call__(self, fact_ids):
        out, seen = [], set()
        for fid in fact_ids:
            r = self.facts[fid]
            cit = self.c.article(r)
            k = (cit['title'], cit.get('page'))
            if k not in seen:
                seen.add(k)
                out.append(cit)
        return out


def ended_of(note):
    n = (note or '').lower()
    if re.search(r'\bdied\b|death|killed', n):
        return 'died'
    if re.search(r'resign', n):
        return 'resigned'
    if re.search(r'dismiss|sacked', n):
        return 'dismissed'
    return None


def matched_by(rec, pid, how):
    p = rec.person(pid)
    oir = next((o.split(':', 1)[1] for o in (p or {}).get('official', []) if o.startswith('oireachtas:')), None)
    basis = f'Oireachtas member code {oir}' if oir else 'the seats the records hold for the person'
    return f'name, party and membership in the period ({basis}); {how}'


# ---------------------------------------------------------------- stage-3 groups -> tenures
def segments(facts):
    """A group's facts -> tenures: each dated start opens one; a year-end list before any start opens one in
    post by its date; lists a year or more apart part; an end closes the latest that began before it."""
    rows = []
    for f in facts:
        if f['confidence'] == 'low':
            continue
        rows.append((clean_date(f['start']), clean_date(f['end']), clean_date(f['as_at']), f))
    segs = []

    def seg_for(date):
        """The tenure that began latest on or before the date."""
        best, best_first = None, ''
        for s in segs:
            first = s['start'] or (s['snaps'][0] if s['snaps'] else None) or s['end']
            if first and first <= date and first >= best_first:
                best, best_first = s, first
        return best

    for s, e, a, f in sorted(rows, key=lambda x: x[0] or 'z'):
        if s and not any(x['start'] == s for x in segs):
            segs.append({'start': s, 'snaps': [], 'end': None, 'ended': None, 'facts': [], 'acting': False})
    segs.sort(key=lambda x: x['start'])
    for s, e, a, f in sorted(rows, key=lambda x: x[2] or x[0] or x[1] or ''):
        if s:
            seg = next(x for x in segs if x['start'] == s)
        elif a:
            seg = seg_for(a)
            last = (seg['snaps'][-1] if seg and seg['snaps'] else seg['start'] if seg else None)
            if seg is None or seg['end'] or (last and days(last, a) > 400):
                seg = {'start': None, 'snaps': [], 'end': None, 'ended': None, 'facts': [], 'acting': False}
                segs.append(seg)
        else:
            seg = seg_for(e) if e else None
            if seg is None or seg['end']:
                seg = {'start': None, 'snaps': [], 'end': None, 'ended': None, 'facts': [], 'acting': False}
                segs.append(seg)
        if a and (not seg['start'] or a >= seg['start']):
            seg['snaps'].append(a)
        if e and (not seg['end'] or e > seg['end']):
            seg['end'] = e
            seg['ended'] = ended_of(f['note'])
        if 'acting' in (f['note'] or '').lower():
            seg['acting'] = True
        seg['facts'].append(f['fact_id'])
    out = []
    for seg in segs:
        snaps = sorted(seg['snaps'])
        start_by = None if seg['start'] else (snaps[0] if snaps else None)
        end = seg['end']
        if end and (seg['start'] or start_by) and nat.before(end, seg['start'] or start_by):
            end = None
        if not (seg['start'] or start_by or end):
            continue
        still = snaps[-1] if (snaps and not end and nat.before(seg['start'] or start_by, snaps[-1])) else None
        out.append({'start': seg['start'], 'startBy': start_by, 'end': end, 'ended': seg['ended'] if end else None,
                    'still': still, 'facts': seg['facts'], 'acting': seg['acting']})
    return out


def days(a, b):
    import datetime
    pa = datetime.date.fromisoformat(pad(a)) if a else None
    pb = datetime.date.fromisoformat(pad(b)) if b else None
    return (pb - pa).days if pa and pb else 0


def mos_note(facts):
    for f in facts:
        n = re.sub(r'\s+', ' ', f['note'] or '').strip()
        m = re.search(r'(?:with special responsibility for|special responsibility:|area:|responsibility:)\s*(.+)$', n, re.I)
        if m:
            area = m.group(1).strip().rstrip('.')
            return f'Minister of State with special responsibility for {area} (as the source lists it).'
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--stage3', required=True)
    ap.add_argument('--irish-parliament', required=True)
    ap.add_argument('--stage4', required=True)
    ap.add_argument('--catalogue')
    ap.add_argument('--records', required=True)
    ap.add_argument('--decisions', required=True, help='unclear-persons.csv with its decision column filled (a person id: link; "new: <name>": '
                    'register under that name; "none": take none) and its evidence column; a blank decision stays listed')
    ap.add_argument('--id-map', help="the Irish Parliament duplicates stream's id map (old id -> surviving id; owner-approved merges): "
                    'a tenure linked to a merged-away id moves to the survivor; one linked to a split id is listed, not moved')
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    if a.irish_parliament.endswith('.csv'):   # the plugin passes the extraction's facts.csv
        a.irish_parliament = os.path.dirname(a.irish_parliament)
    os.makedirs(a.report, exist_ok=True)

    rec = Records(a.records, REPO, exclude_tenure_files=(OUT_MODERN, OUT_PREUNION), keep_ids={mv['id'] for mv in MOVES})
    f3 = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(a.stage3, 'facts.csv'), encoding='utf-8-sig'))}
    f4 = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(a.stage4, 'facts.csv'), encoding='utf-8-sig'))}
    pf = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(a.stage3, 'import', 'party-facts.csv'), encoding='utf-8-sig'))}
    facts = {**f3, **f4}
    for r in csv.DictReader(open(os.path.join(a.irish_parliament, 'facts.csv'), encoding='utf-8-sig')):
        facts.setdefault(r['fact_id'], r)     # the Irish Parliament extraction's rows a SEATS row cites (w41)
    for fid, r in pf.items():
        facts.setdefault(fid, {**r, 'fname': '', 'note': r['note']})
    cite = Cite(a.catalogue, facts)
    offices_doc = json.load(open(OFFICES_FILE, encoding='utf-8'))
    have_offices = {o['id']: o for o in offices_doc['offices']}
    noncand_doc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    existing = {}  # tenure id -> (file, tenure), every file but this import's own
    held = []      # tenures of other files
    for name in sorted(os.listdir(TENURES_DIR)):
        if not name.endswith('.json') or name in (OUT_MODERN, OUT_PREUNION):
            continue
        for t in json.load(open(os.path.join(TENURES_DIR, name), encoding='utf-8'))['tenures']:
            existing[t['id']] = (name, t)
            held.append(t)
    previous = {}
    for name in (OUT_MODERN, OUT_PREUNION):
        p = os.path.join(TENURES_DIR, name)
        if os.path.exists(p):
            for t in json.load(open(p, encoding='utf-8'))['tenures']:
                previous[t['id']] = t
    decisions = load_decisions(a.decisions)
    new_offices = {o['id']: o for o in NEW_OFFICES}
    modern, preunion, report = [], [], collections.defaultdict(list)
    taken = set(existing)

    def held_overlap(t):
        return [h for h in held if h['personId'] == t['personId'] and h['officeId'] == t['officeId'] and overlaps(h, t)]

    # ---- 1. the tenures these sources refine, moved under their published ids
    moved_from = collections.defaultdict(set)
    for mv in MOVES:
        if mv['id'] in existing:
            src, t = existing[mv['id']]
            t = json.loads(json.dumps(t))
            moved_from[src].add(mv['id'])
        elif mv['id'] in previous:   # moved on an earlier run: start again from its first citations
            src, t = None, json.loads(json.dumps(previous[mv['id']]))
            t['citations'] = [c for c in t['citations'] if c not in cite(mv['facts']) and c != CONSTITUTION]   # its own, as published
        else:
            sys.exit(f"FAIL: {mv['id']} is in no tenure file")
        for k, v in mv['set'].items():
            t[k] = v
            if k in ('start', 'end'):
                t[k + 'Precision'] = precision(v)
        if t.get('start') and t.get('startBy'):
            del t['startBy']
        if t.get('end'):
            t.pop('stillInPostOn', None)
        if mv.get('note'):
            t['note'] = mv['note']
        cits = t['citations']
        t['citations'] = cits + [c for c in cite(mv['facts']) if c not in cits] + ([CONSTITUTION] if mv.get('constitution') and CONSTITUTION not in cits else [])
        ordered = {k: t[k] for k in ('id', 'personId', 'officeId', 'start', 'startPrecision', 'end', 'endPrecision', 'began', 'ended') if k in t}
        ordered.update({k: v for k, v in t.items() if k not in ordered and k != 'citations'})
        ordered['citations'] = t['citations']
        modern.append(ordered)
        report['moved'].append({'tenure': mv['id'], 'from': src or OUT_MODERN, 'changed': json.dumps(mv['set'], ensure_ascii=False)})
    moved_ids = {mv['id'] for mv in MOVES}
    held = [h for h in held if h['id'] not in moved_ids] + modern[:]
    rec.use_tenures(modern, OUT_MODERN)   # the evidence sees them as moved, on the first run as on any later one

    # ---- 2. the yearbook groups
    groups = list(csv.DictReader(open(os.path.join(a.stage3, 'import', 'office-tenures.csv'), encoding='utf-8-sig')))
    unclear = []
    built = set()   # the ids of the tenures this step builds (a later group of the same holding merges into one)
    for x in EXTRA:
        t = new_tenure(x['office'], x['person'], x.get('start'), x.get('end'), x.get('startBy'), None, x.get('began'), x.get('ended'),
                       x.get('note'), matched_by(rec, x['person'], x['how']), cite(x['facts']))
        t['id'] = tenure_id(t, taken)
        modern.append(t)
        held.append(t)
        report['groups'].append({'key': x['office'], 'person': x['person'], 'result': 'taken: ' + t['id']})
    for g in groups:
        scope = SCOPE.get(g['category'])
        if not scope:
            continue
        key = f"{g['office_key']}|{g['fact_ids'].split('; ')[0]}"
        if g['status'] != 'new':
            report['groups'].append({'key': key, 'person': g['person'], 'result': f"not taken: stage 3 found it held ({g['status']})"})
            continue
        if g['office_key'] in GROUP_SKIP:
            report['groups'].append({'key': key, 'person': g['person'], 'result': 'not taken: ' + GROUP_SKIP[g['office_key']]})
            continue
        if scope == 'frontbench':
            fo = frontbench_office(g)
            if not fo:
                report['groups'].append({'key': key, 'person': g['person'], 'result': 'not taken: no area or party'})
                continue
            new_offices.setdefault(fo['id'], fo)
            oids = [fo['id']]
        elif g['office_key'].startswith('mos:'):
            oids = ['ie-minister-of-state']
        else:
            oids = OFFICE_MAP.get(g['office_key'], [g['office_key']])
        for oid in oids:
            if oid not in have_offices and oid not in new_offices:
                sys.exit(f'FAIL: no office {oid} for {g["office_key"]}')
        gf = [facts[f] for f in g['fact_ids'].split('; ') if f in facts]
        dates = [d for f in gf for d in (clean_date(f['start']), clean_date(f['as_at']), clean_date(f['end'])) if d]
        if scope in ('cabinet', 'mos') and dates and min(dates) >= GOVERNMENT_CUTOFF:
            report['groups'].append({'key': key, 'person': g['person'], 'result': 'not taken: after 1997, the Oireachtas records\' years (ireland-governments.json)'})
            continue
        verdict, pid, cands, good, how, evidence = resolve(rec, g, gf, scope)
        if key in decisions:
            d, ev = decisions.pop(key)
            if d.lower() == 'none':
                report['groups'].append({'key': key, 'person': g['person'], 'result': 'not taken: decided none (' + (ev or 'the owner') + ')'})
                continue
            if not re.fullmatch(r'\d+', d) or not rec.person(d):
                sys.exit(f'FAIL: decision {d!r} for {key}: not a person Civgraph holds')
            verdict, pid, how = 'clear: decided', d, ev or f'the owner\'s decision on the unclear list ({d})'
            report['decided'].append({'key': key, 'person': g['person'], 'decision': d, 'evidence': how})
        if not verdict.startswith('clear'):
            unclear.append((g, key, verdict, cands, good, evidence, scope))
            continue
        for seg in segments(gf):
            first = seg['start'] or seg['startBy'] or seg['end']
            if scope in ('cabinet', 'mos') and first >= GOVERNMENT_CUTOFF:
                report['groups'].append({'key': key, 'person': g['person'], 'result': f'not taken: from {first}, the Oireachtas records\' years (ireland-governments.json)'})
                continue
            for oid in oids:
                began = 'acting' if seg['acting'] else ('elected' if oid in ELECTED else ('appointed' if seg['start'] else None))
                note = mos_note([facts[f] for f in seg['facts']]) if oid == 'ie-minister-of-state' else None
                t = new_tenure(oid, pid, seg['start'], seg['end'], seg['startBy'], seg['still'], began, seg['ended'], note,
                               matched_by(rec, pid, how), cite(seg['facts']))
                clash = held_overlap(t)
                others = [h for h in clash if h['id'] not in built]
                if others:
                    report['groups'].append({'key': key, 'person': g['person'], 'result': 'not taken: Civgraph holds it (' + ', '.join(h['id'] for h in others) + ')'})
                    continue
                if clash:
                    h = clash[0]
                    old = h['id']
                    merge_into(h, t)
                    taken.discard(old)
                    built.discard(old)
                    h['id'] = tenure_id(h, taken)
                    built.add(h['id'])
                    report['groups'].append({'key': key, 'person': g['person'], 'result': f"merged: into {h['id']} ({g['category']})"})
                    continue
                t['id'] = tenure_id(t, taken)
                built.add(t['id'])
                modern.append(t)
                held.append(t)
                report['groups'].append({'key': key, 'person': g['person'], 'result': f"taken: {t['id']} ({g['category']})"})

    # ---- 3. party leaders and events
    for p in PARTY:
        if not rec.person(p['person']):
            sys.exit(f"FAIL: person {p['person']} is not in the records build")
        t = new_tenure(p['office'], p['person'], p.get('start'), p.get('end'), p.get('startBy'), p.get('stillInPostOn'), p.get('began'),
                       p.get('ended'), p.get('note'), matched_by(rec, p['person'], 'named in the party facts of the yearbook'), cite(p['facts']))
        clash = held_overlap(t)
        if clash:
            sys.exit(f"FAIL: {p['office']} {p['person']} overlaps {', '.join(h['id'] for h in clash)}")
        t['id'] = tenure_id(t, taken)
        modern.append(t)
        held.append(t)
        report['party'].append({'fact': '; '.join(p['facts']), 'result': 'taken: ' + t['id']})
    events = []
    for e in EVENTS:
        r = pf[e['fact']]
        events.append({'id': f"{e['party']}:{e['type']}:{e['date']}", 'partyId': e['party'], 'date': e['date'], 'precision': precision(e['date']),
                       'type': e['type'], 'citations': cite([e['fact']])})
        report['party'].append({'fact': e['fact'], 'result': f"taken: party event {e['party']} {e['type']} {e['date']}"})
    for fid, why in {**PARTY_NOT, **EVENTS_NOT}.items():
        report['party'].append({'fact': fid, 'result': 'not taken: ' + why})

    # ---- 4. the Provisional Government of 1922
    for n, suffix, pid in PG_ROWS:
        fid = f'{PG_FACT}{n}'
        t = new_tenure(f'{PG}-{suffix}', pid, '1922-01-16', None, None, None, 'appointed', None, PG_NOTES.get(n),
                       matched_by(rec, pid, 'a member of the Dáil elected in 1921 and 1922, the only one of the name'), cite([fid]))
        t['id'] = tenure_id(t, taken)
        modern.append(t)
        report['pg1922'].append({'fact': fid, 'result': 'taken: ' + t['id']})

    # ---- 5. before 1801: the national offices (both extractions) and the stage-4 seats
    w38 = json.load(open(os.path.join(TENURES_DIR, 'irish-parliament.json'), encoding='utf-8'))['tenures']
    registered = [p for p in noncand_doc['persons'] if int(p['personId']) < FIRST_ID]
    known = collections.defaultdict(list)
    for name, pid in rec.con.execute('select name, person_id from person_names'):
        k = name_key(name)
        if k:
            known[k].append(str(pid))
    known_names = {}
    for k, pids in known.items():
        rows = []
        for pid in set(pids):
            p = rec.person(pid)
            if p and p['first'] and p['first'] < 1850:
                rows.append((pid, p['name'], p['first'], p['last']))
        if rows:
            known_names[k] = rows
    curated = {f for s in SEATS for f in s['facts']} | set(SEATS_NOT)
    stage4_rows = [adapt4(r) for r in f4.values() if r['fact_type'] == 'office_holding'
                   and r['fname'].startswith(('s0021121400028534', 's0021121400024901', 's0021121400034817'))
                   and r['fact_id'] not in curated]
    res = nat.build(a.irish_parliament, w38, registered, a.catalogue, known_names, extra_rows=stage4_rows)
    for s in res['skipped']:
        report['national'].append({'fact': s['fact_id'], 'result': 'not taken: ' + s['why_here']})
    held_men = []
    registrations = []   # (sort key, display, aliases, born, died, basis offices, citations, tenures)
    decided_regs, to_mine = {}, collections.defaultdict(list)
    mine_ids = {p['personId'] for p in noncand_doc['persons'] if int(p['personId']) >= FIRST_ID}
    registered_ids = {p['personId'] for p in registered}

    def ensure_offices(g, ts):
        for t in ts:
            spec = next(s for m in g for s, _, _ in m.rows if s[0] == t['officeId'])
            if t['officeId'] not in new_offices:
                named = next((s[1] for m in g for s, _, _ in m.rows if s[0] == t['officeId'] and s[1]), None) or next(
                    v[1] for v in nat.OFFICES.values() if v and v[0] == t['officeId'] and v[1])
                new_offices[t['officeId']] = office(t['officeId'], named, spec[2], spec[3])

    def decide(g):
        """A decision (by research, or the owner's) on a group of national-office rows: link it to a person
        Civgraph holds, register it under the decided name, or take none. False when there is none."""
        key = national_key(g)
        if key not in decisions:
            return False
        d, ev = decisions.pop(key)
        printed = ' | '.join(sorted({m.printed.strip() for m in g}))
        report['decided'].append({'key': key, 'person': printed, 'decision': d, 'evidence': ev})
        if d.lower() == 'none':
            for m in g:
                for spec, r, _ in m.rows:
                    report['national'].append({'fact': r['fact_id'], 'result': 'not taken: decided none (' + (ev or 'the owner') + ')'})
            return True
        if d.lower().startswith('new:'):
            name = d.split(':', 1)[1].strip()
            ts = nat.tenures_of(g, None)
            ensure_offices(g, ts)
            reg = decided_regs.setdefault(name, {'display': name, 'aliases': {name}, 'born': None, 'died': None, 'tenures': [],
                                                 'evidence': 'new person: ' + ev})
            # the printed names, less a forename the extraction inferred that the decided name does not bear
            words = set(re.findall(r'[a-z]+', fold(name)))
            reg['aliases'] |= {m.display for m in g if len(m.display.split()) < 2 or nat.TITLE_RE.match(fold(m.display))
                               or re.findall(r'[a-z]+', fold(m.display))[0] in words}
            reg['tenures'] += ts
            return True
        if not re.fullmatch(r'\d+', d) or not (d in registered_ids or d in mine_ids or rec.person(d)):
            sys.exit(f'FAIL: decision {d!r} for {key}: not a person Civgraph holds')
        ts = nat.tenures_of(g, d)
        ensure_offices(g, ts)
        for t in ts:
            t['personId'], t['matchedBy'] = d, ev
        if d in mine_ids:
            to_mine[d] += ts        # joined to this import's own registration below
        else:
            for t in ts:
                t['id'] = tenure_id(t, taken)
                preunion.append(t)
        report['links'].append({'person': d, 'printed': printed, 'evidence': ev})
        return True

    for g, clash in res['held']:
        if decide(g):
            continue
        why ='; '.join(clash) if any(not c[:1].isdigit() for c in clash) else 'a person Civgraph holds may be this man: ' + '; '.join(clash)
        held_men.append((g, why, [c.split(' ')[0] for c in clash if c[:1].isdigit()]))
        for m in g:
            for spec, r, _ in m.rows:
                report['national'].append({'fact': r['fact_id'], 'result': 'held for the owner: ' + why})
    for g in res['groups']:
        if decide(g):
            continue
        link = next((m.link for m in g if m.link), None)
        ts = nat.tenures_of(g, link[0] if link else None)
        if not ts:
            continue
        ensure_offices(g, ts)
        if link:
            for t in ts:
                t['matchedBy'] = link[1]
                t['id'] = tenure_id(t, taken)
                preunion.append(t)
            report['links'].append({'person': link[0], 'printed': ' | '.join(sorted({m.printed for m in g})), 'evidence': link[1]})
        elif not any(m.key or re.match(r'^[A-Za-z]+,\s', m.display) for m in g):
            # the w38 rule: a peer named only by his title is not loaded (the title passes from holder to holder);
            # nor a man the articles give no forename
            why = ('a peer named only by his title (not loaded, as the Irish Parliament import of 3 Dec 2026)'
                   if any(nat.TITLE_RE.match(fold(m.display)) for m in g) else 'printed by surname only')
            held_men.append((g, why, []))
            for m in g:
                for spec, r, _ in m.rows:
                    report['national'].append({'fact': r['fact_id'], 'result': 'held for the owner: ' + why})
        else:
            by_name = sorted(g, key=lambda m: (m.key is None, -len(m.display)))
            display = by_name[0].display
            born = next((m.born for m in g if m.born), None)
            died = next((m.died for m in g if m.died), None)
            first = min((t['start'] or t.get('startBy') or t['end'] for t in ts))
            registrations.append({'display': display, 'aliases': sorted({m.display for m in g} | {display}), 'born': born, 'died': died,
                                  'tenures': ts, 'first': first,
                                  'evidence': 'new person: ' + ('; '.join(sorted({why for x, _, why in res['joins'] if any(x is m for m in g)}))
                                                                or 'one article names him')})
    # the stage-4 seats and Speakers
    union = union_members(rec.con)
    for s in SEATS:
        oid = s.get('office') or 'irish-commons-' + slug(s['seat'])
        if 'office' not in s and oid not in new_offices:
            new_offices[oid] = office(oid, f"Member for {constituency_display(s['seat'])} (Irish House of Commons)", 'irish-house-of-commons', 'member', end='1800-12-31')
        t = new_tenure(oid, None, s.get('start'), s.get('end'), s.get('startBy'), s.get('stillInPostOn'),
                       s.get('began') or ('elected' if s.get('start') else None), s.get('ended'), s.get('note'), None, cite(s['facts']))
        if 'decided' in s:      # a man a decision registers (owner question 6): joined to his registration
            if s['decided'] not in decided_regs:
                sys.exit(f"FAIL: no decision registers {s['decided']!r} (facts {', '.join(s['facts'])}): --decisions is not the filled list")
            t['matchedBy'] = s['evidence']
            decided_regs[s['decided']]['tenures'].append(t)
            continue
        if 'with' in s:         # joined to the registration an earlier row of the same article makes (w41)
            hosts = [r for r in registrations if r['display'] == s['with']]
            if len(hosts) != 1:
                sys.exit(f"FAIL: {s['with']}: {len(hosts)} registrations of that name to join")
            t['matchedBy'] = s['evidence']
            hosts[0]['tenures'].append(t)
            continue
        if 'person' in s:
            t['personId'], t['matchedBy'] = s['person'], s['evidence']
        elif 'union' in s:
            k = name_key(s['union'])
            hits = sorted({pid for pid, name in union.get("County Queen's County", []) if name_key(name) == k})
            if len(hits) != 1:
                sys.exit(f"FAIL: {s['union']}: {len(hits)} Union members of Queen's County of that name")
            t['personId'] = hits[0]
            t['matchedBy'] = "member for Queen's County at the Union: Civgraph files him for that seat on 1 January 1801"
            report['links'].append({'person': hits[0], 'printed': s['union'], 'evidence': t['matchedBy']})
        if t['personId']:
            t['id'] = tenure_id(t, taken)
            preunion.append(t)
        else:
            registrations.append({'display': s['new'], 'aliases': sorted({s['new'], *s.get('aliases', [])}),
                                  'born': s.get('born'), 'died': s.get('died'),
                                  'tenures': [t], 'first': s.get('start') or s.get('startBy'),
                                  'evidence': 'new person: the article names him in the seat'})
    for fid, why in SEATS_NOT.items():
        report['national'].append({'fact': fid, 'result': 'not taken: ' + why})

    # ---- 6. registrations: one id per person from run to run
    mine = {p['personId']: p for p in noncand_doc['persons'] if int(p['personId']) >= FIRST_ID}
    by_sig, by_fact = {}, {}
    for pid, p in mine.items():
        by_sig.setdefault((p['key'], p['basis'][0]), []).append(pid)
        for c in p.get('citations') or []:
            if c.get('fact'):
                by_fact.setdefault(c['fact'], pid)
    for r in decided_regs.values():
        r['aliases'] = sorted(r['aliases'])
        r['first'] = min((t['start'] or t.get('startBy') or t['end'] or '' for t in r['tenures']), default=None)
        registrations.append(r)
    reg_list = []
    nxt = max([FIRST_ID - 1] + [int(x) for x in mine]) + 1
    registrations.append({'display': 'Peter Mandelson', 'aliases': ['Peter Mandelson'], 'born': None, 'died': None, 'first': '2000-02-04',
                          'tenures': [new_tenure('secretary-of-state-ni', None, None, None, '2000-02-04', None, None, None, None, None, cite(['07907180108406647#117']))],
                          'evidence': 'new person: not a candidate Civgraph holds, nor registered'})
    registrations.sort(key=lambda r: (fold(r['display']), r['first'] or '', r['tenures'][0]['officeId']))
    used = set()
    for r in registrations:
        key = fold(r['display'])
        basis = sorted({t['officeId'] for t in r['tenures']})
        sig = (key, basis[0])
        pid = next((x for x in by_sig.get(sig, []) if x not in used), None)
        if pid is None:   # renamed by a decision: the id that cited the same facts (ids are published once built)
            pid = next((by_fact[c['fact']] for t in r['tenures'] for c in t['citations']
                        if c.get('fact') in by_fact and by_fact[c['fact']] not in used), None)
        if pid is None:
            pid = str(nxt)
            nxt += 1
        used.add(pid)
        for t in r['tenures']:
            t['personId'] = pid
            t['matchedBy'] = t.get('matchedBy') or r['evidence']
        for t in to_mine.pop(pid, []):     # rows a decision joined to this registration keep their own evidence
            r['tenures'].append(t)
        basis = sorted({t['officeId'] for t in r['tenures']})
        cits = []
        for t in r['tenures']:
            t['id'] = tenure_id(t, taken)
            (modern if t['officeId'] == 'secretary-of-state-ni' else preunion).append(t)
            cits += [c for c in t['citations'] if c not in cits]
        p = {'personId': pid, 'key': key, 'displayName': r['display'], 'aliases': r['aliases'], 'officialPersonIds': [], 'basis': basis, 'citations': cits}
        if r['born']:
            p['born'] = r['born']
        if r['died']:
            p['died'] = r['died']
        if r['born'] or r['died']:
            p['lifeSource'] = 'the cited sources'
        if pid in LIFE:         # a death an article gives (w41), cited to its page
            fid, died = LIFE[pid]
            p['died'], p['lifeSource'] = died, 'the cited sources'
            p['citations'] += [c for c in cite([fid]) if (c['title'], c.get('page')) not in {(x['title'], x.get('page')) for x in p['citations']}]
        reg_list.append(p)
        report['new persons'].append({'person': pid, 'name': r['display'], 'aliases': ' | '.join(r['aliases']), 'offices': ', '.join(basis),
                                      'first': r['first']})
    if nxt > 999999:
        sys.exit('FAIL: the registered id block is full')
    if to_mine:
        sys.exit(f'FAIL: decisions link to registered ids this run does not register: {sorted(to_mine)}')
    if decisions:
        sys.exit(f'FAIL: decisions for groups this run does not have: {sorted(decisions)}')

    # ---- 7. the owner's list of unclear matches
    out_rows = []
    for g, key, verdict, cands, good, evidence, scope in unclear:
        out_rows.append({'part': 'A (stage 3 named several ids)' if verdict.startswith('unclear: several candidate ids') else 'B (no single person found)',
                         'category': g['category'], 'office (stage-3 key)': g['office_key'], 'person as printed': g['person'], 'party': g['party'],
                         'years in source': '-'.join(str(y) for y in (nat.year(clean_date(f.get('start') or f.get('as_at') or f.get('end'))) for f in [facts[x] for x in g['fact_ids'].split('; ')][:1])),
                         'sources (pages)': g['sources'], 'candidate ids': ';'.join(cands), 'why not imported': verdict,
                         'evidence points to (suggestion only)': good[0] if len(good) == 1 else '',
                         'evidence for each candidate': ' || '.join(evidence), 'decision (person id, or "none")': '', 'group key': key})
    for g, why, cands in held_men:
        rows = [(spec, r) for m in g for spec, r, _ in m.rows]
        ys = sorted(y for _, r in rows for y in (nat.year(clean_date(r['start'])), nat.year(clean_date(r['end'])), nat.year(clean_date(r['in_post']))) if y)
        out_rows.append({'part': 'D (pre-1801 peer named only by title)' if why.startswith('a peer named only') else 'C (pre-1801 office holder Civgraph may hold)',
                         'category': 'Irish national office',
                         'office (stage-3 key)': '; '.join(sorted({spec[0] for spec, _ in rows})),
                         'person as printed': ' | '.join(sorted({m.printed.strip() for m in g})), 'party': '',
                         'years in source': f'{ys[0]}-{ys[-1]}' if ys else '',
                         'sources (pages)': '; '.join(sorted({f"{r['fname'].rsplit('.pdf', 1)[0]} p. {r['page']}" for _, r in rows})),
                         'candidate ids': ';'.join(sorted(set(cands))), 'why not imported': why,
                         'evidence points to (suggestion only)': '', 'evidence for each candidate': '',
                         'decision (person id, or "none")': '', 'group key': '; '.join(sorted(r['fact_id'] for _, r in rows))})
    out_rows.sort(key=lambda r: (r['part'], r['category'], r['office (stage-3 key)'], r['person as printed']))
    write_csv(os.path.join(a.report, 'unclear-persons.csv'), out_rows)
    for name, rows in report.items():
        write_csv(os.path.join(a.report, f"{name.replace(' ', '-')}.csv"), rows)

    # ---- 8. the owner's merges among the Irish Parliament persons (w40-ip-duplicates): survivors' ids
    remapped, unmapped_split = remap_ids(a.id_map, modern + preunion, taken)
    for t, old in remapped:
        report['remapped'].append({'tenure': t['id'], 'old person': old, 'surviving person': t['personId']})
    for t in modern + preunion:     # a later person merge that re-keyed a tenure says so in its own words: they stand
        was = previous.get(t['id'], {}).get('matchedBy') or ''
        if was.startswith(f"joined to {t['personId']}, the same man"):
            t['matchedBy'] = was
    for t, old, news in unmapped_split:
        report['remap-needed'].append({'tenure': t['id'], 'person (split)': old, 'split into': ';'.join(news)})
    for name in ('remapped', 'remap-needed'):
        write_csv(os.path.join(a.report, f'{name}.csv'), report.get(name, []))

    # ---- 9. write
    modern = sorted((canonical(t) for t in modern), key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '', t['id']))
    preunion = sorted((canonical(t) for t in preunion), key=lambda t: (t['officeId'], t['start'] or t.get('startBy') or t['end'] or '', t['id']))
    used_offices = {t['officeId'] for t in modern + preunion}
    others_use = {t['officeId'] for _, t in existing.values() if t['id'] not in moved_ids}
    mine = {oid for oid in new_offices if oid not in others_use}   # an office another file's tenures use stays that file's
    add_offices = [o for oid, o in sorted(new_offices.items()) if oid in mine and oid in used_offices]
    missing = sorted(o for o in used_offices if o not in have_offices and o not in mine)
    if missing:
        sys.exit('FAIL: offices neither held nor defined here: ' + ', '.join(missing))
    counts = collections.Counter(t['officeId'].split('-')[0] if not t['officeId'].startswith('irish-commons-') else 'irish-commons' for t in modern + preunion)
    print(f'journal-articles.json {len(modern)} tenures ({len(MOVES)} moved); irish-parliament-offices.json {len(preunion)}; '
          f'{len(reg_list)} new persons; {len(add_offices)} new offices; {len(events)} party events; {len(out_rows)} unclear for the owner')
    print('  by office family:', ', '.join(f'{k} {v}' for k, v in counts.most_common()))
    if not a.write:
        return 0
    for name, ids in moved_from.items():
        path = os.path.join(TENURES_DIR, name)
        doc = json.load(open(path, encoding='utf-8'))
        doc['tenures'] = [t for t in doc['tenures'] if t['id'] not in ids]
        dump(path, doc)
    dump(os.path.join(TENURES_DIR, OUT_MODERN), {'schemaVersion': 1, 'description': MODERN_DESCRIPTION, 'tenures': modern})
    dump(os.path.join(TENURES_DIR, OUT_PREUNION), {'schemaVersion': 1, 'description': PREUNION_DESCRIPTION, 'tenures': preunion})
    ours_inst = {i['id'] for i in INSTITUTIONS}
    offices_doc['institutions'] = in_place(offices_doc['institutions'], ours_inst, INSTITUTIONS)
    offices_doc['offices'] = in_place(offices_doc['offices'], mine, add_offices)
    dump(OFFICES_FILE, offices_doc)
    noncand_doc['persons'] = [p for p in noncand_doc['persons'] if int(p['personId']) < FIRST_ID] + sorted(reg_list, key=lambda p: int(p['personId']))
    dump(NONCAND_FILE, noncand_doc)
    ev = json.load(open(EVENTS_FILE, encoding='utf-8'))
    ours_ev = {e['id'] for e in events}
    ev['events'] = sorted([e for e in ev['events'] if e['id'] not in ours_ev] + events, key=lambda e: (e['partyId'], e['date'], e['id']))
    dump(EVENTS_FILE, ev)
    return 0


def in_place(held, ours, rows):
    """The held list with this import's rows (ids `ours`) rewritten: a row keeps the place it has, a new one goes to
    the end, one no longer made goes. A later import's rows so stay where they are, whichever step ran last."""
    by_id = {r['id']: r for r in rows}
    out = [by_id.pop(h['id'], None) if h['id'] in ours else h for h in held]
    return [h for h in out if h is not None] + list(by_id.values())


def union_members(con):
    """The members Civgraph files for each Irish seat of the UK House of Commons on 1 January 1801, by the
    Irish Parliament import's seat name (its resolver reads Westminster's "King's County" and "Queen's
    County" since 5 Dec 2026; the work-around this function carried for them is gone)."""
    out = collections.defaultdict(list)
    q = ("select c.person_id, c.name, ct.name from candidacies c join contests ct on ct.election_key = c.election_key and ct.seq = c.contest_seq "
         "where c.elected = 1 and c.election_key = 'house-of-commons-of-the-united-kingdom__1801-01-01'")
    for pid, name, seat in con.execute(q):
        canon, _ = resolve_constituency(seat)
        if canon and pid:
            out[canon].append((str(pid), name))
    return out


def adapt4(r):
    """A stage-4 office row in the shape of the Irish Parliament extraction's rows."""
    note = r['note'] or ''
    ended = 'dismissed' if re.search(r'^Dismiss|dismissed', note) and r['end'] else ''
    return {'fact_id': r['fact_id'], 'fname': r['fname'], 'person': r['person'], 'office': r['office'], 'start': r['start'], 'end': r['end'],
            'in_post': r['as_at'], 'began': '', 'ended': ended, 'confidence': r['confidence'], 'page': r['page'],
            'citation': r['citation'], 'doi': r['doi'], 'note': note}


ORDER = ('id', 'personId', 'officeId', 'start', 'startPrecision', 'end', 'endPrecision', 'began', 'ended', 'startBy', 'stillInPostOn',
         'predecessor', 'successor', 'contest', 'note', 'matchedBy', 'citations')


def load_decisions(path):
    """The filled list of unclear matches -> {group key: (decision, evidence)}. The decision column is the
    owner's list's 'decision (person id, or "none")' (or 'decision'): a person id, 'none', or, for a pre-1801
    national office holder, 'new: <name>' (register him under that name). The evidence column ('decision
    evidence', or 'evidence') becomes the tenures' matchedBy; rows with no decision are left unclear."""
    out = {}
    if not os.path.exists(path):
        sys.exit(f'FAIL: --decisions: no such file: {path}')
    for r in csv.DictReader(open(path, encoding='utf-8-sig')):
        d = (r.get('decision (person id, or "none")') or r.get('decision') or '').strip()
        if d:
            out[r['group key']] = (d, (r.get('decision evidence') or r.get('evidence') or '').strip())
    return out


def national_key(group):
    """The key of a group of national-office rows on the unclear list: its fact ids, sorted and joined."""
    return '; '.join(sorted(r['fact_id'] for m in group for _, r, _ in m.rows))


def remap_ids(path, tenures, taken):
    """-> (moved [(tenure, old id)], split [(tenure, old id, new ids)]). The map is a CSV with an old-id column
    and a surviving-id column (header names containing 'old' and 'surviv' or 'new'), and an action column whose
    redirect rows (merges, links to an existing person) change a person id; an old id with more than one
    surviving id is a split, which needs the owner's assignment of each tenure."""
    if not path or not os.path.exists(path):
        return [], []
    rows = list(csv.DictReader(open(path, encoding='utf-8-sig')))
    if not rows:
        return [], []
    cols = list(rows[0])
    old_col = next(c for c in cols if 'old' in c.lower())
    new_col = next(c for c in cols if c != old_col and ('surviv' in c.lower() or 'new' in c.lower()))
    action_col = next((c for c in cols if c.lower() == 'action'), None)
    to = collections.defaultdict(set)
    for r in rows:
        if action_col and 'redirect' not in r[action_col] and 'split' not in r[action_col]:
            continue   # a tenure move, a date or seat fix, a row left for the owner: not a change of person id
        if r[old_col].strip() and r[new_col].strip() and r[old_col].strip() != r[new_col].strip():
            to[r[old_col].strip()].add(r[new_col].strip())
    moved, split = [], []
    for t in tenures:
        for field in ('predecessor', 'successor'):
            if t.get(field) in to and len(to[t[field]]) == 1:
                t[field] = next(iter(to[t[field]]))
        old = t['personId']
        if old not in to:
            continue
        if len(to[old]) > 1:
            split.append((t, old, sorted(to[old])))
            continue
        t['personId'] = next(iter(to[old]))
        t['id'] = tenure_id(t, taken)
        moved.append((t, old))
    return moved, split


def canonical(t):
    extra = [k for k in t if k not in ORDER]
    if extra:
        sys.exit(f"FAIL: {t['id']} has fields the schema does not know: {extra}")
    return {k: t[k] for k in ORDER if k in t}


def write_csv(path, rows):
    cols = list(rows[0].keys()) if rows else ['none']
    with open(path, 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, cols)
        w.writeheader()
        w.writerows(rows)


MODERN_DESCRIPTION = (
    'Tenures from journal articles the owner holds (owner approvals of 4 December 2026): the Irish governments of 1988-97 '
    '(the Ministers, the Ministers of State with their responsibility in the note, the Government Chief Whip and the chairs of '
    'the Houses), the opposition front benches, the Northern Ireland Executive of 1999-2000, the party leaders, and the '
    'Provisional Government of Ireland of January 1922, from the Irish Political Studies and European Journal of Political '
    'Research data yearbooks and McColgan (Irish Historical Studies 20, 1977). A tenure another source gave first and these '
    'refine keeps its id and its citations. A year-end list shows a person in post by that day (startBy) and still in post on '
    'a later one (stillInPostOn), not when the tenure began or ended. Facts only, each cited to the article and page. Written '
    'by scripts/ingest/facts/import_journal_offices.py. Schema: data/schemas/tenures.schema.json.')
PREUNION_DESCRIPTION = (
    'The national offices of the Kingdom of Ireland before 1801 (the viceroys, the Lords Justices, the Lord Chancellor, the law '
    'officers, the judges, the revenue and exchequer officers, the Privy Council of Ireland) and seats and Speakers of the '
    'Irish House of Commons, from the journal articles on the Parliament of Ireland (Parliamentary History, Irish Historical '
    'Studies and others) that the Irish Parliament import (irish-parliament.json) left aside. A person is joined to the one '
    'Civgraph holds on evidence, or registered. Facts only, each cited to the article and page. Written by '
    'scripts/ingest/facts/import_journal_offices.py. Schema: data/schemas/tenures.schema.json.')

if __name__ == '__main__':
    sys.exit(main())
