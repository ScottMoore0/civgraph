#!/usr/bin/env python3
"""Build data/elections/persons/person_registry.json for the CURRENT election data.

WHY A V2. Persons have no identifier in render/metadata/elections-test2. The browse
builder keys them `personId || name:<slugified name>`, no candidate carries a personId,
so the key is the NAME -- and every name cleanup silently creates a new person and
orphans the old. "A Cecil Walker" became "Cecil Walker" and took 4,348 person records
with it.

WHAT ALREADY EXISTED, and is preserved. scripts/ingest/persons/person_registry.json holds 2,388
CURATED persons with stable numeric PersonIDs, canonical names, name variants and
career histories. Its source workbook (Full election tables.xlsx) is gone from the
archive and scripts/apply_person_ids.py writes to an `_aggregates.json` layout that no
longer exists, so it is real but unwired and covers roughly a fifth of the people in the
current data. Those 2,388 ids are carried forward unchanged -- curated identity is not
rebuilt from inference.

HOW THE REST ARE DERIVED, and the limits of the evidence.

Every candidacy carries an `id`, but it is not uniformly a person id:

  * 31 ids are ROW INDICES, not people. Id '1' appears on 2,260 candidacies across 103
    contests under unrelated names. Detected -- not hardcoded -- as ids carrying more
    than one distinct name, and discarded as identity evidence.
  * The rest split into two source systems, numeric and 'T'-prefixed. Where one name
    holds one id of each kind, their contest sets are disjoint in 944 of 945 cases: the
    same person recorded twice, once per system. Those ARE merged.
  * Where one name holds several ids from the SAME system, that is not evidence of one
    person -- two same-named candidates in one system are more likely two people. Those
    are NOT merged; they are emitted separately and flagged needsReview.

CONSERVATISM IS THE POINT. A wrong merge silently fuses two careers and is invisible; a
wrong split is visible and fixable. Nothing is merged on name alone.
"""
import os, re, sys, json, glob, argparse, collections, unicodedata

import display_names
import ei_relatives
import kept_apart
import person_id_issued
import person_join_rule
import person_lifespans
import published_person_ids

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
# Record build paths (scripts/records/paths.py): the legacy locations unless CIVGRAPH_BUILD_DIR is set.
_RP = __import__('runpy').run_path(os.path.join(REPO, 'scripts', 'records', 'paths.py'))
# render/, not test/: the directory was renamed and these constants were not.
# Every one of these scripts globbed an empty path and did nothing, silently.
META = _RP['ELECTION_BUNDLE_DIR']
OLD = os.path.join(HERE, 'person_registry.json')
OUT = os.path.join(REPO, 'data', 'elections', 'persons')
REG = os.path.join(OUT, 'person_registry.json')
CROSSWALK = os.path.join(OUT, 'official-person-crosswalk.json')
# Rows the lifespan veto moved off, or kept on, a person they fall outside the life of.
LIFE_REPORT = os.path.join(REPO, 'tmp', 'person-lifespan-veto.csv')



def party_of(c):
    """A candidate's party; "No party recorded" (before 1832) is none, so it is never
    evidence that two candidates are one man."""
    p = (c.get('party') or '').strip()
    return '' if p == 'No party recorded' else p

def matchkey(v):
    t = re.sub(r'\s+', ' ', str(v or '')).strip()
    t = unicodedata.normalize('NFKD', t)
    t = ''.join(c for c in t if not unicodedata.combining(c))
    t = t.lower().replace('’', "'").replace('‘', "'")
    return re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9 ]+", ' ', t)).strip()


def ns(i):
    # A council-specific id ('T3551993284-castlereagh', split from an id the import shared across
    # councils) stays in its source system, so it never reads as a second system's one id for the name.
    m = re.match(r'^(T?\d+)-[a-z0-9-]+$', i)
    i = m.group(1) if m else i
    return 'T' if i.startswith('T') else ('N' if i.isdigit() else 'O')


_crosswalk = None


def official_ids(c):
    """A candidacy's official person ids, with the Wikidata item that holds them
    ("wikidata:Q..."), so ids of one person in two systems meet in one key."""
    global _crosswalk
    if _crosswalk is None:
        _crosswalk = json.load(open(CROSSWALK, encoding='utf-8')).get('ids', {}) if os.path.exists(CROSSWALK) else {}
    offs = set(c.get('officialPersonIds') or [])
    offs |= {'wikidata:' + _crosswalk[o] for o in offs if o in _crosswalk}
    return tuple(sorted(offs))


# Northern Ireland borough and urban district councils before 1973, each its own body. Their
# result files carry no candidate ids, so each row's id is its name and party (see
# across_a_generation below).
PRE1973_COUNCIL_BODIES = {
    'belfast-county-borough-council',
    'belfast-county-borough-council-aldermen',
    'strabane-urban-district-council',
    'londonderry-county-borough-council',
    'armagh-county-council',
    'armagh-urban-district-council',
    'keady-urban-district-council',
    'lurgan-borough-council',
    'lurgan-rural-district-council',
    'portadown-borough-council',
    'armagh-rural-district-council',
    'newry-no-2-rural-district-council',
    'tandragee-rural-district-council',
    'moira-rural-district-council',
    'aghalee-rural-district-council',
    'tandragee-urban-district-council',
    'castleblayney-no-2-rural-district-council',
    # NI councils 1923-67, instalment 1 (2026-11).
    'londonderry-county-borough-council-aldermen',
    'antrim-town-commissioners',
    'aughnacloy-town-commissioners',
    'ballycastle-urban-district-council',
    'ballyclare-urban-district-council',
    'ballymena-borough-council',
    'ballymoney-urban-district-council',
    'banbridge-urban-district-council',
    'bangor-borough-council',
    'carrickfergus-borough-council',
    'coleraine-borough-council',
    'cookstown-urban-district-council',
    'donaghadee-urban-district-council',
    'downpatrick-urban-district-council',
    'dromore-urban-district-council',
    'dungannon-urban-district-council',
    'enniskillen-borough-council',
    'enniskillen-borough-council-aldermen',
    'gilford-town-commissioners',
    'holywood-urban-district-council',
    'kilkeel-urban-district-council',
    'larne-borough-council',
    'limavady-urban-district-council',
    'lisburn-borough-council',
    'newcastle-urban-district-council',
    'newry-urban-district-council',
    'newtownabbey-urban-district-council',
    'newtownards-borough-council',
    'omagh-urban-district-council',
    'portrush-urban-district-council',
    'portstewart-urban-district-council',
    'warrenpoint-urban-district-council',
    'whitehead-urban-district-council',
    # NI councils 1923-67, instalment 2 (2026-11): the county councils and rural districts.
    'antrim-county-council',
    'down-county-council',
    'fermanagh-county-council',
    'londonderry-county-council',
    'tyrone-county-council',
    'antrim-rural-district-council',
    'ballycastle-rural-district-council',
    'ballymena-rural-district-council',
    'ballymoney-rural-district-council',
    'banbridge-rural-district-council',
    'belfast-rural-district-council',
    'castlederg-rural-district-council',
    'castlereagh-rural-district-council',
    'clogher-rural-district-council',
    'coleraine-rural-district-council',
    'cookstown-rural-district-council',
    'dungannon-rural-district-council',
    'east-down-rural-district-council',
    'enniskillen-rural-district-council',
    'hillsborough-rural-district-council',
    'irvinestown-rural-district-council',
    'larne-rural-district-council',
    'limavady-rural-district-council',
    'lisburn-rural-district-council',
    'lisnaskea-rural-district-council',
    'londonderry-rural-district-council',
    'magherafelt-rural-district-council',
    'newry-no-1-rural-district-council',
    'north-down-rural-district-council',
    'omagh-rural-district-council',
    'south-down-rural-district-council',
    'strabane-rural-district-council',
}


LABEL_BLANKED = os.path.join(OUT, 'label-blanked-identity-keys.csv')


def label_blanked_identity_keys():
    """A CORRECTED LABEL IS NOT A NEW MAN. A pre-1973 council row carries no candidate id, so its
    candidacy id is its name and printed label ("William Byers|UUP"), and that id is the row's
    identity key here and in apply_person_ids_v2.py. Under the owner's printed-label rule of
    5 Nov 2026, 319 labels inferred from a man's other elections were set to blank, which gave
    their rows a new id ("William Byers|") and, at the next re-stamp, a new person: William
    Byers's Armagh County Council candidacies of 1902 and 1911 left his 1899-1920 career.

    data/elections/persons/label-blanked-identity-keys.csv records, for each such row (election
    key, constituency, name), the candidacy id it had before its label was blanked. That id, not
    the row's current one, is its identity key, so it stays with the person it was. It joins
    nothing on name: each row keeps the exact key it had.

    The same file settles name-keyed rows the papers show to be other men, or one man (the
    owner-approved merge leads of 12 Nov 2026): two William Houstons sat for Broughshane and
    Glenravel at once in 1958-67, and the Glenravel rows carry a key of their own; Larne Rural
    District's John Boyd of Ballynure is printed "John Boyd" to 1933 and "J. Boyd" in 1936 and
    1939, and all six rows carry one key. A key listed here is declared, not a row index, so it
    may hold rows printed under several forms of the one name (see bad_ids). Returns {(election, constituency,
    name): identity_key}."""
    if not os.path.exists(LABEL_BLANKED):
        return {}
    import csv
    out = {}
    with open(LABEL_BLANKED, encoding='utf-8', newline='') as fh:
        for row in csv.DictReader(fh):
            k = (row['election'], row['constituency'], row['name'])
            if k in out:
                sys.exit(f'FAIL: {LABEL_BLANKED} lists {k} twice')
            out[k] = row['identity_key']
    return out



# An id's span and the silence that make it two careers (split_implausible_careers, and the joins after it).
MAX_PLAUSIBLE_SPAN, MIN_SILENCE = 60, 25

def split_implausible_careers(groups, rows):
    """IMPLAUSIBLE CAREERS ARE SPLIT AT THEIR LONGEST SILENCE (see the build). An id that spans more than 60
    years with a gap of 25 or more is two careers; each half keeps the id, keyed with its years.

    A row a declared key took off a candidacy id (label-blanked-identity-keys.csv; the row's `was_id`)
    still counts towards that id's span. Splitting a man's earliest or latest rows off must not shorten the
    id's span below 60 years and so join the two namesakes this rule kept apart: the Clogher Robert Reid of
    1905-08 and the Ballymena one of 1958-64 were held apart only by the Armagh rows of 1899, which the split
    of 23 Dec 2026 gave a key of their own (w64-combined, 24 Dec 2026). A half with no rows is never made.
    Changes groups in place; returns [(key, last year before the silence, first year after)]."""
    moved_years = collections.defaultdict(set)
    for r in rows:
        if r.get('was_id') and r['year']:
            moved_years[r['was_id']].add(r['year'])
    career_splits = []
    for k in [k for k in groups if k[0] in ('src', 'id')]:
        own = sorted({r['year'] for r in groups[k] if r['year']})
        yrs = sorted(set(own) | (moved_years.get(k[1], set()) if k[0] == 'id' else set()))
        if len(yrs) < 2 or yrs[-1] - yrs[0] <= MAX_PLAUSIBLE_SPAN:
            continue
        gap, last_before, first_after = max((yrs[i + 1] - yrs[i], yrs[i], yrs[i + 1]) for i in range(len(yrs) - 1))
        if gap < MIN_SILENCE:
            continue
        early = [r for r in groups[k] if (r['year'] or 0) <= last_before]
        late = [r for r in groups[k] if (r['year'] or 0) >= first_after]
        if not early or not late:
            continue
        del groups[k]
        groups[k + ('%d-%d' % (min((r['year'] for r in early if r['year']), default=last_before), last_before),)] = early
        groups[k + ('%d-%d' % (first_after, max((r['year'] for r in late if r['year']), default=first_after)),)] = late
        career_splits.append((k, last_before, first_after))
    return career_splits

def declared_row(keys, election, constituency, candidate):
    """The row of label-blanked-identity-keys.csv that lists this candidacy: its name, or, where two
    candidates of one name stood in one contest, the name and the first preferences
    ("William Walsh #398": the two Labour men of Mayo South in 1943 share ElectionsIreland's id
    2108). The votes hold when a count sheet renumbers the candidates."""
    name, votes = candidate.get('name') or '', candidate.get('firstPrefs')
    k = (election, str(constituency or ''), name)
    return k if k in keys or not votes else (*k[:2], f'{name} #{votes}')


SOURCE_PERSON = re.compile(r'^(ei|ie):\d+$')


def declared_identity(key, cid, src):
    """A DECLARED KEY OUTRANKS AN ELECTIONSIRELAND OR IRELANDELECTION ID. Both sources fuse some
    namesakes under one id: ElectionsIreland 1338 holds three Daniel Kennedys (Leix-Offaly's
    Farmers candidate, the Labour man of Ballagh and the Clann na Poblachta man of Rearcross), and
    IrelandElection.com 1845 gives the Mayo TD Micheál Ó Móráin's Castlebar council seat to the
    Galway councillor of that name. For a row label-blanked-identity-keys.csv lists, the key it
    declares decides: a key that is itself an ElectionsIreland or IrelandElection id ("ei:1927")
    becomes the row's source person id; any other key becomes its candidacy id, and the row's
    ElectionsIreland or IrelandElection id is set aside. Rows the file does not list, and source
    ids of other kinds (a Wikipedia title), are untouched. Returns (candidacy id, source id)."""
    if SOURCE_PERSON.match(key):
        return cid, key
    return key, ('' if SOURCE_PERSON.match(src or '') else src)


def check_label_blanked_used(keys, used):
    """A listed row the election data no longer has (renamed, moved) would silently fall back to
    its new key and change person: fail instead, so the file is corrected with the data."""
    stale = sorted(set(keys) - set(used))
    if stale:
        sys.exit(f'FAIL: {len(stale)} row(s) of {os.path.relpath(LABEL_BLANKED, REPO)} are not in the election data '
                 f'(first: {stale[0]}); update the file to the row as it now stands')


UNNAMED = os.path.join(OUT, 'unnamed-candidacies.csv')


def named_after_import():
    """A ROW NAMED AFTER IMPORT BRINGS NO PRIOR JOIN. Some 2014 and 2019 Northern Ireland council
    rows were imported with a placeholder for a name ("Party", "Voice"); they are listed, by
    candidate id, in data/elections/persons/unnamed-candidacies.csv and were named later by
    candidateById fixes (official-records-2026-10-23). While they shared a placeholder name, the
    merge pass joined rows of one seat and party at consecutive elections, and the registry kept
    those joins once the rows had their real names: Maurice Devenney (Faughan 2014) and Graham
    Warke (Faughan 2019) were one person, 104872. Returns the set of those candidate ids; a prior
    join involving one of them is kept only where the joined rows still share a name."""
    if not os.path.exists(UNNAMED):
        return set()
    import csv
    with open(UNNAMED, encoding='utf-8', newline='') as fh:
        return {str(row['candidate_id']).strip() for row in csv.DictReader(fh) if str(row.get('candidate_id') or '').strip()}


def council_area(council):
    """The county a Republic council belongs to: "Cork City Council" and "Cork County Council"
    are one area, as are Dublin's city and county councils, so a councillor who moves between
    a city and its county stays one person."""
    c = re.sub(r'\s+', ' ', str(council or '')).strip()
    if re.search(r'Fingal|South Dublin|D[uú]n Laoghaire|Dublin', c, re.I):
        return 'dublin'
    c = re.sub(r'\([^)]*\)|\b(North|South) Riding\b', ' ', c)  # Tipperary's two ridings are one county
    c = re.sub(r'\b(City and County|County|City|Borough|Town|Urban District|Corporation)\b.*$', '', c, flags=re.I).strip()
    return matchkey(c)


# The candidacy kind of a party's list (packages/core/src/election-domain.mjs PARTY_LIST_CANDIDACY).
PARTY_LIST = 'party-list'


def scan():
    rows = []
    councils = {}
    blanked, blanked_used = label_blanked_identity_keys(), set()
    rule = person_join_rule.Reader(REPO)
    def council_of(source_file):
        if not source_file:
            return ''
        if source_file not in councils:
            try:
                councils[source_file] = json.load(open(os.path.join(REPO, source_file), encoding='utf-8')).get('council') or ''
            except (OSError, ValueError):
                councils[source_file] = ''
        return councils[source_file]
    for f in sorted(glob.glob(os.path.join(META, '*.json'))):
        d = json.load(open(f, encoding='utf-8'))
        # Referendum options ("Yes", "No") are not people. Registered as two, they carried
        # 1,207 candidacies each across 87 years and headed every over-merge report.
        if str(d.get('contestType') or '') == 'referendum':
            continue
        date = str(d.get('date') or '')
        yr = date[:4]
        for r in d.get('results') or []:
            contest = rule.contest(d, r)
            area = council_area(council_of(r.get('sourceFile'))) if d.get('bodySlug') == 'ireland-local' else ''
            for c in (r.get('candidates') or []):
                nm = (c.get('name') or '').strip()
                if not nm:
                    continue
                # A party's list (the 1996 Forum's "UUP list": candidacyKind "party-list",
                # election-domain.mjs summarizeForumRows) is not a person (owner, 4 Dec 2026);
                # the ids it had are retired (packages/core/src/retired-person-ids.mjs).
                if c.get('candidacyKind') == PARTY_LIST:
                    continue
                cid = str(c.get('id') or '').strip()
                src = str(c.get('sourcePersonId') or '').strip()
                bk = declared_row(blanked, d.get('key'), r.get('constituency'), c)
                was_id = ''
                if bk in blanked:
                    was_id = cid
                    cid, src = declared_identity(blanked[bk], cid, src)
                    blanked_used.add(bk)
                    was_id = was_id if was_id != cid else ''
                rows.append({'id': cid, 'was_id': was_id, 'name': nm, 'area': area,
                             'cons': str(r.get('constituency') or ''),
                             'src': src,
                             'key': d.get('key'), 'body': d.get('bodySlug'),
                             'year': int(yr) if yr.isdigit() else 0,
                             'date': date,
                             'party': party_of(c),
                             'off': official_ids(c),
                             'facts': rule.candidacy(contest, c)})
    check_label_blanked_used(blanked, blanked_used)
    return rows


NONCANDIDATES = os.path.join(OUT, 'non-candidate-persons.json')
COUNTIES = os.path.join(OUT, 'ni-council-counties.json')
NONCANDIDATE_BLOCK = (900001, 999999)


def group_identity_keys(k, rows, bad_ids):
    """A group's keys as person_id_confirmed_merges.csv records a person's (find_split_persons.stable_keys):
    its source person ids and candidacy ids, and "name:<match key>" for a group keyed by name or with
    neither."""
    keys = {r['id'] for r in rows if r['id'] and r['id'] not in bad_ids} | {r['src'] for r in rows if r['src']}
    if k[0] == 'name' or not keys:
        keys |= {'name:' + matchkey(r['name']) for r in rows}
    return keys


def held_back_by_keys(keys, merged, drops_of_keep, drop_keys, claimed, bad_ids):
    """THE HALF A CONFIRMED MERGE RETIRED IS FOUND BY ITS KEYS, NOT ONLY ITS YEARS. held_back_drops matched
    a merged-away half by the years the merge log recorded for it; a new row with the half's key widened
    them (Warrenpoint 1920 joined Charles S. O'Hare's Newry 1926 row, merged 139768 -> 139767), the half
    was not recognised, was joined back into its survivor, and the 139768 redirect was lost. The confirmed
    merge's drop_keys find it whatever its years (person_id_issued.held_back_drops_by_keys); the caller
    then tries the years for the drops no keys found. Returns {group key: drop id}."""
    return person_id_issued.held_back_drops_by_keys(
        [(k, group_identity_keys(k, merged[k], bad_ids), [r['year'] for r in merged[k] if r['year']]) for k in keys],
        drops_of_keep, drop_keys, claimed)


def curated_name_guard(old_reg, prev, declared, apart_rules):
    """A NEW PERSON NEVER TAKES SOMEBODY ELSE'S PUBLISHED OR RETIRED ID BY NAME. A group with no prior
    evidence took the curated id of its name (person_registry.json beside this script) whenever it was
    free in this build. Some curated ids were never registry persons but had pages, stamped from a
    source's own person ids (the 1996 Forum candidates), and some were merged away (redirects): on
    5 Dec 2026 w41-missing-rounds' Samuel Stevenson of Ballyclare 1920 took 43948, the Forum's Samuel
    Stevenson, and Robert Mitchell of Larne 1920 took 52824, a redirect into 9619. Returns
    refuse(pid, rows) -> reason or '' (person_id_issued.curated_name_refusal): the published ids are
    the person-address and graph-id ledgers', the retired ids those of the merge logs, the confirmed
    merges, the IE-EI crosswalk and the prior registry's mergedFrom."""
    published = person_id_issued.published_ids(os.path.join(OUT, 'published-person-addresses.json'),
                                               os.path.join(REPO, 'data', 'elections', 'published-graph-ids.json'))
    retired = person_id_issued.retired_ids(old_reg, [os.path.join(OUT, f) for f in (
        'person_id_merges.csv', 'person_id_confirmed_merges.csv', 'ie-ei-crosswalk.csv')])

    def refuse(pid, rows):
        prior = prev.get(pid)
        theirs = set((prior or {}).get('sourceIds') or []) | set((prior or {}).get('sourcePersonIds') or [])
        return person_id_issued.curated_name_refusal(
            pid, prior is not None, published, retired,
            any(r['id'] in declared for r in rows if r.get('id')),
            bool(prior) and kept_apart.apart(apart_rules, kept_apart.group_keys(rows), theirs))
    return refuse


def registered_persons(candidate_entities):
    """People who never stood (Northern Ireland Office ministers, civil servants, party
    officers), registered so offices and affiliations can name them. They keep the ids written
    in non-candidate-persons.json, a block (900001+) candidate ids never reach, and are
    appended after the candidate entities so nothing above changes when one is added.

    A registered person who has since been found among the candidates (an official id or a
    Wikidata item both carry) is an error to fix in the file, not something to merge here."""
    if not os.path.exists(NONCANDIDATES):
        return []
    doc = json.load(open(NONCANDIDATES, encoding='utf-8'))
    lo, hi = NONCANDIDATE_BLOCK
    taken = {e['personId'] for e in candidate_entities}
    if any(pid >= lo for pid in taken):
        sys.exit(f'FAIL: a candidate id reached the registered block ({lo}+); widen the gap before building')
    official = {o: e['personId'] for e in candidate_entities for o in e.get('officialPersonIds') or []}
    out, seen = [], set()
    for p in doc.get('persons') or []:
        pid = int(p['personId'])
        if not lo <= pid <= hi or pid in seen:
            sys.exit(f'FAIL: registered person id {pid} outside {lo}-{hi} or repeated')
        seen.add(pid)
        clash = [o for o in p.get('officialPersonIds') or [] if o in official]
        if clash:
            sys.exit(f'FAIL: registered person {pid} ({p["displayName"]}) shares {clash[0]} with candidate p{official[clash[0]]}; '
                     'merge the two in non-candidate-persons.json first')
        names = sorted({p['displayName'], *(p.get('aliases') or [])}, key=lambda s: (-len(s), s))
        out.append({'id': f'p{pid}', 'personId': pid, 'displayName': p['displayName'], 'aliases': names,
                    'matchKeys': sorted({matchkey(n) for n in names}), 'sourceIds': [], 'sourcePersonIds': [],
                    'officialPersonIds': sorted(p.get('officialPersonIds') or []), 'candidacies': 0, 'contests': 0,
                    'firstYear': None, 'lastYear': None, 'bodies': [], 'parties': [], 'keyedBy': 'registered',
                    'provenance': 'registered non-candidate (data/elections/persons/non-candidate-persons.json)',
                    'provisional': False})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--force', action='store_true')
    args = ap.parse_args()
    if os.path.exists(REG) and not args.force:
        sys.exit(f'{REG} exists; it is the hand-edited source of truth. --force to rebuild.')

    # The registry this run replaces. Its ids are load-bearing: they are stamped into
    # render/metadata/elections-test2, carried into the browse indexes and D1, and they
    # appear in person URLs. Rebuilding from scratch would renumber everybody, so every
    # group that still corresponds to a person already in the registry keeps that
    # person's id. Only groups that genuinely changed -- a fused career split apart, a
    # split career joined -- see new numbers, and a retired id is never handed out again.
    prev = {}
    prev_max = 0
    old_reg = None
    if os.path.exists(REG):
        old_reg = json.load(open(REG, encoding='utf-8'))
        # The registry and merge log as they were before this re-stamp: the persons step's gate
        # (published_person_ids.py, run by audit_person_ids.py) checks that no published id is
        # handed to another identity, retired or merged without a confirmed merge (or an approved
        # IE-EI-CROSSWALK step, owner decision of 6 Dec 2026, "Do 1-5", item 3). After a re-stamp
        # the gate failed, the snapshot is kept, so a second run is checked against the same registry.
        kept = published_person_ids.snapshot_before(os.path.join(REPO, 'tmp', 'persons'), REG,
                                                    os.path.join(OUT, 'person_id_merges.csv'))
        if kept:
            print(kept)
        for e in old_reg.get('entities') or []:
            # Registered non-candidates are not built from candidacies and live in an id block
            # of their own: they never lend an id, a name or a match key to a candidate group.
            if e.get('keyedBy') == 'registered':
                continue
            prev[e['personId']] = e
            prev_max = max(prev_max, int(e['personId']))
    prev_by_person = collections.defaultdict(set)
    prev_by_source = collections.defaultdict(set)
    prev_by_key = collections.defaultdict(set)
    prev_by_official = collections.defaultdict(set)
    prev_by_namerows = collections.defaultdict(set)
    for pid, e in prev.items():
        for sp in e.get('sourcePersonIds') or []:
            prev_by_person[sp].add(pid)
        for sid in e.get('sourceIds') or []:
            prev_by_source[sid].add(pid)
        for mk in e.get('matchKeys') or []:
            prev_by_key[mk].add(pid)
        for mk in e.get('nameKeyedRows') or []:
            prev_by_namerows[mk].add(pid)
        for o in e.get('officialPersonIds') or []:
            prev_by_official[o].add(pid)

    curated = {}
    if os.path.exists(OLD):
        old = json.load(open(OLD, encoding='utf-8'))
        for pid, p in old['persons'].items():
            for k in (p.get('matchKeys') or []) + [matchkey(n) for n in (p.get('nameVariants') or [])]:
                curated.setdefault(k, (int(pid), p))
        next_id = int(old.get('meta', {}).get('nextId') or 100012)
    else:
        next_id = 100012

    rows = scan()
    chosen_names = display_names.load()
    names_by_id = collections.defaultdict(set)
    for r in rows:
        if r['id']:
            names_by_id[r['id']].add(r['name'])
    # An id under several names is a row index, not a person -- unless it is an identity key
    # label-blanked-identity-keys.csv declares, which names one person printed in several forms.
    declared = set(label_blanked_identity_keys().values())
    bad_ids = {i for i, n in names_by_id.items() if len(n) > 1 and i not in declared}

    # Three keys, strongest first.
    #
    #   src   the person as the SOURCE names them. ElectionsIreland links every
    #         candidate to candidate.cfm?ID=<n> and that id is the person: it follows
    #         Seamus Pattison from 1961 to 1997, and the two Jim Gibbonses of
    #         Carlow-Kilkenny hold ids of their own. This is the only key in the set
    #         that is evidence rather than inference, and it is the only one that can
    #         separate two people who share a name.
    #   id    the candidacy id, where it is not a row index.
    #   name  the fallback, and the cause of both failure modes the audit reports.
    groups = collections.defaultdict(list)
    for r in rows:
        if r['src']:
            k = ('src', r['src'])
        elif r['id'] and r['id'] not in bad_ids:
            k = ('id', r['id'])
        else:
            k = ('name', matchkey(r['name']))
        groups[k].append(r)

    # A COUNCILLOR'S NAME DOES NOT TRAVEL. Most rows of the 1974, 1979 and 1985 Republic local
    # elections carry no id, so they fell into the group of their bare name, beside every
    # namesake on record: a Naas councillor of 1974-85 with the Cumann na nGaedheal TD John
    # O'Neill of 1927 (61 such careers in a trial build, 25 to 63 years apart). A local row with
    # no id stays with others of its name only where they are in the same council area (a
    # county, its city with it) and within 15 years of one of them; the rows of a name that
    # chain together that way are one person, and any other local rows of the name are others.
    # Rows of other bodies with no id keep their name group as before, without the local rows.
    LOCAL_GAP = 15
    AREA_WORDS = {'dublin': ('dublin', 'dun laoghaire', 'fingal', 'rathdown'), 'laois': ('laois', 'leix', 'laoighis'),
                  'offaly': ('offaly',), 'tipperary': ('tipperary',)}
    local_splits = 0
    for k in [k for k in groups if k[0] == 'name']:
        local = [r for r in groups[k] if r['body'] == 'ireland-local']
        if not local:
            continue
        rest = [r for r in groups[k] if r['body'] != 'ireland-local']
        clusters = []
        for r in sorted(local, key=lambda r: (r['area'], r['year'])):
            home = next((cl for cl in clusters if cl[0]['area'] == r['area'] and r['area']
                         and any(abs((x['year'] or 0) - (r['year'] or 0)) <= LOCAL_GAP for x in cl)), None)
            if home is None:
                clusters.append([r])
            else:
                home.append(r)
        # A run of local rows is the same person as the name's other rows (a TD's Dail career,
        # say) where one of those is in a constituency named for the same county and within 15
        # years: Beverley Cooper Flynn, Mayo county councillor in 1999 and TD for Mayo.
        def same_county(row, area):
            words = AREA_WORDS.get(area, (area,))
            cons = matchkey(row['cons'])
            return bool(area) and any(re.search(r'(^| )%s( |$)' % re.escape(w), cons) for w in words)
        joined = [cl for cl in clusters if any(same_county(x, cl[0]['area']) and abs((x['year'] or 0) - (r['year'] or 0)) <= LOCAL_GAP
                                               for x in rest for r in cl)]
        rest = rest + [r for cl in joined for r in cl]
        clusters = [cl for cl in clusters if cl not in joined]
        if not clusters:
            continue
        if not rest and len(clusters) == 1:
            continue
        del groups[k]
        if rest:
            groups[k] = rest
        for cl in clusters:
            yrs = sorted({r['year'] for r in cl if r['year']})
            groups[k + ('local:%s:%d-%d' % (cl[0]['area'] or 'unknown', yrs[0] if yrs else 0, yrs[-1] if yrs else 0),)] = cl
        local_splits += 1

    # IMPLAUSIBLE CAREERS ARE SPLIT AT THEIR LONGEST SILENCE. An id -- the source's own
    # person id or a candidacy id -- that spans more than 60 years with a gap of 25 or more
    # is not one career: John Hanna, Belfast Labour at Stormont in 1921, is not the UUP
    # councillor of 1989-2011, and William Graham, Independent Unionist in 1929, is not the
    # UUP candidate of 1997-2011. Measured on the data, this rule separates exactly those
    # four Northern Ireland ids and the source-asserted ones with the same shape, and
    # nothing else. It is still a rule, not a proof, and it only ever splits: a wrong split
    # is visible and fixable, a wrong merge is neither. Each half keeps the id and records
    # its years as `era`, which the stamper uses to pick the right half for a contest.
    career_splits = split_implausible_careers(groups, rows)

    # OFFICIAL IDS DECIDE. The Houses of the Oireachtas, the NI Assembly, the UK Parliament
    # and Democracy Club each give a person one id (data/elections/persons/
    # official-person-ids.json, carried on candidacies as officialPersonIds). They are the
    # strongest evidence in the data, stronger than ElectionsIreland's ids, which fuse some
    # namesakes (two Patrick O'Reillys of Cavan share ei:1986):
    #   a group holding two ids of one system is two people, and is split by the id, each
    #     row without an id going with the id-holding rows nearest it in time and body;
    #   groups holding the same id are one person, and are joined, unless that would put
    #     two ids of one system together or the groups stood in the same contest.
    # Split halves are keyed (src, id, 'official:<id>') so the prior-join pass below leaves
    # them apart; each half records the years it covers as its `era`.
    def off_by_system(offs):
        out = collections.defaultdict(set)
        for o in offs:
            out[o.split(':', 1)[0]].add(o)
        return out

    # Wikidata ties one person's ids in different systems together (data/elections/persons/
    # official-person-crosswalk.json): Roy Beggs Sr is UK Parliament 646, his son NI Assembly 8
    # and Democracy Club 7132, and nothing in the ids alone says those are two men.
    crosswalk, lifespans = {}, {}
    if os.path.exists(CROSSWALK):
        _cw = json.load(open(CROSSWALK, encoding='utf-8'))
        crosswalk, lifespans = _cw.get('ids') or {}, _cw.get('people') or {}

    def outside_life(offs, year):
        """True when Wikidata's dates for the person these ids name rule the year out:
        before he turned 18 (the youngest anyone may stand, for a council) or after his death."""
        if not year:
            return False
        for o in offs:
            if not o.startswith('wikidata:'):
                continue
            life = lifespans.get(o[9:]) or {}
            born, died = str(life.get('born') or '')[:4], str(life.get('died') or '')[:4]
            if (born.isdigit() and year < int(born) + 18) or (died.isdigit() and year > int(died)):
                return True
        return False

    def conflicts(a, b):
        sa, sb = off_by_system(a), off_by_system(b)
        if any(sa[s] and sb[s] and sa[s].isdisjoint(sb[s]) for s in sa):
            return True
        qa = {crosswalk[o] for o in a if o in crosswalk}
        qb = {crosswalk[o] for o in b if o in crosswalk}
        return bool(qa and qb and qa.isdisjoint(qb))

    # A group whose official ids name two people is split. Rows sharing an id are one person;
    # those pieces are then joined, nearest in time first, wherever no id (or Wikidata) says
    # they are two people: Mark Durkan's Assembly rows (AIMS 32) join his Westminster rows
    # (UK Parliament 1594), not his nephew's (AIMS 287). Rows with no id go to the piece
    # nearest them in time, in the same body where there is one.
    official_splits = 0
    for k in list(groups):
        v = groups[k]
        offs = {o for r in v for o in r['off']}
        if len(offs) < 2:
            continue
        pieces = []
        for r in v:
            if not r['off']:
                continue
            hit = [pc for pc in pieces if pc['ids'] & set(r['off'])]
            merged_pc = {'ids': set(r['off']), 'rows': [r]}
            for pc in hit:
                merged_pc['ids'] |= pc['ids']
                merged_pc['rows'] += pc['rows']
                pieces.remove(pc)
            pieces.append(merged_pc)
        if not any(conflicts(a['ids'], b['ids']) for i, a in enumerate(pieces) for b in pieces[i + 1:]):
            continue
        def years(pc):
            ys = [r['year'] for r in pc['rows'] if r['year']] or [0]
            return min(ys), max(ys)
        while True:
            best = None
            for i, a in enumerate(pieces):
                for b in pieces[i + 1:]:
                    if conflicts(a['ids'], b['ids']):
                        continue
                    (a0, a1), (b0, b1) = years(a), years(b)
                    gap = max(0, max(a0, b0) - min(a1, b1))
                    if best is None or gap < best[0]:
                        best = (gap, a, b)
            if best is None:
                break
            _, a, b = best
            a['ids'] |= b['ids']
            a['rows'] += b['rows']
            pieces.remove(b)
        if len(pieces) < 2:
            continue
        for r in v:
            if r['off']:
                continue
            def distance(pc):
                # Never a person Wikidata's dates rule out (the 1982 Assembly's Roy Beggs is the
                # father: the son was 20, which allows it, but the father is not ruled out and the
                # name and body decide). Then the piece whose rows go by this row's exact name
                # ("Roy Beggs", not "Roy Beggs Jr"), one in the same body, the nearest in time.
                same_name = sum(1 for x in pc['rows'] if x['name'] == r['name']) / len(pc['rows'])
                same_body = [x for x in pc['rows'] if x['body'] == r['body']]
                near = same_body or pc['rows']
                # Nor a piece already standing in this contest: one person is one candidacy
                # (the losing Patrick O'Reilly of Cavan 1951 is not the one elected beside him).
                same_contest = any(x['key'] == r['key'] for x in pc['rows'])
                return (same_contest, outside_life(pc['ids'], r['year']), -same_name, 0 if same_body else 1,
                        min(abs((x['year'] or 0) - (r['year'] or 0)) for x in near), -len(pc['rows']))
            min(pieces, key=distance)['rows'].append(r)
        # A candidacy id the source put on both people (Mark H. Durkan's 2016 Foyle row carries
        # his uncle's 16260) stays with the piece that holds most of its rows. Elsewhere it is
        # dropped, or it would carry the uncle's other ids and prior joins into the nephew.
        holders = collections.defaultdict(collections.Counter)
        for i, pc in enumerate(pieces):
            for r in pc['rows']:
                if r['id']:
                    holders[r['id']][i] += 1
        for i, pc in enumerate(pieces):
            for j, r in enumerate(pc['rows']):
                if r['id'] and len(holders[r['id']]) > 1 and holders[r['id']].most_common(1)[0][0] != i:
                    pc['rows'][j] = dict(r, id='')
        del groups[k]
        for pc in pieces:
            groups[k[:2] + ('official:' + min(pc['ids']),)] = pc['rows']
        official_splits += 1

    official_joins = 0
    by_official = collections.defaultdict(list)
    for k, v in groups.items():
        for o in {o for r in v for o in r['off']}:
            by_official[o].append(k)
    for o, keys in sorted(by_official.items()):
        keys = [k for k in dict.fromkeys(keys) if k in groups]
        if len(keys) < 2:
            continue
        keys.sort(key=lambda k: (-len(groups[k]), str(k)))
        lead = keys[0]
        for k in keys[1:]:
            if k not in groups or lead not in groups:
                continue
            lead_offs = {x for r in groups[lead] for x in r['off']}
            their_offs = {x for r in groups[k] for x in r['off']}
            if conflicts(lead_offs, their_offs):
                continue
            if {r['key'] for r in groups[lead]} & {r['key'] for r in groups[k]}:
                continue
            groups[lead].extend(groups.pop(k))
            for oo in their_offs:
                by_official[oo] = [lead if x == k else x for x in by_official[oo]]
            official_joins += 1
    # A LIFE IS A LIMIT. Where a group's official ids name one person whose dates Wikidata
    # gives, a row of that group falling before he was 18 or after his death is someone else:
    # the 1927 Cumann na nGaedheal TD John O'Neill is not the Naas councillor of 1974-99. Such
    # rows, having no official id of their own, become a group of their own.
    outside_life_rows = 0
    for k in list(groups):
        v = groups[k]
        qids = {o for r in v for o in r['off'] if o.startswith('wikidata:')}
        if len(qids) != 1:
            continue
        out = [r for r in v if not r['off'] and outside_life(qids, r['year'])]
        if not out:
            continue
        groups[k] = [r for r in v if r not in out]
        groups[k[:2] + ('outside-life',)] = out
        outside_life_rows += len(out)
    print(f'official ids: {official_splits:,} group(s) split, {official_joins:,} join(s); '
          f'{outside_life_rows:,} row(s) outside the life of the person their group names')

    # NOTHING IS FOLDED IN ON A NAME. An earlier version of this pulled name-keyed
    # groups into a src group wherever exactly one src group answered to that name and
    # the two had never shared a contest, on the theory that it was one person whose
    # other contests had not been harvested. It merged a Northern Ireland local-
    # government Seamus Doyle into a Dail Seamus Doyle and produced 231 source-keyed
    # people with hundred-year careers -- the precise defect the ids were harvested to
    # cure, reintroduced with a longer reach. A person whose contests are only partly
    # harvested is left split, because a split is visible and fixable and a wrong merge
    # is neither.

    # A NAME DOES NOT CARRY A MAN ACROSS A GENERATION. The 1885-1910 Westminster results
    # have no candidate ids; each row's id is its name and party, a system of its own, so
    # the one-per-system join below put 23 of them into modern people: a West Cork Daniel
    # O'Leary of 1910 with a Belfast North one of 1992, Sir Daniel Dixon (died 1907) with a
    # Stormont candidate of 1950. A group lying wholly before 1918 is not joined to one that
    # begins 25 years or more after it ends. No group without pre-1918 rows is affected.
    # The same holds for the pre-1973 Northern Ireland councils (Belfast, Strabane): their rows
    # are keyed on name and party too, so a Falls ward candidate of January 1920 was joined to a
    # namesake on a 1973 district council in another party. A group wholly of those councils' rows
    # is not joined to one 25 years or more before or after it.
    # A council group that already holds a silence of 25 years or more is two namesakes under one
    # name-and-party key (the key is the same in every council: Armagh Rural District's J. Robinson
    # of 1902 and Lurgan's of 1961 both read "J. Robinson|UUP"). Such a group is not joined to a
    # group of another system on the strength of its later years: joined, Lurgan's 1961 row carried
    # the 1902 councillor into the 1973 Craigavon candidate's person and renumbered him.
    def silent_within(ys):
        ys = sorted(set(ys))
        return any(b - a >= MIN_SILENCE for a, b in zip(ys, ys[1:]))

    def across_a_generation(vs):
        spans = sorted((min(ys), max(ys), all(r['body'] in PRE1973_COUNCIL_BODIES for r in v))
                       for v, ys in ((v, [r['year'] for r in v if r['year']]) for v in vs) if ys)
        if any(all(r['body'] in PRE1973_COUNCIL_BODIES for r in v) and silent_within([r['year'] for r in v if r['year']])
               for v in vs):
            return True
        return any((a[1] < 1918 or a[2] or b[2]) and b[0] - a[1] >= MIN_SILENCE for a, b in zip(spans, spans[1:]))

    # A COUNCILLOR'S NAME DOES NOT CROSS THE PROVINCE. A pre-1973 council group's id is its name
    # and party, the same key in every council, so the join below put Enniskillen Rural
    # District's James Leonard (Kinglass, 1939-58) into the Coleraine candidate of 1981, and a
    # Belfast Dock councillor of 1928 with a Kilkeel rural councillor of 1952 into the Londonderry
    # Assembly member of 1973. A group wholly of those councils' rows is not joined to one whose
    # councils or constituencies all lie in other counties (ni-council-counties.json). Rows of
    # other bodies have no county here and never block a join.
    _cc = json.load(open(COUNTIES, encoding='utf-8')) if os.path.exists(COUNTIES) else {}

    def counties_of(v):
        out = set()
        for r in v:
            b = r['body'] or ''
            if b in _cc.get('pre1973Councils', {}):
                out.update(_cc['pre1973Councils'][b])
            elif b == 'local-government' and r['year'] and r['year'] < 2015:
                out.update(_cc.get('districts1973', {}).get(re.sub(r'\s+Area\s+\w+$', '', r['cons']).strip(), []))
            elif b in ('northern-ireland-assembly', 'northern-ireland-constitutional-convention') and r['year'] and r['year'] < 1996:
                out.update(_cc.get('assembly1973', {}).get(r['cons'].strip(), []))
        return out

    def across_counties(vs):
        if not any(v and all(r['body'] in PRE1973_COUNCIL_BODIES for r in v) for v in vs):
            return False
        cs = [counties_of(v) for v in vs]
        return any(a and b and not (a & b) for i, a in enumerate(cs) for b in cs[i + 1:])

    # A declared identity key (see bad_ids) sits under each name its rows bear. Under its first
    # name only, Larne's John Boyd ("J. Boyd" in 1936-39) left Kircubbin's "J. Boyd|UUP" of 1946
    # the one name-and-party key of "J. Boyd", and the rule below joined it to the Ards candidate
    # of 1929 on the name alone. Any other group stays under its first row's name, as before.
    by_name = collections.defaultdict(list)
    for k, v in groups.items():
        if k[0] == 'id':
            names = {matchkey(r['name']) for r in v} if k[1] in declared else {matchkey(v[0]['name'])}
            for nm in sorted(names):
                by_name[nm].append(k)
    apart_rules = kept_apart.load()
    merges, review = {}, []
    # A NAME IS NOT ENOUGH (person_join_rule.py; owner, 23 Dec 2026). A name join between two systems
    # that the last registry did not make already needs two facts besides the name, no gap of more than
    # 15 years and no move across the border. Without them the two stay two people, which can be seen
    # and mended. A join the last registry made is not undone here: the owner decides those.
    held_by_rule = []

    def new_and_unsupported(ks):
        if set.intersection(*[prev_by_source.get(k[1], set()) for k in ks]):
            return False
        return any(not person_join_rule.supported([r['facts'] for r in groups[k]],
                                                  [r['facts'] for o in ks if o != k for r in groups[o]]) for k in ks)

    for nm, keys in by_name.items():
        if len(keys) < 2:
            continue
        systems = collections.defaultdict(list)
        for k in keys:
            systems[ns(k[1])].append(k)
        if len(systems) > 1 and all(len(v) == 1 for v in systems.values()):
            # A group already joined under another of its names is not joined twice.
            if any(k in merges or k in merges.values() for k in keys):
                review.append(nm)
                continue
            # Nor two groups the papers tell apart (person_id_kept_apart.csv, kept_apart.py).
            if not set.intersection(*[{r['key'] for r in groups[k]} for k in keys]) \
                    and not across_a_generation([groups[k] for k in keys]) \
                    and not across_counties([groups[k] for k in keys]) \
                    and not any(kept_apart.apart(apart_rules, kept_apart.group_keys(groups[a]),
                                                 kept_apart.group_keys(groups[b]))
                                for i, a in enumerate(keys) for b in keys[i + 1:]):
                if new_and_unsupported(keys):
                    held_by_rule.append(nm)
                    review.append(nm)
                    continue
                for k in keys[1:]:
                    merges[k] = keys[0]
                continue
        review.append(nm)
    review = set(review)
    if held_by_rule:
        print(f'{len(held_by_rule):,} new name join(s) held back by the rule on joins: ' + ', '.join(sorted(held_by_rule)[:12]))

    merged = collections.defaultdict(list)
    for k, v in groups.items():
        merged[merges.get(k, k)].extend(v)

    # Keep the joins the prior registry made. merge_person_ids.py joins groups this build
    # keeps apart -- a councillor's local-government ids with his Assembly id (Declan
    # O'Loan, 81112), or one TD's two ElectionsIreland ids -- and the registry records the
    # result. Rebuilt without them, one half reclaimed the id, the other was renumbered,
    # and the merge pass, which tests only its own classes, did not find the pair again.
    # So groups whose strongest source evidence names the same prior person are one group
    # again, unless they stood in the same contest or one is half of a split career.
    def strongest_prior(v):
        persons = {r['src'] for r in v if r['src']}
        sources = {r['id'] for r in v if r['id'] and r['id'] not in bad_ids}
        prior = set().union(*[prev_by_person.get(s, set()) for s in persons],
                            *[prev_by_source.get(s, set()) for s in sources])
        best, best_score = None, (0, 0)
        for pid in sorted(prior):
            e = prev[pid]
            score = (len(set(e.get('sourcePersonIds') or []) & persons),
                     len(set(e.get('sourceIds') or []) & sources))
            if score > best_score:
                best, best_score = pid, score
        return best

    # A half of a career split (keyed with its 'yyyy-yyyy' years) still keeps a prior join to
    # a group on its own side of the split: adding Lisburn Rural District's Robert Smyth of 1930
    # to the name-and-party key of Westmeath's Robert Smyth (1826, no party) split that key, and
    # the 1826 half lost its join to his 1824 row (History of Parliament id) and was renumbered.
    # The join is kept only where the joined years are themselves a plausible career.
    def career_half(k):
        return len(k) == 3 and k[0] in ('src', 'id') and re.fullmatch(r'\d{4}-\d{4}', str(k[2])) is not None

    def plausible_years(vs):
        ys = sorted({r['year'] for v in vs for r in v if r['year']})
        return not ys or (ys[-1] - ys[0] <= MAX_PLAUSIBLE_SPAN and not silent_within(ys))

    def half_had_own_id(k, v):
        """The prior registry already held this half as a person of its own (same era, same
        source id): it keeps that id rather than rejoining anyone."""
        lo, hi = (int(x) for x in str(k[2]).split('-'))
        sources = {r['id'] for r in v if r['id']}
        return any(prev[p].get('era') == [lo, hi]
                   for s in sources for p in prev_by_source.get(s, set()) if p in prev)

    by_prior = collections.defaultdict(list)
    for k, v in merged.items():
        if len(k) > 2 and not career_half(k):
            continue
        if career_half(k) and half_had_own_id(k, v):
            continue
        pid = strongest_prior(v)
        if pid is None and k[0] == 'name' and len(prev_by_namerows.get(k[1], ())) == 1:
            # Rows with no usable id that merge_person_ids.py joined to a sourced career on
            # a Wikipedia biography's evidence (Dan Breen's 1922 Dail row and his
            # ElectionsIreland id): the prior entity recorded them as nameKeyedRows, and the
            # join is kept like any other prior join.
            pid = next(iter(prev_by_namerows[k[1]]))
        if pid is not None:
            by_prior[pid].append(k)
    rejoined = 0
    renamed_dropped = 0
    renamed = named_after_import()
    name_joined = collections.defaultdict(set)
    ei_people = ei_relatives.load()
    # A confirmed pair declared one man over the relatives and official-id vetoes (John Beirne,
    # ei_relatives.load_overrides) keeps its prior join; no other pair is affected.
    overrides = ei_relatives.load_overrides()
    # The drop ids the last build merged away, by survivor (person_id_issued.last_drops). A group
    # that was one of them is not joined back into its survivor here: it takes its drop id back and
    # the merge pass merges it again, so its merge-log row and the survivor's mergedFrom are written
    # again at every re-stamp (person_id_issued.held_back_drops).
    drops = person_id_issued.last_drops(old_reg, os.path.join(OUT, 'person_id_merges.csv'))
    drop_keep_years = person_id_issued.keep_years_of_drops(os.path.join(OUT, 'person_id_merges.csv'))
    drop_keys = person_id_issued.keys_of_drops(os.path.join(OUT, 'person_id_confirmed_merges.csv'))
    held_back, held_drops = {}, set()
    for pid, keys in by_prior.items():
        if len(keys) < 2:
            continue
        keys.sort(key=lambda k: (career_half(k), -len(merged[k]), str(k)))
        if drops.get(pid):
            held = held_back_by_keys(keys, merged, [(d, y) for d, y in drops[pid] if d not in prev],
                                     drop_keys, held_drops, bad_ids)
            held.update(person_id_issued.held_back_drops(
                [(k, [r['year'] for r in merged[k] if r['year']]) for k in keys if k not in held],
                [(d, y) for d, y in drops[pid] if d not in prev], drop_keep_years, held_drops))
            # A drop held as several groups is the one person the last build merged: joined again.
            first = {}
            for k in keys:
                if k in held and held[k] not in first:
                    first[held[k]] = k
                    held_back[k] = held[k]
                elif k in held:
                    lead_k = first[held[k]]
                    merged[lead_k].extend(merged.pop(k))
                    for g in (lead_k, k):
                        if g[0] == 'name':
                            name_joined[lead_k].add(g[1])
            keys = [k for k in keys if k not in held]
            if len(keys) < 2:
                continue
        lead = keys[0]
        contests = {r['key'] for r in merged[lead]}
        # A prior join the source now contradicts is not kept. Two groups naming different
        # source persons were one prior person only because they shared a name and party --
        # Sir William Verner, 1st Baronet (1832-59) and his grandson the 3rd (1880), before
        # their Wikipedia articles told them apart. A join the prior entity recorded between
        # the two source ids (one TD's two ElectionsIreland ids) names both, and stays.
        prior_persons = set(prev[pid].get('sourcePersonIds') or [])
        for k in keys[1:]:
            theirs = {r['key'] for r in merged[k]}
            if contests & theirs:
                continue
            if (career_half(lead) or career_half(k)) and not plausible_years([merged[lead], merged[k]]):
                continue
            ours_src = {r['src'] for r in merged[lead] if r['src']}
            their_src = {r['src'] for r in merged[k] if r['src']}
            if ours_src and their_src and ours_src.isdisjoint(their_src) \
                    and not (ours_src & prior_persons and their_src & prior_persons):
                continue
            # Nor one the source's own pages contradict, however it was made: the ids of a
            # father and son (ei_relatives.py) are two people even where a prior registry
            # recorded them as one.
            if ei_relatives.distinct(ei_people, ours_src, their_src, overrides):
                continue
            # Nor one the papers contradict (person_id_kept_apart.csv): a split made with declared
            # keys is not undone by the join the prior registry recorded.
            if kept_apart.apart(apart_rules, kept_apart.group_keys(merged[lead]), kept_apart.group_keys(merged[k])):
                continue
            # Nor one made while a row still had a placeholder for a name (named_after_import):
            # the rows' real names now differ, so the join rested on the placeholder alone.
            if renamed and ({r['id'] for r in merged[lead]} | {r['id'] for r in merged[k]}) & renamed \
                    and {matchkey(r['name']) for r in merged[lead]}.isdisjoint({matchkey(r['name']) for r in merged[k]}):
                renamed_dropped += 1
                continue
            lead_offs, their_offs = {o for r in merged[lead] for o in r['off']}, {o for r in merged[k] for o in r['off']}
            if conflicts(lead_offs, their_offs) and not ei_relatives.overridden(
                    overrides, 'official-ids', ours_src | lead_offs, their_src | their_offs):
                continue
            contests |= theirs
            merged[lead].extend(merged.pop(k))
            for g in (lead, k):
                if g[0] == 'name':
                    name_joined[lead].add(g[1])
            rejoined += 1
    print(f'prior joins kept            : {rejoined:,}')
    print(f'prior joins of rows named after import, names now differ, not kept: {renamed_dropped:,}')

    # A LIFE IS A LIMIT, AFTER THE JOINS TOO. The pass above runs before groups are joined, on
    # Wikidata's dates alone. Joins made since -- a prior join kept, a cross-system join -- can
    # still put a row into the life of a man who was dead or a child at the time: the pre-1832
    # Westminster rows carry no party, so their candidacy id is "William Stewart|", the same key
    # as every NI council row of that name with no label, and the prior join on that key stamped
    # a 1972 Belfast by-election on the William Stewart who died in 1850 (History of Parliament).
    # So each group is checked again against the life its person page will show (History of
    # Parliament, Wikidata, a reference work: person_lifespans.py, the dates
    # check:person-lifespans uses, at their own precision). A row outside that life that the
    # group holds on weak evidence -- a name or a name-and-party candidacy id, no source person id
    # and no official id of its own -- is someone else and goes to a group of its own, as an
    # unmatched name would. Where the life comes from an official id (Wikidata), a row's source
    # person id gives way too, as above (official ids outrank source ids). A row whose own source
    # or official id is the evidence stays, and is reported for review instead.
    life_book = person_lifespans.load()
    life_moved, life_kept = [], []
    for k in list(merged):
        if len(k) > 2 and str(k[2]).startswith('outside-life'):
            continue
        v = merged[k]
        prior_pid = strongest_prior(v)
        life = life_book.life({r['src'] for r in v if r['src']}, {o for r in v for o in r['off']}, prior_pid)
        if not life:
            continue
        official_life = life.get('source') == 'Wikidata'
        out, held = [], []
        for r in v:
            why = life_book.outside(r['date'], life, prior_pid)
            if not why:
                continue
            if not r['off'] and (not r['src'] or official_life):
                out.append((r, why))
            else:
                held.append((r, why))
        for r, why in held:
            life_kept.append((prior_pid, r, why, life))
        if not out or len(out) == len(v):
            for r, why in out:
                life_kept.append((prior_pid, r, why, life))
            continue
        moved = [r for r, _ in out]
        merged[k] = [r for r in v if not any(r is m for m in moved)]
        apart = k[:2] + (('outside-life:joined:%s' % k[2]) if len(k) > 2 else 'outside-life:joined',)
        merged[apart] = merged.get(apart, []) + moved
        for r, why in out:
            life_moved.append((prior_pid, r, why, life))
    print(f'rows outside a life         : {len(life_moved):,} moved to a person of their own, '
          f'{len(life_kept):,} kept on their own evidence (listed in {os.path.relpath(LIFE_REPORT, REPO)})')
    os.makedirs(os.path.dirname(LIFE_REPORT), exist_ok=True)
    import csv
    with open(LIFE_REPORT, 'w', encoding='utf-8', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        w.writerow(['action', 'priorPersonId', 'kind', 'election', 'constituency', 'name', 'date', 'sourcePersonId',
                    'officialIds', 'born', 'died', 'lifeSource'])
        for action, rows in (('moved', life_moved), ('kept', life_kept)):
            for pid, r, why, life in rows:
                w.writerow([action, pid or '', why, r['key'], r['cons'], r['name'], r['date'], r['src'], ' '.join(r['off']),
                            life.get('born') or '', life.get('died') or '', life.get('source') or ''])

    # A new id starts above every id ever issued (person_id_issued.py): the drop ids of past
    # merges are served as redirects to the person they were merged into, so reusing one would
    # put a different person at an address that used to mean someone else.
    issued = person_id_issued.issued_high_water(old_reg, [
        os.path.join(OUT, 'person_id_merges.csv'), os.path.join(OUT, 'person_id_confirmed_merges.csv')])
    # Forum list candidates carry person ids the registry does not hold (person_id_issued.forum_high_water).
    issued = max(issued, person_id_issued.forum_high_water(
        sorted(glob.glob(os.path.join(REPO, 'data', 'elections-source', 'data', 'elections',
                                      'northern-ireland-forum-for-political-dialogue', '*', '*.json'))),
        os.path.join(REPO, 'data', 'elections', 'corrections', 'source-checked-fixes.json')))
    next_id = max(next_id, prev_max + 1, issued + 1)
    # A group merged away at the last build takes its drop id back rather than a new one, so a
    # re-stamp with no input change changes nothing (person_id_issued.reclaim_drop).
    drops_reclaimed = 0

    def reclaim(person_ids, source_ids, match_keys, claimed):
        """The id this group already had, if it still clearly belongs to it.

        Groups are visited largest first, so where a fused career has been split the
        larger half keeps the number and the smaller half is issued a new one. An id is
        handed out at most once."""
        best, best_score = None, (0, 0, 0)
        seen = set()
        for sp in person_ids:
            seen |= prev_by_person.get(sp, set())
        for sid in source_ids:
            seen |= prev_by_source.get(sid, set())
        for mk in match_keys:
            seen |= prev_by_key.get(mk, set())
        for pid in sorted(seen):
            if pid in claimed:
                continue
            e = prev[pid]
            score = (len(set(e.get('sourcePersonIds') or []) & set(person_ids)),
                     len(set(e.get('sourceIds') or []) & set(source_ids)),
                     len(set(e.get('matchKeys') or []) & set(match_keys)))
            if score > best_score:
                best, best_score = pid, score
        return best if best_score > (0, 0, 0) else None

    # Reclaim by evidence first, not in visiting order. Visiting largest group first let a
    # group that shared only a NAME with a prior entity take its id before the group
    # holding that entity's own source ids got there: once the RoI local elections gave an
    # ElectionsIreland Mick Murphy an eighth candidacy, it took the curated 33264 by name and
    # the curated career was renumbered; a second Tom Campbell took 116687 from the one whose
    # candidate id it was. So every group first claims the prior id its source evidence points
    # to -- source person ids, then candidate ids, and where a fused career has been split the
    # larger half. Names decide only what evidence leaves unclaimed.
    # Two halves of a split career carry the same source ids, so evidence ties between them and
    # size alone decided which kept the prior id -- and the two Sean Lynches of ei:1879 (a TD
    # of 1937-48, a Drumlish councillor of 1991-2009) swapped numbers when one half grew. The
    # prior entity's own career span settles it: the id stays with the half whose years it held.
    def span_fit(pid, v):
        e = prev[pid]
        lo, hi = e.get('firstYear'), e.get('lastYear')
        yrs = [r['year'] for r in v if r['year']]
        if not yrs or lo is None or hi is None:
            return 0.0
        return sum(1 for y in yrs if lo <= y <= hi) / len(yrs)

    # Where two groups hold equal evidence for one prior id -- the halves of a person wrongly
    # joined, one candidacy each -- the id stays with the half that goes by the name the person
    # page has shown under it (its displayName), not with whichever key sorts last: the
    # placeholder-name joins undone above (named_after_import) leave 104872 with Maurice
    # Devenney, 104746 with Carl McClean and 115524 with William McCandless.
    def name_fit(pid, v):
        return 1 if prev[pid].get('displayName') in {r['name'] for r in v} else 0

    evidence = []
    for k, v in merged.items():
        if k in held_back:  # a half the last build merged away: its drop id, never its survivor's
            continue
        persons = {r['src'] for r in v if r['src']}
        sources = {r['id'] for r in v if r['id'] and r['id'] not in bad_ids}
        # An official person id is evidence too: half of a career split by its official ids
        # often has no source id of its own, and without this got a new number on every build
        # (Andrew Wilson, democracyclub:69384).
        offs = {o for r in v for o in r['off']}
        prior = set()
        for sp in persons:
            prior |= prev_by_person.get(sp, set())
        for sid in sources:
            prior |= prev_by_source.get(sid, set())
        for o in offs:
            prior |= prev_by_official.get(o, set())
        for pid in prior:
            e = prev[pid]
            score = (len(set(e.get('sourcePersonIds') or []) & persons) + len(set(e.get('officialPersonIds') or []) & offs),
                     len(set(e.get('sourceIds') or []) & sources), 0)
            evidence.append((score, span_fit(pid, v), len(v), -pid, name_fit(pid, v), str(k), k, pid))
        # A name-keyed group has no source evidence, but the prior name-keyed entity under
        # its name is still its own. Without this, a larger RoI local group of the same name
        # visited first took the id by name: Thomas Kelly of the 1922 Dail lost 113101.
        if k[0] == 'name':
            for pid in prev_by_key.get(k[1], set()):
                if prev[pid].get('keyedBy') == 'name':
                    evidence.append(((0, 0, 1), span_fit(pid, v), len(v), -pid, name_fit(pid, v), str(k), k, pid))
        # A prior entity that held no source, person or official id was its name and its years alone (the
        # 2014 Dail candidate John Kelly, 111135, whose ElectionsIreland id the era rule sets aside). A group
        # with no ids of its own whose years fall in that entity's span is it; one whose years do not is not.
        # Left to the visiting order, the larger Glenties John Kelly of 1979-85 took 111135 by name (w64-combined,
        # 24 Dec 2026). A declared key joins nothing on the name.
        if not persons and not sources and not offs and not any(r.get('id') in declared for r in v if r.get('id')):
            for pid in set().union(*[prev_by_key.get(matchkey(r['name']), set()) for r in v]):
                e = prev[pid]
                if not (e.get('sourceIds') or e.get('sourcePersonIds') or e.get('officialPersonIds')) and span_fit(pid, v) > 0:
                    evidence.append(((0, 0, 1), span_fit(pid, v), len(v), -pid, name_fit(pid, v), str(k), k, pid))
    by_evidence = {}
    for score, _fit, _size, _neg, _named, _sk, k, pid in sorted(evidence, key=lambda t: t[:6], reverse=True):
        if k in by_evidence or pid in by_evidence.values():
            continue
        by_evidence[k] = pid
    curated_by_pid = {pid: p for pid, p in curated.values()}

    refuse_curated = curated_name_guard(old_reg, prev, declared, apart_rules)
    refused_curated = []

    entities, matched, reclaimed, seen_pid = [], 0, 0, set(by_evidence.values()) | set(held_back.values())
    for k, v in sorted(merged.items(), key=lambda kv: (-len(kv[1]), str(kv[0]))):
        names = sorted({r['name'] for r in v}, key=lambda s: (-len(s), s))
        mks = {matchkey(n) for n in names}
        hit = next((curated[m] for m in mks if m in curated), None)
        if hit and k not in by_evidence and hit[0] not in seen_pid:
            why = refuse_curated(hit[0], v)
            if why:
                refused_curated.append((hit[0], names[0], why))
                hit = None
        if k in by_evidence:
            owned = by_evidence[k]
            hit = (owned, curated_by_pid[owned]) if owned in curated_by_pid else None
        if hit and k not in held_back and (hit[0] not in seen_pid or by_evidence.get(k) == hit[0]):
            pid, cur = hit
            seen_pid.add(pid)
            matched += 1
            disp = cur.get('canonicalName') or names[0]
            names = sorted(set(names) | set(cur.get('nameVariants') or []),
                           key=lambda s: (-len(s), s))
            prov, src = False, 'curated (Full election tables.xlsx, carried forward)'
        else:
            group_sources = sorted({r['id'] for r in v if r['id'] and r['id'] not in bad_ids})
            group_persons = sorted({r['src'] for r in v if r['src']})
            # A half held back from its survivor's prior join takes the drop id it had (above).
            back = held_back.get(k)
            kept = None if back is not None else by_evidence.get(k)
            # A DECLARED KEY JOINS NOTHING ON THE NAME, here as in curated_name_guard: a group split off
            # under one (w64-person-rules' Strabane John Kelly of 1907-13) is visited before a smaller
            # namesake whose only tie to its published id is the name, and took it by name: 111135, the
            # 2014 Dail candidate's page, went to the Strabane councillor (w64-combined, 24 Dec 2026).
            by_name = set() if any(r.get('id') in declared for r in v if r.get('id')) else mks
            if kept is None and back is None:
                kept = reclaim(group_persons, group_sources, by_name, seen_pid)
            # No prior person is this group's own: if the last build merged it away, its drop id
            # (person_id_issued.reclaim_drop), so a re-stamp with no input change is a no-op.
            if back is None and kept is None and drops:
                pointed = set()
                for sp in group_persons:
                    pointed |= prev_by_person.get(sp, set())
                for sid in group_sources:
                    pointed |= prev_by_source.get(sid, set())
                for o in {o for r in v for o in r['off']}:
                    pointed |= prev_by_official.get(o, set())
                for mk in by_name:
                    pointed |= prev_by_key.get(mk, set()) | prev_by_namerows.get(mk, set())
                back = person_id_issued.reclaim_drop(pointed, person_id_issued.group_years(r['year'] for r in v), drops, seen_pid)
                if back in prev:  # a drop id is never a live id; refuse one that somehow is
                    back = None
            if back is not None:
                pid, disp = back, names[0]
                seen_pid.add(pid)
                drops_reclaimed += 1
            elif kept is not None:
                # The name the person already goes by, while the group still uses it. Picking
                # afresh (longest, then alphabetical) put "Sean Tubridy" for "Seán Tubridy"
                # once a merge's evidence let the rebuild make the join itself; a name the
                # data no longer uses still gives way.
                had = prev[kept].get('displayName')
                pid, disp = kept, (had if had in names else names[0])
                seen_pid.add(pid)
                reclaimed += 1
            else:
                pid, disp = next_id, names[0]
                next_id += 1
            prov, src = True, 'derived from candidate ids in render/metadata/elections-test2'
            if k[0] == 'src':
                src = f"keyed on the source's own candidate id ({k[1]})"
        yrs = [r['year'] for r in v if r['year']]
        e = {'id': f'p{pid}', 'personId': pid, 'displayName': disp,
             'aliases': names, 'matchKeys': sorted(mks),
             'sourceIds': sorted({r['id'] for r in v if r['id'] and r['id'] not in bad_ids}),
             'sourcePersonIds': sorted({r['src'] for r in v if r['src']}),
             'officialPersonIds': sorted({o for r in v for o in r['off']}),
             'candidacies': len(v), 'contests': len({r['key'] for r in v}),
             'firstYear': min(yrs) if yrs else None, 'lastYear': max(yrs) if yrs else None,
             'bodies': sorted({r['body'] for r in v if r['body']}),
             'parties': sorted({r['party'] for r in v if r['party']})[:6],
             'keyedBy': k[0], 'provenance': src, 'provisional': prov}
        if len(k) > 2 and k[2] == 'outside-life':
            e['era'] = [min(yrs), max(yrs)] if yrs else [0, 9999]
            e['eraReason'] = ('rows of a name or id whose official person, by the dates Wikidata '
                              'gives, was under 18 or dead at the time')
        elif len(k) > 2 and str(k[2]).startswith('outside-life'):
            e['era'] = [min(yrs), max(yrs)] if yrs else [0, 9999]
            e['eraReason'] = ('rows of a name or id joined to a person who, by the dates History of '
                              'Parliament, Wikidata or a reference work gives, was under 18 or dead at the time')
        elif len(k) > 2 and str(k[2]).startswith('official:'):
            e['era'] = [min(yrs), max(yrs)] if yrs else [0, 9999]
            e['eraReason'] = (f'split by its official person id ({k[2][9:]}): the source id it '
                              'shares is held by another person with another official id')
        elif len(k) > 2 and str(k[2]).startswith('local:'):
            _, area, years = k[2].split(':')
            e['era'] = [int(y) for y in years.split('-')]
            e['localArea'] = area
            e['eraReason'] = ('rows of a name with no id in one council area, none more than 15 '
                              'years from another; namesakes elsewhere are other people')
        elif len(k) > 2:
            lo, hi = (int(x) for x in k[2].split('-'))
            e['era'] = [lo, hi]
            e['eraReason'] = ('split from a career spanning more than 60 years at a gap of 25 '
                              'or more; the same id continues in the other era')
        if name_joined.get(k):
            e['nameKeyedRows'] = sorted(name_joined[k])
        if len(names) > 1:
            e['nameVariants'] = True
        if matchkey(disp) in review:
            e['needsReview'] = ('another entity shares this name; same-source-system '
                                'duplicates are never merged automatically')
        # The name the page shows, where the person's sources disagree (display-names.csv).
        display_names.apply(e, chosen_names)
        entities.append(e)

    registered = registered_persons(entities)
    entities.extend(registered)

    doc = {
        'schemaVersion': 2,
        'description': 'Stable identifiers for people appearing as candidates in the '
                       'current election data. The id is independent of name spelling, so '
                       'a correction changes displayName and adds an alias, never the id.',
        'idPolicy': 'Ids are permanent. PersonIDs 1-100011 are the curated block carried '
                    'forward from scripts/ingest/persons/person_registry.json; 100012+ are derived. '
                    'A new id is never one issued before, even one merged away at once: idHighWater '
                    'is the highest issued (person_id_issued.py).',
        'idHighWater': next_id - 1,
        'supersedes': 'scripts/ingest/persons/person_registry.json (2,388 curated persons; its source '
                      'workbook is no longer present and apply_person_ids.py targets an '
                      '_aggregates.json layout that no longer exists)',
        'evidence': {
            'rowIndexIdsDiscarded': sorted(bad_ids, key=lambda s: (len(s), s)),
            'note': 'Ids carrying more than one distinct name are row indices, not people.',
            'crossSystemMerges': len(merges),
            'sameNameLeftSplit': len(review),
        },
        'conservatism': 'Nothing is merged on name alone. Two ids from the same source '
                        'system sharing a name stay separate and are flagged needsReview.',
        'entities': entities,
    }
    os.makedirs(OUT, exist_ok=True)
    json.dump(doc, open(REG, 'w', encoding='utf-8', newline='\n'),
              ensure_ascii=False, indent=1)

    print(f'candidacies scanned         : {len(rows):,}')
    print(f'row-index ids discarded     : {len(bad_ids)}')
    print(f'implausible careers split   : {len(career_splits)}')
    print(f'councillor names split      : {local_splits} (local rows with no id, by council area and 15-year chains)')
    for k, a, b in career_splits:
        print(f'    {k[0]} {k[1]}: split between {a} and {b}')
    print(f'cross-system merges applied : {len(merges):,}')
    print(f'same-name splits flagged    : {len(review):,}')
    print(f'persons emitted             : {len(entities):,}')
    print(f'  matched to curated registry: {matched:,} of 2,388 curated')
    print(f'  newly derived (provisional): {sum(1 for e in entities if e["provisional"]):,}')
    print(f'  ids carried from prior build: {reclaimed:,}')
    print(f'  drop ids taken back         : {drops_reclaimed:,} (groups the last build merged away; idHighWater {next_id - 1})')
    print(f'  curated ids refused by name : {len(refused_curated):,} (published or retired for someone else, or the group is declared or kept apart)')
    for pid, name, why in sorted(refused_curated):
        print(f'    {pid} not given to "{name}": {why}')
    print(f'  keyed by SOURCE person id  : {sum(1 for e in entities if e["keyedBy"]=="src"):,}')
    print(f'  keyed by candidate id      : {sum(1 for e in entities if e["keyedBy"]=="id"):,}')
    print(f'  keyed by name only         : {sum(1 for e in entities if e["keyedBy"]=="name"):,}')
    print(f'  flagged needsReview        : {sum(1 for e in entities if e.get("needsReview")):,}')
    print(f'  registered non-candidates  : {len(registered):,} (data/elections/persons/non-candidate-persons.json)')
    print(f'\nwrote {REG}')


if __name__ == '__main__':
    main()
