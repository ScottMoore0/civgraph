-- The combined Irish university libraries catalogue (D1 library-catalogue, binding LIBRARY_DB): the records within
-- Civgraph's scope from several library catalogues (QUB, University of Galway, UL, DCU), one search over works.
-- Built by scripts/records/library/build_app_db.py, written out for D1 by its --sql-out; the API reads it through
-- packages/api/src/queries/libraries.js. The full-text index is library-fts.sql (made after the rows are in).
--
--   lib_source   one row per library: its order in "Held by" lists, names, its own catalogue, the harvest's month,
--                the credit line every record of it carries, and its figures
--   lib_rec      one row per library record (the holding table): the library's own record in the QUB schema's
--                columns (scripts/records/library/build_db.py), its link to the library's own catalogue (holding_url)
--                and the work it belongs to. Never merged or rewritten: a record page shows one library's record.
--   lib_work     one row per work (a cluster of records that describe the same publication, combine.py): what the
--                search matches and sorts on. title, author, subjects and notes hold every holder's words (search
--                text); sort_title, year and format are the first holder's; tags is the union of the holders'
--                Civgraph topics; sources lists the holders in lib_source order; facets holds the filter tokens
--                ('scopein', 'src<library>', 'tag<a-h>').
--   lib_stats    the figures: records, works, works held by more than one library, per library and per topic
CREATE TABLE IF NOT EXISTS lib_source (id TEXT PRIMARY KEY, position INTEGER NOT NULL, name TEXT NOT NULL, short TEXT NOT NULL,
  library TEXT NOT NULL, catalogue_url TEXT, snapshot TEXT, credit TEXT NOT NULL, records INTEGER NOT NULL, catalogue_total INTEGER);
CREATE TABLE IF NOT EXISTS lib_rec (source TEXT NOT NULL, mms_id TEXT NOT NULL, work INTEGER NOT NULL, title TEXT, author TEXT,
  imprint TEXT, year INTEGER, date_text TEXT, format TEXT, language TEXT, shelf TEXT, subjects TEXT, scope INTEGER NOT NULL,
  tags TEXT, scope_reason TEXT, scope_method TEXT, detail TEXT, holding_url TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lib_work (work_key TEXT NOT NULL, sources TEXT NOT NULL, n_sources INTEGER NOT NULL, sort_title TEXT,
  year INTEGER, format TEXT, tags TEXT, title TEXT, author TEXT, subjects TEXT, notes TEXT, facets TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lib_stats (key TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS lib_rec_id ON lib_rec(source, mms_id);
CREATE INDEX IF NOT EXISTS lib_rec_work ON lib_rec(work);
CREATE UNIQUE INDEX IF NOT EXISTS lib_work_key ON lib_work(work_key);
CREATE INDEX IF NOT EXISTS lib_work_year ON lib_work(year);
CREATE INDEX IF NOT EXISTS lib_work_title ON lib_work(sort_title);
