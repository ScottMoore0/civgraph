-- The combined libraries catalogue's full-text index over works (external content: lib_work), as QUB's and PRONI's:
-- made, and rebuilt from lib_work, after the rows are loaded (library-schema.sql says what each column holds).
CREATE VIRTUAL TABLE IF NOT EXISTS lib_work_fts USING fts5(title, author, subjects, notes, facets, content='lib_work',
  content_rowid='rowid', prefix='2 3', tokenize='unicode61 remove_diacritics 2');
INSERT INTO lib_work_fts(lib_work_fts) VALUES('rebuild');
