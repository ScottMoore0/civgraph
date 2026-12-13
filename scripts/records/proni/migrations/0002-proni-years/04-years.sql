-- proni-catalogue migration 0002 (w53-proni-speed), part 4 of 9: proni.start_year and
-- proni.end_year set to the Extracted Dates years (ext.ext_start_year, ext.ext_end_year) of the
-- same reference, 20,000 rows a statement by rowid. Idempotent: a row already equal is not written,
-- so a part can be run again after a failure. Runbook: docs/proni-search-deploy.md, "Migration 0002".
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 600001 AND 620000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 620001 AND 640000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 640001 AND 660000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 660001 AND 680000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 680001 AND 700000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 700001 AND 720000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 720001 AND 740000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 740001 AND 760000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 760001 AND 780000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 780001 AND 800000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
