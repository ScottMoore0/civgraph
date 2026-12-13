#!/usr/bin/env python3
"""Offices of the stage-5 journal extraction (owner's go of 12 Dec 2026, "import all staged facts", re-using
the journal-offices source class he approved on 3-5 Dec 2026): facts only, each cited to its author, title,
journal, volume, year, page and DOI; no text of an article is held.

Inputs (outside the repository):
  --stage5     core-pdfs-catalogue/stage5: facts.csv and comparison.csv (the matcher's status and the review's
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
Oireachtas records' years, ireland-governments.json). Re-running is idempotent: the stage-5 office facts'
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
    # Sinn Féin's held institution (party-sinn-fein) is Northern Ireland's; its Dáil front bench is the state's
    {'id': 'party-sinn-fein-oireachtas', 'name': 'Sinn Féin (Oireachtas front bench)', 'kind': 'party', 'jurisdiction': 'ireland', 'partyId': 'sinn-fein'},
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
         'lab': ('irish-labour', 'Labour Party', 'party-irish-labour'), 'sf': ('sinn-fein', 'Sinn Féin', 'party-sinn-fein-oireachtas')}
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
# medium-confidence facts settled by a check (fact id -> how)
SETTLED = {}
# a person the evidence matcher cannot reach (a registered non-candidate): fact person (folded) -> (id, evidence)
REGISTERED = {
    'paul murphy': ('900062', 'the Paul Murphy Civgraph registers as a Northern Ireland Office minister (Minister of State 1997-99), '
                              'the only one it holds in the Northern Ireland Office'),
    'richard needham': ('900051', 'the Richard Needham Civgraph registers as a Northern Ireland Office minister (Environment, '
                                  'Health and Social Services, Economic Development)'),
}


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
    mine_facts = {r['fact_id'] for r in rows}
    cites = Citations(a.catalogue)

    def cite(fids):
        out, seen = [], set()
        for fid in fids:
            c = cites.article(facts[fid])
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
        if scope == 'nio':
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
        matched = (f'name, party and membership in the period (Oireachtas member code {oir}); {how}' if oir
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
