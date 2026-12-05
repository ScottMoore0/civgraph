#!/usr/bin/env python3
"""Every id a confirmed merge retired stays in the merge log and in its survivor's mergedFrom.

A pair in person_id_confirmed_merges.csv is one man the papers show to be one. The merge pass joins
it (class WIKIPEDIA-BIOGRAPHY) and writes the retired id to person_id_merges.csv and the survivor's
mergedFrom. But the next registry build finds the survivor holding both halves' source ids and joins
them itself, so the merge pass has nothing to merge and the row left the log at the next re-stamp
(carried_rows keeps a row only while its drop is in a mergedFrom, and a fresh registry has none).
By 5 Dec 2026, 4,290 retired ids were in neither the log nor any mergedFrom (w41-restamp-merges'
note). They still answered with their survivors, as every redirect reader reads the confirmed file
too (the loader's readPersonMerges first), but the log was incomplete and the re-stamp's gate
(published_person_ids.lost_redirects) could not see them.

So each merge pass that writes the log (merge_person_ids.py) adds, for every confirmed drop that is
no person of the registry and in no mergedFrom, a row of class CONFIRMED-REDIRECT and the drop to
its survivor's mergedFrom. The survivor is where the id already answers: the live person reached
from the drop through the redirect rows, the confirmed file first (as the loader and the
published-address ledger follow them), and the same person when the registry's mergedFrom is read
first (as the Wikidata re-key and build_browse_votes.py read them). A drop the readings do not
agree on, or that reaches no person, is left alone and listed. So no id changes: same redirects,
same survivors. The row leaves drop_years blank, so a later build neither holds a group back for it
(person_id_issued.held_back_drops) nor hands its id back (reclaim_drop): the halves stay joined as
they are.

Run by itself it restores the rows on the files as they stand (no re-stamp needed):
  python scripts/ingest/persons/confirmed_merge_log.py            write registry + log
  python scripts/ingest/persons/confirmed_merge_log.py --check    list what is missing, write nothing
"""
import argparse
import csv
import json
import os
import sys

CLASS = 'CONFIRMED-REDIRECT'
MAX_HOPS = 10

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
PERS = os.path.join(REPO, 'data', 'elections', 'persons')
REG = os.path.join(PERS, 'person_registry.json')
LOG = os.path.join(PERS, 'person_id_merges.csv')
CONFIRMED = os.path.join(PERS, 'person_id_confirmed_merges.csv')
CROSSWALK = os.path.join(PERS, 'ie-ei-crosswalk.csv')


def _id(value):
    s = str(value if value is not None else '').strip()
    return int(s) if s.isdigit() else None


def _first_rows(rows):
    """{drop: row}: the first row of each numeric drop with a numeric keep."""
    out = {}
    for r in rows or ():
        d, k = _id(r.get('drop')), _id(r.get('keep'))
        if d is not None and k is not None and d != k and d not in out:
            out[d] = r
    return out


def read_rows(path):
    if not path or not os.path.exists(path):
        return []
    with open(path, encoding='utf-8', newline='') as fh:
        return list(csv.DictReader(fh))


def _absorbed(ents):
    """{drop: survivor} from the mergedFrom of the registry's entities (the first holder wins)."""
    out = {}
    for pid, e in sorted(ents.items()):
        for d in e.get('mergedFrom') or []:
            n = _id(d)
            if n is not None:
                out.setdefault(n, pid)
    return out


def _walk(start, live, steps):
    """The live id reached from `start` by following `steps` (a list of {drop: keep} maps, the first
    naming a drop winning), at most MAX_HOPS hops, or None."""
    at, seen = start, set()
    for _ in range(MAX_HOPS + 1):
        if at in live:
            return at
        if at in seen:
            return None
        seen.add(at)
        nxt = next((m[at] for m in steps if at in m), None)
        if nxt is None:
            return None
        at = nxt
    return at if at in live else None


def missing(ents, confirmed_rows, log_rows, other_rows=()):
    """[(drop, survivor or None, why)] for each confirmed drop that is no person, in no mergedFrom and
    in no row of `log_rows`. survivor is where the id answers when both readings agree, else None.

    ents: {person id (int): entity} of the registry. confirmed_rows: person_id_confirmed_merges.csv.
    log_rows: the merge log rows (dicts with keep and drop). other_rows: further redirect rows the
    readers follow after the log (ie-ei-crosswalk.csv). Pure.
    """
    live = set(ents)
    absorbed = _absorbed(ents)
    confirmed = {d: _id(r['keep']) for d, r in _first_rows(confirmed_rows).items()}
    logged = {d: _id(r['keep']) for d, r in _first_rows(log_rows).items()}
    other = {d: _id(r['keep']) for d, r in _first_rows(other_rows).items()}
    out = []
    for drop in sorted(confirmed):
        if drop in live or drop in absorbed or drop in logged:
            continue
        # The loader and the published-address ledger: the confirmed file first, then the log.
        by_rows = _walk(drop, live, [confirmed, logged])
        # The Wikidata re-key: mergedFrom first, then the confirmed file, the log, the crosswalk.
        by_merged = _walk(drop, live, [absorbed, confirmed, logged, other])
        # build_browse_votes.py (the division data): mergedFrom first, then the log, then the confirmed file.
        by_votes = _walk(drop, live, [absorbed, logged, confirmed])
        if by_rows is None:
            out.append((drop, None, 'its confirmed row leads to no person'))
        elif not by_rows == by_merged == by_votes:
            out.append((drop, None, f'the readers disagree: {by_rows} (rows), {by_merged} (mergedFrom first), {by_votes} (votes)'))
        else:
            out.append((drop, by_rows, None))
    return out


def restore(ents, confirmed_rows, log_rows, other_rows=()):
    """Add each restorable confirmed drop to its survivor's mergedFrom (in `ents`, in place) and return
    (the merge-log rows to add, the drops left alone as [(drop, why)]). Rows are in drop order."""
    by_drop = _first_rows(confirmed_rows)
    rows, left = [], []
    for drop, keep, why in missing(ents, confirmed_rows, log_rows, other_rows):
        if keep is None:
            left.append((drop, why))
            continue
        e = ents[keep]
        e['mergedFrom'] = sorted({_id(d) for d in e.get('mergedFrom') or [] if _id(d) is not None} | {drop})
        r = by_drop[drop]
        said = ' / '.join(x for x in (str(r.get('evidence_keep') or '').strip(), str(r.get('evidence_drop') or '').strip()) if x)
        article = str(r.get('article') or '').strip()
        years = f"{str(r.get('keep_years') or '').strip() or '?'} / {str(r.get('drop_years') or '').strip() or '?'}"
        rows.append({'class': CLASS, 'keep': keep, 'drop': drop, 'name': str(r.get('name') or '').strip(),
                     'keep_years': '', 'drop_years': '',
                     'evidence': f"person_id_confirmed_merges.csv ({r['keep'].strip()} + {drop}, years {years})"
                                 + (f"; {article}" if article else '') + (f": {said}" if said else '')})
    return rows, left


def unlogged(ents, confirmed_rows, log_rows, other_rows=()):
    """The gate (published_person_ids.check_files): one line per confirmed drop the merge log or the
    mergedFrom lists have lost, where it could be restored. Pure."""
    absorbed = _absorbed(ents)
    logged = _first_rows(log_rows)
    out = []
    for drop, keep, _ in missing(ents, confirmed_rows, log_rows, other_rows):
        if keep is not None:
            out.append(f'person {drop}: confirmed merge unlogged: merged into {keep} '
                       '(person_id_confirmed_merges.csv) but in no merge-log row or mergedFrom')
    # A restored row whose drop has left every mergedFrom is half lost.
    for drop in sorted(_first_rows(confirmed_rows)):
        if drop in ents:
            continue
        if drop in logged and logged[drop].get('class') == CLASS and drop not in absorbed:
            out.append(f'person {drop}: confirmed merge unlogged: its {CLASS} row and its mergedFrom disagree')
    return out


def _write_json(path, doc):
    tmp = f'{path}.tmp'
    with open(tmp, 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(doc, fh, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--check', action='store_true', help='list what is missing; write nothing')
    args = ap.parse_args(argv)
    reg = json.load(open(REG, encoding='utf-8'))
    ents = {e['personId']: e for e in reg['entities']}
    log_rows = read_rows(LOG)
    rows, left = restore(ents, read_rows(CONFIRMED), log_rows, read_rows(CROSSWALK))
    print(f'confirmed drops to restore to the merge log and mergedFrom: {len(rows):,}')
    for drop, why in left:
        print(f'  left alone: {drop}: {why}')
    if args.check or not rows:
        if args.check:
            print('--check: nothing written')
        return 1 if args.check and rows else 0
    reg['entities'] = sorted(ents.values(), key=lambda e: e['personId'])
    _write_json(REG, reg)
    fields = list(log_rows[0].keys()) if log_rows else ['class', 'keep', 'drop', 'name', 'keep_years', 'drop_years', 'evidence']
    with open(LOG, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=fields, lineterminator='\n')
        w.writeheader()
        w.writerows(log_rows + [{f: r.get(f, '') for f in fields} for r in rows])
    print(f'  wrote {REG}\n  wrote {LOG}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
