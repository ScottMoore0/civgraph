"""Parse one institution's Alma SRU MARCXML harvest into <out>/<inst>-full.sqlite: every field the scope labeller and the
app need (table rec). Generalised 28 Nov 2026 from the QUB intake's parse_full.py: the 34 QUB columns are parsed by the
same code, so a QUB parse is unchanged; added after them are the source, the identifiers the combined view clusters on,
and two vendor flags. Reads local files only (untrusted downloaded data: run with python -I, from outside the harvest).

    python -I -X utf8 parse.py <inst> [--out <file>] [--limit-partitions N] [--every K] [--include-active]

Added columns:
  source        the institution id (institutions.py)
  lccn          010 $a, normalised (LC's rules: drop spaces and the hyphen part padding)
  oclc_n        OCLC numbers from 035 (OCoLC), digits only, space-separated
  isbn13        ISBN-13s from 020 $a/$z (ISBN-10 converted), space-separated
  issn_n        ISSNs from 022 $a, NNNN-NNNN, space-separated
  extent300     300 $a (pagination: the combined view's guard against merging editions)
  cz            1 when the record is Community Zone-linked or vendor-supplied: an (EXLCZ) or (CKB) 035
  online_only   1 when the record describes an online resource and has no physical holding (no AVA; 338/007 online)
"""
import os, sys, gzip, json, re, time
# The SQLite engine through the storage adapter (packages/storage/src/sqlite.py; architecture rule R1).
open_sqlite_handle = __import__('runpy').run_path(str(__import__('pathlib').Path(__file__).resolve().parents[3] / 'packages' / 'storage' / 'src' / 'sqlite.py'))['open_sqlite_handle']
import xml.etree.ElementTree as ET
from multiprocessing import Pool
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import institutions  # noqa: E402

M = "{http://www.loc.gov/MARC21/slim}"
LC_RE = re.compile(r"^([A-Z]{1,3})(?=\d|\s|\.|$)")
TRAIL = re.compile(r"[\s/:;,=.]+$")


def clean(s):
    if not s:
        return s
    s = TRAIL.sub("", s).strip()
    return s or None


def sfs(df, codes=None):
    out = []
    for s in df.findall(M + "subfield"):
        c = s.get("code")
        if (codes is None or c in codes) and s.text and s.text.strip():
            out.append((c, s.text.strip()))
    return out


def joined(df, codes, sep=" "):
    return sep.join(v for _, v in sfs(df, codes))


def parse(rec):
    ctl = {}
    for c in rec.findall(M + "controlfield"):
        ctl[c.get("tag")] = c.text or ""
    mms = ctl.get("001")
    if not mms:
        return None
    by = {}
    for d in rec.findall(M + "datafield"):
        by.setdefault(d.get("tag"), []).append(d)
    F = lambda t: by.get(t, [])
    f008 = ctl.get("008", "")
    leader = rec.findtext(M + "leader") or ""
    d1 = f008[7:11] if len(f008) >= 11 else ""
    d2 = f008[11:15] if len(f008) >= 15 else ""
    year = int(d1) if d1.isdigit() else None
    country = f008[15:18].strip(" |") if len(f008) >= 18 else ""
    lang = f008[35:38].strip(" |") if len(f008) >= 38 else ""

    def first(tag, codes):
        for d in F(tag):
            v = joined(d, codes)
            if v:
                return v
        return None

    title = clean(first("245", "abfgknps"))
    resp = clean(first("245", "c"))
    variant = [clean(joined(d, "ab")) for d in F("246") if joined(d, "ab")][:5]
    uniform = clean(first("130", "adfklmnoprs") or first("240", "adfklmnoprs"))
    author = clean(first("100", "abcdq") or first("110", "abcdgn") or first("111", "acdegnq"))
    author_tag = "100" if F("100") else "110" if F("110") else "111" if F("111") else None
    others = []
    for t in ("700", "710", "711"):
        for d in F(t):
            v = clean(joined(d, "abcdgnqt"))
            role = clean(joined(d, "e4"))
            if v:
                others.append({"name": v, "role": role, "tag": t})
    edition = clean(first("250", "ab"))
    imprint = None
    place = pub = date_imp = None
    for d in F("264"):
        if d.get("ind2") == "1":
            imprint = joined(d, "abc"); place = joined(d, "a"); pub = joined(d, "b"); date_imp = joined(d, "c"); break
    if not imprint:
        for t in ("260", "264"):
            for d in F(t):
                v = joined(d, "abc")
                if v:
                    imprint = v; place = joined(d, "a"); pub = joined(d, "b"); date_imp = joined(d, "c"); break
            if imprint:
                break
    extent = clean(first("300", "abce"))
    series = []
    for t in ("490", "830", "440", "800", "810", "811"):
        for d in F(t):
            v = clean(joined(d, "abcdfnptv"))
            if v and v not in series:
                series.append(v)
    notes = [clean(joined(d, "a")) for d in F("500") if joined(d, "a")][:6]
    contents = " ".join(joined(d, "agrt") for d in F("505"))[:3000] or None
    summary = " ".join(joined(d, "ab") for d in F("520"))[:3000] or None
    subj = []
    subj_geo = []
    for t in ("600", "610", "611", "630", "648", "650", "651", "655", "653", "690", "691"):
        for d in F(t):
            parts = [v for c, v in sfs(d, "abcdgtvxyz")]
            if not parts:
                continue
            v = clean("--".join(parts))
            if not v:
                continue
            subj.append({"tag": t, "text": v, "ind2": d.get("ind2")})
            subj_geo += [clean(v2) or v2 for c, v2 in sfs(d, "z")]
            if t == "651":
                subj_geo.append(parts[0])
    geo043 = [v for d in F("043") for c, v in sfs(d, "a")]
    isbn = [v for d in F("020") for c, v in sfs(d, "a")][:6]
    issn = [v for d in F("022") for c, v in sfs(d, "a")][:3]
    oclc = [v for d in F("035") for c, v in sfs(d, "a") if "OCoLC" in v][:3]
    cat_src = [joined(d, "acd", " ") for d in F("040")][:1]
    cat_src = cat_src[0] if cat_src else None
    langs = [v for d in F("041") for c, v in sfs(d, "ad")][:8]
    lc090 = first("090", "a")
    lc050 = first("050", "ab")
    lc055 = first("055", "ab")
    ddc = first("082", "a")
    gov086 = first("086", "a")
    shelf = first("090", "ak") or first("099", "fk")
    lc = (lc090 or lc050 or lc055 or "").strip().upper()
    m = LC_RE.match(lc)
    lc_sub = m.group(1) if m else None
    place752 = [clean(joined(d, "abcdfgh", "--")) for d in F("752")][:3]
    holds = []
    for d in F("AVA"):
        g = {c: v for c, v in sfs(d)}
        try:
            items = int(g.get("f") or 0)
        except ValueError:
            items = None
        holds.append({"library": g.get("q") or g.get("b"), "location": g.get("c"), "call": g.get("d"),
                      "availability": g.get("e"), "items": items})
    online = []
    for d in F("AVE"):
        g = {c: v for c, v in sfs(d)}
        online.append({"label": g.get("m") or g.get("t"), "note": g.get("s"), "url": g.get("u")})
    for d in F("856"):
        for u in [v for c, v in sfs(d, "u")]:
            online.append({"label": joined(d, "3yz") or None, "url": u})
    rec_type = leader[6:7]
    bib_level = leader[7:8]
    detail = {
        "resp": resp, "variant": [v for v in variant if v], "uniform": uniform, "others": others[:40],
        "edition": edition, "extent": extent, "series": series[:8], "notes": [n for n in notes if n],
        "contents": contents, "summary": summary, "subjects": [s["text"] for s in subj][:60],
        "isbn": isbn, "issn": issn, "oclc": oclc, "catSource": cat_src, "langs": langs, "lc050": lc050,
        "ddc": ddc, "gov086": gov086, "place752": [p for p in place752 if p], "holdings": holds[:30],
        "online": online[:20], "date2": d2, "dateType": f008[6:7] if len(f008) > 6 else None,
    }
    return (
        mms, title, author, author_tag, "; ".join(o["name"] for o in others) or None,
        clean(imprint), clean(place), clean(pub), date_imp, d1, year, f008[6:7] if len(f008) > 6 else None,
        country, lang, rec_type, bib_level, shelf, lc090, lc050, lc_sub, ddc, gov086,
        " | ".join(s["text"] for s in subj) or None,
        " | ".join(s["text"] for s in subj if s["tag"] in ("650", "651", "655", "690", "691")) or None,
        " | ".join(subj_geo) or None, " ".join(geo043) or None,
        " | ".join(series) or None, " | ".join(n for n in notes if n) or None, summary, contents,
        cat_src, len(holds), len(online), json.dumps(detail, ensure_ascii=False, separators=(",", ":")),
    )


COLS = ("mms_id, title, author, author_tag, other_names, imprint, pub_place, publisher, date_imprint, date1, "
        "pub_year, date_type, country, language, rec_type, bib_level, shelf_mark, lc090, lc050, lc_sub, ddc, gov086, "
        "subjects, topics, geo_subjects, geo043, series, notes, summary, contents, cat_source, n_holdings, n_online, detail")



def isbn13(s):
    d = re.sub(r"[^0-9Xx]", "", (s or "").split(" ")[0]).upper()
    if len(d) == 13 and d.isdigit():
        return d
    if len(d) == 10 and d[:9].isdigit():
        core = "978" + d[:9]
        chk = (10 - sum((1 if i % 2 == 0 else 3) * int(c) for i, c in enumerate(core)) % 10) % 10
        return core + str(chk)
    return None


def norm_lccn(s):
    s = re.sub(r"\s+", "", (s or "").split("/")[0]).lower()
    if "-" in s:
        a, b = s.split("-", 1)
        s = a + b.zfill(6)
    return s or None


ISSN_RE = re.compile(r"(\d{4})-?(\d{3}[\dXx])")
VENDOR_035 = re.compile(r"^\((EXLCZ|CKB)\)")


def extras(rec, inst):
    by = {}
    for d in rec.findall(M + "datafield"):
        by.setdefault(d.get("tag"), []).append(d)
    F = lambda t: by.get(t, [])
    lccn = next((norm_lccn(v) for d in F("010") for c, v in sfs(d, "a")), None)
    oclc = []
    for d in F("035"):
        for c, v in sfs(d, "a"):
            if v.startswith("(OCoLC)"):
                n = re.sub(r"\D", "", v)
                if n and n.lstrip("0") and n.lstrip("0") not in oclc:
                    oclc.append(n.lstrip("0"))
    isbns = []
    for d in F("020"):
        for c, v in sfs(d, "az"):
            i = isbn13(v)
            if i and i not in isbns:
                isbns.append(i)
    issns = []
    for d in F("022"):
        for c, v in sfs(d, "a"):
            m = ISSN_RE.search(v)
            if m and f"{m.group(1)}-{m.group(2).upper()}" not in issns:
                issns.append(f"{m.group(1)}-{m.group(2).upper()}")
    extent = next((joined(d, "a") for d in F("300") if joined(d, "a")), None)
    cz = int(any(VENDOR_035.match(v) for d in F("035") for c, v in sfs(d, "a")))
    ctl7 = [c.text or "" for c in rec.findall(M + "controlfield") if c.get("tag") == "007"]
    online = any(x.startswith("cr") for x in ctl7) or any("online resource" in joined(d, "a").lower() for d in F("338")) \
        or any(v == "cr" for d in F("338") for c, v in sfs(d, "b"))
    online_only = int(online and not F("AVA") and not F("852"))
    return (inst, lccn, " ".join(oclc[:5]) or None, " ".join(isbns[:8]) or None, " ".join(issns[:4]) or None,
            clean(extent), cz, online_only)


EXTRA_COLS = "source, lccn, oclc_n, isbn13, issn_n, extent300, cz, online_only"


def work(args):
    root, inst, pid, file, offs = args
    rows = []
    with open(os.path.join(root, file), "rb") as f:
        for off, ln in offs:
            f.seek(off)
            body = gzip.decompress(f.read(ln))
            xml_root = ET.fromstring(body)
            for rec in xml_root.iter(M + "record"):
                if rec.find(M + "leader") is None:
                    continue
                r = parse(rec)
                if r:
                    rows.append(r + (pid,) + extras(rec, inst))
    return pid, rows


def main():
    inst = sys.argv[1]
    p = institutions.get(inst)
    pc = open_sqlite_handle(os.path.join(p['state'], 'progress.sqlite'), read_only=True, timeout=60)
    statuses = ("done", "short", "active") if "--include-active" in sys.argv else ("done", "short")
    parts = pc.execute(f"SELECT id, file FROM partitions WHERE status IN ({','.join('?' * len(statuses))}) AND file IS NOT NULL "
                       "ORDER BY id", statuses).fetchall()
    lim = None
    if "--limit-partitions" in sys.argv:
        lim = int(sys.argv[sys.argv.index("--limit-partitions") + 1])
        parts = parts[:lim]
    if "--every" in sys.argv:  # a spread sample for checks: every k-th partition
        k = int(sys.argv[sys.argv.index("--every") + 1])
        parts = parts[::k]
        lim = lim or len(parts)
    jobs = []
    for pid, file in parts:
        offs = pc.execute("SELECT gz_offset, gz_len FROM pages WHERE partition_id=? ORDER BY start", (pid,)).fetchall()
        if offs:
            jobs.append((p["root"], inst, pid, file, offs))
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else \
        os.path.join(p["out"], f"{inst}-full.sqlite" if lim is None else f"{inst}-full-sample.sqlite")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    if os.path.exists(out):
        os.remove(out)
    oc = open_sqlite_handle(out)
    oc.execute("PRAGMA journal_mode=OFF")
    oc.execute("PRAGMA synchronous=OFF")
    oc.execute(f"CREATE TABLE rec({COLS}, partition_id, {EXTRA_COLS})")
    n = 0
    t0 = time.time()
    with Pool(max(2, (os.cpu_count() or 6) - 4)) as pool:
        for pid, rows in pool.imap_unordered(work, jobs):
            if rows:
                oc.executemany(f"INSERT INTO rec VALUES({','.join('?' * len(rows[0]))})", rows)
            n += len(rows)
            oc.commit()
    # mms_id is unique by policy: keep the last parse of a duplicate id (a re-harvested page)
    oc.execute("CREATE TABLE r2 AS SELECT * FROM rec WHERE rowid IN (SELECT MAX(rowid) FROM rec GROUP BY mms_id)")
    oc.execute("DROP TABLE rec")
    oc.execute("ALTER TABLE r2 RENAME TO rec")
    oc.execute("CREATE UNIQUE INDEX rec_mms ON rec(mms_id)")
    oc.commit()
    tot, cz, onl = oc.execute("SELECT COUNT(*), SUM(cz), SUM(online_only) FROM rec").fetchone()
    print(f"done: {inst} {n} parsed, {tot} unique ({cz or 0} vendor/CZ-flagged, {onl or 0} online-only), "
          f"{len(jobs)} partitions, {time.time() - t0:.0f}s -> {out}")


if __name__ == "__main__":
    main()
