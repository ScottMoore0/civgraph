#!/usr/bin/env node
// @ts-check
/**
 * The private disagreement log (scripts/lib/disagreements.mjs): its shape, that no entry is marked
 * settled which the rule does not settle, and that every source it names has a row in the holdings
 * list and every correction it points to is there. Where there is no log (CI, another machine) it
 * says so and passes.
 */
import { brokenPointers, correctionFiles, logErrors, readLog } from '../../lib/disagreements.mjs';
import { readMaster } from '../../lib/holdings.mjs';

const log = readLog();
if (!log) {
  console.log('disagreements OK: no log on this machine, nothing to check');
} else {
  const errors = [...logErrors(log), ...brokenPointers(log, readMaster()?.master ?? null, correctionFiles())];
  for (const e of errors.slice(0, 20)) console.error(`FAIL: ${e}`);
  if (errors.length > 20) console.error(`... and ${errors.length - 20} more`);
  if (errors.length) process.exitCode = 1;
  else console.log(`disagreements OK: ${log.entries.length} entries, ${log.entries.filter((d) => d.state === 'settled').length} settled`);
}
