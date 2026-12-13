-- proni-catalogue migration 0002: read-only checks. Run after the year parts and again after the
-- index part. Each statement answers 0 when the years agree with ext (in four rowid ranges, so no
-- statement runs long); the last lists the two indexes once part 9 has run.
SELECT 1 AS from_rowid, COUNT(*) AS mismatched FROM proni p LEFT JOIN ext ON ext.ref = p.ref
 WHERE p.rowid BETWEEN 1 AND 400000 AND (p.start_year IS NOT ext.ext_start_year OR p.end_year IS NOT ext.ext_end_year);
SELECT 400001 AS from_rowid, COUNT(*) AS mismatched FROM proni p LEFT JOIN ext ON ext.ref = p.ref
 WHERE p.rowid BETWEEN 400001 AND 800000 AND (p.start_year IS NOT ext.ext_start_year OR p.end_year IS NOT ext.ext_end_year);
SELECT 800001 AS from_rowid, COUNT(*) AS mismatched FROM proni p LEFT JOIN ext ON ext.ref = p.ref
 WHERE p.rowid BETWEEN 800001 AND 1200000 AND (p.start_year IS NOT ext.ext_start_year OR p.end_year IS NOT ext.ext_end_year);
SELECT 1200001 AS from_rowid, COUNT(*) AS mismatched FROM proni p LEFT JOIN ext ON ext.ref = p.ref
 WHERE p.rowid >= 1200001 AND (p.start_year IS NOT ext.ext_start_year OR p.end_year IS NOT ext.ext_end_year);
SELECT name, sql FROM sqlite_master WHERE type = 'index' AND name IN ('proni_years_asc', 'proni_years_desc');
