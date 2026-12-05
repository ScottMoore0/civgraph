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
