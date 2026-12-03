"""Build a Lawmakers speech-search database for one chamber (the SPEECHES_DB schema; packages/api/src/queries/speeches.js).

    python -E -X utf8 scripts/records/speeches/build-speeches-db.py --speeches <words-build>/speeches --body seanad --out <speeches-seanad.sqlite>
        [--from-year 1922 --to-year 2026] [--no-optimize]

Input: the Words in parliament build's final speech records (outside the repo: the build folder's speeches/,
parquet, body=<body>/year=<yyyy>/*.parquet; its README's "Speech records" section), which are the Oireachtas
Akoma Ntoso debate XML (data.oireachtas.ie, mirrored on R2 at data/sources/oireachtas-fulltext/) parsed one row per
speech and language, with the speaker, party at the date and Civgraph person id resolved. Reading parquet needs
pyarrow (a Python package, as the Words build used); nothing here touches the network.

Rights (docs/source-ledger.md, parliaments): Dail and Seanad text is reused under the Oireachtas (Open Data) PSI
Licence; Commons and Lords Hansard under the Open Parliament Licence v3.0. The NI Assembly's text before
10 September 2012 is Parliamentary copyright with no open licence (owner: counts only), so those rows are refused
here whatever is asked; the Stormont sample is refused too (only the 1921-45 printed volumes are published, as books).

Output: a local SQLite file, D1-compatible (plain tables and an external-content FTS5 index, as PRONI's and QUB's),
which scripts/dev/lawmakers-server.mjs reads, and build-speeches-d1-sql.py writes out as SQL files for
`wrangler d1 execute` once the owner approves a D1 database (LANDING.md).

Tables:
  speeches          one row per speech and language, in (date, section, order, language) order, so rowid order is date
                    order: the API's newest/oldest sort and its date range are rowid ranges on the FTS index
  speeches_fts      FTS5, external content (speeches), over the speech text and its facet tokens; unicode61 with
                    diacritics folded, so "Dail" finds "Dail" written with its fada. The facets column holds one token
                    each for the speaker (k + facet_hash(speaker key)), the party (p + facet_hash(party label)) and
                    the language (len, lga), so a speaker or party filter is an FTS intersection, not a scan of the
                    matches (the API's _query.js facetToken is the JavaScript twin of facet_hash)
  speech_speakers   the filter list: each speaker with their party (most words), speeches, words and dates
  speech_parties    the filter list: each party label as the source records it at the date
  speech_years      speeches and the first and last rowid per year (the date range's rowid bounds)
  speech_stats      the chamber, its first and last dates, counts and the build's inputs
"""
import argparse, glob, os, re, sys, time
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
from collections import defaultdict

BODIES = ("dail", "seanad", "commons", "lords", "nia")
NIA_OPEN_FROM = "2012-09-10"  # the Assembly's open data (OGL) starts here; earlier text is Parliamentary copyright

SCHEMA = """
CREATE TABLE speeches (speech_id TEXT NOT NULL, body TEXT NOT NULL, date TEXT NOT NULL, year INTEGER NOT NULL, section INTEGER,
  ord INTEGER NOT NULL, lang TEXT NOT NULL, debate_title TEXT, speaker_name TEXT, speaker_key TEXT, person_id TEXT, ext_id TEXT,
  party TEXT, constituency TEXT, role TEXT, n_words INTEGER, text TEXT NOT NULL, source_url TEXT, facets TEXT NOT NULL);
CREATE TABLE speech_speakers (speaker_key TEXT PRIMARY KEY, name TEXT NOT NULL, person_id TEXT, ext_id TEXT, party TEXT,
  speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_date TEXT, last_date TEXT);
CREATE TABLE speech_parties (party TEXT PRIMARY KEY, speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_date TEXT, last_date TEXT);
CREATE TABLE speech_years (year INTEGER PRIMARY KEY, speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_rowid INTEGER NOT NULL,
  last_rowid INTEGER NOT NULL);
CREATE TABLE speech_stats (key TEXT PRIMARY KEY, value TEXT NOT NULL);
"""
INDEXES = """
CREATE UNIQUE INDEX speeches_id ON speeches(speech_id);
CREATE INDEX speeches_section ON speeches(date, section, ord);
"""
FTS = """
CREATE VIRTUAL TABLE speeches_fts USING fts5(text, facets, content='speeches', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2');
INSERT INTO speeches_fts(speeches_fts) VALUES('rebuild');
"""
COLS = ["speech_id", "body", "date", "year", "section", "ord", "lang", "debate_title", "speaker_name", "speaker_key", "person_id",
        "ext_id", "party", "constituency", "role", "n_words", "text", "source_url", "facets"]
INSERT = f"INSERT INTO speeches (rowid, {', '.join(COLS)}) VALUES ({', '.join('?' * (len(COLS) + 1))})"
READ = ["speech_id", "date", "year", "debate_title", "speaker_name", "speaker_ext_id", "person_id", "party", "constituency", "role",
        "lang", "n_words", "text", "source_url"]


def facet_hash(value):
    """FNV-1a (32-bit) of the value's UTF-8 bytes, in base 36: a facet token's tail (the API's facetHash computes the same)."""
    h = 0x811C9DC5
    for b in str(value).encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    digits, out = "0123456789abcdefghijklmnopqrstuvwxyz", ""
    while True:
        h, r = divmod(h, 36)
        out = digits[r] + out
        if not h:
            return out


# Fixed vectors, also in the functions test speeches-api.test.mjs, so the two twins cannot drift.
assert facet_hash("p101847") == "173nbrm" and facet_hash("Fianna Fáil") == "frt12h", "facet_hash drifted from the API's"


def facets_of(key, party, lang):
    return " ".join(filter(None, ["k" + facet_hash(key), "p" + facet_hash(party) if party else "", "l" + (lang or "en")]))


def section_of(url):
    """The debate section's number, the last step of an oireachtas.ie debate address (.../seanad/2020-01-21/3/)."""
    m = re.search(r"/(\d+)/?$", url or "")
    return int(m.group(1)) if m else None


def order_of(speech_id):
    """The speech's place in its sitting (spk_<n>)."""
    m = re.search(r"spk_(\d+)", speech_id or "")
    return int(m.group(1)) if m else 0


def speaker_key(person_id, ext_id, name, body):
    """As the Words counts key a speaker: the Civgraph person id, else the official id, else name:<body>:<label>."""
    if person_id:
        return person_id
    if ext_id:
        return ext_id
    return f"name:{body}:{(name or '').strip()}"


# The chambers whose records carry the Oireachtas speech ids (<body>/<date>/spk_<n>, the n its place in the sitting) and an
# oireachtas.ie debate address ending in the section's number. Hansard's records (Commons, Lords) carry the publishers' own
# ids (historic Hansard's volume-and-column ids, TheyWorkForYou's date-column-paragraph ids, a few blank), which neither the
# API's speech ids nor the app's addresses read, so for those chambers the build gives each speech the same kind of id:
# <body>/<date>/spk_<n>, n its place among that day's speeches in the records' own order (each file is in document order),
# and numbers the day's debates (a new section where the debate's page or title changes). An id is stable for the same
# input records.
OIREACHTAS_IDS = ("dail", "seanad")
OIREACHTAS_ID = re.compile(r"^[a-z]+/\d{4}-\d{2}-\d{2}/spk_(\d+)(#ga)?$")
SUFFIXES = "abcdefghijklmnopqrstuvwxyz"


def fill_missing_ids(body, rows):
    """Give the Oireachtas rows that came without a speech id (the source XML's speech has no eId, so the record reads
    <body>/<date>/None: six Dail speeches of 10 April 1919) an id of our own: the id of the speech before it in the
    sitting (document order, the same date) plus a letter, spk_22a, spk_22b, ..., so it is stable across rebuilds, keeps
    its place, and cannot collide with a number the Oireachtas may fill in later. A row with no speech before it that
    day hangs off spk_0. The rows keep the order they come in; returns the [(old id, new id)] it gave, in order.
    Each row gets "suffix" ("" for a source id) for the sort, and the filled ones their "ord" (the base speech's)."""
    filled, day, base, used = [], None, 0, 0
    for r in rows:
        if r["date"] != day:
            day, base, used = r["date"], 0, 0
        m = OIREACHTAS_ID.match(r["speech_id"] or "")
        if m:
            if int(m.group(1)) != base:
                base, used = int(m.group(1)), 0
            r["suffix"] = ""
            continue
        if used >= len(SUFFIXES):
            raise SystemExit(f"build-speeches-db: more than {len(SUFFIXES)} speeches without an id after "
                             f"{body}/{day}/spk_{base}")
        old, suffix = r["speech_id"], SUFFIXES[used]
        used += 1
        r["speech_id"] = f"{body}/{day}/spk_{base}{suffix}{'#ga' if r.get('lang') == 'ga' else ''}"
        r["suffix"], r["ord"] = suffix, base
        filled.append((old, r["speech_id"]))
    return filled


def hansard_section_key(row):
    """What tells one Hansard debate from the next on a day: its page (the address without its #fragment; an archive's
    volume file is no debate, so then only the title) and its title."""
    url = (row["source_url"] or "").split("#", 1)[0]
    if url.endswith(".zip"):
        url = ""
    return (url, row["debate_title"] or "")


def number_hansard(body, rows):
    """Give a year's Hansard rows (date order, the records' own order within a day) their ids, sections and order."""
    day, n, section, last_key = None, 0, 0, None
    for r in rows:
        if r["date"] != day:
            day, n, section, last_key = r["date"], 0, 0, None
        n += 1
        key = hansard_section_key(r)
        if key != last_key:
            section += 1
            last_key = key
        r["speech_id"] = f"{body}/{r['date']}/spk_{n}"
        r["section"] = section
        r["ord"] = n


def allowed(body, row):
    """The rights rule (module docstring): no NI Assembly text before the open data, never the Stormont sample."""
    if body == "nia":
        return row["date"] >= NIA_OPEN_FROM and "niassembly.gov.uk" in (row["source_url"] or "")
    return body in BODIES


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--speeches", required=True, help="the Words build's speeches/ folder (parquet)")
    ap.add_argument("--body", required=True, choices=BODIES)
    ap.add_argument("--out", required=True)
    ap.add_argument("--from-year", type=int, default=0)
    ap.add_argument("--to-year", type=int, default=9999)
    ap.add_argument("--no-optimize", action="store_true", help="skip the FTS optimize step (faster, a little larger)")
    a = ap.parse_args()
    try:
        import pyarrow.parquet as pq
    except ImportError:
        sys.exit("build-speeches-db: needs pyarrow to read the speech records (pip install pyarrow)")

    files = []
    for path in glob.glob(os.path.join(a.speeches, f"body={a.body}", "year=*", "*.parquet")):
        m = re.search(r"year=(\d{4})", path)
        if m and a.from_year <= int(m.group(1)) <= a.to_year:
            files.append((int(m.group(1)), path))
    files.sort()
    if not files:
        sys.exit(f"build-speeches-db: no speech records for {a.body} under {a.speeches}")

    if os.path.exists(a.out):
        os.remove(a.out)
    out = open_sqlite_handle(a.out)
    out.execute("PRAGMA journal_mode=OFF")
    out.execute("PRAGMA synchronous=OFF")
    out.execute("PRAGMA page_size=4096")
    out.executescript(SCHEMA)

    t0 = time.time()
    rowid = 0
    refused = 0
    filled_ids = []
    speakers = {}
    speaker_party_words = defaultdict(lambda: defaultdict(int))
    parties = {}
    years = {}
    first_date, last_date, total_words = None, None, 0
    by_year = defaultdict(list)
    for year, path in files:
        by_year[year].append(path)
    for year in sorted(by_year):
        # every file of the year together (Hansard has one per series), so rowid order stays date order across them
        rows = []
        for path in sorted(by_year[year]):
            table = pq.ParquetFile(path).read(columns=READ)
            kept = [r for r in table.to_pylist() if r["text"] and allowed(a.body, r)]
            refused += len(table) - len(kept)
            rows.extend(kept)
        if a.body in OIREACHTAS_IDS:
            for r in rows:
                r["section"] = section_of(r["source_url"])
                r["ord"] = order_of(r["speech_id"])
            for old, new in fill_missing_ids(a.body, rows):
                filled_ids.append((old, new))
                print(f"  no speech id in the source: {old} -> {new}", flush=True)
            # a filled id (spk_22a) follows its base speech (spk_22, either language), in the order it came
            rows.sort(key=lambda r: (r["date"], r["section"] or 0, r["ord"], r["suffix"], r["lang"] != "en",
                                     r["speech_id"] if not r["suffix"] else ""))
        else:
            rows.sort(key=lambda r: r["date"])  # stable: each day keeps the records' own order
            number_hansard(a.body, rows)
        batch = []
        for r in rows:
            rowid += 1
            key = speaker_key(r["person_id"], r["speaker_ext_id"], r["speaker_name"], a.body)
            words = int(r["n_words"] or 0)
            party = (r["party"] or "").strip() or None
            batch.append((rowid, r["speech_id"], a.body, r["date"], int(r["year"]), r["section"], r["ord"], r["lang"] or "en",
                          r["debate_title"], r["speaker_name"], key, r["person_id"] or None, r["speaker_ext_id"] or None, party,
                          r["constituency"] or None, r["role"] or None, words, r["text"], r["source_url"],
                          facets_of(key, party, r["lang"])))
            s = speakers.get(key)
            if not s:
                s = speakers[key] = {"name": r["speaker_name"] or key, "person_id": r["person_id"] or None,
                                     "ext_id": r["speaker_ext_id"] or None, "speeches": 0, "words": 0, "first": r["date"], "last": r["date"]}
            s["speeches"] += 1
            s["words"] += words
            s["last"] = r["date"]
            if party:
                speaker_party_words[key][party] += words or 1
                p = parties.setdefault(party, {"speeches": 0, "words": 0, "first": r["date"], "last": r["date"]})
                p["speeches"] += 1
                p["words"] += words
                p["last"] = r["date"]
            y = years.setdefault(int(r["year"]), {"speeches": 0, "words": 0, "first": rowid, "last": rowid})
            y["speeches"] += 1
            y["words"] += words
            y["last"] = rowid
            first_date = first_date or r["date"]
            last_date = r["date"]
            total_words += words
        out.executemany(INSERT, batch)
        out.commit()
        print(f"  {year}: {len(batch):,} speeches ({rowid:,} in all, {time.time() - t0:.0f}s)", flush=True)

    out.executemany("INSERT INTO speech_speakers VALUES (?,?,?,?,?,?,?,?,?)", [
        (k, s["name"], s["person_id"], s["ext_id"],
         max(speaker_party_words[k].items(), key=lambda kv: kv[1])[0] if speaker_party_words[k] else None,
         s["speeches"], s["words"], s["first"], s["last"]) for k, s in speakers.items()])
    out.executemany("INSERT INTO speech_parties VALUES (?,?,?,?,?)",
                    [(k, p["speeches"], p["words"], p["first"], p["last"]) for k, p in parties.items()])
    out.executemany("INSERT INTO speech_years VALUES (?,?,?,?,?)",
                    [(y, v["speeches"], v["words"], v["first"], v["last"]) for y, v in sorted(years.items())])
    stats = {"body": a.body, "first": first_date or "", "last": last_date or "", "speeches": str(rowid), "words": str(total_words),
             "speakers": str(len(speakers)), "parties": str(len(parties)), "refused": str(refused),
             "filled_ids": str(len(filled_ids)),
             "built": time.strftime("%Y-%m-%d"), "source": "Words in parliament speech records ("
             + ("Oireachtas Open Data debate XML)" if a.body in OIREACHTAS_IDS else "Hansard: historic Hansard and TheyWorkForYou)")}
    out.executemany("INSERT INTO speech_stats VALUES (?,?)", list(stats.items()))
    out.commit()
    print(f"rows done ({time.time() - t0:.0f}s); indexes…", flush=True)
    out.executescript(INDEXES)
    print(f"indexes done ({time.time() - t0:.0f}s); full-text index…", flush=True)
    out.executescript(FTS)
    if not a.no_optimize:
        out.execute("INSERT INTO speeches_fts(speeches_fts) VALUES('optimize')")
    out.commit()
    out.execute("VACUUM")
    out.close()
    print(f"done: {rowid:,} speeches, {total_words:,} words, {len(speakers):,} speakers, {refused:,} refused, "
          f"{os.path.getsize(a.out) / 1e9:.2f} GB, {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
