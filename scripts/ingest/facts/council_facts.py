"""What the importers of council members share (import_council_directories.py, import_council_minutes.py): the ids other steps hold, the
number a person joined to another has now, an office without dates, a person registered on his terms, and the writing of the three files."""
import csv
import json
import os

from import_ulster_directories import NONCAND_FILE, OFFICES_FILE, TENURES_DIR, dump, in_place

PERSONS_DIR = os.path.dirname(NONCAND_FILE)
DIRECTORIES_FILE = os.path.join(TENURES_DIR, 'council-directories.json')


def current_ids():
    """A function: the number a person held has now. A number the rows give may since have been joined to another
    (Denis Cogan's 122928 into 109025, Hugh Law's 122840 into 113156): an accepted join is followed at once, also before
    the persons step has retired the number; a join the merge pass made by itself is followed once the number is no person.
    So is a number of the directories' block whose man proved a candidate (`candidates` in their file; Dundalk, 1920)."""
    joins = {}
    for name in ('person_id_confirmed_merges.csv', 'person_id_merges.csv'):
        with open(os.path.join(PERSONS_DIR, name), encoding='utf-8', newline='') as fh:
            joins[name] = {r['drop'].strip(): r['keep'].strip() for r in reversed(list(csv.DictReader(fh)))}   # the first row of a number wins
    accepted, logged = joins.values()
    with open(DIRECTORIES_FILE, encoding='utf-8') as fh:
        stood = json.load(fh).get('candidates') or {}
    with open(os.path.join(PERSONS_DIR, 'person_registry.json'), encoding='utf-8') as fh:
        live = {str(e['personId']) for e in json.load(fh)['entities']}

    def current(pid):
        seen = set()
        while pid not in seen:
            seen.add(pid)
            pid = accepted.get(pid) or (logged.get(pid) if pid not in live else None) or stood.get(pid) or pid
        return pid
    return current


def candidacies():
    """identity key -> person id, of the persons the registry keys on a candidacy ("Patrick Fury||Galway County Council 1934")"""
    with open(os.path.join(PERSONS_DIR, 'person_registry.json'), encoding='utf-8') as fh:
        return {k: str(e['personId']) for e in json.load(fh)['entities'] for k in e.get('sourceIds') or []}


def held_elsewhere(out_file):
    """(tenure ids, office ids) of every tenure file but this step's own"""
    taken, others = set(), set()
    for f in sorted(os.listdir(TENURES_DIR)):
        if f.endswith('.json') and f != os.path.basename(out_file):
            held = json.load(open(os.path.join(TENURES_DIR, f), encoding='utf-8'))['tenures']
            taken |= {t['id'] for t in held}
            others |= {t['officeId'] for t in held}
    return taken, others


def offices_before(out_file):
    """the offices this step's own file used before the run"""
    return {t['officeId'] for t in json.load(open(out_file, encoding='utf-8'))['tenures']} if os.path.exists(out_file) else set()


def undated_office(oid, name, institution, kind):
    return {'id': oid, 'name': name, 'institution': institution, 'jurisdiction': 'ireland', 'kind': kind, 'start': None, 'startPrecision': None,
            'end': None, 'endPrecision': None, 'nameHistory': [], 'citations': []}


def matched_by(p):
    return f'the person Civgraph holds: {p["how"]}' if p['id'] else 'registered by this step: no person Civgraph holds agrees by name and two further facts'


def registered(p, person_id, own):
    """the register's entry for a person of the rows, from his terms; the citation is that of the first"""
    plain = p['name'][4:] if p['name'].startswith('Sir ') else p['name']
    first = min(own, key=lambda t: t.get('startBy') or t['start'])
    return {'personId': person_id, 'key': plain.lower(), 'displayName': plain, 'aliases': list(dict.fromkeys([plain, *p['aliases']])), 'officialPersonIds': [],
            'basis': sorted({t['officeId'] for t in own}), 'citations': [first['citations'][0]]}


def write_step(out_file, description, tenures, offices_doc, persons, is_own, candidates=None):
    """the tenures, the offices and the register; `persons` by id, `is_own` says which ids are this step's; `candidates` are the
    step's numbers whose man the person registry holds as a candidate, each with the number he has now"""
    dump(out_file, {'schemaVersion': 1, 'description': description, **({'candidates': candidates} if candidates else {}), 'tenures': tenures})
    dump(OFFICES_FILE, offices_doc)
    nc = json.load(open(NONCAND_FILE, encoding='utf-8'))
    nc['persons'] = in_place([p for p in nc['persons'] if p['personId'] in persons or not is_own(p['personId'])], persons, 'personId')
    dump(NONCAND_FILE, nc)
