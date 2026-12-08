// No home address in the evidence text of the person merge and keep-apart files (owner's rule: home
// addresses are never published, and this repository is public; w49-people, 8 Dec 2026). The test
// catches a house number with a street name after it ("<number> <Name> Street"). A street or a house
// name on its own it leaves alone: wards, divisions and hotels read the same way. A failure prints
// the file, the row and the column, never the text. The notes and printed names of the council
// results (data/elections-source), which the site shows, are held to the same pattern (PEA-03).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCsv } from '../../packages/loader/src/ingest-registries.mjs';

const STREET = 'Street|St|Road|Rd|Avenue|Ave|Terrace|Tce|Ter|Parks?|Gardens?|Gdns|Drive|Place|Row|Lane|Crescent|Cres|Square|Sq|Grove|Parade|Villas?|Cottages?|View|Close|Court|Heights|Quay|Walk|Mews|Pass|End';
const MONTH = String.raw`(?:Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\b`;
/** A house number of one to three figures, up to four capitalised words, then a street word. */
const HOUSE_AND_STREET = new RegExp(String.raw`(?<![\d/:.#-])\b\d{1,3}[A-Za-z]?,?\s+(?!${MONTH})(?:[A-Z][\w'’.-]*\s+){1,4}(?:${STREET})\b(?!\s+[Ww]ard)`);

const FILES = /** @type {const} */ ({
  'person_id_confirmed_merges.csv': ['article', 'evidence_keep', 'evidence_drop'],
  'person_id_merges.csv': ['evidence'],
  'person_id_kept_apart.csv': ['evidence'],
});

test('PEA-01 the pattern finds a house number and street, and leaves dates, wards and page numbers', () => {
  for (const text of ["'A. Example, 12 Sample Street, Newry'", 'A. Example, 7, Upper Sample Road (Lab.)', 'of 186a Sample Park', '3 St. Sample Tce., Newry']) {
    assert.match(text, HOUSE_AND_STREET);
  }
  for (const text of ['Irish News 8 May Street', 'Doagh Road 1985 and Area B 1981', 'Belfast News-Letter, 5 May 1955, p. 6', 'Newry No 2 Rural District Council', '1949 Castle Ward']) {
    assert.doesNotMatch(text, HOUSE_AND_STREET);
  }
});

for (const [file, columns] of Object.entries(FILES)) {
  test(`PEA-02 ${file}: no house number and street in the evidence text`, () => {
    const rows = parseCsv(readFileSync(new URL(`../../data/elections/persons/${file}`, import.meta.url), 'utf8'));
    assert.ok(rows.length > 100 && columns.every((c) => c in rows[0]), `${file} no longer has the columns this test reads`);
    const found = rows.flatMap((row, i) => columns.filter((c) => HOUSE_AND_STREET.test(row[c] || '')).map((c) => `record ${i + 2} ${c}`));
    assert.deepEqual(found, [], `${file}: replace the address with wording such as "same address in both notices"`);
  });
}

test('PEA-03 council results: no house number and street in a note, a check or a printed name', (t) => {
  // git grep reads the 23,000 files quickly; it lists every line of these fields that has a
  // street word, and the pattern then looks at the text.
  const fields = '"(note|check|correctionNote|sourceNote|Name_As_Printed)": ';
  const res = spawnSync('git', ['grep', '-nE', `${fields}.*[0-9][A-Za-z]?,? .*(${STREET})`, '--', 'data/elections-source/data/elections/*-council*'], {
    cwd: new URL('../..', import.meta.url), encoding: 'utf8', maxBuffer: 1 << 29,
  });
  if (res.error || (res.status ?? 2) > 1) {
    t.skip(`git grep did not run (${res.error?.message || res.stderr.slice(0, 200)})`);
    return;
  }
  const found = [];
  for (const line of res.stdout.split(/\r?\n/)) {
    const at = /^([^:]+):(\d+):\s*"(\w+)": (.*)$/.exec(line);
    if (at && HOUSE_AND_STREET.test(at[4])) found.push(`${at[1]}:${at[2]} ${at[3]}`);
  }
  assert.deepEqual(found, [], 'leave the address out of the note, or write "..." for it in a quotation');
});
