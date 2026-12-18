"""The highest candidate person id ever issued, so a new person never takes a number that once
meant somebody else.

A registry rebuild hands every group it cannot carry forward a fresh id, and merge_person_ids.py
then folds some of those groups into an existing person. The folded-away ids ("drop" ids, also
called temporary ids) never become person pages, but they are not private: they are written to
person_id_merges.csv and the survivor's mergedFrom, loaded into D1's person_merges, and served
as person_aliases, so /browse/persons/<drop id> answers with a 301 to the survivor.

New ids used to start at the highest live id plus one, which is where the last build's drop ids
had started too. On 11 Nov 2026 that gave 149598, until then a live redirect to Roy Beggs (68301),
to a different man, and six more of the twelve new people took numbers that redirected to
Forum list entries. So the next id now starts above every id ever issued: every live id, every id
in a survivor's mergedFrom, every keep and drop id in the two merge logs, and the high-water mark
the last build recorded (registry key `idHighWater`), which keeps the mark when a merge log row
is later dropped. Registered non-candidates (900001+) are a block of their own and do not count.

A group merged away at the last build takes its drop id back (reclaim_drop): the registry build
starts with no merges, so every rebuild meets the same groups again, and until 5 Dec 2026 each was
issued a new number above the mark. Every re-stamp then renumbered the same sixteen drop ids
(idHighWater 172902 -> 173018 -> ... -> 173072), an old drop id stopped answering, and a re-run with
no input change was not a no-op. Now a group that no prior person holds, whose evidence points to a
person that absorbed a drop id at the last build, and whose years are that drop's years as the merge
log recorded them, is given that id again; only a group no drop fits is issued a new one, above the
mark.

The same holds for a group the registry build would join back into its survivor by a prior join
(held_back_drops). A merge the merge pass made on a confirmed pair (person_id_confirmed_merges.csv)
leaves the survivor holding both halves' source ids, so the next build joined the half straight back
into it: no merge, so no mergedFrom and no merge-log row, and the second re-stamp after w41-ni-merges
and w41-offices-merges deleted 66 log rows and their survivors' mergedFrom. Now such a half is held
apart, takes its drop id back, and the merge pass merges it again, as at the build that retired it.
"""
import csv
import itertools
import os
import re

# Candidate ids are below the registered non-candidate block (build_person_registry_v2.py).
NONCANDIDATE_FIRST = 900001
# held_back_drops tries at most this many groups that lie inside both a drop's and its survivor's years.
MAX_SHARED_GROUPS = 3


def _candidate_id(value):
    """The int of a candidate person id, or None for anything else (blank, a key, a registered id)."""
    s = str(value if value is not None else '').strip()
    if not s.isdigit():
        return None
    n = int(s)
    return n if 0 < n < NONCANDIDATE_FIRST else None


def issued_high_water(registry_doc, merge_logs=()):
    """The highest candidate person id ever issued, as far as the previous registry and the merge
    logs record it (0 when there is nothing).

    registry_doc: the parsed previous person_registry.json, or None.
    merge_logs: paths of CSV merge logs with `keep` and `drop` columns; missing files are skipped.
    """
    hi = 0
    if registry_doc:
        hi = max(hi, _candidate_id(registry_doc.get('idHighWater')) or 0)
        for e in registry_doc.get('entities') or []:
            if e.get('keyedBy') == 'registered':
                continue
            for v in [e.get('personId')] + list(e.get('mergedFrom') or []):
                n = _candidate_id(v)
                if n:
                    hi = max(hi, n)
    for path in merge_logs:
        if not path or not os.path.exists(path):
            continue
        with open(path, encoding='utf-8', newline='') as fh:
            for row in csv.DictReader(fh):
                for col in ('keep', 'drop'):
                    n = _candidate_id(row.get(col))
                    if n:
                        hi = max(hi, n)
    return hi


def forum_high_water(forum_files=(), fixes_path=None):
    """The highest candidate person id a Forum list candidate carries (0 when there is none).

    The 1996 Forum lists carry person ids of their own in the source files (list_candidates[].person_id),
    and source-checked-fixes.json may set one (an op whose path ends in ".person_id"). Those ids are
    not in the registry, so the registry and the merge logs alone do not count them. A Forum candidate
    shown to be another man than the person whose number he carried is given a new number above the
    mark (w58-records, 17 Dec 2026); counting these ids keeps the next re-stamp from issuing it again.

    forum_files: paths of Forum source JSON files; fixes_path: source-checked-fixes.json. Missing
    files are skipped.
    """
    import json
    hi = 0
    for path in forum_files or ():
        if not path or not os.path.exists(path):
            continue
        with open(path, encoding='utf-8') as fh:
            doc = json.load(fh)
        for row in ((doc.get('Constituency') or {}).get('forum') or {}).get('rows') or []:
            for c in row.get('list_candidates') or []:
                n = _candidate_id(c.get('person_id'))
                if n:
                    hi = max(hi, n)
    if fixes_path and os.path.exists(fixes_path):
        with open(fixes_path, encoding='utf-8') as fh:
            doc = json.load(fh)
        for rec in doc.get('records') or []:
            for op in rec.get('operations') or []:
                if str(op.get('path') or '').endswith('.person_id'):
                    n = _candidate_id(op.get('value'))
                    if n:
                        hi = max(hi, n)
    return hi


FORUM_PERSON_PATH = re.compile(r'^Constituency\.forum\.rows\.(\d+)\.list_candidates\.(\d+)\.person_id$')


def forum_person_ids(repo):
    """The person ids the 1996 Forum lists carry once source-checked-fixes.json is applied: a set of ints.

    A Forum list candidate has a person page under the id his row carries, whether or not the registry
    holds that id (most Forum-only candidates are in no registry group). So a published id a re-stamp
    takes off the registry still answers while a Forum row carries it: Jack Beattie, 99944, the UUP's
    Strangford candidate of 1996, once also held the Belfast Central candidacy of 1953, which belongs
    to Jack Beattie MP (w58-records, owner approval of 17 Dec 2026)."""
    import glob
    import json
    base = os.path.join(repo, 'data', 'elections-source', 'data', 'elections',
                        'northern-ireland-forum-for-political-dialogue')
    fixes = {}
    fixes_path = os.path.join(repo, 'data', 'elections', 'corrections', 'source-checked-fixes.json')
    if os.path.exists(fixes_path):
        with open(fixes_path, encoding='utf-8') as fh:
            for rec in json.load(fh).get('records') or []:
                for op in rec.get('operations') or []:
                    m = FORUM_PERSON_PATH.match(str(op.get('path') or ''))
                    if op.get('op') == 'set' and m:
                        fixes[(rec.get('sourceFile'), int(m.group(1)), int(m.group(2)))] = op.get('value')
    out = set()
    for path in sorted(glob.glob(os.path.join(base, '*', '*.json'))):
        rel = os.path.relpath(path, repo).replace(os.sep, '/')
        with open(path, encoding='utf-8') as fh:
            doc = json.load(fh)
        for r, row in enumerate(((doc.get('Constituency') or {}).get('forum') or {}).get('rows') or []):
            for c, cand in enumerate(row.get('list_candidates') or []):
                n = _candidate_id(fixes.get((rel, r, c), cand.get('person_id')))
                if n:
                    out.add(n)
    return out


def last_drops(registry_doc, merge_log):
    """{keep id: [(drop id, drop years), ...]}: the drop ids the last build merged away and where.

    A drop counts only while the survivor that absorbed it still lists it in its mergedFrom (so it
    was merged at the last build, not carried in the log from an older one) and the merge log names
    that survivor as its keep. Drop years are the merge log's "first-last" of the merged-away group.

    registry_doc: the parsed previous person_registry.json (after its merge passes), or None.
    merge_log: the path of person_id_merges.csv; a missing file gives nothing.
    """
    absorbed = {}
    for e in (registry_doc or {}).get('entities') or []:
        if e.get('keyedBy') == 'registered':
            continue
        keep = _candidate_id(e.get('personId'))
        for d in e.get('mergedFrom') or []:
            n = _candidate_id(d)
            if keep and n:
                absorbed[n] = keep
    out = {}
    if not merge_log or not os.path.exists(merge_log):
        return out
    seen = set()
    with open(merge_log, encoding='utf-8', newline='') as fh:
        for row in csv.DictReader(fh):
            drop, keep = _candidate_id(row.get('drop')), _candidate_id(row.get('keep'))
            if not drop or drop in seen or absorbed.get(drop) != keep:
                continue
            seen.add(drop)
            out.setdefault(keep, []).append((drop, str(row.get('drop_years') or '').strip()))
    for v in out.values():
        v.sort()
    return out


def group_years(years):
    """A group's years as the merge log writes a drop's: "first-last", or "None-None" with none."""
    ys = [y for y in years if y]
    return f'{min(ys)}-{max(ys)}' if ys else 'None-None'


def keep_years_of_drops(merge_log):
    """{drop id: keep years}: the "first-last" the merge log recorded for each drop's survivor when the
    drop was merged (the first row of a drop counts; a missing file gives nothing)."""
    out = {}
    if not merge_log or not os.path.exists(merge_log):
        return out
    with open(merge_log, encoding='utf-8', newline='') as fh:
        for row in csv.DictReader(fh):
            drop = _candidate_id(row.get('drop'))
            if drop and drop not in out:
                out[drop] = str(row.get('keep_years') or '').strip()
    return out


def _span(years):
    """(first, last) of a "first-last" string, or None."""
    lo, _, hi = str(years or '').partition('-')
    return (int(lo), int(hi)) if lo.isdigit() and hi.isdigit() else None


def held_back_drops(groups, drops_of_keep, keep_years, claimed):
    """{group key: drop id}: the groups of one prior person that are the halves the last build merged
    away into it, each with the drop id it had.

    groups: [(group key, [years]), ...] of the groups a prior join would put back into one prior person,
    in the build's lead order. drops_of_keep: last_drops()[that person], [(drop, drop years)].
    keep_years: keep_years_of_drops(), the survivor's own years when each drop was merged. claimed: drop
    ids already held back in this build (updated).

    A drop's groups lie wholly inside the drop's years and together span them exactly, as the merge log
    recorded them. A group also wholly inside the survivor's own years (keep_years) could be either
    half: it goes to the drop only where the drop needs it to span its years, the fewest such groups
    and the last in lead order first (Joan Burton's 1991 Mulhuddart row, inside her 1989-2020). Drops
    are taken narrowest first, so nested drops of one survivor each keep their own groups. A drop
    no set of groups spans is not held, and at least one group is always left to keep the person's own
    id. A drop held as several groups (the two keys of James Mark's 1923-1926 half) is one person
    again: the caller joins them. Pure apart from `claimed`.
    """
    years_of = dict(groups)
    out = {}
    # The narrowest drop first: of two drops of one survivor whose years nest (Andrew Wilson's
    # 2001-2011 and 2011-2011), the 2011 group is the narrower one's, the rest the wider one's.
    spans = sorted(((_span(y), d) for d, y in drops_of_keep or () if _span(y)), key=lambda t: (t[0][1] - t[0][0], t[1]))
    for span, drop in spans:
        if drop in claimed:
            continue
        own = _span(keep_years.get(drop))
        inside = [k for k, ys in groups if k not in out and ys and all(span[0] <= y <= span[1] for y in ys)]
        sure = [k for k in inside if not (own and all(own[0] <= y <= own[1] for y in years_of[k]))]
        maybe = [k for k in reversed(inside) if k not in sure]
        pick = None
        for n in range(min(len(maybe), MAX_SHARED_GROUPS) + 1):
            for extra in itertools.combinations(maybe, n):
                part = sure + list(extra)
                got = [y for k in part for y in years_of[k]]
                if part and (min(got), max(got)) == span and len(groups) - len(out) - len(part) >= 1:
                    pick = part
                    break
            if pick:
                break
        if not pick:
            continue
        for k in pick:
            out[k] = drop
        claimed.add(drop)
    return out


def reclaim_drop(prior_ids, years, drops, claimed):
    """The drop id a group had at the last build, or None.

    prior_ids: the persons of the previous registry the group's evidence points to (its source person,
    candidate and official ids, and its match keys). years: group_years() of the group. drops:
    last_drops(). claimed: ids already handed out in this build. The lowest fitting drop is taken, so
    two groups that fit one survivor in the same years get its drops in the order they were first
    issued (the build visits groups in a fixed order and issued them in that order).
    """
    fits = sorted(d for pid in set(prior_ids) for d, y in drops.get(pid, ()) if y == years and d not in claimed)
    return fits[0] if fits else None


# ---- A merged-away half found by its identity keys (5 Dec 2026, w42-persons-tooling) ----
#
# held_back_drops finds a half by the years the merge log recorded for it. When new data adds a row
# with the half's own key, the half's years grow and it is no longer found: the Warrenpoint 1920
# row of Charles S. O'Hare carries the candidacy id of his Newry 1926 row ("Charles S. O'Hare|
# Nationalist Party"), the half merged 139768 -> 139767, so the half spans 1920-1926, not the
# logged 1926-1926; it was joined back into 139767 with no merge, and the 139768 redirect was lost.
# The confirmed merge recorded the half's keys (person_id_confirmed_merges.csv drop_keys), which do
# not change when a row is added, so the half is found by them first, and by its years only where
# no keys were recorded or they do not tell the halves apart.


def keys_of_drops(confirmed_merges):
    """{drop id: (drop keys, keep keys)}: the stable keys (source person ids, candidacy ids, "name:<key>")
    person_id_confirmed_merges.csv recorded for each confirmed drop and its survivor, all rows of a drop
    together. A missing file gives nothing."""
    out = {}
    if not confirmed_merges or not os.path.exists(confirmed_merges):
        return out
    with open(confirmed_merges, encoding='utf-8', newline='') as fh:
        for row in csv.DictReader(fh):
            drop = _candidate_id(row.get('drop'))
            if not drop:
                continue
            dk, kk = out.setdefault(drop, (set(), set()))
            for cell, into in ((row.get('drop_keys'), dk), (row.get('keep_keys'), kk)):
                into.update(k.strip() for k in str(cell or '').split(' ; ') if k.strip())
    return out


def held_back_drops_by_keys(groups, drops_of_keep, drop_keys, claimed):
    """{group key: drop id}: the groups of one prior person that hold a merged-away half's own keys.

    groups: [(group key, identity keys, [years]), ...] of the groups a prior join would put back into
    one prior person, in the build's lead order; identity keys as person_id_confirmed_merges.csv records
    them (source person ids, candidacy ids, "name:<match key>" for a group keyed by name).
    drops_of_keep: last_drops()[that person], [(drop, drop years)]. drop_keys: keys_of_drops().
    claimed: drop ids already held back in this build (updated).

    A group is the drop's when it holds one of the drop's keys that the survivor's keys do not also
    hold, holds none of the survivor's own keys, and has a year inside the drop's logged years: the
    half may have gained rows (its years grow), but it is still the half the merge log names. A drop
    whose logged years are blank is left alone (the restored CONFIRMED-REDIRECT rows: those halves
    stay joined). Where a group holds the keys of two drops, the drop whose years hold more of the
    group's years, then the narrower, takes it. At least one group is always left to keep the person's
    own id. A drop no group's keys name is left to held_back_drops (its years). Pure apart from
    `claimed`."""
    cands = {}
    for drop, years in drops_of_keep or ():
        span = _span(years)
        if drop in claimed or not span or drop not in (drop_keys or {}):
            continue
        dk, kk = drop_keys[drop]
        own = dk - kk
        if not own:
            continue
        for g, keys, ys in groups:
            keys = set(keys or ())
            if not (keys & own) or (keys & kk) or not any(span[0] <= y <= span[1] for y in ys):
                continue
            inside = sum(1 for y in ys if span[0] <= y <= span[1])
            cands.setdefault(g, []).append((-inside, span[1] - span[0], drop))
    out = {}
    order = [g for g, _keys, _ys in groups]
    for g in order:
        if g in cands:
            out[g] = sorted(cands[g])[0][2]
    # The survivor keeps at least one group: give back the last-in-lead-order picks first.
    while out and len(out) >= len(order):
        out.pop(next(g for g in reversed(order) if g in out))
    claimed.update(out.values())
    return out


# ---- A curated id a new person may not take (5 Dec 2026, w42-persons-tooling) ----
#
# The registry build gives a group with no prior evidence the curated id of its name
# (scripts/ingest/persons/person_registry.json). Curated ids that were never registry persons still
# had pages: the 1996 Forum candidates are stamped from the Forum file's own person ids, so 43948 is
# the Forum's Samuel Stevenson and 52824 the Forum's Robert Mitchell (since merged into 9619, a
# redirect). w41-missing-rounds' Ballyclare and Larne rows of 1920 took them by name.


def published_ids(address_ledger, graph_ledger=None):
    """{int}: every candidate person id a build published: the ids of the person-address ledger
    (published-person-addresses.json) and the trailing number of each person id of the graph-id
    ledger (published-graph-ids.json, ids.person). Missing files give nothing."""
    import json
    import re
    out = set()
    if address_ledger and os.path.exists(address_ledger):
        with open(address_ledger, encoding='utf-8') as fh:
            for v in json.load(fh).get('ids') or []:
                n = _candidate_id(v)
                if n:
                    out.add(n)
    if graph_ledger and os.path.exists(graph_ledger):
        with open(graph_ledger, encoding='utf-8') as fh:
            for gid in ((json.load(fh).get('ids') or {}).get('person') or {}):
                m = re.search(r'(\d+)$', str(gid))
                n = _candidate_id(m.group(1)) if m else None
                if n:
                    out.add(n)
    return out


def retired_ids(registry_doc, merge_logs=()):
    """{int}: every candidate id a merge retired: each drop of the merge logs (CSVs with a `drop`
    column; missing files skipped) and each id in a survivor's mergedFrom."""
    out = set()
    for e in (registry_doc or {}).get('entities') or []:
        if e.get('keyedBy') == 'registered':
            continue
        for d in e.get('mergedFrom') or []:
            n = _candidate_id(d)
            if n:
                out.add(n)
    for path in merge_logs:
        if not path or not os.path.exists(path):
            continue
        with open(path, encoding='utf-8', newline='') as fh:
            for row in csv.DictReader(fh):
                n = _candidate_id(row.get('drop'))
                if n:
                    out.add(n)
    return out


def curated_name_refusal(pid, was_person, published, retired, declared_key, kept_apart):
    """Why a group that matched a curated id by NAME alone (no prior evidence) may not take it, or ''.

    pid: the curated id. was_person: it is a person of the registry before this build. published,
    retired: published_ids() and retired_ids(). declared_key: the group holds an identity key that
    label-blanked-identity-keys.csv declares (such a key joins nothing on the name). kept_apart: a
    person_id_kept_apart.csv row holds the group apart from the prior person of that id.

    An id that was no person before and was published (a page from a source's own person id) or
    retired by a merge (a redirect) means somebody else. A declared key or a kept-apart row says
    the group is not the person of the name. Pure."""
    if not was_person and pid in (retired or ()):
        return 'retired by a merge (a redirect)'
    if not was_person and pid in (published or ()):
        return 'published for someone else (a page from a source\'s own person id)'
    if kept_apart:
        return 'kept apart from the prior person of that id (person_id_kept_apart.csv)'
    if declared_key:
        return 'the group holds a declared identity key (label-blanked-identity-keys.csv), which joins nothing on the name'
    return ''
