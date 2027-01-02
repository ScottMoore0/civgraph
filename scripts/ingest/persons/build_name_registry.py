#!/usr/bin/env python3
"""Build a NAME layer beside the person layer, and stamp name_id on every candidacy.

WHY. One layer was doing two jobs, and both branches of the resulting false choice are
visibly wrong in the person registry:

    merge on name    -> "Austin Stack", 1918-2024, six candidacies: several men fused
    refuse to merge  -> "Cahir Healy" as 15 separate persons: one man shattered

Neither is a judgement about identity; both are artefacts. A name is what was written on
a ballot. A person is who stood. They are many-to-many, and once that is said out loud
Austin Stack is simply ONE NAME ATTESTED FOR SEVERAL PERSONS, which needs no decision.

STRUCTURE
    names           one per distinct ballot string, with its tokens
    tokens          name fragments; 4,536 of them against 11,076 strings
    attestations    name_id <-> person_id, many-to-many, with evidence

NORMALISATION POLICY, and it is a real choice. "Sean T O'Kelly" and "Sean T. O'Kelly"
get TWO name ids and ONE person. The string is what appeared on a ballot; flattening
punctuation at the name layer would recreate the same conflation one level down, which
is the thing this layer exists to stop. `normalised` is carried for matching, not as
identity.

TOKENS ARE ASSOCIATIVE, NEVER IDENTIFYING. 'Ian' is linked to Ian Paisley and to 300
other people; it does not pick him out. Only the surname token approaches identifying
force, and only sometimes. The link type is recorded so nothing downstream mistakes one
for the other.

A candidacy may now carry a confident name_id with a NULL person_id. That is the honest
state for the 639 currently-ambiguous candidacies: we know exactly what was written, and
we do not know who it was.

Output: data/elections/persons/name_registry.json, alias_candidates.csv
"""
import functools
import multiprocessing
import os, re, sys, json, glob, csv, argparse, collections, unicodedata
from concurrent.futures import ProcessPoolExecutor

from generated_json import dump_generated_json

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
# Record build paths (scripts/records/paths.py): the legacy locations unless CIVGRAPH_BUILD_DIR is set.
_RP = __import__('runpy').run_path(os.path.join(REPO, 'scripts', 'records', 'paths.py'))
# render/, not test/: the directory was renamed and these constants were not.
# Every one of these scripts globbed an empty path and did nothing, silently.
META = _RP['ELECTION_BUNDLE_DIR']
OUT = os.path.join(REPO, 'data', 'elections', 'persons')
REG = os.path.join(OUT, 'name_registry.json')
ALIAS = os.path.join(OUT, 'alias_candidates.csv')

# Units (records:build, packages/loader/src/units.py): with --stamp-only, a bundle the manifest step
# kept is stamped again only when the name id of one of its names changed (the ids depend on every
# name: a new name can take an id's suffix); the names of the kept bundles come from the last run.
_UNITS = __import__('runpy').run_path(os.path.join(REPO, 'packages', 'loader', 'src', 'units.py'))
UNIT_CACHE = 'names-stamp'

PARTICLES = {'de', 'la', 'le', 'van', 'von', 'mac', 'mc', 'ni', 'ui', 'o', 'jr', 'snr',
             'sr', 'jnr'}


# Memoised: the alias-candidate pass compares names pairwise and called this five million
# times on about 11,000 distinct strings (37 of the run's 49 seconds).
@functools.lru_cache(maxsize=None)
def norm(s):
    t = unicodedata.normalize('NFKD', str(s or '').strip())
    t = ''.join(c for c in t if not unicodedata.combining(c))
    t = t.lower().replace('’', "'").replace('‘', "'")
    return re.sub(r'\s+', ' ', re.sub(r"[^a-z0-9 ]+", ' ', t)).strip()


@functools.lru_cache(maxsize=None)
def slug(s):
    return re.sub(r'-+', '-', re.sub(r'[^a-z0-9]+', '-', norm(s))).strip('-') or 'x'


def tokens(s):
    out = []
    for t in re.split(r"[^A-Za-zÀ-ſ']+", str(s or '')):
        if len(t) > 1:
            out.append(t)
    return out


def name_ids(names):
    """{name: name id} for every name: 'n-' and its slug, suffixed -2, -3 ... in name order."""
    used, out = set(), {}
    for nm in sorted(names):
        base = 'n-' + slug(nm)
        nid, k = base, 2
        while nid in used:
            nid, k = f'{base}-{k}', k + 1
        used.add(nid)
        out[nm] = nid
    return out


def candidate_names(d):
    """The names of a bundle's candidacies (the names the ids are given to)."""
    out = set()
    for r in d.get('results') or []:
        for c in (r.get('candidates') or []):
            nm = (c.get('name') or '').strip()
            if nm:
                out.add(nm)
    return out


def stamp_file(f, d, nid):
    """Stamp name_id on bundle d (file f); returns (candidacies stamped, written, its unit record)."""
    dirty, stamped, ids = False, 0, {}
    for r in d.get('results') or []:
        for c in (r.get('candidates') or []):
            nm = (c.get('name') or '').strip()
            v = nid.get(nm)
            if nm and c.get('name_id') != v:
                c['name_id'] = v
                dirty = True
            if nm:
                stamped += 1
                ids[nm] = v
    for c in (d.get('mainLikeCandidateSummary') or []):
        nm = (c.get('name') or '').strip()
        v = nid.get(nm)
        if nm and c.get('name_id') != v:
            c['name_id'] = v
            dirty = True
        if nm:
            ids[nm] = v
    if dirty:
        dump_generated_json(f, d)
    return stamped, dirty, {'cand': sorted(candidate_names(d)), 'ids': ids}


def stamp_units(plan, held_files, rebuilt):
    """--stamp-only in a records build that kept units: the names of the kept bundles from the last
    run's cache, the others read; then only the bundles whose ids changed are stamped."""
    files = sorted(glob.glob(os.path.join(META, '*.json')))
    uid = lambda f: os.path.basename(f)[:-len('.json')]
    names = set()
    for f in files:
        held = held_files.get(uid(f))
        if held is not None and uid(f) not in rebuilt:
            names.update(held['cand'])
        else:
            names.update(candidate_names(json.load(open(f, encoding='utf-8'))))
    nid = name_ids(names)
    per_file, changed, stamped, read = {}, 0, 0, 0
    for f in files:
        held = held_files.get(uid(f))
        if held is not None and uid(f) not in rebuilt and all(nid.get(n) == v for n, v in held['ids'].items()):
            per_file[uid(f)] = held
            continue
        read += 1
        n, dirty, rec = stamp_file(f, json.load(open(f, encoding='utf-8')), nid)
        stamped += n
        changed += 1 if dirty else 0
        per_file[uid(f)] = rec
    _UNITS['write_cache'](plan, UNIT_CACHE, {'files': per_file})
    print(f"names {len(nid):,}: {read} of {len(files)} bundles read again (the rest kept: unchanged names and ids)")
    print(f"  stamped name_id on {stamped:,} candidacies of the bundles read, {changed} files written")


def _lpt_buckets(paths, worker_count):
    sized = sorted(((os.path.getsize(p), p) for p in paths), reverse=True)
    buckets = [[] for _ in range(worker_count)]
    loads = [0] * worker_count
    for sz, p in sized:
        best = min(range(worker_count), key=lambda i: loads[i])
        buckets[best].append(p)
        loads[best] += max(1, sz)
    return [b for b in buckets if b]


def _stamp_only_worker(paths, conn):
    """Single-read parallel worker: load assigned bundles once, send candidate names to parent,
    receive the global {name: name_id} map, stamp in memory and write dirty files."""
    loaded = []
    names = set()
    for f in paths:
        with open(f, 'rb') as fh:
            d = json.loads(fh.read())
        names.update(candidate_names(d))
        loaded.append((f, d))
    conn.send(names)
    nid = conn.recv()
    stamped = 0
    changed = 0
    per_file = {}
    writes = []
    for f, d in loaded:
        n, dirty, rec = stamp_file(f, d, nid)
        stamped += n
        if dirty:
            changed += 1
            writes.append(f)
        per_file[os.path.basename(f)[:-len('.json')]] = rec
    conn.send((stamped, changed, per_file, paths, writes))
    conn.close()


def _stamp_chunk_with_nid(args):
    paths, nid = args
    stamped = 0
    changed = 0
    per_file = {}
    writes = []
    for f in paths:
        with open(f, 'rb') as fh:
            d = json.loads(fh.read())
        n, dirty, rec = stamp_file(f, d, nid)
        stamped += n
        if dirty:
            changed += 1
            writes.append(f)
        per_file[os.path.basename(f)[:-len('.json')]] = rec
    return stamped, changed, per_file, paths, writes


def stamp_all_fast(plan):
    """Fast --stamp-only full run: reads every bundle ONCE in parallel across worker processes,
    skips building unused name_registry.json tokens/attestations/alias candidates, and writes
    exact byte-identical stamped bundles."""
    files = sorted(glob.glob(os.path.join(META, '*.json')))
    worker_count = min(os.cpu_count() or 1, 16, max(1, len(files) // 24))
    if worker_count <= 1 or len(files) < 48:
        loaded = []
        names = set()
        for f in files:
            with open(f, encoding='utf-8') as fh:
                d = json.load(fh)
            names.update(candidate_names(d))
            loaded.append((f, d))
        nid = name_ids(names)
        per_file, changed, stamped = {}, 0, 0
        for f, d in loaded:
            n, dirty, rec = stamp_file(f, d, nid)
            stamped += n
            changed += 1 if dirty else 0
            per_file[os.path.basename(f)[:-len('.json')]] = rec
    else:
        import builtins
        import build_name_registry as _self_mod
        buckets = _lpt_buckets(files, worker_count)
        suppress = getattr(builtins, '__civgraph_trace_suppress_spawn__', None)
        trace_note = getattr(builtins, '__civgraph_trace_note__', None)
        ctx = multiprocessing.get_context('spawn')
        procs = []
        conns = []
        if suppress is not None:
            suppress[0] += 1
        try:
            for b in buckets:
                parent_conn, child_conn = ctx.Pipe()
                p = ctx.Process(target=_self_mod._stamp_only_worker, args=(b, child_conn))
                p.start()
                child_conn.close()
                procs.append(p)
                conns.append(parent_conn)
            names = set()
            for c in conns:
                names.update(c.recv())
            nid = name_ids(names)
            for c in conns:
                c.send(nid)
            per_file, changed, stamped = {}, 0, 0
            for c in conns:
                w_stamped, w_changed, w_per_file, w_reads, w_writes = c.recv()
                c.close()
                stamped += w_stamped
                changed += w_changed
                per_file.update(w_per_file)
                if trace_note is not None:
                    for rp in w_reads:
                        trace_note('r', rp)
                    for wp in w_writes:
                        trace_note('w', wp)
            for p in procs:
                p.join()
                if p.exitcode != 0:
                    raise RuntimeError(f'build_name_registry worker exited {p.exitcode}')
        finally:
            for c in conns:
                try:
                    c.close()
                except OSError:
                    pass
            for p in procs:
                if p.is_alive():
                    p.terminate()
                    p.join()
            if suppress is not None:
                suppress[0] -= 1
    if plan:
        _UNITS['write_cache'](plan, UNIT_CACHE, {'files': per_file})
    print(f"names {len(nid):,}: stamped name_id on {stamped:,} candidacies across {changed} files")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    # --stamp-only: stamp name_id on the bundles (a pure function of the names in them) without
    # rewriting the committed registry. records:build uses it on its tmp/records bundles, so a
    # records build never edits data/elections/persons/.
    ap.add_argument('--stamp-only', action='store_true')
    args = ap.parse_args()

    plan = _UNITS['plan']() if args.stamp_only and not args.check else None
    held_files = (_UNITS['read_cache'](plan, UNIT_CACHE) or {}).get('files')
    manifest_run = _UNITS['read_this_run'](plan, 'elections-manifest') if plan and plan['mode'] == 'units' else None
    if held_files is not None and manifest_run:
        return stamp_units(plan, held_files, set(manifest_run.get('rebuilt') or []))
    if args.stamp_only and not args.check:
        return stamp_all_fast(plan)

    obs = collections.defaultdict(list)
    for f in sorted(glob.glob(os.path.join(META, '*.json'))):
        d = json.load(open(f, encoding='utf-8'))
        yr = str(d.get('date') or '')[:4]
        for r in d.get('results') or []:
            for c in (r.get('candidates') or []):
                nm = (c.get('name') or '').strip()
                if not nm:
                    continue
                obs[nm].append({'pid': c.get('personId'), 'body': d.get('bodySlug') or '',
                                'y': int(yr) if yr.isdigit() else 0,
                                'party': (c.get('party') or '').strip(),
                                'con': str(r.get('constituency') or '').strip()})

    # --- name entities. Punctuation variants stay DISTINCT names, hence the suffix.
    used, names = set(), {}
    for nm in sorted(obs):
        base = 'n-' + slug(nm)
        nid, k = base, 2
        while nid in used:
            nid, k = f'{base}-{k}', k + 1
        used.add(nid)
        xs = obs[nm]
        pids = sorted({x['pid'] for x in xs if x['pid'] is not None})
        ys = [x['y'] for x in xs if x['y']]
        names[nm] = {
            'id': nid, 'string': nm, 'normalised': norm(nm), 'tokens': tokens(nm),
            'candidacies': len(xs), 'persons': pids,
            'firstYear': min(ys) if ys else None, 'lastYear': max(ys) if ys else None,
            'bodies': sorted({x['body'] for x in xs if x['body']}),
            'parties': sorted({x['party'] for x in xs if x['party']})[:6],
        }
        if len(pids) > 1:
            names[nm]['sharedByPersons'] = len(pids)
        if not pids:
            names[nm]['personUnknown'] = True

    # --- token entities. Associative only; never identifying.
    tk = collections.defaultdict(lambda: {'names': 0, 'candidacies': 0, 'persons': set()})
    for nm, e in names.items():
        for t in set(e['tokens']):
            tk[t]['names'] += 1
            tk[t]['candidacies'] += e['candidacies']
            tk[t]['persons'].update(e['persons'])
    toks = []
    # Ties broken by the token itself: they otherwise fell back to the order of a set,
    # which Python randomises per run, so 619 lines of name_registry.json moved every build.
    for t, v in sorted(tk.items(), key=lambda kv: (-kv[1]['candidacies'], kv[0])):
        toks.append({'id': 't-' + slug(t), 'token': t, 'names': v['names'],
                     'candidacies': v['candidacies'], 'persons': len(v['persons']),
                     'kind': 'particle' if t.lower() in PARTICLES else 'word',
                     'identifying': False})

    # --- attestations
    att = []
    for nm, e in names.items():
        by = collections.defaultdict(list)
        for x in obs[nm]:
            if x['pid'] is not None:
                by[x['pid']].append(x)
        for pid, xs in by.items():
            ys = [x['y'] for x in xs if x['y']]
            att.append({'nameId': e['id'], 'personId': pid, 'candidacies': len(xs),
                        'firstYear': min(ys) if ys else None,
                        'lastYear': max(ys) if ys else None,
                        'bodies': sorted({x['body'] for x in xs if x['body']})})

    # --- alias candidates. A CONTEXTUAL detector was tried first -- same forename,
    # party and constituency, consecutive non-overlapping careers -- and it was mostly
    # wrong: it chained "Robert Nixon -> Robert Babington -> Robert Campbell ->
    # Robert McCartney", four different UUP members of North Down who share a forename.
    # 562 candidates, a handful correct. Sharing a forename is simply common.
    #
    # What IS reliably detectable is a FORMATTING alias: two near-identical strings that
    # were split into different persons, e.g. "(Sir) Norman Stronge" / "Sir Norman
    # Stronge". That is high precision because the evidence is in the strings themselves.
    #
    # A true name CHANGE -- Deborah Armstrong becoming Deborah Erskine -- shares nothing
    # between the two strings and is NOT derivable from this data at any threshold. It
    # needs an external source. Recorded here rather than approximated.
    def _sim(a, b):
        ta, tb = set(norm(a).split()), set(norm(b).split())
        if not ta or not tb:
            return 0.0
        return len(ta & tb) / len(ta | tb)

    cand = []
    bykey = collections.defaultdict(list)
    for nm, e in names.items():
        if e['persons']:
            bykey[tuple(sorted(set(norm(nm).split())))[-1:]].append(nm)
    for _, group in bykey.items():
        for i in range(len(group)):
            for j in range(i + 1, len(group)):
                a, b = group[i], group[j]
                pa, pb = set(names[a]['persons']), set(names[b]['persons'])
                if pa & pb or norm(a) == norm(b):
                    continue
                sim = _sim(a, b)
                if sim < 0.6:
                    continue
                cand.append({'nameA': a, 'personA': sorted(pa)[0] if pa else '',
                             'yearsA': f"{names[a]['firstYear']}-{names[a]['lastYear']}",
                             'nameB': b, 'personB': sorted(pb)[0] if pb else '',
                             'yearsB': f"{names[b]['firstYear']}-{names[b]['lastYear']}",
                             'tokenOverlap': round(sim, 2),
                             'signal': 'near-identical strings split across persons '
                                       '(formatting alias, not a name change)'})
    cand.sort(key=lambda c: (-c['tokenOverlap'], c['nameA'], c['nameB']))

    doc = {'schemaVersion': 1,
           'description': 'Names as first-class entities beside persons. A name is what '
                          'was written on a ballot; a person is who stood. Many-to-many.',
           'policy': {
               'punctuationVariants': 'Distinct names, same person. "Sean T O\'Kelly" and '
                                      '"Sean T. O\'Kelly" are two name ids.',
               'tokens': 'Associative only. "Ian" links to Ian Paisley and hundreds of '
                         'others; it does not identify him. identifying is always false.',
               'nullPerson': 'A candidacy may carry a confident nameId with a null '
                             'personId. That is the honest state, not a gap.'},
           'counts': {'names': len(names), 'tokens': len(toks),
                      'attestations': len(att),
                      'namesSharedBySeveralPersons': sum(1 for e in names.values()
                                                         if e.get('sharedByPersons')),
                      'namesWithNoKnownPerson': sum(1 for e in names.values()
                                                    if e.get('personUnknown'))},
           'names': sorted(names.values(), key=lambda e: e['id']),
           'tokens': toks,
           'attestations': sorted(att, key=lambda a: (a['nameId'], a['personId']))}

    print(f"names {len(names):,}   tokens {len(toks):,}   attestations {len(att):,}")
    print(f"  names shared by >1 person : {doc['counts']['namesSharedBySeveralPersons']:,}")
    print(f"  names with no known person: {doc['counts']['namesWithNoKnownPerson']:,}")
    print(f"  alias candidates (not applied): {len(cand):,}")
    for c in cand[:8]:
        print(f"     {c['tokenOverlap']:.2f}  {c['nameA'][:26]:26} {c['yearsA']:10} <-> "
              f"{c['nameB'][:26]:26} {c['yearsB']}")
    if args.check:
        print('\n--check: nothing written')
        return

    if not args.stamp_only:
        os.makedirs(OUT, exist_ok=True)
        json.dump(doc, open(REG, 'w', encoding='utf-8', newline='\n'),
                  ensure_ascii=False, indent=1)
    if cand and not args.stamp_only:
        with open(ALIAS, 'w', encoding='utf-8', newline='') as fh:
            w = csv.DictWriter(fh, fieldnames=list(cand[0].keys()), lineterminator='\n')
            w.writeheader(); w.writerows(cand)

    # --- stamp name_id on every candidacy
    nid = {nm: e['id'] for nm, e in names.items()}
    all_files = sorted(glob.glob(os.path.join(META, '*.json')))
    changed = stamped = 0
    per_file = {}
    worker_count = min(os.cpu_count() or 1, 12, max(1, len(all_files) // 24))
    if worker_count > 1 and len(all_files) >= 48:
        import builtins
        import build_name_registry as _self_mod
        buckets = _lpt_buckets(all_files, worker_count)
        suppress = getattr(builtins, '__civgraph_trace_suppress_spawn__', None)
        trace_note = getattr(builtins, '__civgraph_trace_note__', None)
        if suppress is not None:
            suppress[0] += 1
        try:
            with ProcessPoolExecutor(max_workers=len(buckets)) as pool:
                for w_stamped, w_changed, w_per_file, w_reads, w_writes in pool.map(
                    _self_mod._stamp_chunk_with_nid, [(b, nid) for b in buckets]
                ):
                    stamped += w_stamped
                    changed += w_changed
                    per_file.update(w_per_file)
                    if trace_note is not None:
                        for rp in w_reads:
                            trace_note('r', rp)
                        for wp in w_writes:
                            trace_note('w', wp)
        finally:
            if suppress is not None:
                suppress[0] -= 1
    else:
        for f in all_files:
            with open(f, encoding='utf-8') as fh:
                d = json.load(fh)
            n, dirty, rec = stamp_file(f, d, nid)
            stamped += n
            changed += 1 if dirty else 0
            per_file[os.path.basename(f)[:-len('.json')]] = rec
    if plan:
        _UNITS['write_cache'](plan, UNIT_CACHE, {'files': per_file})
    print(f"\n  stamped name_id on {stamped:,} candidacies across {changed} files")
    if not args.stamp_only:
        print(f"  wrote {REG}")
    if cand and not args.stamp_only:
        print(f"  wrote {ALIAS}")


if __name__ == '__main__':
    main()
