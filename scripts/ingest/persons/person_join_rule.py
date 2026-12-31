"""The rule for joining people (owner, 23 Dec 2026: "24 two matching rules before the fourth publish: I approve").

Two candidacies are one person on the strength of the name AND two further facts: the same area (a county in
common), the same party, or a shared outside id (an ElectionsIreland, IrelandElection or official register id,
or the Wikidata item that holds it). A gap of more than 15 years between them, or a move across the border
since 1922, goes to a person to check whatever else they share. The same ward or constituency of the same body
within six years is enough by itself (owner, the same night: "Let the same ward within six years count as
enough"): a councillor returned again in a round that prints no party. So is a town council of the Republic and the
county council's electoral area the town lies in, within six years (26 Dec 2026): most of them stand for both. Until this rule a Cavan councillor of 1955-60
was joined to a Fermanagh candidate of 1985 because both were Patrick Reilly.

It is tested on the result, not on each script that joins: a person's candidacies must hang together through
links that pass. They are taken in pieces, each piece the candidacies that passing links tie together, and each
link needed to tie the pieces into one person is a join the rule does not allow. So it holds for every way two
rows come to share a person id: one source key, a name join, a join kept from the last registry, a merge class.

A join that fails is allowed only when
  - it was on the site when the rule came in (joins-before-the-rule.csv, one row a join: 23 Dec 2026). The 479
    weakest of those (a gap of more than 15 years with one fact or none; the party or the name alone with a council
    of before 1973; and the two Mary Campbells the owner named) were split the same day, except the 60 a source shows to be one person (owner: "Split them,
    except where a source shows one person. I approve"). The rest stand. The file only shrinks. A row stays with
    its person when a merge renumbers him (person_id_merges.csv) or a split gives the candidacies it took a new
    number (label-blanked-identity-keys.csv, prior_person_id): both of the join's candidacies must have been his.
  - someone has checked it: person_joins_reviewed.csv (the two candidacies, the evidence, the date), or a pair of
    person_id_confirmed_merges.csv whose keys the two pieces hold.
Anything else fails the persons step (gate(), run by audit_person_ids.py), which lists the joins in
tmp/persons/joins-for-review.csv. The answer to each is a row in person_joins_reviewed.csv with the evidence, or
the two kept apart (person_id_kept_apart.csv, label-blanked-identity-keys.csv).

What is not a fact: "Independent", "No party recorded" and a blank (standing without a party is not a party two
people share); the candidate id of our own source files (it is a name and party, or a number made from them); a
county for a Euro constituency, the Seanad or the presidency (too wide to be a place in common).

Usage:  python scripts/ingest/persons/person_join_rule.py [--list out.csv] [--write-baseline]
        (no argument: the check; --write-baseline refuses to add a join to a file that exists)
"""
import argparse, collections, csv, glob, json, os, re, sys, unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
MAX_GAP = 15
SAME_SEAT_YEARS = 6
BORDER_SINCE = 1922
FACTS_NEEDED = 2
FIELDS = ['person_id', 'name', 'reason', 'facts', 'gap', 'a', 'b']
REVIEWED_FIELDS = ['a', 'b', 'name', 'evidence', 'date']
NO_PARTY = {'', 'independent', 'ind', 'non party', 'nonparty', 'no party recorded', 'no label', 'unknown', 'other', 'others'}
# Belfast is a place of its own: read as Antrim and Down, it made a Belfast DUP candidate and a Slieve Gullion
# Sinn Fein one of the same name neighbours.
NORTH = {'Belfast', 'Antrim', 'Armagh', 'Down', 'Fermanagh', 'Londonderry', 'Tyrone'}
# Bodies whose constituencies hold too many counties to be a place two people share.
WIDE_BODIES = {'ireland-european', 'european-parliament', 'seanad-eireann', 'ireland-president'}
SOUTHERN_BODIES = {'ireland-local', 'ireland-local-towns', 'ireland-european', 'ireland-president', 'seanad-eireann', 'limerick-mayor', 'udaras-na-gaeltachta'}
NORTHERN_BODY = re.compile(r'^(northern-ireland|parliament-of-northern-ireland|local-government|european-parliament)')


def plain(text):
    t = unicodedata.normalize('NFKD', str(text or ''))
    t = ''.join(c for c in t if not unicodedata.combining(c)).lower().replace("'", '').replace('\u2019', '')
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9 ]+', ' ', t)).strip()


def town_of(constituency):
    """The town of a borough or town council of the Republic, whatever the council was called: "Bray East, Bray
    Town Council" and "Bray Urban District Council" are Bray."""
    return re.sub(r' (Corporation|Borough Council|Urban District Council|Town Council|Town Commissioners)$', '', constituency.split(', ')[-1])


class Places:
    """The counties a constituency, council or body lies in."""

    def __init__(self, repo=REPO):
        persons = os.path.join(repo, 'data', 'elections', 'persons')
        with open(os.path.join(persons, 'join-rule-places.json'), encoding='utf-8') as fh:
            listed = json.load(fh)
        self.words = {k: frozenset(v) for k, v in listed['places'].items()}
        self.towns, self.town_areas = listed['townCouncils'], listed['townAreas']
        self.order = sorted(self.words, key=len, reverse=True)
        counties = json.load(open(os.path.join(persons, 'ni-council-counties.json'), encoding='utf-8'))
        self.pre1973, self.districts = counties['pre1973Councils'], counties['districts1973']

    def of_name(self, name):
        text, out = f' {plain(name)} ', set()
        for w in self.order:
            if f' {w} ' in text:
                out |= self.words[w]
                text = text.replace(f' {w} ', ' | ')
        return out

    def of(self, body, constituency, council='', local_body=''):
        if body in WIDE_BODIES:
            return set()
        if body == 'ireland-local-towns' and town_of(constituency) in self.towns:
            return {self.towns[town_of(constituency)]}
        if body == 'ireland-local':
            return self.of_name(council) or self.of_name(constituency)
        base = re.sub(r'-aldermen$', '', body)
        if base == 'belfast-county-borough-council' or local_body == 'Belfast':
            return {'Belfast'}
        if base in self.pre1973:
            return set(self.pre1973[base])
        if local_body:
            return set(self.districts.get(local_body, ())) or self.of_name(local_body)
        if re.search(r'univer', constituency, re.I):
            return {'University: ' + plain(constituency)[:6]}
        return self.of_name(constituency)

    def holds(self, constituency, council, year):
        """The towns with a council of their own that a county council's electoral area holds: the area has the town's
        name (Muinebeag is Muinebheag in some rounds), or townAreas has the town in it that year."""
        def words(text):
            return f" {re.sub(r'muinebhh?eag', 'muinebeag', plain(text))} "
        area, counties, map_of = words(constituency), self.of('ireland-local', constituency, council), self.town_areas.get(str(year), {})
        return frozenset(t for t, county in self.towns.items() if county in counties and (words(t) in area or map_of.get(t) == constituency))

    def side(self, body, area):
        """N, S, or '' where nothing says."""
        if body in SOUTHERN_BODIES:
            return 'S'
        if body in self.pre1973 or NORTHERN_BODY.match(body):
            return 'N'
        if area and area <= NORTH:
            return 'N'
        if any(a.startswith('University') for a in area):
            return ''
        return 'S' if body == 'dail-eireann' or (area and not area & NORTH) else ''


def facts_of_link(a, b):
    """The facts two candidacies share besides the name."""
    out = []
    if a['area'] & b['area']:
        out.append('area')
    if a['party'] and a['party'] == b['party']:
        out.append('party')
    if a['ids'] & b['ids']:
        out.append('id')
    return out


def judge(a, b):
    """(facts, gap in years, reasons the link fails; no reason: it passes)"""
    facts = facts_of_link(a, b)
    gap = abs(a['year'] - b['year'])
    why = []
    same_seat = bool(a.get('seat')) and a['seat'] == b.get('seat') and gap <= SAME_SEAT_YEARS
    town_in_area = gap <= SAME_SEAT_YEARS and (a.get('town') in b.get('holds', ()) or b.get('town') in a.get('holds', ()))
    if len(facts) < FACTS_NEEDED and not same_seat and not town_in_area:
        why.append(f'one fact: {facts[0]}' if facts else 'name only')
    if gap > MAX_GAP:
        why.append(f'gap over {MAX_GAP} years')
    if {a['side'], b['side']} == {'N', 'S'} and max(a['year'], b['year']) >= BORDER_SINCE:
        why.append('across the border')
    return facts, gap, why


def failing_joins(rows, allowed=lambda a, b: False):
    """The joins of one person that fail the rule: the links needed to tie together the pieces that
    passing links (and allowed ones) leave, the strongest first. rows: candidacies of one person,
    each {year, area, party, ids, side, place, election}. [(row a, row b, facts, gap, reasons)]"""
    parent = list(range(len(rows)))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    links = []
    for i in range(len(rows)):
        for j in range(i):
            facts, gap, why = judge(rows[i], rows[j])
            # One election's rows are one candidate standing twice (or in a double count): not a join in time.
            if not why or rows[i]['election'] == rows[j]['election'] or allowed(rows[i], rows[j]):
                parent[find(i)] = find(j)
            else:
                links.append((-len(facts), 'across the border' in why, gap, j, i, facts, why))
    out = []
    for _, _, gap, j, i, facts, why in sorted(links, key=lambda t: t[:5]):
        if find(i) == find(j):
            continue
        parent[find(i)] = find(j)
        a, b = sorted((rows[i], rows[j]), key=lambda r: (r['year'], r['place']))
        out.append((a, b, facts, gap, why))
    return out


class Reader:
    """The facts of a candidacy, read from its election bundle's contest and candidate."""

    def __init__(self, repo=REPO):
        persons = os.path.join(repo, 'data', 'elections', 'persons')
        self.repo, self.places, self.councils = repo, Places(repo), {}
        self.crosswalk = json.load(open(os.path.join(persons, 'official-person-crosswalk.json'), encoding='utf-8')).get('ids', {})
        with open(os.path.join(persons, 'ie-ei-crosswalk.csv'), encoding='utf-8', newline='') as fh:
            self.ie_ei = {r['ie']: r['ei'] for r in csv.DictReader(fh)}

    def council_of(self, source_file):
        if source_file and source_file not in self.councils:
            try:
                self.councils[source_file] = json.load(open(os.path.join(self.repo, source_file), encoding='utf-8')).get('council') or ''
            except (OSError, ValueError):
                self.councils[source_file] = ''
        return self.councils.get(source_file, '')

    def contest(self, bundle, result):
        """What every candidacy of one contest shares."""
        election = str(bundle.get('key') or '')
        body, year = election.split('__')[0], str(bundle.get('date') or '')[:4]
        constituency = str(result.get('constituency') or '')
        council = self.council_of(result.get('sourceFile')) if body == 'ireland-local' else ''
        area = self.places.of(body, constituency, council, str(result.get('localBody') or ''))
        return {'year': int(year) if year.isdigit() else 0, 'election': election, 'place': f'{election}|{constituency}',
                'area': area, 'side': self.places.side(body, area),
                'town': town_of(constituency) if body == 'ireland-local-towns' else None,
                'holds': self.places.holds(constituency, council, year) if body == 'ireland-local' else frozenset(),
                # A ward's aldermen and councillors sit for one ward. The council tells apart two wards of one name.
                # A town council's seat is the town: Cashel Urban District Council is Cashel Town Council from 2002,
                # and the areas a divided council votes in were drawn and named anew for 2009.
                'seat': (re.sub(r'-aldermen$', '', body), str(result.get('localBody') or council), plain(town_of(constituency) if body == 'ireland-local-towns' else constituency)) if constituency else None}

    def candidacy(self, contest, c):
        ids = set(c.get('officialPersonIds') or [])
        ids |= {'wikidata:' + self.crosswalk[i] for i in ids if i in self.crosswalk}
        src = str(c.get('sourcePersonId') or '').strip()
        if src:
            ids.add(self.ie_ei.get(src, src))
        party = plain(c.get('party'))
        party = '' if party in NO_PARTY or party.startswith(('independent', 'non party')) else str(c.get('partyId') or party)
        return {**contest, 'party': party, 'partyLabel': str(c.get('party') or ''), 'ids': ids,
                'keys': {k for k in (str(c.get('id') or '').strip(), src) if k}, 'name': str(c.get('name') or '')}


def candidacies(meta, repo=REPO):
    """{person id: [candidacy]} from the stamped election bundles."""
    reader = Reader(repo)
    out = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(meta, '*.json'))):
        d = json.load(open(f, encoding='utf-8'))
        if d.get('contestType') == 'referendum':
            continue
        for r in d.get('results') or []:
            contest = reader.contest(d, r)
            for c in r.get('candidates') or []:
                if c.get('personId') is not None:
                    out[int(c['personId'])].append(reader.candidacy(contest, c))
    return out


def supported(ours, theirs):
    """True when a candidacy of one side and one of the other pass the rule: the least a new
    automatic join of the two needs."""
    return any(not judge(a, b)[2] for a in ours for b in theirs)


def read_rows(path):
    if not os.path.exists(path):
        return []
    with open(path, encoding='utf-8', newline='') as fh:
        return list(csv.DictReader(fh))


def pair_of(a, b):
    """The two candidacies of a listed join, whichever comes first. The asterisk ElectionsIreland.org sets after some
    areas is no part of the name: the results leave it off since 26 Dec 2026, and the list of 23 Dec 2026 has it."""
    return frozenset(x.rstrip('*') for x in (a, b))


def allowance(persons_dir):
    """allowed(person, a, b): the join was there before the rule, or someone has checked it."""
    from kept_apart import split_keys
    before = {(r['person_id'], pair_of(r['a'], r['b'])) for r in read_rows(os.path.join(persons_dir, 'joins-before-the-rule.csv'))}
    by_places = collections.defaultdict(set)
    for pid, pair in before:
        by_places[pair].add(int(pid))
    reviewed = {pair_of(r['a'], r['b']) for r in read_rows(os.path.join(persons_dir, 'person_joins_reviewed.csv')) if (r.get('evidence') or '').strip()}
    confirmed = [(split_keys(r.get('keep_keys')), split_keys(r.get('drop_keys')))
                 for r in read_rows(os.path.join(persons_dir, 'person_id_confirmed_merges.csv'))]
    by_key = collections.defaultdict(list)
    for i, (k, d) in enumerate(confirmed):
        for x in k | d:
            by_key[x].append(i)
    # A person renumbered by a merge since is still the person the row is of.
    merged = {int(r['drop']): int(r['keep']) for r in read_rows(os.path.join(persons_dir, 'person_id_merges.csv'))
              if r['drop'].isdigit() and r['keep'].isdigit()}

    def now(pid):
        seen = set()
        while pid in merged and pid not in seen:
            seen.add(pid)
            pid = merged[pid]
        return pid

    # A person renumbered by a split is still the person the row is of, for the candidacies the split took:
    # label-blanked-identity-keys.csv gives each of them a key and the person id it had before.
    prior = collections.defaultdict(set)
    for r in read_rows(os.path.join(persons_dir, 'label-blanked-identity-keys.csv')):
        if (r.get('prior_person_id') or '').isdigit() and (r.get('identity_key') or '').strip():
            prior[r['identity_key'].strip()].add(int(r['prior_person_id']))

    def before_split(x):
        return {q for k in x['keys'] for q in prior.get(k, ())}

    def allowed(pid, a, b):
        pair = pair_of(a['place'], b['place'])
        was = before_split(a) & before_split(b)
        if pair in reviewed or any(p == pid or now(p) == pid or p in was for p in by_places.get(pair, ())):
            return True
        for i in {i for x in a['keys'] for i in by_key.get(x, ())}:
            k, d = confirmed[i]
            if (a['keys'] & k and b['keys'] & d) or (a['keys'] & d and b['keys'] & k):
                return True
        return False
    return allowed


def joins(by_person, allowed=None):
    """Every failing join, as the rows of the review list."""
    out = []
    for pid in sorted(by_person):
        rows = by_person[pid]
        if len({r['election'] for r in rows}) < 2:
            continue
        for a, b, facts, gap, why in failing_joins(rows, (lambda x, y, p=pid: allowed(p, x, y)) if allowed else (lambda x, y: False)):
            out.append({'person_id': pid, 'name': b['name'], 'reason': ' + '.join(why), 'facts': '+'.join(facts), 'gap': gap,
                        'a': a['place'], 'b': b['place'],
                        'a_party': a['partyLabel'], 'b_party': b['partyLabel'],
                        'a_area': '/'.join(sorted(a['area'])), 'b_area': '/'.join(sorted(b['area']))})
    return out


def write_csv(path, rows, fields):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=fields, extrasaction='ignore', lineterminator='\n')
        w.writeheader()
        w.writerows(rows)


def gate(repo=REPO, meta=None):
    """The persons step's check. Returns the new joins that fail the rule (none: it passes)."""
    persons_dir = os.path.join(repo, 'data', 'elections', 'persons')
    by_person = candidacies(meta or bundle_dir(repo), repo)
    found = joins(by_person, allowance(persons_dir))
    review = os.path.join(repo, 'tmp', 'persons', 'joins-for-review.csv')
    write_csv(review, found, FIELDS + ['a_party', 'b_party', 'a_area', 'b_area'])
    if found:
        print(f'\nNEW JOINS THAT NEED CHECKING: {len(found)} join(s) of {len({r["person_id"] for r in found})} person(s) rest on fewer than two '
              f'facts besides the name, a gap of more than {MAX_GAP} years, or a move across the border:')
        for r in found[:40]:
            print(f"  {r['person_id']} {r['name']}: {r['a']} ({r['a_party'] or 'no party'}) and {r['b']} ({r['b_party'] or 'no party'}): {r['reason']}")
        if len(found) > 40:
            print(f'  ... and {len(found) - 40} more')
        print(f'  The whole list: {review}')
        print('  One person: a row in data/elections/persons/person_joins_reviewed.csv with the evidence. Two people: keep the rows '
              'apart (person_id_kept_apart.csv, label-blanked-identity-keys.csv). Then run the persons step again.')
    else:
        print('\n  joins: OK (every join made since the rule rests on two facts besides the name, or has been checked)')
    return found


def bundle_dir(repo=REPO):
    return __import__('runpy').run_path(os.path.join(repo, 'scripts', 'records', 'paths.py'))['ELECTION_BUNDLE_DIR']


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', help='write every failing join, those before the rule included, to this file')
    ap.add_argument('--write-baseline', action='store_true')
    ap.add_argument('--bundles', help='the stamped election bundles to read (default: this checkout\'s)')
    args = ap.parse_args()
    meta = args.bundles or bundle_dir()
    if args.list or args.write_baseline:
        found = joins(candidacies(meta))
        print(f'{len(found):,} joins of {len({r["person_id"] for r in found}):,} people do not pass the rule')
        for k, n in collections.Counter(r['reason'] for r in found).most_common():
            print(f'  {n:6,}  {k}')
        if args.list:
            write_csv(args.list, found, FIELDS + ['a_party', 'b_party', 'a_area', 'b_area'])
        if args.write_baseline:
            path = os.path.join(REPO, 'data', 'elections', 'persons', 'joins-before-the-rule.csv')
            if os.path.exists(path):
                sys.exit(f'{path} exists: the joins from before the rule are a closed list, and it only shrinks')
            write_csv(path, found, FIELDS)
        return 0
    return 1 if gate(REPO, meta) else 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
