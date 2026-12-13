-- proni-catalogue migration 0002 (w53-proni-speed), part 7 of 9: proni.start_year and
-- proni.end_year set to the Extracted Dates years (ext.ext_start_year, ext.ext_end_year) of the
-- same reference, 20,000 rows a statement by rowid. Idempotent: a row already equal is not written,
-- so a part can be run again after a failure. Runbook: docs/proni-search-deploy.md, "Migration 0002".
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1200001 AND 1220000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1220001 AND 1240000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1240001 AND 1260000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1260001 AND 1280000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1280001 AND 1300000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1300001 AND 1320000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1320001 AND 1340000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1340001 AND 1360000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1360001 AND 1380000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
UPDATE proni SET start_year = (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref),
                 end_year = (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref)
 WHERE rowid BETWEEN 1380001 AND 1400000
   AND (start_year IS NOT (SELECT ext_start_year FROM ext WHERE ext.ref = proni.ref)
     OR end_year IS NOT (SELECT ext_end_year FROM ext WHERE ext.ref = proni.ref));
