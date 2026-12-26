#!/usr/bin/env python3
"""Party facts from the journal articles the owner holds privately (owner's go of 12 Dec 2026, re-using the
journal-offices source class approved 3-5 Dec 2026): facts only, each cited to its author, title, journal,
volume, issue, year, page and DOI; no text of an article is held.

Inputs (staged extractions, outside the repository), the party_fact rows of:
  --stage2   journal-articles-catalogue/stage2 (facts.csv, comparison.csv): Coakley's minor parties (IPS 25, 2010),
             the 1998-2000 Irish political data and other articles
  --stage3   journal-articles-catalogue/stage3 (facts.csv, comparison.csv): the Irish political data yearbooks and the
             EJPR Political Data Yearbook, 1988-2020
  --stage4   journal-articles-catalogue/stage4 (facts.csv, comparison.csv): the OCR'd articles
  --catalogue  the articles' catalogue (catalogue.sqlite), for DOIs
  --records    a records build (its SQLite file): the persons a tenure or an affiliation names
  --report     where the list of every fact and what became of it is written, with the conflicts for the owner

Writes (with --write), after the 'journal-offices' step (whose party facts it leaves as that step took them):
  data/elections/parties/party-events.json     new dated events (founded, renamed, merged-into, registered ...);
      an event Civgraph holds that a fact agrees with gains the article as a citation
  data/elections/parties/party_registry.json   the parties Browse holds as a label only, that an event needs
  data/offices/offices.json                    the leader offices of four parties (and their institutions)
  data/offices/tenures/journal-parties.json    new party-leader tenures; a tenure Civgraph holds that a fact
      agrees with gains the citation, and an open tenure a successor's start closes gains its end
  data/elections/persons/affiliations.json     defections, expulsions and whips of named members

Each fact is decided below by hand (EVENTS, TENURES, AGREE, AFFILIATIONS, CONFLICTS, OUT); a fact no table
names is out of scope, for the reason rule_out() gives. A conflict with a held fact is never written: it is
listed for the owner with both citations, unless research settled it (w55-parties, 15 Dec 2026: WEB, RESEARCHED_TENURES,
RESEARCHED_NEW_TENURES, RESOLVED; a held date changes only where two independent sources agree, each source cited
with a 'w55:' key). Re-running is idempotent: this import's citations are taken off
every record first, a record left with none was its own, and then everything is applied again.
"""
import argparse
import collections
import csv
import json
import os
import re
import runpy
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_irish_parliament import Citations, fold, precision  # noqa: E402
from journal_offices_evidence import Records  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
EVENTS_FILE = os.path.join(REPO, 'data', 'elections', 'parties', 'party-events.json')
REGISTRY_FILE = os.path.join(REPO, 'data', 'elections', 'parties', 'party_registry.json')
LINEAGE_FILE = os.path.join(REPO, 'data', 'elections', 'parties', 'party-lineage.json')
OFFICES_FILE = os.path.join(REPO, 'data', 'offices', 'offices.json')
TENURES_DIR = os.path.join(REPO, 'data', 'offices', 'tenures')
AFFIL_FILE = os.path.join(REPO, 'data', 'elections', 'persons', 'affiliations.json')
OUT_TENURES = 'journal-parties.json'
LATER_STEP_TENURES = {'journal-stage5.json'}   # written by journal-stage5-offices, which runs after this step

C = '07907184.2010.518695#'     # Coakley, 'The Rise and Fall of Minor Parties in Ireland', IPS 25(4) (2010), appendix
LAB = 'irish-labour'

# ---------------------------------------------------------------- party events
# (party, type, date, [facts], extra fields). An event whose id Civgraph holds gains the citations (an
# agreement); a new one is added. A fact less precise than a held event is its own event at its own
# precision (the party page folds the two: build-party-profiles.mjs), never a citation of the finer one.
EVENTS = [
    ('ailtiri-na-haiseirghe', 'founded', '1942-04', [C + '1'], {}),
    ('solidarity-pbp', 'renamed', '2017-03-27', ['2047-8852.12228#24'],
     {'name': 'Solidarity–People Before Profit', 'formerName': 'Anti-Austerity Alliance–People Before Profit'}),
    ('aontacht-eireann', 'founded', '1971-09', [C + '3'], {}),
    ('aontacht-eireann', 'registered', '1971-11-02', [C + '4'], {}),
    ('clann-na-poblachta', 'founded', '1946-07', [C + '25'], {}),
    ('clann-na-poblachta', 'registered', '1963-12-14', [C + '27'], {}),
    ('clann-na-poblachta', 'dissolved', '1965-07', [C + '27'], {}),
    ('clann-na-talmhan', 'founded', '1939', [C + '29'], {}),
    ('clann-na-talmhan', 'registered', '1963-12-14', [C + '30'], {}),
    ('clann-eireann', 'founded', '1926-01', [C + '23'], {'name': "People's Party"}),
    ('communist-party-of-ireland', 'earlier-founding', '1921-09', [C + '32'], {}),
    ('communist-party-of-ireland', 'earlier-founding', '1933-06', [C + '34'], {}),
    ('communist-party-of-ireland', 'reunited', '1970-03', [C + '36'], {}),
    ('communist-party-of-ireland', 'registered', '1975-12-16', [C + '38'], {}),
    ('irish-workers-party', 'renamed', '1962-03', [C + '35'], {'name': "Irish Workers' Party", 'formerName': "Irish Workers' League"}),
    ('coras-na-poblachta', 'founded', '1940-03', [C + '40'], {}),
    # Democratic Left: founded as New Agenda by members who left the Workers' Party (held as split-from Feb 1992)
    ('democratic-left', 'split-from', '1992-02', [C + '42'], {}),
    ('democratic-left', 'founded', '1992', ['07907180008406619#51', '07907184.2010.518702#63'], {}),
    ('democratic-left', 'renamed', '1992-03', [C + '43'], {'name': 'Democratic Left', 'formerName': 'New Agenda'}),
    ('democratic-left', 'registered', '1992-05-08', [C + '44'], {}),
    ('democratic-left', 'convention', '1998-12-12', ['07907189908406609#235'],
     {'relatedParties': [{'partyId': LAB, 'relation': 'joint conference with'}],
      'note': 'Special conference, held jointly with the Labour Party, that approved the merger.'}),
    ('democratic-left', 'convention', '1998-12', [C + '44', 'j.1475-6765.1999.tb00720.x#1'],
     {'relatedParties': [{'partyId': LAB, 'relation': 'joint conference with'}]}),
    ('democratic-left', 'merged-into', '1999-01', ['01402380512331341171#29', '07907184.2010.518702#64'], {}),
    ('democratic-left', 'merged-into', '1999', ['07907180008406619#50', 'j.1475-6765.1999.tb00720.x#2', 'a%3A1010999631180#1'],
     {'relatedParties': [{'partyId': LAB, 'relation': 'merged into'}]}),
    ('democratic-left', 'merged-into', '1999-01-23', ['07907180008406628#74'], {'relatedParties': [{'partyId': LAB, 'relation': 'merged into'}]}),
    ('democratic-socialist', 'founded', '1981-10', [C + '46'], {}),
    ('democratic-socialist', 'registered', '1982-04-20', [C + '47'], {}),
    # agreed in April 1990 (Coakley's month), in effect on May Day (w55-parties research: two sources)
    ('democratic-socialist', 'merged-into', '1990-05-01', ['07907184.2010.518702#61'],
     {'relatedParties': [{'partyId': LAB, 'relation': 'merged into'}], 'web': ['w55:it-1997-09-27']}),
    ('green-ie', 'founded', '1981-12', [C + '54'], {'name': 'Ecology Party of Ireland'}),
    ('green-ie', 'renamed', '1983', [C + '55'], {'name': 'Green Alliance / Comhaontas Glas', 'formerName': 'Ecology Party of Ireland'}),
    ('green-ie', 'registered', '1984-04-12', [C + '57'], {}),
    ('green-ie', 'renamed', '1987', [C + '56'], {'name': 'Green Party', 'formerName': 'Green Alliance / Comhaontas Glas'}),
    ('irsp', 'founded', '1974-12', [C + '69'], {}),
    ('irsp', 'registered', '1975-05-22', [C + '70'], {}),
    ('irish-unionist-alliance', 'founded', '1885-05', ['s002112140002770x#2'], {'name': 'Irish Loyal and Patriotic Union'}),
    ('libertas', 'founded', '2009-04', [C + '71'], {}),
    ('libertas', 'registered', '2009-04-29', [C + '73'], {}),
    ('national-centre-party', 'founded', '1933-01', [C + '80'], {}),
    ('national-centre-party', 'merged-into', '1933-09', [C + '81'], {'relatedParties': [{'partyId': 'fine-gael', 'relation': 'merged into'}]}),
    ('national-labour', 'split-from', '1944-01', [C + '91'], {'relatedParties': [{'partyId': LAB, 'relation': 'split from'}]}),
    ('national-labour', 'merged-into', '1950-06', [C + '92'], {'relatedParties': [{'partyId': LAB, 'relation': 'merged into'}]}),
    # Captain William Redmond's National League (Browse's national-league: the National League Party of 1926-31)
    ('national-league', 'founded', '1926-08', [C + '65'], {}),
    ('national-league', 'dissolved', '1931', [C + '67'], {}),
    ('national-party-1995', 'registered', '1997-03-11', [C + '17'], {}),
    ('comhar-criostai-christian-solidarity', 'founded', '1991-04', [C + '18'], {'name': 'Christian Principles Party'}),
    ('comhar-criostai-christian-solidarity', 'renamed', '1992-10', [C + '19'], {'name': 'Christian Centrist Party', 'formerName': 'Christian Principles Party'}),
    ('comhar-criostai-christian-solidarity', 'renamed', '1992-10-23', ['07907189308406519#102'],
     {'name': 'Christian Centrist Party', 'formerName': 'Christian Principles Party'}),
    ('comhar-criostai-christian-solidarity', 'registered', '1992-10', ['j.1475-6765.1993.tb00398.x#43'], {}),
    ('comhar-criostai-christian-solidarity', 'registered', '1992-10-29', [C + '21'], {}),
    ('comhar-criostai-christian-solidarity', 'renamed', '1994-10', [C + '20'],
     {'name': 'Comhar Críostaí–Christian Solidarity Party', 'formerName': 'Christian Centrist Party'}),
    ('natural-law-party', 'registered', '1994-05-04', [C + '97'], {}),
    ('pbp', 'founded', '2005', [C + '98'], {}),
    ('pbp', 'registered', '2007-07-10', [C + '98'], {}),
    ('progressive-democrats', 'founded', '1985-12', [C + '100'], {}),
    ('progressive-democrats', 'founded', '1985', ['07907188608406428#94'], {}),
    ('progressive-democrats', 'registered', '1986-03-25', [C + '103'], {}),
    ('progressive-democrats', 'meeting', '2008-11', [C + '103', 'j.1475-6765.2009.01860.x#12'],
     {'note': 'The national executive voted to begin winding up the party.'}),
    ('progressive-democrats', 'dissolved', '2009-12-11', ['j.1475-6765.2010.01957.x#1'], {}),
    ('renua', 'launched', '2015-01', ['2047-8852.12127#2'], {'name': 'Reboot Ireland'}),
    ('renua', 'renamed', '2015-03', ['2047-8852.12127#3'], {'name': 'Renua Ireland', 'formerName': 'Reboot Ireland'}),
    ('republican-sinn-fein', 'founded', '1986', [C + '110'], {}),
    ('sinn-fein', 'founded', '1905', ['s0021121400113495#5'], {}),
    ('sinn-fein', 'registered', '1987-01-21', [C + '111'], {}),
    # Browse's 'socialist' is the Socialist Party in the Republic (Joe Higgins); 'socialist-party' its Northern
    # candidates (one organisation: for the owner)
    ('socialist', 'founded', '1996-10', [C + '125'], {}),
    ('socialist', 'registered', '1997-02-18', [C + '126'], {}),
    ('socialist-workers', 'founded', '1971', [C + '128'], {'name': "Socialist Workers' Movement"}),
    ('socialist-workers', 'renamed', '1995', [C + '128'], {'name': "Socialist Workers' Party", 'formerName': "Socialist Workers' Movement"}),
    ('socialist-workers', 'registered', '1997-03-11', [C + '129'], {}),
    ('ukup', 'split', '1998', ['07907189908406609#78'], {}),
    ('united-unionist-coalition', 'founded', '1998', ['00344899808523026#62'], {}),
    ('workers-party', 'split-from', '1970-01', [C + '113'], {'relatedParties': [{'partyId': 'sinn-fein', 'relation': 'split from'}]}),
    ('workers-party', 'renamed', '1977', [C + '114'], {'name': "Sinn Féin The Workers' Party"}),
    ('workers-party', 'renamed', '1982', [C + '115'], {'name': "Workers' Party", 'formerName': "Sinn Féin The Workers' Party"}),
    ('workers-party', 'convention', '1992-02-15', ['07907189308406519#100'],
     {'note': 'Special conference; the motion to reconstitute the party did not win the two-thirds majority it needed.'}),
    ('workers-party', 'split', '1992-02-22', ['07907189308406519#95'], {}),
    ('workers-party', 'split', '1992', [C + '116'], {}),
    ('fine-gael', 'founded', '1933', ['07907184.2010.518702#57'], {}),
    # parties Browse holds as a label only (NEW_PARTIES)
    ('irish-national-league', 'founded', '1882-10-17', ['s0021121400026821#1'], {}),
    ('socialist-labour-party', 'founded', '1977-10', [C + '119'], {}),
    ('socialist-labour-party', 'registered', '1978-12-18', [C + '120'], {}),
    ('socialist-labour-party', 'dissolved', '1982-08', [C + '120'], {}),
    ('monetary-reform-party', 'dissolved', '1952', [C + '75'], {}),
    ('national-progressive-democrat', 'founded', '1958-05', [C + '94'], {}),
    ('national-progressive-democrat', 'merged-into', '1963-11', [C + '95'], {'relatedParties': [{'partyId': LAB, 'relation': 'merged into'}]}),
    ('community-democrats-of-ireland', 'registered', '1979-05-03', [C + '39'], {}),
    # the agrarian party of 1922-23 (its four 1923 candidates labelled by source-checked fixes, batch w55-parties-2026-12-15)
    ('national-democratic-party-1923', 'founded', '1922-04', [C + '83'], {'name': 'Land League of Unpurchased Tenants'}),
    ('national-democratic-party-1923', 'renamed', '1923-07', [C + '83'],
     {'name': 'National Democratic Party', 'formerName': 'Land League of Unpurchased Tenants'}),
]

# parties Browse lists under a label of its own (the existing slug: build-browse-indexes.mjs) that the party
# registry lacks; an event needs a registry id. No alias of these is any other entity's (checked at run time).
NEW_PARTIES = [
    {'id': 'irish-national-league', 'name': 'Irish National League', 'aliases': ['Irish National League']},
    {'id': 'socialist-labour-party', 'name': 'Socialist Labour Party', 'aliases': ['Socialist Labour Party', 'Socialist Labour']},
    {'id': 'monetary-reform-party', 'name': 'Monetary Reform Party', 'aliases': ['Monetary Reform Party']},
    {'id': 'national-progressive-democrat', 'name': 'National Progressive Democratic Party', 'aliases': ['National Progressive Democrat']},
    {'id': 'community-democrats-of-ireland', 'name': 'Community Democrats of Ireland', 'aliases': ['Community Democrats of Ireland']},
    # its 1923 candidates carry this label (Gallagher's party; source-checked fixes, w55-parties): the year keeps it
    # apart from national-democratic-party, the Northern party of 1965-70
    {'id': 'national-democratic-party-1923', 'name': 'National Democratic Party (1923)', 'aliases': ['National Democratic Party (1923)']},
]

# ---------------------------------------------------------------- party leaders
INSTITUTIONS = [
    {'id': 'party-aontacht-eireann', 'name': 'Aontacht Éireann', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'aontacht-eireann'},
    {'id': 'party-clann-na-poblachta', 'name': 'Clann na Poblachta', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'clann-na-poblachta'},
    {'id': 'party-libertas', 'name': 'Libertas', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'libertas'},
    {'id': 'party-national-league', 'name': 'National League', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'national-league'},
]
NEW_OFFICES = [
    ('aontacht-eireann-leader', 'Leader, Aontacht Éireann', 'party-aontacht-eireann', 'aontacht-eireann'),
    ('clann-na-poblachta-leader', 'Leader, Clann na Poblachta', 'party-clann-na-poblachta', 'clann-na-poblachta'),
    ('libertas-leader', 'Leader, Libertas', 'party-libertas', 'libertas'),
    ('national-league-leader', 'Leader, National League', 'party-national-league', 'national-league'),
]
# new tenures (person ids checked against the records build: name, party and the period)
TENURES = [
    {'office': 'aontacht-eireann-leader', 'person': '100307', 'start': '1971', 'facts': [C + '5']},
    {'office': 'clann-na-poblachta-leader', 'person': '113236', 'start': '1946', 'facts': [C + '26']},
    {'office': 'libertas-leader', 'person': '109012', 'startBy': '2009', 'facts': [C + '72']},
    {'office': 'national-league-leader', 'person': '103138', 'start': '1926', 'facts': [C + '66']},
    {'office': 'sinn-fein-president', 'person': '112666', 'start': '1917-10', 'began': 'elected', 'facts': ['s0021121400113495#13'],
     'note': 'Elected unanimously at the annual convention after Arthur Griffith and Count Plunkett stood down.'},
    {'office': 'fianna-fail-leader', 'person': '100486', 'start': '2011-01-26', 'began': 'elected', 'facts': ['j.2047-8852.2012.00016.x#11'],
     'note': 'Elected by the parliamentary party over Mary Hanafin, Éamon Ó Cuív and Brian Lenihan.'},
    {'office': 'fine-gael-leader', 'person': '101178', 'start': '2017-06-02', 'began': 'elected', 'facts': ['2047-8852.12228#22'],
     'note': 'Defeated Simon Coveney.'},
    {'office': 'sinn-fein-president', 'person': '100204', 'start': '2018-02-10', 'facts': ['2047-8852.12265#17']},
    {'office': 'irish-labour-deputy-leader', 'person': '100637', 'start': '2014-07', 'began': 'elected', 'facts': ['2047-8852.12092#22']},
]
# an open tenure Civgraph holds that a successor's start closes (set only while its end is empty)
CLOSE = [
    {'id': 'fine-gael-leader:101112:2002', 'end': '2017-06-02', 'ended': None, 'facts': ['2047-8852.12228#22']},
    {'id': 'sinn-fein-president:27771:1983', 'end': '2018-02-10', 'ended': 'resigned', 'facts': ['2047-8852.12265#17']},
]
# held tenures the facts agree with: each gains the article as a citation
AGREE = {
    'fianna-fail-leader:100435:1979-12-07': ['07907188908406468#64', '07907189008406481#60', '07907189308406519#93'],
    'fianna-fail-leader:111160:1992-02-06': ['j.1475-6765.1993.tb00398.x#39', '07907189308406519#94', 'j.1475-6765.1994.tb00454.x#39',
                                             'j.1475-6765.1995.tb00503.x#40'],
    'fianna-fail-leader:103114:1994-11-19': ['a%3A1006814817329#20', 'a%3A1007036532190#44', 'j.1475-6765.1996.tb00690.x#19',
                                             'j.1475-6765.1995.tb00503.x#41', '07907189708406579#88', '07907189808406595#134'],
    'fine-gael-leader:103082:1987-03': ['07907188908406468#61', '07907189008406481#57'],
    'fine-gael-leader:103373:1990-11-20': ['07907189108406491#58', 'a%3A1007036532190#45', 'j.1475-6765.1993.tb00398.x#44',
                                           'j.1475-6765.1994.tb00454.x#37', 'j.1475-6765.1995.tb00503.x#43', '07907189208406503#67',
                                           '07907189408406534#82', '07907189508406552#96', '07907189708406579#89', '07907189808406595#133',
                                           '07907189908406609#237', '1475-6765.00609#11'],
    'fine-gael-deputy-leader:101923:by-2001-05-08': ['1475-6765.00052#2'],
    'irish-labour-leader:109067:1982': ['a%3A1006814817329#21', 'a%3A1007036532190#46', 'j.1475-6765.1993.tb00398.x#45',
                                        'j.1475-6765.1994.tb00454.x#38', 'j.1475-6765.1995.tb00503.x#44', '07907188908406468#63',
                                        '07907189008406481#59', '07907189108406491#62', '07907189208406503#69', '07907189708406579#90',
                                        '07907189808406595#115'],
    'irish-labour-leader:102097:1997': ['07907189908406609#238', '07907184.2010.518702#66', '01402380512331341171#34'],
    'progressive-democrats-leader:103204:1985': [C + '101', 'j.1475-6765.1993.tb00398.x#40', '07907188908406468#62', '07907189008406481#58',
                                                 '07907189108406491#61', '07907189208406503#68', '07907189408406534#87'],
    'progressive-democrats-leader:102001:1993-10-12': ['a%3A1006814817329#19', 'a%3A1007036532190#43', 'j.1475-6765.1995.tb00503.x#42',
                                                       'j.1475-6765.1996.tb00690.x#18', '07907189808406595#130'],
    'workers-party-leader:101253:1988': ['07907189208406503#70', '07907189308406519#99'],
    'democratic-left-leader:101253:1992': ['07907189708406579#91', '07907189808406595#132', '07907189908406609#239'],
    'alliance-leader:48661:1987-10-03': ['07907189808406595#129'],
    'dup-leader:48601:1971': ['07907189708406579#93', '07907189808406595#126'],
    'sdlp-leader:58368:1979-11': ['07907189708406579#94', '07907189808406595#127', '07907189908406609#242'],
    'sinn-fein-president:27771:1983': ['07907189908406609#240', C + '109'],
    'sinn-fein-president:134557:1970': [C + '109'],
    'uup-leader:66061:1979-07': ['07907189608406568#91', '07907189608406568#92'],
    'uup-leader:84615:1995-09-08': ['07907189708406579#92', '07907189908406609#241', '07907180108406635#7'],
    'uup-deputy-leader:80677:1995': ['07907189908406609#244'],
    'ulster-democratic-party-leader:44673:1994': ['07907189708406579#96'],
}

# ---------------------------------------------------------------- affiliations (named members only)
# (person, party, kind, start, startEvent, end, endEvent, facts, note)
AFFILIATIONS = [
    ('109389', 'progressive-democrats', 'party', None, None, '2000-06-14', 'defected-to', ['07907180108406647#140'], None),
    ('109389', 'fine-gael', 'party', '2000-06-14', 'defected-from', None, None, ['07907180108406647#140'], None),
    ('118373', 'progressive-democrats', 'party', None, None, '2000-06-19', 'defected-to', ['07907180108406647#141'], None),
    ('118373', 'fine-gael', 'party', '2000-06-19', 'defected-from', None, None, ['07907180108406647#141'], None),
    ('108752', 'fianna-fail', 'whip', None, None, '2001-04-11', 'expelled', ['07907180412331333098#97'],
     'Expelled from the parliamentary party.'),
    ('100679', LAB, 'whip', None, None, '1992-02-19', 'left', ['07907189308406519#105'], 'Resigned the party whip.'),
    ('100679', LAB, 'whip', '1992-03-30', 'whip-restored', None, None, ['07907189308406519#105'], None),
    ('110107', 'fianna-fail', 'whip', None, None, '1993-03-31', 'expelled', ['07907189408406534#94'], 'Expelled from the parliamentary party.'),
    ('110107', 'fianna-fail', 'whip', None, None, '1995-10-03', 'whip-withdrawn', ['07907189608406568#99', '07907189608406568#100'],
     'Withdrawn again, after he abstained on the divorce bill.'),
    ('103767', 'fianna-fail', 'whip', None, None, '1993-07-07', 'left', ['07907189408406534#95', 'j.1475-6765.1994.tb00454.x#42'],
     'Resigned the party whip.'),
    ('103767', 'fianna-fail', 'whip', '1994-06-15', 'whip-restored', None, None, ['07907189508406552#100'], None),
    ('103703', 'fianna-fail', 'whip', None, None, '1993-07-07', 'left', ['07907189408406534#95', 'j.1475-6765.1994.tb00454.x#42'],
     'Resigned the party whip.'),
    ('103703', 'fianna-fail', 'whip', '1994-06-15', 'whip-restored', None, None, ['07907189508406552#100'], None),
    ('112723', 'progressive-democrats', 'party', None, None, '1994-05-13', 'left', ['07907189508406552#98'], None),
    ('25096', 'progressive-democrats', 'party', None, None, '1994-09-05', 'left', ['07907189508406552#99'], None),
    ('112292', 'green-ie', 'party', None, None, '1994-12-10', 'expelled', ['07907189508406552#103'], None),
    ('76322', 'sdlp', 'whip', None, None, '1995-06', 'whip-withdrawn', ['07907189608406568#97'], None),
    ('5594', 'sdlp', 'whip', None, None, '1995-06', 'whip-withdrawn', ['07907189608406568#97'], None),
    ('100753', 'fine-gael', 'whip', None, None, '1995-04-06', 'whip-withdrawn', ['07907189608406568#98', 'j.1475-6765.1996.tb00690.x#20'], None),
    ('100483', 'fine-gael', 'party', None, None, '1997-03-06', 'left', ['07907189808406595#119'], None),
    ('112689', 'fianna-fail', 'party', '2017', 'joined', None, None, ['2047-8852.12228#23'], None),
    ('100766', 'sinn-fein', 'party', None, None, '2018', 'left', ['2047-8852.12265#18'], None),
]

# ---------------------------------------------------------------- conflicts with held facts (for the owner, not written)
CONFLICTS = {
    C + '15': ("Nora Bennis's National Party founded January 1996", 'party_registry national-party-1995 founded 1995-12 and party-events national-party-1995:founded:1995-12 (Irish Political Studies 11, p. 308)'),
    C + '16': ("National Party renamed Christian Democrats (the National Party) in 1999", 'party_registry national-party-1995 notes: renamed the Christian Democrats in 1998 (Wikipedia)'),
    C + '117': ("Workers' Party (then Sinn Féin, Gardiner Place) registered from 23 Jul 1971", 'party-lineage workers-party note dated 1971-08: registered to contest Dáil and local elections'),
}
# two journal sources disagree and Civgraph holds nothing: neither is taken (for the owner)
UNSETTLED = {}

# ---------------------------------------------------------------- settled by research (w55-parties, 15 Dec 2026)
# The conflicts and the unsettled pair of 12 Dec 2026, researched in press archives and reference works
# (the w55-parties report in the wave-55 intake folder). A held date changes only where two independent
# sources agree on it (owner's standing approval of 3 Dec 2026). Each source is a citation of its own; its
# 'fact' key starts 'w55:', so a re-run takes it off first, as it does this import's article citations.
ACCESSED = '2026-12-15'
W56 = '2026-12-16'          # the day the w56-parties sources were read


def _web(title, publisher, url, accessed=None):
    return {'kind': 'newspaper' if publisher in ('The Irish Times',) else 'web', 'title': title, 'publisher': publisher, 'url': url,
            'accessed': accessed or ACCESSED}


WEB = {
    'w55:rte-1994-11-19': _web('RTÉ News, "Bertie Elected Leader of Fianna Fáil", 19 November 1994 (RTÉ Archives)', 'RTÉ',
                               'https://www.rte.ie/archives/2014/1119/660545-bertie-elected-leader-of-fianna-fail'),
    'w55:it-2008-04-03': _web('Harry McGee, "A career in politics", The Irish Times, 3 April 2008', 'The Irish Times',
                              'https://www.irishtimes.com/news/a-career-in-politics-1.909249'),
    'w55:cain-ahern-2008-04-02': _web("Statement by Bertie Ahern, Taoiseach, 2 April 2008 (CAIN copy)", 'CAIN',
                                      'https://cain.ulster.ac.uk/issues/politics/docs/dott/ba020408.htm'),
    'w55:it-2008-05-06': _web('Mark Hennessy, "Ahern formally resigns at Aras an Uachtarain", The Irish Times, 6 May 2008', 'The Irish Times',
                              'https://www.irishtimes.com/news/ahern-formally-resigns-at-aras-an-uachtarain-1.822281'),
    'w55:rte-2008-05-07': _web('RTÉ News, "Taoiseach reveals new front bench", 7 May 2008', 'RTÉ', 'https://www.rte.ie/news/2008/0507/fiannafail.html'),
    'w55:rte-2008-04-09': _web("RTÉ News, \"Cowen 'excited but daunted' by new post\", 9 April 2008", 'RTÉ', 'https://www.rte.ie/news/2008/0409/fiannafail.html'),
    'w55:it-2001-02-09': _web('Pádraig Collins, "Noonan wins Fine Gael race, appoints Mitchell as deputy", The Irish Times, 9 February 2001',
                              'The Irish Times', 'https://www.irishtimes.com/news/noonan-wins-fine-gael-race-appoints-mitchell-as-deputy-1.373998'),
    'w55:rte-2001-02-09': _web('RTÉ News, "Noonan is new FG leader", 9 February 2001 (RTÉ Archives)', 'RTÉ',
                               'https://www.rte.ie/archives/2016/0208/766327-noonan-is-new-fg-leader'),
    'w55:cain-organisations-p': _web('CAIN, Abstracts on Organisations "P": Progressive Unionist Party', 'CAIN',
                                     'https://cain.ulster.ac.uk/othelem/organ/porgan.htm'),
    'w55:it-2002-04-13': _web('"Ervine to become Progressive Unionists\' leader", The Irish Times, 13 April 2002', 'The Irish Times',
                              'https://www.irishtimes.com/news/ervine-to-become-progressive-unionists-leader-1.419931'),
    'w55:it-2007-01-08': _web('"PUP leader David Ervine dies in hospital", The Irish Times, 8 January 2007', 'The Irish Times',
                              'https://www.irishtimes.com/news/pup-leader-david-ervine-dies-in-hospital-1.801502'),
    'w55:rte-2007-01-08': _web('RTÉ News, 8 January 2007: death of David Ervine', 'RTÉ', 'https://www.rte.ie/news/2007/0108/84317-ervined'),
    'w55:it-1997-09-27': _web('Mark Brennock, "Passionate worker for disadvantaged", The Irish Times, 27 September 1997', 'The Irish Times',
                              'https://www.irishtimes.com/news/passionate-worker-for-disadvantaged-1.110254'),
    # the Northern Ireland Unionist Party's founding and the Progressive Unionist leaders from 2007 (w56-parties)
    'w56:rte-1999-01-05': _web('RTÉ News, "UK Unionist Party splits", 5 January 1999', 'RTÉ', 'https://www.rte.ie/news/1999/0105/287-ukup/', W56),
    'w56:it-1999-01-06': _web('"McCartney men form new party", The Irish Times, 6 January 1999', 'The Irish Times',
                              'https://www.irishtimes.com/news/mccartney-men-form-new-party-1.143072', W56),
    'w56:it-2007-01-22': _web('"Purvis chosen as new PUP leader", The Irish Times, 22 January 2007', 'The Irish Times',
                              'https://www.irishtimes.com/news/purvis-chosen-as-new-pup-leader-1.802125', W56),
    'w56:4ni-2007-01-23': _web('"Dawn Purvis chosen as PUP leader", 4NI, 23 January 2007', '4NI',
                               'https://www.4ni.co.uk/northern-ireland-news/58559/dawn-purvis-chosen-as-pup-leader', W56),
    'w56:it-2010-06-03': _web('"Dawn Purvis resigns as PUP leader", The Irish Times, 3 June 2010', 'The Irish Times',
                              'https://www.irishtimes.com/news/dawn-purvis-resigns-as-pup-leader-1.859071', W56),
    'w56:rte-2010-06-03': _web('RTÉ News, "Dawn Purvis resigns as PUP leader", 3 June 2010', 'RTÉ', 'https://www.rte.ie/news/2010/0603/moffettb.html', W56),
    'w56:it-2010-10-16': _web('"PUP elects Ervine as leader", The Irish Times, 16 October 2010', 'The Irish Times',
                              'https://www.irishtimes.com/news/pup-elects-ervine-as-leader-1.865712', W56),
    'w56:bbc-2010-10-16': _web('BBC News, "Ervine\'s brother is elected new PUP leader", 16 October 2010', 'BBC',
                               'https://www.bbc.co.uk/news/uk-northern-ireland-11558245', W56),
    'w56:rte-2011-06-02': _web('RTÉ News, "PUP leader Brian Ervine to resign", 2 June 2011', 'RTÉ', 'https://www.rte.ie/news/2011/0602/301917-pup', W56),
    'w56:slugger-2011-10-16': _web('Alan Meban, "Round-up of the PUP conference", Slugger O\'Toole, 16 October 2011', "Slugger O'Toole",
                                   'https://sluggerotoole.com/2011/10/16/round-up-of-the-pup-conference-including-audio-from-speeches/', W56),
    'w56:belfast-live-2023-06-15': _web('Brendan Hughes, "Coleraine councillor Russell Watton is new PUP leader", Belfast Live, 15 June 2023', 'Belfast Live',
                                        'https://www.belfastlive.co.uk/news/northern-ireland/coleraine-councillor-russell-watton-new-27130210', W56),
    'w56:ni-elects-2023-06-15': _web('"PUP appoint Russell Watton as their new leader", Northern Ireland Elects, 15 June 2023', 'Northern Ireland Elects',
                                     'https://nielects.com/news/2023/06/15/pup-appoint-russell-watton-as-their-new-leader', W56),
}
# held tenures the research corrects or confirms: matched by id, or by office and person (a tenure whose start
# was unknown has a 'to-' id, which the start re-keys); 'set' changes fields, 'web' and 'facts' are cited
RESEARCHED_TENURES = [
    {'id': 'fianna-fail-leader:103114:1994-11-19', 'set': {'end': '2008-05-06', 'endPrecision': 'day', 'ended': 'resigned'},
     'facts': ['j.1475-6765.2009.01860.x#3'],
     'web': ['w55:rte-1994-11-19', 'w55:it-2008-04-03', 'w55:cain-ahern-2008-04-02', 'w55:it-2008-05-06', 'w55:rte-2008-05-07']},
    {'office': 'fianna-fail-leader', 'person': '103125', 'set': {'start': '2008-05-06', 'startPrecision': 'day', 'began': 'elected'},
     'note': 'Elected leader by the parliamentary party on 9 April 2008 and Uachtarán by the Ard Chomhairle on 6 May 2008.',
     'facts': ['j.1475-6765.2009.01860.x#3'], 'web': ['w55:rte-2008-04-09', 'w55:it-2008-05-06', 'w55:rte-2008-05-07']},
    {'id': 'fine-gael-leader:101212:2001-02-09', 'web': ['w55:it-2001-02-09', 'w55:rte-2001-02-09']},
    {'id': 'pup-leader:77039:1978', 'set': {'end': '2002-04-13', 'endPrecision': 'day', 'ended': 'resigned'},
     'web': ['w55:cain-organisations-p', 'w55:it-2002-04-13']},
]
# new tenures the research proves (person ids checked against the records build)
RESEARCHED_NEW_TENURES = [
    {'office': 'pup-leader', 'person': '43118', 'start': '2002-04-13', 'end': '2007-01-08', 'ended': 'died',
     'how': 'Northern Ireland Assembly member 34; the only David Ervine of the Progressive Unionist Party in the records',
     'web': ['w55:it-2002-04-13', 'w55:cain-organisations-p', 'w55:it-2007-01-08', 'w55:rte-2007-01-08']},
    # the leaders after him (w56-parties, 16 Dec 2026): a day only where two independent sources give it. Hugh
    # Smyth's interim months (June to October 2011) rest on one source and are the owner's to decide.
    {'office': 'pup-leader', 'person': '95738', 'start': '2007-01-22', 'end': '2010-06', 'began': 'elected', 'ended': 'resigned',
     'how': 'Northern Ireland Assembly member for East Belfast; the only Dawn Purvis in the records',
     'web': ['w56:it-2007-01-22', 'w56:4ni-2007-01-23', 'w56:it-2010-06-03', 'w56:rte-2010-06-03']},
    {'office': 'pup-leader', 'person': '41035', 'start': '2010-06', 'end': '2010-10-16', 'note': 'Interim leader.',
     'how': 'Belfast City councillor; the John Kyle of the Progressive Unionist Party at the elections from 2011',
     'web': ['w56:it-2010-06-03', 'w56:rte-2010-06-03', 'w56:it-2010-10-16', 'w56:bbc-2010-10-16']},
    {'office': 'pup-leader', 'person': '91884', 'start': '2010-10-16', 'end': '2011-06', 'began': 'elected', 'ended': 'resigned',
     'how': 'candidate in Belfast East, May 2011; the only Brian Ervine in the records',
     'web': ['w56:it-2010-10-16', 'w56:bbc-2010-10-16', 'w56:rte-2011-06-02']},
    {'office': 'pup-leader', 'person': '101355', 'start': '2011-10-15', 'end': '2023-06', 'began': 'elected', 'ended': 'resigned',
     'how': 'Belfast City councillor; the only Billy Hutchinson of the Progressive Unionist Party in the records',
     'web': ['w56:slugger-2011-10-16', 'w56:belfast-live-2023-06-15', 'w56:ni-elects-2023-06-15']},
    {'office': 'pup-leader', 'person': '38454', 'start': '2023-06', 'began': 'appointed',
     'how': 'Causeway Coast and Glens councillor; the only Russell Watton in the records',
     'web': ['w56:belfast-live-2023-06-15', 'w56:ni-elects-2023-06-15']},
]
# conflicts the research settles without a change, or with the change above: (the article's fact, how it was settled)
RESOLVED = {
    '07907189308406519#98': ('Democratic Left renamed (from New Agenda) 29 Mar 1992',
                             'held 28 Mar 1992 kept (Elliott & Flackes p. 54; Perry, Revisionist Scholarship and Modern Irish Politics, 2016; Rafter, Democratic Left, 2011, p. 106)'),
    '07907189508406552#94': ('Bertie Ahern elected Fianna Fáil leader 20 Nov 1994',
                             'held 19 Nov 1994 kept: RTÉ News 19 Nov 1994 and The Irish Times 3 Apr 2008, cited on the tenure'),
    '01402380512331341171#33': ('Michael Noonan became Fine Gael leader in January 2001',
                                'held 9 Feb 2001 kept: The Irish Times and RTÉ News, 9 Feb 2001, cited on the tenure; Bruton lost the confidence vote on 31 Jan 2001'),
    '1475-6765.00052#1': ('Michael Noonan beat Enda Kenny 44-28 for the Fine Gael leadership in January 2001', 'as above'),
    '07907180008406628#73': ('United Unionist Assembly Party formed 21 Sep 1998',
                             'held 14 Sep 1998 kept (NI Assembly archive narrative; CAIN chronology; The Irish Times 16 Sep 1998); 21 Sep is its recognition as an Assembly party'),
    '0261-3794%2883%2990063-x#92': ('Unionist Party of Northern Ireland disbanded before the 1982 Assembly election (1982)',
                                    'no conflict: disbanded before the 1982 election agrees with the held October 1981'),
    '07907189908406609#243': ('David Ervine named as Progressive Unionist Party leader in the 1998 chronology',
                              'Ervine was the party spokesman in 1998 (CAIN chronology 1998); he succeeded Hugh Smyth on 13 Apr 2002 (CAIN; The Irish Times): '
                              'Smyth\'s tenure ends then and Ervine\'s is added'),
    '27729722#51': ('Parnell defeated William Shaw for the party chair at a meeting in August 1880 (21 to 18)',
                    'August not supported: elected on 17 May 1880 (Dictionary of National Biography; Dictionary of Irish Biography); the lineage note gives the day'),
    's0021121400025335#51': ('Parnell described as leader of the Irish party in 1880', 'agrees with the lineage note of 17 May 1880'),
    C + '47': ('Democratic Socialist Party merged with the Labour Party: April 1990',
               'the merger was agreed in April and took effect on 1 May 1990 (McDaid and Rekawek; The Irish Times 27 Sep 1997): event merged-into 1990-05-01'),
}
# refinements of a held date by one source only (a date needs two agreeing sources to change a held one): cited, not applied
REFINE = {
    '07907189408406534#87': "Des O'Malley retired as Progressive Democrats leader on 5 Oct 1993 (held: progressive-democrats-leader:103204:1985 ends 1993)",
    C + '4': 'Aontacht Éireann registered until 3 Dec 1985 (held: party-events aontacht-eireann:struck-off:1985); the registration day is taken, its end is not',
}

# ---------------------------------------------------------------- out of scope, decided by hand
OUT = {
    C + '2': 'seats won: the results hold them', C + '7': 'Army Wives\' Group: a label Civgraph does not hold',
    C + '8': 'Army Wives\' Group: a label Civgraph does not hold', 's0021121400028856#90': 'Catholic Union: an organisation Civgraph does not hold',
    C + '11': 'Christian Democratic Party (1962): a party Civgraph does not hold', C + '12': 'Christian Democratic Party (1962): a party Civgraph does not hold',
    C + '13': 'Christian Democratic Party (1962): a party Civgraph does not hold', C + '14': 'Christian Democratic Party (1962): a party Civgraph does not hold',
    C + '22': 'Cine Gael: a party Civgraph does not hold', '25512893#38': 'not a party', '25512893#37': 'not a party',
    C + '33': 'the end of the first Communist Party of Ireland (1921-24): the file has no type for an earlier party\'s end',
    C + '51': 'the Irish Farmers\' Union, dated 1911-12 (a range, not a date)', C + '52': 'a government office (Parliamentary Secretary), not a party post',
    C + '59': 'seats won: the results hold them', C + '60': 'Independent Fianna Fáil: the registry holds it as an independent label (independent-fianna-fail), not a party: for the owner',
    C + '61': 'Independent Fianna Fáil: as above', '27729638#34': 'Irish Confederation (1847): an organisation Civgraph does not hold',
    C + '63': 'Irish Housewives\' Association: a body Civgraph does not hold', C + '64': 'Irish Housewives\' Association: a body Civgraph does not hold',
    's002112140002770x#1': 'Loyal Irish Union: an organisation Civgraph does not hold', 's002112140002770x#13': 'an electoral association Civgraph does not hold',
    's002112140002770x#16': 'Ulster Liberal Unionist Association: an organisation Civgraph does not hold',
    's002112140002770x#7': 'Ulster Loyalist Anti-Repeal Union: an organisation Civgraph does not hold',
    's002112140002770x#4': 'the Ulster unionist members at Westminster (1886): a parliamentary group Civgraph does not hold',
    's0021121400113495#4': 'Irish Nation League (1916): a party Civgraph does not hold',
    's0021121400027358#10': 'Irish National Federation (1891): an organisation Civgraph does not hold',
    's0021121400028856#86': 'Home Government Association (1870): Browse holds its candidates as the label Home Rule, which the registry lacks: for the owner',
    's0021121400028856#87': 'Home Rule League (1873): as above', 's0021121400026821#2': 'Home Rule League (1873): as above',
    's0021121400028856#89': 'the Home Rule party at Westminster (March 1874): whether irish-parliamentary-party dates from it is for the owner',
    C + '76': 'Muintir na hÉireann: a party Civgraph does not hold', C + '77': 'Muintir na hÉireann: a party Civgraph does not hold',
    C + '78': 'National Action: a party Civgraph does not hold', C + '79': 'National Action: a party Civgraph does not hold',
    C + '84': 'seats won: the results hold them (the National Democratic Party of 1923)',
    C + '85': 'National Group (1924): a Dáil group, not a party', C + '86': 'National Group (1924): a Dáil group, not a party',
    C + '87': 'National Guard (Army Comrades Association): a body Civgraph does not hold', C + '88': 'National Guard: as above',
    C + '89': 'National Guard: as above', C + '90': 'National Guard: as above',
    C + '106': 'Sinn Féin after the Fianna Fáil split of March 1926: Civgraph holds sinn-fein as one party from 1905',
    C + '107': 'seats won: the results hold them', C + '108': 'Sinn Féin (Kevin Street) from January 1970: Civgraph holds sinn-fein as one party from 1905; the split is held as the Workers\' Party\'s',
    C + '122': 'Socialist Party of Ireland (1971): a party Civgraph does not hold', C + '123': 'Socialist Party of Ireland (1971): as above',
    C + '124': 'Socialist Party of Ireland (1971): as above', C + '132': 'Young Ireland Party: a party Civgraph does not hold',
    C + '10': 'Business Men\'s Party (1922-23): contests only', C + '105': 'Ratepayers\' Association (1922-57): contests only',
    C + '130': 'Town Tenants\' Association: contests only', C + '131': 'Unpurchased Tenants\' Association: contests only',
    C + '9': 'Blind Men\'s Party: contests only', C + '49': 'Dublin Trades Council: contests only', C + '50': 'Evicted Tenants\' Association: contests only',
    C + '74': 'Monetary Reform Party: seats won (the results hold them)', C + '102': 'the office of Tánaiste, held as a government office',
    '07907184.2010.518702#62': 'the Independent Socialist Party (Declan Bree): a party Civgraph does not hold',
    'j.1750-0206.2009.00078.x#1': 'the Irish representative peers: not a party (held as offices)',
    '00750778109478897#79': 'the Northern Ireland Executive of 1974: a government, not a party',
    's0021121400113495#11': 'the Liberty League\'s merger into Sinn Féin (1917): the file has no type for a party absorbing another',
    '07907189308406519#97': 'the provisional name New Agenda (as the journal-offices step left 07907189308406519#96): held as split-from Feb 1992 and renamed 28 Mar 1992',
    '07907189308406519#103': 'Christian Centrist Party leadership resigned: no person named and no office held',
    '07907189408406534#92': 'a policy conference', '07907189608406568#102': 'a party not named (low confidence)',
    '07907189308406519#108': 'a government\'s event, not a party\'s', '2047-8852.12162#5': 'United Left / Independents 4 Change: a party Civgraph does not hold; renaming day not stated',
    '07907189908406609#236': 'an agreement between the two leaders, not a party event the file holds (the conference of 12 Dec 1998 is)',
}
# ---------------------------------------------------------------- stage 5 (the extraction of 12 Dec 2026; --stage5)
# Taken at high confidence; a medium-confidence fact only where Civgraph holds the same event (the held event is
# the check that settles it). Leadership changes are not taken here: the person is named only in the fact's text.
EVENTS5 = [
    ('democratic-left', 'founded', '1992', ['00344899238439007#14', '00750779209478730#26', '07907189208406499#35'], {}),
    ('democratic-left', 'merged-into', '1999', ['00344890308523225#6'], {}),
    ('workers-party', 'split', '1992', ['00344899238439007#13'], {}),
    ('progressive-democrats', 'founded', '1985', ['00750778709478823#41', '07907189008406477#10'], {}),
    ('progressive-democrats', 'dissolved', '2009', ['j.electstud.2011.10.010#10'], {}),
    ('progressive-democrats', 'dissolved', '2009-12', ['07907181003703565#92'], {}),
    ('republican-sinn-fein', 'founded', '1986', ['0261-3794%2887%2990024-2#19'], {}),
    ('renua', 'launched', '2015-03-13', ['07907184.2016.1198108#42'], {}),
    ('social-democrats', 'launched', '2015-07-15', ['07907184.2016.1198108#44'], {}),
    ('social-democrats', 'launched', '2015-07', ['07907184.2016.1195814#7'], {}),
    ('independent-alliance', 'launched', '2015-01-12', ['07907184.2016.1198108#40'], {}),
    ('south-kerry-independent-alliance', 'renamed', '2015-07-10', ['07907184.2016.1198108#46'],
     {'name': 'Kerry Independent Alliance', 'formerName': 'South Kerry Independent Alliance'}),
    ('independents-4-change', 'renamed', '2015-09-25', ['07907184.2016.1198108#48'],
     {'name': 'Independents 4 Change', 'formerName': 'Independents for Equality Movement'}),
    ('identity-ireland', 'registered', '2015-11-11', ['07907184.2017.1395203#148'], {}),
    # 5 January 1999, the day the four left the UK Unionists (owner, 15 Dec 2026: it replaces the 15 January of July 2026)
    ('niup', 'founded', '1999-01-05', ['07907180008406628#71', '1356347042000269747#76'], {'web': ['w56:rte-1999-01-05', 'w56:it-1999-01-06']}),
]
CONFLICTS5 = {
    '01402382.2011.616669#22': ('Progressive Democrats dissolved November 2009', 'party-events progressive-democrats:dissolved:2009-12-11'),
    '07907184.2012.675170#9': ('Progressive Democrats officially disbanded November 2008', 'party-events progressive-democrats:dissolved:2009-12-11 (and meeting:2008-11, the vote to disband)'),
    '07907184.2018.1507700#147': ('AAA-PBP renamed Solidarity-People Before Profit 10 Mar 2017', 'party-events solidarity-pbp:renamed:2017-03-27'),
}
OUT5 = {
    '07907184.2016.1195814#1': "a ballot name for one election (Stop the Water Tax-Socialist Party, 2014), not a renaming",
    '07907184.2017.1395203#147': 'Catholic Democrats (The National Party): which registry party it is (national-party-1995 or another) is not settled',
    '07907184.2016.1195814#5': 'Renua dated to its launch as Reboot Ireland: the held events (launched 2015-01, renamed 2015-03, launched 2015-03-13) do not settle which this is',
    '07907189008406474#67': 'Cumhacht: a pressure group, not a party Civgraph holds',
}

UK = ('n/a (UK party', 'UK Labour', 'Whig party', 'Conservative')


def rule_out(r):
    """The reason a fact no table names is out of scope."""
    v = f"{r['value']} {r['note']}".lower()
    party = r['party'] or ''
    fname = r['fname']
    if fname.startswith(('s0021121400024901', 's0021121400034817', 's0021121400028534', 's0021121400026638')):
        return 'not a party: a faction, petition or office before 1870'
    if any(party.startswith(u) for u in UK):
        return 'a British party (out of scope)'
    if re.search(r'census|ballot act|conference|seat$|peerage|dissolution|land league|brotherhood|fund|protestants|candidates|'
                 r'institutions|agreement|executive|robinson|convention|status of women|d[aá]il seats|seanad|d[aá]il eireann', party.lower()):
        return 'not a party (an institution, organisation, event or person) or not one Civgraph holds'
    if r['event'] == 'seats_won':
        return 'seats won at an election: the results hold them'
    if re.search(r'\bseats?\b', v) and re.search(r'\d', v):
        return "a party's seat strength on a date: no party structure holds it (the results hold seats won)"
    if re.search(r'member|branch|clubs|full-time staff|receipts|fund|salary', v):
        return 'membership, branch or finance figures: no party structure holds them'
    if re.search(r'candidates|women|councillors|mayors|controls? .* council|councils', v):
        return 'candidates, councillors or council control: the results hold them'
    if re.search(r'government|coalition|executive|investiture|dissolution|taoiseach|cabinet|confidence-and-supply|suspension|agreement', v) \
            or re.search(r'government|coalition|executive|institutions|d[aá]il|seanad|parliament|convention \(ni\)|speaker', party.lower()):
        return "a government's or parliament's event, not a party's"
    if re.search(r'front bench|frontbench|spokesm|reshuffle|commission|conference|report|selected|constitution|ruled out|programme|signatures|survey|delegates|meeting|secretary|whip|by-election|won|census|petition|pact|nominations|re-selected|proclaimed|elected|vote', v):
        return 'an internal party event, a selection or an election: no party structure holds it'
    return "a summary of a party's record or a statement about it: no party structure holds it"


# ---------------------------------------------------------------- helpers
def dump(path, doc, indent=1):
    with open(path, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=indent)
        fh.write('\n')


def load_stage(folder):
    """party_fact rows of one stage, with the comparison's status."""
    facts = {r['fact_id']: r for r in csv.DictReader(open(os.path.join(folder, 'facts.csv'), encoding='utf-8-sig'))}
    out = {}
    for c in csv.DictReader(open(os.path.join(folder, 'comparison.csv'), encoding='utf-8-sig')):
        if c['fact_type'] == 'party_fact':
            r = dict(facts[c['fact_id']])
            r['status'] = c.get('final_status') or c['status']
            out[c['fact_id']] = r
    return out


def journal_offices_facts():
    """The party facts the journal-offices step cites (it keeps them; this import leaves them alone)."""
    m = runpy.run_path(os.path.join(HERE, 'import_journal_offices.py'))
    used = set()
    for row in m['MOVES'] + m['EXTRA'] + m['PARTY']:
        used.update(row['facts'])
    used.update(e['fact'] for e in m['EVENTS'])
    return used, {**m['PARTY_NOT'], **m['EVENTS_NOT']}


def event_id(party, etype, date):
    return f'{party}:{etype}:{date}'


def tenure_key(t):
    return f"{t['officeId']}:{t['personId']}:{t['start'] or ('by-' + t['startBy'] if t.get('startBy') else 'to-' + t['end'])}"


def affiliation_id(a):
    return f"{a['personId']}:{a['partyId']}:{a['start'] or 'to-' + (a['end'] or 'open')}:{a['kind']}"


def strip(records, ours):
    """Take this import's citations off each record; return the records still cited (those left with none
    were this import's own)."""
    kept = []
    for rec in records:
        before = len(rec['citations'])
        rec['citations'] = [c for c in rec['citations'] if c.get('fact') not in ours]
        if rec['citations'] or before == 0:
            kept.append(rec)
    return kept


def add_citations(rec, cits):
    """Add citations an article page does not already give the record; return how many were added."""
    have = {(c.get('title'), c.get('page')) for c in rec['citations']}
    n = 0
    for c in cits:
        if (c['title'], c.get('page')) not in have:
            rec['citations'].append(c)
            have.add((c['title'], c.get('page')))
            n += 1
    return n


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--stage2', required=True)
    ap.add_argument('--stage3', required=True)
    ap.add_argument('--stage4', required=True)
    ap.add_argument('--stage5', help='the stage-5 extraction (12 Dec 2026): EVENTS5, CONFLICTS5 and OUT5 decide its facts')
    ap.add_argument('--catalogue')
    ap.add_argument('--records', required=True)
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    os.makedirs(a.report, exist_ok=True)

    staged = {}
    for n, folder in (('2', a.stage2), ('3', a.stage3), ('4', a.stage4)) + ((('5', a.stage5),) if a.stage5 else ()):
        for fid, r in load_stage(folder).items():
            r['stage'] = n
            staged.setdefault(fid, r)
    cite_rows = Citations(a.catalogue)

    def cite(fids):
        out, seen = [], set()
        for fid in fids:
            c = cite_rows.article(staged[fid])
            k = (c['title'], c.get('page'))
            if k not in seen:
                seen.add(k)
                out.append(c)
        return out

    w40, w40_not = journal_offices_facts()
    events_table = EVENTS + (EVENTS5 if a.stage5 else [])
    conflicts = {**CONFLICTS, **(CONFLICTS5 if a.stage5 else {})}
    out_table = {**OUT, **(OUT5 if a.stage5 else {})}
    named = [f for e in events_table for f in e[3]] + [f for t in TENURES for f in t['facts']] + [f for c in CLOSE for f in c['facts']] \
        + [f for fs in AGREE.values() for f in fs] + [f for x in AFFILIATIONS for f in x[7]] \
        + [f for t in RESEARCHED_TENURES for f in t.get('facts', [])]
    for fid in named:
        if fid not in staged:
            sys.exit(f'FAIL: {fid} is not a staged party fact')
        if fid in w40:
            sys.exit(f'FAIL: {fid} is the journal-offices step\'s')
    web_named = [k for e in events_table for k in e[4].get('web', [])] + [k for t in RESEARCHED_TENURES + RESEARCHED_NEW_TENURES for k in t['web']]
    for k in web_named:
        if k not in WEB:
            sys.exit(f'FAIL: no research source {k}')
    ours = set(named) | set(WEB)

    def web(keys):
        return [{**WEB[k], 'fact': k} for k in keys]
    rec = Records(a.records, REPO)

    # ---- the files as held, with this import's citations off them
    ev_doc = json.load(open(EVENTS_FILE, encoding='utf-8'))
    ev_doc['events'] = strip(ev_doc['events'], ours)
    reg_doc = json.load(open(REGISTRY_FILE, encoding='utf-8'))
    off_doc = json.load(open(OFFICES_FILE, encoding='utf-8'))
    aff_doc = json.load(open(AFFIL_FILE, encoding='utf-8'))
    aff_doc['affiliations'] = strip(aff_doc['affiliations'], ours)
    tenure_docs = {}
    for name in sorted(os.listdir(TENURES_DIR)):
        if name.endswith('.json') and name != OUT_TENURES:
            doc = json.load(open(os.path.join(TENURES_DIR, name), encoding='utf-8'))
            doc['tenures'] = strip(doc['tenures'], ours)
            tenure_docs[name] = doc
    held_tenures = {t['id']: t for d in tenure_docs.values() for t in d['tenures']}
    lineage = json.load(open(LINEAGE_FILE, encoding='utf-8'))['events']

    report = []   # (fact, stage, party, event, date, result, target)

    def note(fid, result, target=''):
        r = staged[fid]
        report.append({'fact': fid, 'stage': r['stage'], 'status': r['status'], 'party': r['party'], 'event': r['event'],
                       'date': r['date'], 'confidence': r['confidence'], 'result': result, 'target': target})

    # ---- parties the registry lacks
    entity_ids = {e['id'] for e in reg_doc['entities']}
    alias_owner = {}
    for e in reg_doc['entities']:
        for al in e['aliases']:
            alias_owner.setdefault(al if isinstance(al, str) else al['string'], e['id'])
    new_entities = []
    for p in NEW_PARTIES:
        if p['id'] in entity_ids:
            continue
        for al in p['aliases']:
            if alias_owner.get(al, p['id']) != p['id']:
                sys.exit(f"FAIL: {al} is {alias_owner[al]}'s alias")
        ent = {'id': p['id'], 'type': 'party', 'name': p['name'], 'shortName': p['name'], 'aliases': p['aliases'], 'status': 'historical',
               'source': 'Browse label of the election data; dates in party-events.json (journal articles: import_journal_parties.py)',
               'confidence': 'medium', 'provisional': False}
        if p.get('notes'):
            ent['notes'] = p['notes']
        new_entities.append(ent)
        entity_ids.add(p['id'])
    reg_doc['entities'] += new_entities

    # ---- party events
    held_events = {e['id']: e for e in ev_doc['events']}
    lineage_by_party = collections.defaultdict(list)
    for e in lineage:
        lineage_by_party[e.get('party')].append(e)
    # the dates Civgraph holds for a party's event of a type: its events, its lineage and the registry's dates
    held_dates = collections.defaultdict(list)
    for e in ev_doc['events']:
        held_dates[(e['partyId'], e['type'])].append((e['date'], e['id']))
    for e in lineage:
        if e.get('date') and e.get('kind') in ('founded', 'split', 'renamed', 'dissolved'):
            held_dates[(e.get('party'), e['kind'])].append((e['date'], f"party-lineage {e.get('party')} {e['kind']} {e['date']}"))
    for e in reg_doc['entities']:
        for k in ('founded', 'dissolved'):
            if e.get(k):
                held_dates[(e['id'], k)].append((e[k], f'party_registry {e["id"]} {k} {e[k]}'))
    new_events, agreed_events = [], []
    for party, etype, date, fids, extra in events_table:
        if party not in entity_ids:
            sys.exit(f'FAIL: {party} is no party_registry.json id')
        eid = event_id(party, etype, date)
        cits = cite(fids) + web(extra.get('web', []))
        if eid in held_events:
            add_citations(held_events[eid], cits)
            agreed_events.append(eid)
            for f in fids:
                note(f, 'agrees: cited on the event Civgraph holds', eid)
            continue
        # a held event of the same type whose date neither contains nor refines this one is a conflict
        for h in held_events.values():
            if h['partyId'] == party and h['type'] == etype and not (h['date'].startswith(date) or date.startswith(h['date'])) \
                    and etype in ('founded', 'dissolved', 'merged-into', 'split-from', 'registered') and h['date'][:4] == date[:4]:
                sys.exit(f'FAIL: {eid} disagrees with {h["id"]}: move it to CONFLICTS')
        ev = {'id': eid, 'partyId': party, 'date': date, 'precision': precision(date), 'type': etype}
        for k in ('name', 'formerName', 'relatedParties', 'note'):
            if k in extra:
                ev[k] = extra[k]
        ev['citations'] = cits
        ev_doc['events'].append(ev)
        held_events[eid] = ev
        new_events.append(eid)
        coarser = [ref for d, ref in held_dates[(party, etype)] if d != date and d.startswith(date)]
        finer = [ref for d, ref in held_dates[(party, etype)] if d != date and date.startswith(d)]
        same = [ref for d, ref in held_dates[(party, etype)] if d == date]
        for f in fids:
            if same:
                note(f, "agrees: added as a cited event of the date Civgraph's lineage or registry holds", f'{eid} (held: {same[0]})')
            elif coarser:
                note(f, 'agrees: added at its own precision beside the date Civgraph holds', f'{eid} (held: {coarser[0]})')
            elif finer:
                note(f, 'added: party event, a finer date than Civgraph holds', f'{eid} (held: {finer[0]})')
            else:
                note(f, 'added: party event', eid)
    ev_doc['events'].sort(key=lambda e: (e['partyId'], e['date'], e['id']))

    # ---- offices and tenures
    have_inst = {i['id'] for i in off_doc['institutions']}
    added_inst = [i for i in INSTITUTIONS if i['id'] not in have_inst]
    off_doc['institutions'] += added_inst
    have_off = {o['id'] for o in off_doc['offices']}
    added_off = []
    for oid, name, inst, party in NEW_OFFICES:
        if oid not in have_off:
            added_off.append({'id': oid, 'name': name, 'institution': inst, 'jurisdiction': 'ireland', 'kind': 'party-leader',
                              'start': None, 'startPrecision': None, 'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': [],
                              'partyId': party})
    off_doc['offices'] += added_off
    office_ids = have_off | {o['id'] for o in added_off}

    def matched_by(pid, how):
        p = rec.person(pid)
        if not p:
            sys.exit(f'FAIL: person {pid} is not in the records build')
        oir = next((o.split(':', 1)[1] for o in p.get('official', []) if o.startswith('oireachtas:')), None)
        basis = f'Oireachtas member code {oir}' if oir else 'the seats the records hold for the person'
        return f'name, party and membership in the period ({basis}); {how}'

    new_tenures = []
    for t in TENURES:
        if t['office'] not in office_ids:
            sys.exit(f"FAIL: no office {t['office']}")
        start = t.get('start')
        row = {'id': None, 'personId': t['person'], 'officeId': t['office'], 'start': start, 'startPrecision': precision(start),
               'end': None, 'endPrecision': None, 'began': t.get('began'), 'ended': None}
        if t.get('startBy'):
            row['startBy'] = t['startBy']
        if t.get('note'):
            row['note'] = t['note']
        row['matchedBy'] = matched_by(t['person'], 'named in the party facts of the article')
        row['citations'] = cite(t['facts'])
        row['id'] = tenure_key(row)
        if row['id'] in held_tenures:
            sys.exit(f"FAIL: {row['id']} is held")
        clash = [h for h in held_tenures.values() if h['personId'] == row['personId'] and h['officeId'] == row['officeId']]
        if clash:
            sys.exit(f"FAIL: {row['id']} beside {', '.join(h['id'] for h in clash)}")
        new_tenures.append(row)
        for f in t['facts']:
            note(f, 'added: tenure', row['id'])
    closed = []
    for c in CLOSE:
        h = held_tenures.get(c['id'])
        if not h:
            sys.exit(f"FAIL: no tenure {c['id']}")
        if h['end'] and h['end'] != c['end']:
            sys.exit(f"FAIL: {c['id']} ends {h['end']}, not {c['end']}: move it to CONFLICTS")
        h['end'], h['endPrecision'] = c['end'], precision(c['end'])
        if c['ended']:
            h['ended'] = c['ended']
        h.pop('stillInPostOn', None)
        add_citations(h, cite(c['facts']))
        closed.append(c['id'])
        for f in c['facts']:
            note(f, 'added: the end of the held tenure its successor followed', c['id'])
    agreed_tenures = []
    for tid, fids in AGREE.items():
        h = held_tenures.get(tid)
        if not h:
            sys.exit(f'FAIL: no tenure {tid}')
        add_citations(h, cite(fids))
        agreed_tenures.append(tid)
        for f in fids:
            if f in REFINE:
                note(f, 'agrees: cited; its finer date is listed for the owner (one source)', tid)
            else:
                note(f, 'agrees: cited on the tenure Civgraph holds', tid)

    # ---- tenures the research corrects, confirms or adds (w55-parties)
    researched = []
    for r in RESEARCHED_TENURES:
        if r.get('id'):
            found = [h for h in held_tenures.values() if h['id'] == r['id']]
        else:
            found = [h for h in held_tenures.values() if h['officeId'] == r['office'] and h['personId'] == r['person']]
        if len(found) != 1:
            sys.exit(f"FAIL: {len(found)} held tenures for {r.get('id') or (r['office'], r['person'])}")
        h = found[0]
        for k, v in r.get('set', {}).items():
            h[k] = v
        if r.get('note') and r['note'] not in (h.get('note') or ''):
            h['note'] = f"{h['note']} {r['note']}" if h.get('note') else r['note']
        add_citations(h, cite(r.get('facts', [])) + web(r['web']))
        old = h['id']
        h['id'] = tenure_key(h)
        researched.append(h['id'] if old == h['id'] else f"{old} -> {h['id']}")
        for f in r.get('facts', []):
            note(f, 'agrees: the research (w55) settles the held tenure on this date', h['id'])
    for t in RESEARCHED_NEW_TENURES:
        if t['office'] not in office_ids:
            sys.exit(f"FAIL: no office {t['office']}")
        row = {'id': None, 'personId': t['person'], 'officeId': t['office'], 'start': t['start'], 'startPrecision': precision(t['start']),
               'end': t.get('end'), 'endPrecision': precision(t.get('end')), 'began': t.get('began'), 'ended': t.get('ended')}
        if not rec.person(t['person']):
            sys.exit(f"FAIL: person {t['person']} is not in the records build")
        if t.get('note'):
            row['note'] = t['note']
        row['matchedBy'] = f"name, party and the period ({t['how']}); named in the sources cited"
        row['citations'] = web(t['web'])
        row['id'] = tenure_key(row)
        # journal-stage5-offices runs after this step and cites a tenure this step holds instead of adding its own,
        # so its file's tenure of the same person and office (from its last run) is no clash
        if any(h['personId'] == row['personId'] and h['officeId'] == row['officeId']
               for name, doc in tenure_docs.items() if name not in LATER_STEP_TENURES for h in doc['tenures']):
            sys.exit(f"FAIL: {row['id']} beside a held tenure")
        new_tenures.append(row)
        researched.append(row['id'])

    # ---- affiliations
    held_aff = {x['id'] for x in aff_doc['affiliations']}
    new_aff = []
    for pid, party, kind, start, sev, end, eev, fids, text in AFFILIATIONS:
        if party not in entity_ids:
            sys.exit(f'FAIL: {party} is no party_registry.json id')
        row = {'personId': pid, 'partyId': party, 'kind': kind, 'start': start, 'startPrecision': precision(start), 'startEvent': sev,
               'end': end, 'endPrecision': precision(end), 'endEvent': eev}
        if text:
            row['note'] = text
        row['citations'] = cite(fids)
        row['matchedBy'] = matched_by(pid, 'named in the article')
        row['id'] = affiliation_id(row)
        if row['id'] in held_aff:
            sys.exit(f"FAIL: affiliation {row['id']} is held")
        held_aff.add(row['id'])
        new_aff.append(row)
        for f in fids:
            note(f, 'added: affiliation', row['id'])
    aff_doc['affiliations'] += new_aff

    # ---- the rest: conflicts, unsettled, journal-offices, out of scope
    decided = {x['fact'] for x in report}
    for fid, r in staged.items():
        if fid in decided:
            continue
        if fid in RESOLVED:
            note(fid, 'resolved: settled by research (w55-parties): ' + RESOLVED[fid][1])
        elif fid in conflicts:
            note(fid, 'conflict: for the owner', conflicts[fid][1])
        elif fid in UNSETTLED:
            note(fid, 'unsettled: two sources disagree, nothing held (for the owner)', UNSETTLED[fid])
        elif fid in w40:
            note(fid, 'held: taken by the journal-offices step (import_journal_offices.py)')
        elif fid in w40_not and fid not in OUT:
            note(fid, 'out of scope: left out by the journal-offices step: ' + w40_not[fid])
        elif out_table.get(fid):
            note(fid, 'out of scope: ' + out_table[fid])
        elif r['stage'] == '5' and r['event'] == 'leader':
            note(fid, 'listed: a leadership change; the person is named only in the text (not placed here)')
        elif r['stage'] == '5' and r['confidence'] != 'high' and r['event'] in ('founded', 'dissolved', 'renamed', 'merged', 'split', 'registered', 'deregistered'):
            note(fid, f"listed: {r['confidence'] or 'no'} confidence, not settled by a held event")
        elif fid in OUT:
            note(fid, 'agrees in substance with a fact taken here or by the journal-offices step: not taken twice')
        else:
            note(fid, 'out of scope: ' + rule_out(r))

    # ---- report
    with open(os.path.join(a.report, 'party-facts.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(report[0].keys()))
        w.writeheader()
        for row in sorted(report, key=lambda x: (x['result'].split(':')[0], x['target'], x['fact'])):
            w.writerow(row)
    with open(os.path.join(a.report, 'owner-list.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.writer(fh)
        w.writerow(['kind', 'fact', 'journal fact', 'journal citation', 'held'])
        for kind, table in (('conflict', conflicts), ('unsettled', UNSETTLED), ('refinement (one source)', REFINE),
                            ('resolved by research (w55)', RESOLVED)):
            for fid, v in table.items():
                c = cite([fid])[0]
                fact, held = (v if isinstance(v, tuple) else (v, ''))
                w.writerow([kind, fid, fact, f"{c['title']}, p. {c.get('page', '?')}, {c.get('url', '')}", held])
    counts = collections.Counter(x['result'].split(':')[0] for x in report)
    summary = {'facts': len(report), 'by_result': dict(counts), 'distinct_facts': len({x['fact'] for x in report}),
               'new_events': new_events, 'agreed_events': sorted(set(agreed_events)), 'new_parties': [e['id'] for e in new_entities],
               'new_institutions': [i['id'] for i in added_inst], 'new_offices': [o['id'] for o in added_off],
               'new_tenures': [t['id'] for t in new_tenures], 'closed_tenures': closed, 'agreed_tenures': agreed_tenures,
               'new_affiliations': [x['id'] for x in new_aff], 'researched_tenures': researched}
    json.dump(summary, open(os.path.join(a.report, 'summary.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f"{len(staged)} staged party facts: " + ', '.join(f'{k} {v}' for k, v in sorted(counts.items())))
    print(f'{len(new_events)} new events, {len(set(agreed_events))} held events cited, {len(new_entities)} new parties, '
          f'{len(new_tenures)} new tenures, {len(closed)} closed, {len(agreed_tenures)} held tenures cited, {len(new_aff)} affiliations')

    if not a.write:
        return
    dump(EVENTS_FILE, ev_doc)
    if new_entities:
        dump(REGISTRY_FILE, reg_doc, indent=2)   # the registry's own layout
    dump(OFFICES_FILE, off_doc)
    for name, doc in tenure_docs.items():
        dump(os.path.join(TENURES_DIR, name), doc)
    dump(os.path.join(TENURES_DIR, OUT_TENURES), {
        'schemaVersion': 1,
        'description': 'Party-leader tenures from journal articles the owner holds (owner\'s go of 12 December 2026): Coakley\'s '
                       'minor parties (Irish Political Studies 25, 2010), the Irish political data yearbooks and the European Journal '
                       'of Political Research Political Data Yearbook, and Laffan (Irish Historical Studies 17, 1971) on Sinn Féin in '
                       '1917. Facts only, each cited to the article and page. Written by scripts/ingest/facts/import_journal_parties.py. '
                       'Schema: data/schemas/tenures.schema.json.',
        'tenures': sorted(new_tenures, key=lambda t: t['id']),
    })
    dump(AFFIL_FILE, aff_doc)


if __name__ == '__main__':
    main()
