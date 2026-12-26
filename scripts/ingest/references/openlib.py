"""Scan the Open Library works dump we hold (read only) for the titles in references.sqlite. usage: openlib.py <references.sqlite> <out ol-hits.sqlite>
Exact normalised title only; a hit without a year is kept but never used as a link."""
import os, sys, gzip, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
_STORAGE = __import__('runpy').run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'packages', 'storage', 'src', 'sqlite.py'))
open_sqlite_handle = _STORAGE['open_sqlite_handle']
from refs_norm import *
from settings import setting
D = setting("openLibraryDump")
out = sys.argv[2]
if "--link-only" not in sys.argv:          # with --link-only: use the hits of an earlier scan
    W = {r[0] for r in open_sqlite_handle(sys.argv[1], read_only=True).execute("select distinct title_norm from works where type<>'article' or type is null") if r[0] and len(r[0]) > 7}
    if os.path.exists(out): os.remove(out)
    db = open_sqlite_handle(out); db.execute("create table ol(id text, tn text, year int, title text, subtitle text)"); n = h = 0; print("titles", len(W), flush=True)
    T = re.compile(rb'"title": ?"((?:[^"\\]|\\.)*)"')
    try:
        with gzip.open(D, "rb") as g:
            for line in g:
                n += 1
                if n % 5_000_000 == 0: print(n, h, flush=True); db.commit()
                m = T.search(line)
                if not m: continue
                p = m.group(1); sub = b'"subtitle"' in line
                try: t = p.decode("utf-8", "replace") if b"\\" not in p else json.loads(b'"' + p + b'"')
                except ValueError: continue
                if not sub and norm(t) not in W and main(t) not in W: continue
                j = json.loads(line.split(b"\t", 4)[4]); t = j.get("title") or ""; s = j.get("subtitle") or ""; y = next(iter(years(j.get("first_publish_date"))), None)
                for k in {norm(t), main(t), norm(t + " " + s)}:
                    if k in W: db.execute("insert into ol values(?,?,?,?,?)", (j["key"][7:], k, y, t, s or None)); h += 1
    except EOFError: print("the dump ends early at line", n)
    db.execute("create index o1 on ol(tn,year)"); db.commit(); print("DONE", n, h, flush=True)
# into the reference tables: title and year alike, author not compared -> 'possible'
r = open_sqlite_handle(sys.argv[1]); r.execute("pragma synchronous=off"); r.execute("attach ? as o", (out,))
r.execute("create temp table hit as select w.work_key k, min(o.id) id, w.family f from works w join o.ol o on o.tn=w.title_norm and o.year=cast(w.year as int) where w.year glob '[12][0-9][0-9][0-9]' and (w.type<>'article' or w.type is null) and length(w.title_norm)>7 group by 1")
r.execute("alter table hit add column basis text default 'title and year'")
r.execute("create index temp.h0 on hit(k)"); r.execute("insert into hit select w.work_key, min(o.id), w.family, 'long title alike; Open Library gives no year' from works w join o.ol o on o.tn=w.title_norm and o.year is null where length(w.title_norm)>=30 and w.title_norm like '% % % % %' and (w.type<>'article' or w.type is null) and w.work_key not in (select k from hit) group by 1")
r.execute("create index temp.h1 on hit(k)"); r.execute("create index temp.h2 on hit(f)")
r.execute("delete from links where target='openlibrary'"); r.execute("insert into links select k,'openlibrary',id,basis,'possible' from hit")
r.execute("update works set open_library=(select id from hit where k=work_key) where work_key in (select k from hit)")
r.execute("update families set open_library=(select min(id) from hit where f=family) where family in (select f from hit)")
r.commit(); print("linked", r.execute("select count(*) from hit").fetchone())
