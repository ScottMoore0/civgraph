-- proni-catalogue migration 0002 (w53-proni-speed), part 6 of 9: proni.start_year and
-- proni.end_year set to the Extracted Dates years (ext.ext_start_year, ext.ext_end_year) of the
-- same reference, 20,000 rows a statement by rowid. Idempotent: a row already equal is not written,
-- so a part can be run again after a failure. Runbook: docs/proni-search-deploy.md, "Migration 0002".
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1000001 AND 1020000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1020001 AND 1040000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1040001 AND 1060000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1060001 AND 1080000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1080001 AND 1100000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1100001 AND 1120000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1120001 AND 1140000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1140001 AND 1160000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1160001 AND 1180000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1180001 AND 1200000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
