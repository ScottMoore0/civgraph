#!/usr/bin/env python3
"""Find person ids that are probably wrong, and say why.

Two opposite failure modes, both real in the current registry:

  OVER-MERGE   distinct people fused into one id. Happens where a candidacy's `id` is a
               row index rather than a person, so the registry falls back to keying on
               the NAME -- and every "Michael Collins" in the archive becomes one man
               with a 106-year career.
  UNDER-MERGE  one person split across ids. Happens where the same person appears under
               two source systems, or two name spellings, without the evidence to join
               them safely.

Signals used, strongest first. Each is a reason to LOOK, not a correction to apply
blindly -- a long career can be genuine and two people really can share a name.

  span            career longer than anyone plausibly has
  era-gap         candidacies cluster in eras separated by a long silence
  jurisdiction    one id active in both NI and Irish bodies
  split           two ids sharing a match key with compatible, non-overlapping careers

Output: data/elections/persons/person_id_corrections.csv
"""
import os, sys, json, glob, collections, csv

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import person_join_rule  # noqa: E402
import published_person_ids  # noqa: E402
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
# Record build paths (scripts/records/paths.py): the legacy locations unless CIVGRAPH_BUILD_DIR is set.
_RP = __import__('runpy').run_path(os.path.join(REPO, 'scripts', 'records', 'paths.py'))
# render/, not test/: the directory was renamed and these constants were not.
# Every one of these scripts globbed an empty path and did nothing, silently.
META = _RP['ELECTION_BUNDLE_DIR']
REG = os.path.join(REPO, 'data', 'elections', 'persons', 'person_registry.json')
OUT = os.path.join(REPO, 'data', 'elections', 'persons', 'person_id_corrections.csv')

MAX_CAREER = 45          # years; longer than this is implausible for one candidate
MAX_GAP = 25             # years of silence that suggests two different people
NI = {'house-of-commons-of-the-united-kingdom', 'northern-ireland-assembly',
      'local-government', 'european-parliament', 'parliament-of-northern-ireland',
      'northern-ireland-constitutional-convention',
      'northern-ireland-forum-for-political-dialogue'}
ROI = {'dail-eireann', 'ireland-european', 'ireland-president'}



def party_of(c):
    """A candidate's party; "No party recorded" (before 1832) is none, so it is never
    evidence that two candidates are one man."""
    p = (c.get('party') or '').strip()
    return '' if p == 'No party recorded' else p

def main():
    reg = json.load(open(REG, encoding='utf-8'))
    ents = {e['personId']: e for e in reg['entities']}

    obs = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(META, '*.json'))):
        d = json.load(open(f, encoding='utf-8'))
        body = d.get('bodySlug') or ''
        yr = str(d.get('date') or '')[:4]
        for r in d.get('results') or []:
            for c in (r.get('candidates') or []):
                pid = c.get('personId')
                if pid is None or not yr.isdigit():
                    continue
                obs[pid].append({'y': int(yr), 'body': body,
                                 'name': (c.get('name') or '').strip(),
                                 'party': party_of(c),
                                 'con': str(r.get('constituency') or '')})

    rows = []
    for pid, xs in obs.items():
        e = ents.get(pid)
        if not e:
            continue
        ys = sorted(x['y'] for x in xs)
        span = ys[-1] - ys[0]
        gaps = [(ys[i + 1] - ys[i], ys[i], ys[i + 1]) for i in range(len(ys) - 1)]
        big = max(gaps, key=lambda t: t[0]) if gaps else (0, 0, 0)
        bodies = {x['body'] for x in xs}
        ni, roi = bool(bodies & NI), bool(bodies & ROI)
        reasons, sev = [], 0
        if span > MAX_CAREER:
            reasons.append(f'span {span}y'); sev += 3 + span // 20
        if big[0] > MAX_GAP:
            reasons.append(f'gap {big[0]}y ({big[1]}->{big[2]})'); sev += 2
        if ni and roi:
            reasons.append('NI+RoI bodies'); sev += 2
        if not reasons:
            continue
        # A span the SOURCE itself asserts is a different claim from one we inferred by
        # name. Both are worth a look -- a 60-year career is unusual either way -- but
        # only the inferred kind is our bug, so the reviewer is told which it is.
        rows.append({'personId': pid, 'name': e['displayName'], 'kind': 'OVER-MERGE',
                     'sourceAsserted': 'yes' if e.get('sourcePersonIds') else '',
                     'keyedBy': e['keyedBy'], 'candidacies': len(xs),
                     'firstYear': ys[0], 'lastYear': ys[-1], 'span': span,
                     'largest_gap': big[0], 'bodies': len(bodies),
                     'parties': ' / '.join(sorted({x['party'] for x in xs})[:4]),
                     'severity': sev, 'reasons': '; '.join(reasons)})

    # UNDER-MERGE: ids sharing a match key whose careers do not overlap
    bykey = collections.defaultdict(list)
    for e in reg['entities']:
        if e.get('keyedBy') == 'registered':   # a registered non-candidate has no career to compare
            continue
        for m in e['matchKeys']:
            bykey[m].append(e)
    for m, es in bykey.items():
        if len(es) < 2:
            continue
        es = sorted(es, key=lambda x: (x.get('firstYear') or 0))
        for i in range(len(es) - 1):
            a, b = es[i], es[i + 1]
            if not (a.get('lastYear') and b.get('firstYear')):
                continue
            gap = b['firstYear'] - a['lastYear']
            # Not an under-merge if the SOURCE says they are two people. Where both
            # entities carry harvested ElectionsIreland person ids and those sets do not
            # overlap, the archive itself distinguishes them, and a shared name plus a
            # short gap is then a coincidence rather than evidence. Flagging it anyway
            # would be asking a reviewer to second-guess the only hard identity in the
            # data.
            asp, bsp = set(a.get('sourcePersonIds') or []), set(b.get('sourcePersonIds') or [])
            if asp and bsp and not (asp & bsp):
                continue
            if 0 <= gap <= 10 and a['personId'] != b['personId']:
                rows.append({'personId': f"{a['personId']}+{b['personId']}",
                             'name': a['displayName'], 'kind': 'UNDER-MERGE',
                             'sourceAsserted': '',
                             'keyedBy': f"{a['keyedBy']}/{b['keyedBy']}",
                             'candidacies': a['candidacies'] + b['candidacies'],
                             'firstYear': a.get('firstYear'), 'lastYear': b.get('lastYear'),
                             'span': (b.get('lastYear') or 0) - (a.get('firstYear') or 0),
                             'largest_gap': gap, 'bodies': '',
                             'parties': ' / '.join(sorted(set((a.get('parties') or []) +
                                                             (b.get('parties') or [])))[:4]),
                             'severity': 4 if gap <= 5 else 2,
                             'reasons': f'same name, careers {a["firstYear"]}-{a["lastYear"]} '
                                        f'then {b["firstYear"]}-{b["lastYear"]}, gap {gap}y'})

    rows.sort(key=lambda r: (-r['severity'], -int(r['span'] or 0)))
    with open(OUT, 'w', encoding='utf-8', newline='') as fh:
        w = csv.DictWriter(fh, fieldnames=list(rows[0].keys()), lineterminator='\n')
        w.writeheader(); w.writerows(rows)

    over = [r for r in rows if r['kind'] == 'OVER-MERGE']
    under = [r for r in rows if r['kind'] == 'UNDER-MERGE']
    print(f"{len(rows):,} ids flagged for correction  "
          f"(over-merge {len(over):,}, under-merge {len(under):,})")
    kb = collections.Counter(r['keyedBy'] for r in over)
    print(f"  over-merges by keying: {dict(kb)}")
    asserted = sum(1 for r in over if r['sourceAsserted'])
    print(f"  of those, asserted by the source (not inferred from the name): {asserted:,}")
    print(f"\n  worst OVER-MERGES (distinct people probably fused):")
    print(f"    {'id':>7} {'name':26} {'span':>5} {'cands':>5} {'key':>5}  reasons")
    for r in over[:14]:
        print(f"    {r['personId']:>7} {r['name'][:26]:26} {r['span']:5} {r['candidacies']:5} "
              f"{r['keyedBy']:>5}  {r['reasons']}")
    print(f"\n  strongest UNDER-MERGES (one person probably split):")
    for r in under[:10]:
        print(f"    {str(r['personId']):>15} {r['name'][:26]:26}  {r['reasons']}")
    print(f"\n  wrote {OUT}")
    # The rule for joining people (person_join_rule.py): a new join that fails it stops the step here,
    # before the published-ids gate passes and lets the snapshot of the registry before go.
    if person_join_rule.gate(REPO, META):
        sys.exit(1)
    gate_published_ids()


def gate_published_ids():
    """Fail the persons step when a published id is handed to another identity (or to another man of the
    same name: published_person_ids.passed_on), a published id that
    redirected stops redirecting, or a published person is retired with no redirect or merged on no
    approved route: a confirmed pair, or an IE-EI-CROSSWALK step (approved as a class by the owner,
    6 Dec 2026, "Do 1-5", item 3; published_person_ids.APPROVED_LOG_CLASSES)."""
    fails, checked, note = published_person_ids.check_files(REPO)
    unlogged = [f for f in fails if ': confirmed merge unlogged:' in f]
    fails = [f for f in fails if ': confirmed merge unlogged:' not in f]
    if unlogged:
        print(f"\nCONFIRMED MERGES MISSING FROM THE MERGE LOG: {len(unlogged)} id(s) a confirmed merge retired:")
        for line in unlogged:
            print(f"  {line}")
        print("  Restore them, no id changes: python scripts/ingest/persons/confirmed_merge_log.py")
    if note:
        print(f"\n  published person ids: {note}")
        if unlogged:
            sys.exit(1)
        return
    no_redirect = [f for f in fails if ': retired with no redirect:' in f]
    unconfirmed = [f for f in fails if ': merged without a confirmed merge:' in f]
    lost = [f for f in fails if ': redirect lost:' in f]
    changed = [f for f in fails if f not in no_redirect and f not in unconfirmed and f not in lost]
    if changed:
        print(f"\nPUBLISHED PERSON IDS CHANGED IDENTITY: {len(changed)} published id(s) would be given to another person:")
        for line in changed:
            print(f"  {line}")
        print("  Keep the new rows apart (label-blanked-identity-keys.csv, person_id_kept_apart.csv) or take it to the owner.")
    if lost:
        print(f"\nPUBLISHED PERSON ID REDIRECTS LOST: {len(lost)} finding(s) on published ids merged away before this re-stamp:")
        for line in lost:
            print(f"  {line}")
        print("  A retired id keeps its redirect; a split needs the owner's approval and a person_id_kept_apart.csv row.")
    if no_redirect:
        print(f"\nPUBLISHED PERSON RETIRED WITH NO REDIRECT: {len(no_redirect)} published person(s) this re-stamp retired "
              "with no merge to a person:")
        for line in no_redirect:
            print(f"  {line}")
    if unconfirmed:
        print(f"\nPUBLISHED PERSON MERGED WITHOUT A CONFIRMED MERGE: {len(unconfirmed)} published person(s) this re-stamp "
              "merged into another on no confirmed pair or approved crosswalk step:")
        for line in unconfirmed:
            print(f"  {line}")
    if no_redirect or unconfirmed:
        print("  Pin the rows apart (an identity key in label-blanked-identity-keys.csv, or a person_id_kept_apart.csv row), "
              "or, with an independent confirming fact, record the merge in person_id_confirmed_merges.csv. Then restore the "
              "registry and merge log this re-stamp wrote (git checkout -- data/elections/persons/person_registry.json "
              "data/elections/persons/person_id_merges.csv), as a re-stamp from them does not hand a retired id back, and run "
              "the persons step again: it is checked against the same registry until the gate passes.")
    if fails or unlogged:
        sys.exit(1)
    published_person_ids.gate_passed(REPO)
    print(f"\n  published person ids: OK ({checked:,} published ids that are persons keep their identity; "
          "every published id merged away still redirects; every published person retired redirects through a "
          "confirmed merge or an approved crosswalk step; every confirmed merge is in the merge log)")


if __name__ == '__main__':
    main()
