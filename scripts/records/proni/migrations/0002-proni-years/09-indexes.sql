-- proni-catalogue migration 0002 (w53-proni-speed), part 9 of 9: the year walk's two
-- indexes, built LAST: the search code (handlers/proni/_read.js yearsOnProni) takes their being
-- there to mean the years above are in place, and only then filters and sorts on proni's own
-- years. Covering (start year, reference, end year), one per direction, so the walk reads the
-- index alone and in the order the page wants (ties by reference ascending either way).
-- Idempotent. Undo: DROP INDEX IF EXISTS proni_years_asc; DROP INDEX IF EXISTS proni_years_desc;
CREATE INDEX IF NOT EXISTS proni_years_asc ON proni(start_year, ref, end_year);
CREATE INDEX IF NOT EXISTS proni_years_desc ON proni(start_year DESC, ref, end_year);
