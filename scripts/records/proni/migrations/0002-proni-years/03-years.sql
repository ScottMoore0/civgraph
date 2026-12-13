-- proni-catalogue migration 0002 (w53-proni-speed), part 3 of 9: proni.start_year and
-- proni.end_year set to the Extracted Dates years (ext.ext_start_year, ext.ext_end_year) of the
-- same reference, 20,000 rows a statement by rowid. Idempotent: a row already equal is not written,
-- so a part can be run again after a failure. Runbook: docs/proni-search-deploy.md, "Migration 0002".
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 400001 AND 420000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 420001 AND 440000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 440001 AND 460000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 460001 AND 480000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 480001 AND 500000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 500001 AND 520000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 520001 AND 540000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 540001 AND 560000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 560001 AND 580000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 580001 AND 600000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
