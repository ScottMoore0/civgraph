"""Units of a transform, for the python steps (packages/loader/src/units.mjs is the node side and says
what a unit is; wave 45, owner's approval of 6 Dec 2026, "Do 1-5", item 5).

records:build sets CIVGRAPH_UNIT_PLAN (a JSON file: readRun, writeRun, known, stale) and
CIVGRAPH_UNIT_MODE ('units' when this command may keep units, else 'all'). Without them, plan()
returns None and a script builds everything, as before. Loaded with runpy.run_path (the scripts are
not a package).
"""
import builtins
import json
import os


def plan():
    """This command's plan (a dict, with 'mode' and 'dir' added), or None outside records:build."""
    file = os.environ.get('CIVGRAPH_UNIT_PLAN')
    if not file:
        return None
    with open(file, encoding='utf-8') as fh:
        p = json.load(fh)
    p['mode'] = 'units' if os.environ.get('CIVGRAPH_UNIT_MODE') == 'units' and p.get('readRun') else 'all'
    p['dir'] = os.path.dirname(os.path.abspath(file))
    return p


def _file(p, name, run):
    return os.path.join(p['dir'], f'units-{name}-{run}.json')


def read_cache(p, name):
    """The unit cache `name` of the run the plan reads, or None (no plan, mode 'all', none written)."""
    if not p or p['mode'] != 'units' or not p.get('readRun'):
        return None
    f = _file(p, name, p['readRun'])
    if not os.path.exists(f):
        return None
    try:
        with open(f, encoding='utf-8') as fh:
            return json.load(fh)
    except (OSError, ValueError):
        return None


def read_this_run(p, name):
    """The unit cache `name` an earlier command of this run wrote, or None."""
    if not p:
        return None
    f = _file(p, name, p['writeRun'])
    if not os.path.exists(f):
        return None
    with open(f, encoding='utf-8') as fh:
        return json.load(fh)


def write_cache(p, name, data):
    """This run's unit cache `name`, written through a rename."""
    if not p:
        return
    f = _file(p, name, p['writeRun'])
    with open(f + '.next', 'w', encoding='utf-8', newline='\n') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))
        fh.write('\n')
    os.replace(f + '.next', f)


def declare_output(path):
    """An output this script writes whole every run (the tracer then does not count its earlier state
    as an input that makes every unit run)."""
    hook = getattr(builtins, '__civgraph_trace_declare__', None)
    if hook:
        hook('output', path)
