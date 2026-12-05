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
"""
import csv
import os

# Candidate ids are below the registered non-candidate block (build_person_registry_v2.py).
NONCANDIDATE_FIRST = 900001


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
