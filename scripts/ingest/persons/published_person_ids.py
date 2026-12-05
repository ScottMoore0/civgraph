"""A published person id keeps the identity it was published with (the re-stamp's gate).

Person ids are public: every id in the published-address ledger (published-person-addresses.json,
"ids") has had a page. A re-stamp may add candidacies to a published person, merge it (the merged-away
id redirects) or carry it forward under new evidence, but it must not hand a published id to somebody
else. Until 5 Dec 2026 nothing checked this: w41-missing-rounds' new 1920 rows took the curated ids
43948 (Samuel Stevenson) and 52824 (Robert Mitchell) by name, ids whose pages were the 1996 Forum
candidates of those names (stamped from the Forum file's own person ids, never registry persons), and
the persons step still printed PERSON IDS OK.

The check compares the registry before the re-stamp (written by build_person_registry_v2.py to
tmp/persons/person_registry.before.json, with the merge log beside it) with the registry after it,
for each published candidate id that is a person after it:

  revived       the id was not a person of the registry before (a page from a source's own person id,
                or an id merged away) and is a person now. Allowed only for a drop id the last build
                merged away and the re-stamp handed back to the same group (person_id_issued.last_drops).
  re-attached   the id was a person before and is one now, but the two share no identity evidence: no
                match key, candidate id, source person id, official person id or name-keyed row.

What it allows: a merge (the merged-away id is no person after, and redirects; the ledger check holds
that), the person kept by a merge (it keeps its own keys), a label fill declared in
label-blanked-identity-keys.csv (the declared key is the person's candidate id before and after), a
split's kept half (its evidence), a rename (its match keys), and the drop ids a re-stamp takes back.
Registered non-candidates (900001+) are outside it.

It also checks that a published id that redirected before the re-stamp still redirects after it
(lost_redirects). Until 5 Dec 2026 nothing did: a second re-stamp after w41-offices-merges and
w41-ni-merges deleted the 66 merge-log rows of their confirmed merges and the survivors' mergedFrom
(the registry build joined each half straight back into its survivor), and the gate said OK, as the
ids kept their identities. A published id that was merged away (a drop in the merge log before the
re-stamp, or in a survivor's mergedFrom) must still have its merge-log row, still be in a survivor's
mergedFrom if it was before, and still lead to a person; or, revived as a person of its own, be a
split the papers settled (person_id_kept_apart.csv holds the two halves apart).

And every id a confirmed merge retired (person_id_confirmed_merges.csv) that is no person must have
its merge-log row and be in its survivor's mergedFrom (confirmed_merge_log.unlogged): until 5 Dec
2026 4,185 of them had neither, lost by earlier re-stamps, and nothing said so.
"""
import csv
import json
import os

import confirmed_merge_log
import kept_apart
import person_id_issued

NONCANDIDATE_FIRST = person_id_issued.NONCANDIDATE_FIRST
EVIDENCE = ('matchKeys', 'sourceIds', 'sourcePersonIds', 'officialPersonIds', 'nameKeyedRows')


def _persons(doc):
    """{id: entity} of the candidate persons of a registry document."""
    out = {}
    for e in (doc or {}).get('entities') or []:
        if e.get('keyedBy') == 'registered':
            continue
        n = person_id_issued._candidate_id(e.get('personId'))
        if n:
            out[n] = e
    return out


def _evidence(e):
    return {(f, str(v)) for f in EVIDENCE for v in (e.get(f) or [])}


def describe(e):
    """A person as the failure message names it: name, years, bodies, how it is keyed."""
    years = f"{e.get('firstYear')}-{e.get('lastYear')}" if e.get('firstYear') else 'no years'
    bodies = ', '.join((e.get('bodies') or [])[:3]) or 'no body'
    return f"\"{e.get('displayName')}\" ({years}; {bodies}; keyed by {e.get('keyedBy')}; {e.get('candidacies', 0)} candidacies)"


def failures(before, after, published_ids, drops=None, published_as=None, merged_into=None, curated=None):
    """One line per published id handed to another identity (see the module docstring).

    before, after: the registry documents before and after the re-stamp.
    published_ids: the ledger's ids (strings or ints).
    drops: person_id_issued.last_drops() of the registry before: {keep: [(drop, years), ...]}.
    published_as: {id: [name keys]} the ledger's name keys per id, to name a page the registry never held.
    merged_into: {drop id: keep id} from the merge logs, to say where a merged-away id went.
    curated: {id: curated person} (scripts/ingest/persons/person_registry.json "persons"), to name a page
      stamped from a source's own person id.
    """
    was, now = _persons(before), _persons(after)
    handed_back = {d for v in (drops or {}).values() for d, _ in v}
    absorbed_by = {}
    for k, p in was.items():
        for d in p.get('mergedFrom') or []:
            n = person_id_issued._candidate_id(d)
            if n:
                absorbed_by[n] = k
    out = []
    for raw in published_ids:
        pid = person_id_issued._candidate_id(raw)
        if not pid or pid not in now:
            continue
        e = now[pid]
        if pid in was:
            if not (_evidence(was[pid]) & _evidence(e)):
                out.append(f'person {pid}: re-attached: published as {describe(was[pid])}, now {describe(e)}, '
                           'with no match key, candidate id, source or official person id in common')
            continue
        if pid in handed_back:
            continue
        absorbed = absorbed_by.get(pid)
        if absorbed is None and merged_into and str(pid) in merged_into:
            absorbed = merged_into[str(pid)]
        if absorbed is not None:
            prior = f'merged into {absorbed} at the last build (a redirect)'
        else:
            c = (curated or {}).get(str(pid)) or {}
            hist = sorted({f"{h.get('body')} {str(h.get('date') or '')[:4]}" for h in c.get('history') or []})
            name = c.get('canonicalName')
            prior = ('not a person of the registry: its page came from a source\'s own person id'
                     + (f' ("{name}"' + (f', {", ".join(hist[:4])}' if hist else '') + ')' if name else '')
                     + (f', published at {", ".join(sorted(published_as.get(str(pid)) or []))}' if published_as and published_as.get(str(pid)) else ''))
        out.append(f'person {pid}: revived: {prior}; the re-stamp gives it to {describe(e)}')
    return out


def _absorbed(doc):
    """{drop id: survivor id} from the mergedFrom of a registry document's candidate persons."""
    out = {}
    for k, p in _persons(doc).items():
        for d in p.get('mergedFrom') or []:
            n = person_id_issued._candidate_id(d)
            if n:
                out[n] = k
    return out


def _logged(rows):
    """{drop id: keep id} from merge-log rows (the first row of a drop counts)."""
    out = {}
    for row in rows or ():
        d, k = person_id_issued._candidate_id(row.get('drop')), person_id_issued._candidate_id(row.get('keep'))
        if d and k:
            out.setdefault(d, k)
    return out


def lost_redirects(before, after, published_ids, log_before, log_after, apart_rules=()):
    """One line per published id that redirected before the re-stamp and does not after it.

    before, after: the registry documents before and after the re-stamp. published_ids: the ledger's ids.
    log_before, log_after: the rows of person_id_merges.csv before and after it (dicts with keep and drop).
    apart_rules: kept_apart.load(), the splits the papers settled.

    A published id redirected before when it was no person of the registry and was a drop of the merge
    log or in a survivor's mergedFrom. After the re-stamp it must:
      - not be a person of its own, unless person_id_kept_apart.csv holds it apart from the person its
        survivor is now (an approved split);
      - keep a merge-log row, if it had one;
      - stay in a survivor's mergedFrom, if it was in one;
      - lead, through the merge log and mergedFrom, to a person.
    """
    was, now = _persons(before), _persons(after)
    absorbed_before, absorbed_after = _absorbed(before), _absorbed(after)
    logged_before, logged_after = _logged(log_before), _logged(log_after)

    def leads_to(pid):
        seen = set()
        while pid is not None and pid not in now and pid not in seen:
            seen.add(pid)
            pid = absorbed_after.get(pid) or logged_after.get(pid)
        return pid if pid in now else None

    def keys(e):
        return set(e.get('sourceIds') or []) | set(e.get('sourcePersonIds') or [])

    out = []
    for raw in published_ids:
        d = person_id_issued._candidate_id(raw)
        if not d or d in was or (d not in logged_before and d not in absorbed_before):
            continue
        keep = absorbed_before.get(d) or logged_before.get(d)
        if d in now:
            holder = leads_to(keep)
            if holder is not None and kept_apart.apart(apart_rules, keys(now[d]), keys(now[holder])):
                continue
            out.append(f'person {d}: redirect lost: merged into {keep} before the re-stamp, now a person of its own, '
                       f'{describe(now[d])}; an approved split is listed in person_id_kept_apart.csv')
            continue
        if d in logged_before and d not in logged_after:
            out.append(f'person {d}: redirect lost: its merge-log row (into {logged_before[d]}) is gone from person_id_merges.csv')
        if d in absorbed_before and d not in absorbed_after:
            out.append(f'person {d}: redirect lost: no longer in the mergedFrom of {absorbed_before[d]} or of any person')
        if (d in logged_after or d in absorbed_after) and leads_to(d) is None:
            out.append(f'person {d}: redirect lost: its merge-log row and mergedFrom lead to no person')
    return out


def _rows(path):
    if not path or not os.path.exists(path):
        return []
    with open(path, encoding='utf-8', newline='') as fh:
        return list(csv.DictReader(fh))


def merged_into_from_logs(paths):
    """{drop: keep} from merge logs with keep and drop columns (missing files skipped)."""
    out = {}
    for path in paths:
        if not path or not os.path.exists(path):
            continue
        with open(path, encoding='utf-8', newline='') as fh:
            for row in csv.DictReader(fh):
                d, k = str(row.get('drop') or '').strip(), str(row.get('keep') or '').strip()
                if d.isdigit() and k.isdigit():
                    out.setdefault(d, k)
    return out


def confirmed_unlogged(repo):
    """One line per id a confirmed merge retired that the merge log and the mergedFrom lists have lost
    (confirmed_merge_log.unlogged), checked on the files as they stand, re-stamp or not."""
    pers = os.path.join(repo, 'data', 'elections', 'persons')
    doc = json.load(open(os.path.join(pers, 'person_registry.json'), encoding='utf-8'))
    ents = {e['personId']: e for e in doc.get('entities') or []}
    return confirmed_merge_log.unlogged(ents, _rows(os.path.join(pers, 'person_id_confirmed_merges.csv')),
                                        _rows(os.path.join(pers, 'person_id_merges.csv')),
                                        _rows(os.path.join(pers, 'ie-ei-crosswalk.csv')))


def check_files(repo):
    """Run the check on the files of a re-stamp. Returns (failures, checked, note)."""
    pers = os.path.join(repo, 'data', 'elections', 'persons')
    snap = os.path.join(repo, 'tmp', 'persons')
    before_file = os.path.join(snap, 'person_registry.before.json')
    unlogged = confirmed_unlogged(repo)
    if not os.path.exists(before_file):
        return unlogged, 0, 'no registry snapshot from a re-stamp (tmp/persons/person_registry.before.json): not checked'
    before = json.load(open(before_file, encoding='utf-8'))
    after = json.load(open(os.path.join(pers, 'person_registry.json'), encoding='utf-8'))
    ledger_file = os.path.join(pers, 'published-person-addresses.json')
    ledger = json.load(open(ledger_file, encoding='utf-8')) if os.path.exists(ledger_file) else {'ids': [], 'aliases': {}}
    published_as = {}
    for key, pid in (ledger.get('aliases') or {}).items():
        published_as.setdefault(str(pid), []).append(key)
    drops = person_id_issued.last_drops(before, os.path.join(snap, 'person_id_merges.before.csv'))
    merged = merged_into_from_logs([os.path.join(snap, 'person_id_merges.before.csv'),
                                    os.path.join(pers, 'person_id_confirmed_merges.csv')])
    curated_file = os.path.join(repo, 'scripts', 'ingest', 'persons', 'person_registry.json')
    curated = json.load(open(curated_file, encoding='utf-8')).get('persons') if os.path.exists(curated_file) else {}
    ids = ledger.get('ids') or []
    fails = failures(before, after, ids, drops, published_as, merged, curated)
    fails += lost_redirects(before, after, ids, _rows(os.path.join(snap, 'person_id_merges.before.csv')),
                            _rows(os.path.join(pers, 'person_id_merges.csv')), kept_apart.load())
    fails += unlogged
    persons_after = _persons(after)
    return fails, sum(1 for i in ids if person_id_issued._candidate_id(i) in persons_after), None
