"""Load the party-strength tables of the stage-5 journal articles (data/elections/parties/party-strength.json).

The yearbooks of Irish Political Studies print, each year, the seats every party held in the Dáil, the Seanad,
the European Parliament, the Northern Ireland Assembly, the Northern Ireland seats in the Commons and each
Northern Ireland district council at the year's end (a "state of the parties"). The stage-5 extraction holds 706
such rows in 46 tables (journal-articles-catalogue stage5, facts.csv). The owner said yes on 17 Dec 2026 to adding them
after checking them (w58-facts).

Each table was checked, against its total and against a second record of the same date (CHECKS below): the
Oireachtas members data, the Northern Ireland Assembly members data, the UK Parliament members data, Wikipedia's
lists of changes during a term, and Civgraph's own election results and by-elections. A table is taken when the
second record gives the same seats on the date, or when every difference is one the table itself explains (its
stated basis). A table is left out, each with its reason in the report, when its rows do not add up, when it
differs from the second record in a way it does not explain, or when the records disagree among themselves.

  python scripts/ingest/facts/import_journal_party_strength.py --stage5 <stage5 dir> --catalogue <catalogue.sqlite>
      --report <dir> [--write]

Writes data/elections/parties/party-strength.json (schema data/schemas/party-strength.schema.json) and, in the
report directory, party-strength.csv: every one of the facts and what became of it. Re-running is idempotent: the
file is written whole from the facts and the checks.
"""
import argparse
import collections
import csv
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from import_irish_parliament import Citations  # noqa: E402
from import_journal_offices import dump  # noqa: E402

REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
OUT = os.path.join(REPO, 'data', 'elections', 'parties', 'party-strength.json')
# the 24 tables (article, the extraction's name for the table) whose seats-only rows are states of the parties
# (w55-stage5's ledger: 706 rows); the other seats-only rows of these articles are election results.
TABLES = {
    ('10.1080/0790718042000336172', 'state of the parties (september 2003)'),
    ('10.1080/07907180701419284', 'council seats (31 dec 2005)'),
    ('10.1080/07907180701419284', 'ni seats (31 dec 2005)'),
    ('10.1080/07907180701419284', 'state of parties (31 dec 2005; suspended)'),
    ('10.1080/07907180701768029', 'outgoing dail seats before 2007 election'),
    ('10.1080/07907180902823870', 'state of the parties'),
    ('10.1080/07907181003703565', 'composition'),
    ('10.1080/07907184.2011.571950', 'seats as at 31 december 2010'),
    ('10.1080/07907184.2012.675169', 'state of the parties'),
    ('10.1080/07907184.2013.786567', 'state of parties (31 dec 2012)'),
    ('10.1080/07907184.2014.937908', 'state of the parties'),
    ('10.1080/07907184.2015.1059973', 'composition'),
    ('10.1080/07907184.2016.1198108', 'seats as at 31 december 2015'),
    ('10.1080/07907184.2017.1375712', 'council seats (31 dec 2016)'),
    ('10.1080/07907184.2017.1375712', 'ni seats (31 dec 2016)'),
    ('10.1080/07907184.2017.1375712', 'state of parties (31 dec 2016)'),
    ('10.1080/07907184.2017.1395203', 'composition'),
    ('10.1080/07907184.2018.1507700', 'state of the parties'),
    ('10.1080/07907184.2019.1594623', 'district council seats as at 2018'),
    ('10.1080/07907184.2020.1776516', 'composition'),
    ('10.1080/07907184.2021.1938360', 'seats as at 31 december 2020'),
    ('10.1080/1364298042000232211', 'council seats (31 dec 2002)'),
    ('10.1080/1364298042000232211', 'ni seats (31 dec 2002)'),
    ('10.1080/1364298042000232211', 'state of parties (31 dec 2002)'),
}
OTHER_MEASURES = ('votes', 'vote_pct', 'candidates', 'electorate', 'turnout_pct')
ACCESSED = '2026-12-17'
DESCRIPTION = (
    'The seats each party held in a body on a date, as the yearbooks of Irish Political Studies print them (the '
    'stage-5 extraction of the journal articles the owner holds, 12 December 2026; owner\'s yes of 17 December 2026). '
    'Each table is taken only after a check against a second record of the same date, named in check; the tables '
    'left out, and why, are in the import report (w58-facts). Facts only, each cited to the article, page and table. '
    'Written by scripts/ingest/facts/import_journal_party_strength.py. Schema: data/schemas/party-strength.schema.json.')

ROI_BODIES = {'dail-eireann', 'seanad-eireann', 'ireland-european'}


def fold(s):
    s = unicodedata.normalize('NFKD', s or '')
    return re.sub(r'\s+', ' ', ''.join(c for c in s if not unicodedata.combining(c))).strip().lower()


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', fold(s)).strip('-')


# ---------------------------------------------------------------- what a row is
# printed label (folded) -> (kind, party id or None). A party Civgraph does not register keeps no id.
PARTIES = {
    'fianna fail': 'fianna-fail', 'fine gael': 'fine-gael', 'labour': 'labour-party-ireland',
    'labour party': 'labour-party-ireland', 'progressive democrats': 'progressive-democrats',
    'sinn fein': 'sinn-fein', 'sf': 'sinn-fein', 'socialist party': 'socialist-party',
    'people before profit': 'pbp', 'pbp': 'pbp', 'solidarity-people before profit': 'solidarity-pbp',
    'solidarity - people before profit': 'solidarity-pbp', 'independents 4 change': 'independents-4-change',
    'social democrats': 'social-democrats', 'right to change': 'right-to-change', 'aontu': 'aontu',
    'dup': 'dup', 'uup': 'uup', 'sdlp': 'sdlp', 'alliance': 'alliance', 'apni': 'alliance', 'tuv': 'tuv',
    'pup': 'pup', 'ukup': 'ukup', 'ni21': 'ni21', 'ukip': 'ukip',
    # The registry's party (its Browse page; label-folds.json folds the shorter printing into it).
    'workers and unemployed action group': 'workers-and-unemployed-action-group', 'wuag': 'workers-and-unemployed-action-group',
    'workers and unemployed action': 'workers-and-unemployed-action-group',
    # The United Left of Joan Collins and Clare Daly (founded April 2013): the site's party of its 2014 local candidates.
    'united left': 'united-left',
    # Rónán Mullen's party, in the registry since 20 Dec 2026 (the owner's yes).
    'human dignity alliance': 'human-dignity-alliance',
    'renua ireland': 'renua', 'stop the water tax - socialist party': 'socialist-party',
    'anti austerity alliance': 'anti-austerity-alliance', 'people before profit alliance': 'pbp',
    'niwc': None, 'niup': None, 'uuap': None, 'independent unionist': None,
}
GREENS = {'greens', 'green', 'green party'}
INDEPENDENTS = {'independent', 'independents', 'independent pds', 'independents (incl. joe higgins)'}


def row_kind(label, body):
    k = fold(label)
    if k in GREENS:
        return 'party', ('green-ie' if body in ROI_BODIES else 'green-party-ni')
    if k in INDEPENDENTS:
        return 'independents', None
    if k == 'others':
        return 'others', None
    if k in PARTIES:
        return 'party', PARTIES[k]
    raise SystemExit(f'party-strength: no reading for the row label {label!r}')


def target(body_col, area_col):
    """(body, council, area) of a table, from the extraction's body and area columns."""
    b = fold(body_col)
    if 'dail' in b:
        return 'dail-eireann', None, None
    if 'seanad' in b:
        return 'seanad-eireann', None, None
    if 'european' in b:
        return 'ireland-european', None, None
    if 'assembly' in b:
        return 'northern-ireland-assembly', None, None
    if 'commons' in b:
        return 'house-of-commons-of-the-united-kingdom', None, 'northern-ireland'
    if 'council' in b or b.startswith('local'):
        a = fold(area_col)
        if a == 'all districts':
            return 'local-government', None, 'northern-ireland'
        return 'local-government', COUNCILS_2014.get(a) or ('ni-1973-' + slug(area_col)), None
    raise SystemExit(f'party-strength: no body for {body_col!r}')


COUNCILS_2014 = {
    'antrim and newtownabbey': 'ni-2014-antrim-and-newtownabbey', 'antrim & newtownabbey': 'ni-2014-antrim-and-newtownabbey',
    'armagh, banbridge and craigavon': 'ni-2014-armagh-banbridge-and-craigavon',
    'armagh, banbridge & craigavon': 'ni-2014-armagh-banbridge-and-craigavon',
    'belfast city': 'ni-2014-belfast',
    'causeway coast and glens': 'ni-2014-causeway-coast-and-glens', 'causeway coast & glens': 'ni-2014-causeway-coast-and-glens',
    'derry and strabane': 'ni-2014-derry-city-and-strabane', 'derry & strabane': 'ni-2014-derry-city-and-strabane',
    'fermanagh and omagh': 'ni-2014-fermanagh-and-omagh', 'fermanagh & omagh': 'ni-2014-fermanagh-and-omagh',
    'lisburn and castlereagh': 'ni-2014-lisburn-and-castlereagh', 'lisburn & castlereagh': 'ni-2014-lisburn-and-castlereagh',
    'mid and east antrim': 'ni-2014-mid-and-east-antrim', 'mid & east antrim': 'ni-2014-mid-and-east-antrim',
    'mid ulster': 'ni-2014-mid-ulster', 'mid-ulster': 'ni-2014-mid-ulster',
    'newry, mourne and down': 'ni-2014-newry-mourne-and-down', 'newry, mourne & down': 'ni-2014-newry-mourne-and-down',
    'north down and ards': 'ni-2014-ards-and-north-down', 'north down & ards': 'ni-2014-ards-and-north-down',
}

# ---------------------------------------------------------------- the second records
def _wp(title, part):
    return {'kind': 'web', 'title': f'{title} (Wikipedia, {part})',
            'url': 'https://en.wikipedia.org/wiki/' + title.replace(' ', '_'), 'accessed': ACCESSED}


def _oir(chamber, house, nth):
    return {'kind': 'official', 'title': f'Houses of the Oireachtas open data: members of the {nth} {dict(dail='Dáil', seanad='Seanad')[chamber]} and their parties',
            'publisher': 'Houses of the Oireachtas',
            'url': f'https://api.oireachtas.ie/v1/members?chamber={chamber}&house_no={house}&limit=400', 'accessed': ACCESSED}


def _nia(date):
    return {'kind': 'official', 'title': f'Northern Ireland Assembly open data: members on {date}', 'publisher': 'Northern Ireland Assembly',
            'url': f'https://data.niassembly.gov.uk/members.asmx/GetAllMembersByGivenDate_JSON?specificDate={date}',
            'accessed': ACCESSED}


UKP = {'kind': 'official', 'title': 'UK Parliament Members API: the members for the 18 Northern Ireland seats and their party history',
       'publisher': 'UK Parliament', 'url': 'https://members-api.parliament.uk/', 'accessed': ACCESSED}
RECORDS_NOTE = 'Civgraph\'s election results'

ADD, OUT_ = 'add', 'out'

# snapshot id -> the check. verdict add: taken, with against/how/citations; verdict out: left out, with why.
# size: the body's seats when the table prints no total row; vacant: a vacancy the table names in a note.
CHECKS = {
    # ---- Dáil Éireann
    'dail-eireann:2003-09': dict(verdict=ADD, table='Table 2.1', size=166, against=['oireachtas-members'],
        how='The 29th Dáil members data gives the same seats for 1 to 26 September 2003 (Michael Collins left the '
            'Fianna Fáil whip on 27 September).', cites=[_oir('dail', 29, '29th')]),
    'dail-eireann:2007-04-29': dict(verdict=OUT_, why='Fianna Fáil 80 where the members data gives 79 on the day; it '
        'matches only if Michael Collins, without the whip from 2003, is counted Fianna Fáil, which the table does not say.'),
    'dail-eireann:2008-12-31': dict(verdict=OUT_, why='Fianna Fáil 77 where the members data gives 76; it matches only '
        'if Jim McDaid, who lost the whip on 13 November 2008, is counted Fianna Fáil, which the table does not say.'),
    'dail-eireann:2009-12-31': dict(verdict=ADD, table='Table 2.1', size=166, vacant=1, against=['oireachtas-members'],
        how='The 30th Dáil members data gives the same seats on 31 December 2009, with Donegal South-West vacant '
            '(the data dates Pat the Cope Gallagher\'s membership past his election to the European Parliament).',
        cites=[_oir('dail', 30, '30th')]),
    'dail-eireann:2010-12-31': dict(verdict=ADD, table='Table 2.1', against=['oireachtas-members'],
        basis='Fianna Fáil 74 includes the Ceann Comhairle and 3 TDs without the whip.',
        how='The 30th Dáil members data gives Fianna Fáil 71 with the whip; the 3 TDs without it (Devins, Scanlon, '
            'Mattie McGrath) make the table\'s 74. Three seats vacant (Cullen, Lee, McDaid had resigned; the data '
            'dates their membership past it). Every other row the same.', cites=[_oir('dail', 30, '30th')]),
    'dail-eireann:2012-12-31': dict(verdict=OUT_, why='An as-elected table: on its stated basis it can give Fine Gael 75 '
        'and Labour 38 (the members data gives 74 and 33), but its Socialist Party 2 still counts Clare Daly, who left '
        'the party on 31 August 2012 (the data: Socialist Party 1, independents 21).'),
    'dail-eireann:2013-12-31': dict(verdict=ADD, table='Table 2.1', size=166, against=['oireachtas-members'],
        how='The 31st Dáil members data gives the same seats on 31 December 2013 (its 26 independents are the table\'s '
            '24 and the United Left\'s 2, Clare Daly and Joan Collins; Colm Keaveney joined Fianna Fáil on 3 December).',
        cites=[_oir('dail', 31, '31st')]),
    'dail-eireann:2015-12-31': dict(verdict=OUT_, why='Its rows add up to 167 for a Dáil of 166 (the medium-confidence '
        'rows were read from a garbled table).'),
    'dail-eireann:2017-12-31': dict(verdict=ADD, table='Table 2.1', size=158, against=['oireachtas-members', 'wikipedia'],
        how='The 32nd Dáil members data gives the same seats on 31 December 2017 by party; its 5 Independents 4 Change are '
            'the technical group, of whom 3 were the party (Collins, Daly, Wallace), Wikipedia\'s 32nd Dáil.',
        cites=[_oir('dail', 32, '32nd'), _wp('32nd Dáil', 'membership changes')]),
    'dail-eireann:2020-12-31': dict(verdict=ADD, table='Table 2.1', against=['oireachtas-members'],
        how='The 33rd Dáil members data gives the same seats on 31 December 2020 (Right to Change is Joan Collins, '
            'whom the data files under Independents 4 Change).', cites=[_oir('dail', 33, '33rd')]),
    # ---- Seanad Éireann
    'seanad-eireann:2008-12-31': dict(verdict=ADD, table='Table 2.2', size=60, against=['oireachtas-members', 'wikipedia'],
        how='The 23rd Seanad members data gives the same seats; Wikipedia\'s 23rd Seanad lists no change of party before 2009.',
        cites=[_oir('seanad', 23, '23rd'), _wp('23rd Seanad', 'changes')]),
    'seanad-eireann:2009-12-31': dict(verdict=OUT_, why='Medium-confidence rows: Fianna Fáil 28, Fine Gael 15 and no '
        'Progressive Democrats where Wikipedia\'s 23rd Seanad gives 27, 15 and none with one seat vacant; the rows add '
        'to 60 though the table notes a vacancy.'),
    'seanad-eireann:2012-12-31': dict(verdict=OUT_, why='Fine Gael 19 and independents 13: Paul Coghlan\'s move to Fine '
        'Gael in February 2012 is not in it (Wikipedia\'s 24th Seanad: Fine Gael 20, independents 12).'),
    'seanad-eireann:2013-12-31': dict(verdict=ADD, table='Table 2.2', size=60, against=['wikipedia'],
        how='Wikipedia\'s 24th Seanad, from the seats at its first sitting (Fine Gael 19, Fianna Fáil 14, Labour 12, '
            'Sinn Féin 3, independents 12) through its changes (Coghlan to Fine Gael, Heffernan without the Labour whip, '
            'McAleese resigned, Healy Eames and Bradford without the Fine Gael whip, Naughton appointed) gives the same '
            'seats on 31 December 2013.', cites=[_wp('24th Seanad', 'composition and changes')]),
    'seanad-eireann:2017-12-31': dict(verdict=OUT_, why='Fianna Fáil 14 and independents 15 where Wikipedia\'s 25th '
        'Seanad gives 13 and 16 (Brian Ó Domhnaill left Fianna Fáil on 15 December 2016).'),
    'seanad-eireann:2020-12-31': dict(verdict=ADD, table='Table 2.1', against=['wikipedia'],
        how='Wikipedia\'s 26th Seanad gives the same seats on 31 December 2020 (Fine Gael less Michael D\'Arcy, who '
            'resigned; Sinn Féin less Elisha McCallion, who resigned; Rónán Mullen for the Human Dignity Alliance).',
        cites=[_wp('26th Seanad', 'composition and changes')]),
    # ---- European Parliament (Ireland)
    'ireland-european:2013-12-31': dict(verdict=ADD, table='Table 2.6', size=12, against=['wikipedia'],
        how='Wikipedia\'s list of the members for Ireland 2009-2014 and its replacements (Paul Murphy for Joe Higgins, '
            'Phil Prendergast for Alan Kelly, Emer Costello for Proinsias De Rossa) give the same seats; Nessa Childers '
            'left the Labour group on 5 April 2013.',
        cites=[_wp('List of members of the European Parliament for Ireland, 2009–2014', 'members and changes'),
               _wp('Nessa Childers', 'party')]),
    'ireland-european:2016-12-31': dict(verdict=OUT_, why='Counts Brian Crowley as Fianna Fáil; he lost the Fianna Fáil '
        'whip on 24 June 2014 and Wikipedia\'s list of members for Ireland 2014-2019 shows him independent.'),
    'ireland-european:2017-12-31': dict(verdict=OUT_, why='Counts Brian Crowley as Fianna Fáil, as the 2016 table '
        '(without the whip from 24 June 2014).'),
    # ---- Northern Ireland Assembly
    'northern-ireland-assembly:2002-12-31': dict(verdict=OUT_, why='Its rows add up to 88 for an Assembly of 108 '
        '(the low-confidence rows were read from a garbled table).'),
    'northern-ireland-assembly:2005-12-31': dict(verdict=OUT_, why='Three records disagree: the table gives DUP 33, '
        'UUP 24, Sinn Féin 24; Wikipedia (Paul Berry suspended from the DUP in July 2005, Francie Molloy suspended from '
        'Sinn Féin in November 2005) gives DUP 32 and Sinn Féin 23; the Assembly members data '
        'gives DUP 31 and UUP 26 (the Assembly was suspended).'),
    'northern-ireland-assembly:2011-12-31': dict(verdict=ADD, table='Table 2.1', size=108, against=['ni-assembly-members'],
        how='The Assembly members data gives the same seats on 31 December 2011.', cites=[_nia('2011-12-31')]),
    'northern-ireland-assembly:2014-12-31': dict(verdict=ADD, table='Table 2.1.1', size=108, against=['ni-assembly-members'],
        how='The Assembly members data gives the same seats on 31 December 2014.', cites=[_nia('2014-12-31')]),
    'northern-ireland-assembly:2016-12-31': dict(verdict=ADD, table='Table 2.1.1', size=108, against=['ni-assembly-members'],
        how='The Assembly members data gives the same seats on 31 December 2016.', cites=[_nia('2016-12-31')]),
    # ---- the Northern Ireland seats in the Commons
    **{f'house-of-commons-of-the-united-kingdom:northern-ireland:{d}': dict(
        verdict=ADD, table=t, size=18, against=['uk-parliament-members', 'civgraph-election-records'],
        how=f'The UK Parliament members data for the 18 seats, and Civgraph\'s general elections and by-elections, give '
            f'the same seats on {d}.', cites=[UKP])
       for d, t in (('2002-12-31', None), ('2005-12-31', 'Table 2.1'), ('2011-12-31', 'Table 2.2'),
                    ('2014-12-31', 'Table 2.2.1'), ('2016-12-31', 'Table 2.2.1'), ('2019-12-31', 'Table 2.2.1'))},
    # ---- district councils, all together
    'local-government:northern-ireland:2011-12-31': dict(verdict=OUT_, why='The Ulster Unionist row is missing: its '
        'rows add up to 483 for 582 seats.'),
}

# ---- each district council: taken when the table gives the seats the second record gives, else left out
COUNCIL_TABLES = {'2002-12-31': None, '2005-12-31': 'Table 2.3', '2016-12-31': 'Table 2.4.1', '2018-12-31': 'Table 2.4.1'}
COUNCIL_OUT = {
    'ni-1973-antrim:2002-12-31': 'UUP 8 and SDLP 4 where the 2001 results give 7 and 5: the Ulster Unionist won the '
        'Antrim Town by-election of 15 May 2002, but the seat it filled is not on record, so the table cannot be checked.',
    'ni-1973-armagh:2005-12-31': 'Its medium-confidence rows (a garbled table) add up to 21 for a council of 22; the '
        '2005 results give SDLP 6, the table 5.',
    'ni-2014-belfast:2016-12-31': 'UUP 7 and DUP 12: Graham Craig\'s move from the UUP to the DUP on 28 October 2016 '
        '(Wikipedia\'s changes during the term) is not in it.',
    'ni-2014-causeway-coast-and-glens:2016-12-31': 'UUP 9 and DUP 11: the move of a UUP councillor (Callan) to the DUP '
        'on 26 October 2016 is not in it.',
    'ni-2014-derry-city-and-strabane:2016-12-31': 'SDLP 7 and others 8 where the 2014 results and the changes during '
        'the term give 8 and 7.',
    'ni-2014-lisburn-and-castlereagh:2016-12-31': 'SDLP 3 and others 1 where the 2014 results and the changes during '
        'the term give 4 and none.',
    'ni-2014-newry-mourne-and-down:2016-12-31': 'TUV 1 and Sinn Féin 13 where the 2014 results and the changes during '
        'the term give none and 14.',
    'ni-2014-antrim-and-newtownabbey:2018-12-31': 'UUP 12 and others 1 where the record gives 13 and none (the seat '
        'went back to the UUP on 4 December 2017).',
    'ni-2014-armagh-banbridge-and-craigavon:2018-12-31': 'Sinn Féin 8 and others 3: Darren Lennon\'s move from Sinn Féin '
        'to Aontú in February 2018 is not in it.',
    'ni-2014-causeway-coast-and-glens:2018-12-31': 'TUV 3 and DUP 12: Alan McKillop\'s move from the TUV to the DUP on 23 '
        'November 2018 is not in it.',
    'ni-2014-lisburn-and-castlereagh:2018-12-31': 'Its rows add up to 41 for a council of 40.',
    'ni-2014-mid-and-east-antrim:2018-12-31': 'DUP 17 and others 4 where the record gives 16 and 5; Billy Henry\'s move '
        'from the DUP is dated only "2018-2019", so the table cannot be checked.',
}
WP_2014 = {
    'ni-2014-antrim-and-newtownabbey': '2014 Antrim and Newtownabbey Borough Council election',
    'ni-2014-armagh-banbridge-and-craigavon': '2014 Armagh, Banbridge and Craigavon District Council election',
    'ni-2014-belfast': '2014 Belfast City Council election',
    'ni-2014-causeway-coast-and-glens': '2014 Causeway Coast and Glens Borough Council election',
    'ni-2014-derry-city-and-strabane': '2014 Derry City and Strabane District Council election',
    'ni-2014-fermanagh-and-omagh': '2014 Fermanagh and Omagh District Council election',
    'ni-2014-lisburn-and-castlereagh': '2014 Lisburn and Castlereagh City Council election',
    'ni-2014-mid-and-east-antrim': '2014 Mid and East Antrim District Council election',
    'ni-2014-mid-ulster': '2014 Mid Ulster District Council election',
    'ni-2014-newry-mourne-and-down': '2014 Newry, Mourne and Down District Council election',
    'ni-2014-ards-and-north-down': '2014 North Down and Ards District Council election',
}


def council_check(council, date):
    key = f'{council}:{date}'
    if key in COUNCIL_OUT:
        return dict(verdict=OUT_, why=COUNCIL_OUT[key])
    if council.startswith('ni-1973-'):
        year = '2001' if date.startswith('2002') else '2005'
        return dict(verdict=ADD, table=COUNCIL_TABLES[date], against=['civgraph-election-records'],
                    how=f'Civgraph\'s {year} district council results, with the by-elections it holds to the date, give '
                        f'the same seats (defections between elections are not in those records, and no list of them '
                        f'for the term was found).',
                    # Shown with the table (owner's yes of 18 Dec 2026, w59-seats: keep the 2002 and 2005
                    # tables, with this note).
                    note='Checked against Civgraph\'s own election results and by-elections only: no list of '
                         'defections for this term was found.')
    return dict(verdict=ADD, table=COUNCIL_TABLES[date], against=['civgraph-election-records', 'wikipedia'],
                how='Civgraph\'s 2014 district council results, with the changes during the term Wikipedia lists for '
                    f'the council, give the same seats on {date}.',
                cites=[_wp(WP_2014[council], 'changes during the term')])


def precision(date):
    return {4: 'year', 7: 'month', 10: 'day'}[len(date)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--stage5', required=True)
    ap.add_argument('--catalogue')
    ap.add_argument('--report', required=True)
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    cites = Citations(a.catalogue)
    rows = [r for r in csv.DictReader(open(os.path.join(a.stage5, 'facts.csv'), encoding='utf-8-sig'))
            if r['fact_type'] == 'election_aggregate' and (r['doi'], fold(r['election'])) in TABLES
            and r['seats'].strip() and not any(r[k].strip() for k in OTHER_MEASURES)]
    groups = collections.OrderedDict()
    for r in rows:
        body, council, area = target(r['body'], r['area'])
        sid = ':'.join(x for x in (body, council or area, r['date']) if x)
        groups.setdefault(sid, dict(body=body, council=council, area=area, date=r['date'], rows=[]))['rows'].append(r)

    snapshots, report = [], []
    for sid, g in sorted(groups.items()):
        chk = council_check(g['council'], g['date']) if g['council'] else CHECKS.get(sid)
        if chk is None:
            raise SystemExit(f'party-strength: no check for {sid}')
        seats, vacant, total, problems = [], chk.get('vacant', 0), None, []
        for r in g['rows']:
            label, n = r['party'].strip(), int(r['seats'])
            k = fold(label)
            if k == 'vacant':
                vacant += n
            elif k == 'all':
                total = n
            else:
                kind, pid = row_kind(label, g['body'])
                seat = {'printedAs': label, 'kind': kind}
                if pid:
                    seat['partyId'] = pid
                seat.update(seats=n, fact=r['fact_id'])
                seats.append(seat)
        held = sum(s['seats'] for s in seats) + vacant
        total = total if total is not None else chk.get('size', held)
        if held != total:
            problems.append(f'seats and vacancies add up to {held}, not {total}')
        verdict = chk['verdict']
        if verdict == ADD and problems:
            raise SystemExit(f'party-strength: {sid} is checked but {problems[0]}')
        if verdict == ADD:
            s = {'id': sid, 'body': g['body']}
            if g['council']:
                s['council'] = g['council']
            if g['area']:
                s['area'] = g['area']
            s.update(date=g['date'], precision=precision(g['date']), total=total)
            if vacant:
                s['vacant'] = vacant
            if chk.get('basis'):
                s['basis'] = chk['basis']
            if chk.get('note'):
                s['note'] = chk['note']
            if chk.get('table'):
                s['table'] = chk['table']
            s['seats'] = seats
            check = {'against': chk['against'], 'how': chk['how']}
            if chk.get('cites'):
                check['citations'] = chk['cites']
            s['check'] = check
            first = g['rows'][0]
            cit = cites.article(first)
            if chk.get('table'):
                cit['note'] = chk['table']
            s['citations'] = [cit]
            snapshots.append(s)
        for r in g['rows']:
            report.append({'fact': r['fact_id'], 'confidence': r['confidence'], 'snapshot': sid, 'row': r['party'],
                           'seats': r['seats'], 'result': 'added' if verdict == ADD else 'left out',
                           'why': chk.get('how') if verdict == ADD else chk['why']})

    doc = {'schemaVersion': 1, 'description': DESCRIPTION, 'snapshots': snapshots}
    os.makedirs(a.report, exist_ok=True)
    with open(os.path.join(a.report, 'party-strength.csv'), 'w', encoding='utf-8-sig', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(report[0]))
        w.writeheader()
        w.writerows(report)
    added = sum(1 for r in report if r['result'] == 'added')
    out_tables = sorted({r['snapshot'] for r in report if r['result'] != 'added'})
    print(f'{len(report)} facts in {len(groups)} tables: {added} added in {len(snapshots)} snapshots, '
          f'{len(report) - added} left out in {len(out_tables)} tables')
    if a.write:
        dump(OUT, doc)
        print(f'wrote {os.path.relpath(OUT, REPO)}')


if __name__ == '__main__':
    main()
