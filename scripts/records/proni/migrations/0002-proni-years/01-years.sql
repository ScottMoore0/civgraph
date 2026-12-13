-- proni-catalogue migration 0002 (w53-proni-speed), part 1 of 9: proni.start_year and
-- proni.end_year set to the Extracted Dates years (ext.ext_start_year, ext.ext_end_year) of the
-- same reference, 20,000 rows a statement by rowid. Idempotent: a row already equal is not written,
-- so a part can be run again after a failure. Runbook: docs/proni-search-deploy.md, "Migration 0002".
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1 AND 20000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 20001 AND 40000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 40001 AND 60000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 60001 AND 80000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 80001 AND 100000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 100001 AND 120000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 120001 AND 140000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 140001 AND 160000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 160001 AND 180000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 180001 AND 200000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
