"""The SQLite engine for Civgraph's Python pipeline scripts: the twin of sqlite.mjs beside it.

Architecture rule R1 (only packages/storage touches a database engine) for Python, R10 of the
refactor plan of 3 Dec 2026 (owner decision: the pipeline scripts). The scripts that build the
D1 databases, their SQL files and the files published from them (scripts/records/proni,
scripts/records/speeches, scripts/records/library, scripts/ingest/proni/build-proni-roots.py)
open a database here, never through sqlite3 themselves, so a database swap touches only this
adapter (acceptance test A3). check:boundaries holds it: config/boundaries.json
engines.python names this file as the one Python module that may import an engine, and lists
the intake and one-off scripts left out of the rule, each with its reason.

A script loads it by path, so it works under `python -I` (no sys.path entries):

    _STORAGE = __import__('runpy').run_path(str(Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))
    open_sqlite_handle = _STORAGE['open_sqlite_handle']

open_sqlite_handle() is the scripts' sqlite3.connect() as they called it, nothing added: the
connection it returns is the engine's own (execute, executemany, executescript, commit, close,
row_factory), as sqlite.mjs's openSqliteHandle() returns node:sqlite's handle.
"""
import sqlite3

# The row factory that names columns (sqlite3.Row), and the engine's error class.
Row = sqlite3.Row
Error = sqlite3.Error


def open_sqlite_handle(file, *, read_only=False, timeout=None):
    """A connection on a database file (or ':memory:').

    read_only: opened by URI (file:<file>?mode=ro): the file must exist and no write is allowed;
      the path is put into the URI as given, as the scripts always did.
    Otherwise read-write, and the file is created when missing.
    timeout: seconds to wait on a locked database (the engine's default, 5, when not given).
    """
    options = {} if timeout is None else {'timeout': timeout}
    if read_only:
        return sqlite3.connect(f"file:{file}?mode=ro", uri=True, **options)
    return sqlite3.connect(file, **options)
