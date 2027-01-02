"""The records build's read tracer for a python transform (packages/loader/src/incremental.mjs).

    python packages/loader/src/trace_reads.py <script.py> [args...]

runs the script as __main__ (sys.argv and sys.path[0] as if it were run directly) and, when
CIVGRAPH_TRACE_FILE names a file, appends the paths it read, listed, probed and wrote to it as JSON
lines at exit, in the shape trace-reads.cjs writes:

    {"k": "r", "p": path}   read        {"k": "w", "p": path}   written, renamed or removed
    {"k": "d", "p": path}   listed      {"k": "p", "p": path}   probed (stat, exists)
    {"k": "u", "why": ...}  something it cannot follow (a subprocess): the step always runs again

Reads come from the interpreter's audit hooks (open, os.listdir, os.scandir, ...); probes from
os.stat and os.lstat, which have no audit event. Nothing here changes what a call does.
"""
import atexit
import json
import os
import runpy
import sys


def main():
    if len(sys.argv) < 2:
        sys.exit('usage: trace_reads.py <script.py> [args...]')
    script = os.path.abspath(sys.argv[1])
    trace_file = os.environ.get('CIVGRAPH_TRACE_FILE')
    if trace_file:
        install(trace_file)
    sys.argv = [script] + sys.argv[2:]
    sys.path[0] = os.path.dirname(script)
    runpy.run_path(script, run_name='__main__')


def install(trace_file):
    seen = set()
    lines = []
    skip = tuple(os.path.normcase(os.path.abspath(p)) + os.sep for p in {sys.prefix, sys.base_prefix, sys.exec_prefix})

    def note(kind, p=None, why=None):
        if why is not None:
            event = {'k': 'u', 'why': why}
        else:
            if isinstance(p, int) or p is None:
                return
            if isinstance(p, bytes):
                p = os.fsdecode(p)
            p = os.path.abspath(os.fspath(p))
            if os.path.normcase(p).startswith(skip):
                return
            event = {'k': kind, 'p': p}
        line = json.dumps(event, ensure_ascii=False)
        if line not in seen:
            seen.add(line)
            lines.append(line)

    def writes(mode, flags):
        if isinstance(mode, str):
            return any(c in mode for c in 'wax+')
        if isinstance(flags, int):
            return bool(flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC | os.O_APPEND))
        return False

    suppress_spawn = [0]

    def hook(event, args):
        try:
            if event == 'open':
                path, mode, flags = (list(args) + [None, None, None])[:3]
                note('w' if writes(mode, flags) else 'r', path)
            elif event in ('os.listdir', 'os.scandir'):
                note('d', args[0] if args and args[0] is not None else '.')
            elif event in ('os.remove', 'os.rmdir', 'os.mkdir', 'os.truncate', 'os.chmod', 'os.utime', 'shutil.rmtree'):
                note('w', args[0])
            elif event in ('os.rename', 'shutil.move'):
                note('w', args[0])
                note('w', args[1])
            elif event in ('shutil.copyfile', 'shutil.copytree'):
                note('r', args[0])
                note('w', args[1])
            elif event in ('subprocess.Popen', 'os.system', 'os.exec', 'os.spawn', 'os.posix_spawn', 'os.startfile'):
                if not suppress_spawn[0]:
                    note(None, why=f'runs a command ({event})')
        except Exception:  # a trace never changes the call
            pass

    sys.addaudithook(hook)

    def declare(kind, p):
        k = {'root': 'o', 'keyed': 'K', 'output': 'O'}[kind]
        note(k, p)

    import builtins
    builtins.__civgraph_trace_declare__ = declare
    builtins.__civgraph_trace_note__ = note
    builtins.__civgraph_trace_suppress_spawn__ = suppress_spawn

    real_stat, real_lstat = os.stat, os.lstat

    def stat(path, *args, **kwargs):
        note('p', path)
        return real_stat(path, *args, **kwargs)

    def lstat(path, *args, **kwargs):
        note('p', path)
        return real_lstat(path, *args, **kwargs)

    os.stat, os.lstat = stat, lstat

    # On Windows os.path.exists, isfile and isdir are native and skip os.stat (python 3.12+).
    def probing(fn):
        def probe(path, *args, **kwargs):
            note('p', path)
            return fn(path, *args, **kwargs)
        return probe

    for name in ('exists', 'lexists', 'isfile', 'isdir', 'islink', 'isjunction', 'getsize', 'getmtime', 'samefile'):
        if hasattr(os.path, name):
            setattr(os.path, name, probing(getattr(os.path, name)))

    def flush():
        text = '\n'.join(lines) + '\n'  # taken before the trace file's own open is noted
        if lines:
            with open(trace_file, 'a', encoding='utf-8') as fh:
                fh.write(text)

    atexit.register(flush)


if __name__ == '__main__':
    main()
