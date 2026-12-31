"""Who the candidates of the Republic's borough and town councils of 1994-2009 are (body ireland-local-towns).

Each candidacy gets a declared identity key (label-blanked-identity-keys.csv), by the rule of person_join_rule.py:
  - one name and one party in two areas of a divided council on one day is one person (Frank Godfrey, an outgoing
    member, in two of Drogheda's);
  - candidates of one town with the same name, five years apart, are one person (the same electoral area within
    six years); a member the book marks as outgoing is also joined where his forename is printed another way and only
    one member elected five years before fits him;
  - a person already held is joined on his name with his county and his party, from a county council candidacy within
    15 years, where only one person of the name is held in the county;
  - or on his name and the county council's electoral area his town lies in, stood for within six years, where only one
    person of the name stood there;
  - everybody else is a new person, keyed by his name and his council.
The second fact is on the key's row, after the batch. Candidates who may be a person held, but share only the name and the
county, are listed and kept apart.

  python scripts/ingest/persons/join_town_candidates.py [--list out.csv] [--write]
"""
import argparse
import collections
import csv
import glob
import json
import os
import re
import sys

from person_join_rule import MAX_GAP, NO_PARTY, SAME_SEAT_YEARS, Places, plain, town_of

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
ELECTIONS = os.path.join(REPO, 'data', 'elections-source', 'data', 'elections')
KEYS = os.path.join(REPO, 'data', 'elections', 'persons', 'label-blanked-identity-keys.csv')
SLUG, BATCH = 'ireland-local-towns', 'w68-roi-volumes'
DATES = ('1994-06-09', '1994-06-18', '1999-06-11', '2004-06-11', '2009-06-05')
# A person held who shares name, county and party, and is likelier another man: a common name in another part of the county.
KEPT_APART = {('Fermoy', 'ei:9395')}  # John Murphy, Kanturk area, 1985 and 1991
FORENAMES = [set(x.split()) for x in (
    'patrick pat paddy padraig padraic patsy', 'james jim jimmy jamie seamus', 'john johnny jack sean shane johnnie', 'michael mick micheal mike mickey',
    'thomas tom tommy tomas', 'william bill billy willie liam', 'anthony tony', 'christopher chris christy', 'joseph joe joey', 'daniel dan danny donal',
    'edward ned eddie ed eamon eamonn ted', 'gerard ger gerry gerald', 'jeremiah jerry', 'margaret peggy mags', 'elizabeth liz betty', 'robert bob bobby',
    'richard dick richie', 'francis frank', 'matthew matt', 'kathleen kate kathy catherine cathy', 'mary maire maura', 'patricia pat patsy', 'david dave',
    'timothy tim', 'nicholas nicky', 'lawrence laurence larry lar', 'philip phil', 'denis dinny', 'andrew andy', 'charles charlie cathal',
    'cornelius con connie', 'terence terry', 'conor connor', 'conal conol', 'seamus sheamie', 'alan allan')]


def bare(name):
    """a name without nickname, maiden name, accents, middle initials or marks"""
    text = re.sub(r'"[^"]*"|\([^()]*\)', ' ', name)
    words = plain(re.sub(r"([OÓD])['’]", r'\1', text)).split()
    if words[-1:] == ['jnr']:  # the surname stays last
        words = [*words[:-2], 'jnr', words[-2]]
    return ' '.join(w for i, w in enumerate(words) if len(w) > 1 or i == 0)


def alike(a, b):
    """two forms of a name: one surname, and forenames that are one name or start with the same one"""
    a, b = a.split(), b.split()
    if len(a) < 2 or len(b) < 2 or a[-1] != b[-1]:
        return False
    return a[0] == b[0] or any(a[0] in g and b[0] in g for g in FORENAMES)


def read(folder):
    for file in sorted(glob.glob(os.path.join(ELECTIONS, folder, '*.json'))):
        if not file.endswith('_index.json'):
            with open(file, encoding='utf-8') as fh:
                yield json.load(fh)


def town_candidacies():
    for date in DATES:
        for doc in read(f'{SLUG}/{date}'):
            town = town_of(doc['constituency'])
            for row in doc['Constituency']['countGroup']:
                if row['Count_Number'] == '1':
                    yield {'date': date, 'year': int(date[:4]), 'constituency': doc['constituency'], 'town': town, 'name': row['candidateName'], 'bare': bare(row['candidateName']),
                           'party': '' if plain(row['Party_Name']) in NO_PARTY else row['Party_Name'], 'elected': row['Status'] == 'Elected', 'outgoing': row.get('Outgoing_Member') is True}


def held_people(places):
    """(county, bare name) -> {source person id: [(year, party, area, towns it holds)]} of the county and city council contests"""
    out = collections.defaultdict(lambda: collections.defaultdict(list))
    for date in sorted(os.listdir(os.path.join(ELECTIONS, 'ireland-local'))):
        if '1984' < date[:4] < '2025':
            for doc in read(f'ireland-local/{date}'):
                for county in places.of('ireland-local', doc.get('constituency') or '', doc.get('council') or ''):
                    for c in doc.get('candidates') or []:
                        if c.get('ei_candidate_id') and c.get('name'):
                            party = c.get('Party_Name') or c.get('party') or ''
                            out[county, bare(c['name'])][f"ei:{c['ei_candidate_id']}"].append((int(date[:4]), '' if plain(party) in NO_PARTY else party, doc['constituency'], places.holds(doc['constituency'], doc.get('council') or '', date[:4])))
    return out


def careers(rows):
    """the candidacies of one town that are one person's, as lists"""
    people = []
    for row in rows:
        twice = [p for p in people if p[-1]['date'] == row['date'] and p[-1]['bare'] == row['bare'] and p[-1]['party'] == row['party'] and p[-1]['constituency'] != row['constituency']]
        if len(twice) == 1:
            twice[0].append(row)
            continue
        near = [p for p in people if p[-1]['date'] != row['date'] and row['year'] - p[-1]['year'] <= SAME_SEAT_YEARS]
        same = [p for p in people if p[-1]['date'] != row['date'] and p[-1]['bare'] == row['bare'] and (p in near or row['party'] and p[-1]['party'] == row['party'])]
        if not same and row['outgoing']:
            same = [p for p in near if p[-1]['elected'] and alike(p[-1]['bare'], row['bare'])
                    and not any(r['date'] == row['date'] and r['bare'] == p[-1]['bare'] for r in rows)]
        if len(same) == 1:
            same[0].append(row)
        else:
            people.append([row])
    return people


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    ap = argparse.ArgumentParser()
    ap.add_argument('--list')
    ap.add_argument('--write', action='store_true')
    args = ap.parse_args()
    places = Places()
    held, towns = held_people(places), collections.defaultdict(list)
    for row in town_candidacies():
        towns[row['town']].append(row)
    people = [{'town': town, 'county': places.towns[town], 'rows': rows} for town in sorted(towns) for rows in careers(towns[town])]
    listed = []
    for p in people:
        party, seat, doubt = {}, {}, set()
        for r in p['rows']:
            for source, runs in held.get((p['county'], r['bare']), {}).items():
                for year, label, area, holds in runs:
                    if abs(year - r['year']) <= MAX_GAP:
                        doubt.add(source)
                        if r['party'] and r['party'] == label:
                            party[source] = 'party'
                        if abs(year - r['year']) <= SAME_SEAT_YEARS and p['town'] in holds:
                            seat.setdefault(source, f'{area} {year}')
        p['source'], p['fact'] = None, ''
        if len(seat) == 1 and set(party) <= set(seat):
            p['source'], p['fact'] = next(iter(seat.items()))
        elif len(party) == 1 and len(doubt) == 1 and (p['town'], *party) not in KEPT_APART:
            p['source'], p['fact'] = next(iter(party.items()))
        if doubt and not p['source']:
            listed.append((p, 'same name and county' + (', more than one person held' if len(doubt) > 1 else ', a common name in another part of the county' if party else ', no second fact'), sorted(doubt)))
    # one person held cannot be two candidates of one day
    by_source = collections.defaultdict(list)
    for p in people:
        if p['source']:
            by_source[p['source']].append(p)
    for source, claims in by_source.items():
        days = [r['date'] for p in claims for r in p['rows']]
        if len(claims) > 1 and len(set(days)) != len(days):
            for p in claims:
                p['source'] = None
                listed.append((p, 'two candidates of one day fit the person held', [source]))
    with open(KEYS, encoding='utf-8', newline='') as fh:
        taken = {r['identity_key'] for r in csv.DictReader(fh) if r['label_blanked_in'].split(':')[0] != BATCH}
    out = []
    for p in people:
        first = p['rows'][0]
        key = p['source'] or f"{first['name']}||{first['constituency']}"
        if not p['source']:
            # a member of 1967-79 of the same name and council, twenty years before or more: the rule keeps them apart
            if key in taken:
                listed.append((p, 'same name and council, 20 years or more before', [key]))
                key += f" {first['year']}"
            if key in taken:
                sys.exit(f'one key for two people: {key}')
            taken.add(key)
        out += [[f"{SLUG}__{r['date']}", r['constituency'], r['name'], key, '', f"{BATCH}: {p['fact']}" if p['source'] else BATCH] for r in p['rows']]
    joined = collections.Counter('party' if p['fact'] == 'party' else 'electoral area' for p in people if p['source'])
    print(dict(joined))
    print(f"{len(out)} candidacies, {len(people)} people: {sum(bool(p['source']) for p in people)} already held, {len(people) - sum(bool(p['source']) for p in people)} new; {len(listed)} listed as doubtful")
    if args.list:
        with open(args.list, 'w', encoding='utf-8', newline='') as fh:
            w = csv.writer(fh, lineterminator='\n')
            w.writerow(['town', 'name', 'candidacies', 'why', 'person held'])
            for p, why, sources in listed:
                w.writerow([p['town'], p['rows'][0]['name'], '; '.join(f"{r['year']} {r['party'] or 'Independent'}" for r in p['rows']), why, ' '.join(sources)])
            for p in people:
                if len({r['bare'] for r in p['rows']}) > 1:
                    w.writerow([p['town'], p['rows'][0]['name'], '; '.join(f"{r['year']} {r['name']} {r['party'] or 'Independent'}" for r in p['rows']), 'joined: outgoing member, forename printed another way', p['source'] or ''])
    if args.write:
        with open(KEYS, encoding='utf-8', newline='') as fh:
            kept = [r for r in csv.reader(fh) if not (r[-1].split(':')[0] == BATCH and r[0].startswith(f'{SLUG}__'))]
        with open(KEYS, 'w', encoding='utf-8', newline='') as fh:
            csv.writer(fh, lineterminator='\n').writerows(kept + out)


if __name__ == '__main__':
    main()
