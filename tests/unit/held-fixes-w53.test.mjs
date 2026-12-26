// Wave 53, stream w53-held-fixes (owner approvals of 12 Dec 2026, "Proved ones" and Duigenan "Change to 17 Mar 1735";
// standing approval 2 for Devonshire): the held figures, labels and dates the journal-articles stage-5 conflicts showed wrong.
// - Ards East (Ards), 7 June 2001: uncontested, missing; its own contest file, six members returned unopposed;
// - Dail 1973: the 13 Aontacht Eireann candidates (12,321 first preferences) and Des Foley (non-party);
// - Dail 1989: Bernard Markey (Fine Gael, Louth); NI Assembly 1998: Wright and Beattie (Independent Unionist);
// - Duigenan born 17 Mar 1735 over History of Parliament's ?1737; Devonshire died 5 Dec 1755.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const json = (/** @type {string} */ file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'));
const E = 'data/elections-source/data/elections/';
const BATCH = 'w53-held-fixes-2026-12-12';
/** @type {{ sourceFile: string, batch: string, alsoBatches?: string[], source: { url?: string }, operations: { op: string, name?: string, candidateId?: string, set: Record<string, string> }[] }[]} */
const fixes = json('data/elections/corrections/source-checked-fixes.json').records;
const fixOf = (/** @type {string} */ file) => fixes.find((r) => r.sourceFile === `${E}${file}`);
const inBatch = (/** @type {ReturnType<typeof fixOf>} */ r) => Boolean(r && (r.batch === BATCH || r.alsoBatches?.includes(BATCH)));

test('W53H-01 Ards East 2001: six members returned unopposed, on their existing candidate ids, filed under Ards', () => {
  const doc = json(`${E}local-government/2001-06-07/ards-east.json`);
  const info = doc.Constituency.countInfo;
  assert.equal(info.Council_Name, 'Ards');
  assert.equal(info.Number_Of_Seats, '6');
  assert.equal(info.Total_Electorate, '16395');
  /** @type {{ Candidate_Id: string, Surname: string, Party_Name: string, Elected: boolean, unopposed: boolean }[]} */
  const rows = doc.Constituency.countGroup;
  assert.deepEqual(rows.map((r) => `${r.Candidate_Id} ${r.Surname} ${r.Party_Name}`), [
    'T1402292872 Cleland Alliance', 'T2917871042 Ferguson UUP', 'T340688362 Gregory DUP',
    'T1955247202 Magill UUP', 'T368774468 Shields UUP', 'T822448194 Williams DUP'
  ]);
  assert.ok(rows.every((r) => r.Elected && r.unopposed));
  assert.match(doc.source.url, /ark\.ac\.uk\/elections\/lgards\.htm$/);
  const map = json(`${E}local-government/2001-06-07/_council_map.json`);
  assert.equal(map['ards-east'].council, 'Ards');
  assert.equal(map.castle.council, 'Belfast');
  /** @type {{ name: string, bodyGroup: string, dates: { date: string, constituencies: string[] }[] }[]} */
  const bodies = json('data/elections-source/data/elections_index.json').bodies;
  const ards = bodies.find((b) => b.name === 'Ards' && b.bodyGroup === 'local-government');
  assert.ok(ards?.dates.find((d) => d.date === '2001-06-07')?.constituencies.includes('Ards East'));
  /** @type {{ batch: string, file: string, kind: string }[]} */
  const web = json('data/elections/web-checked-sources.json').records;
  assert.ok(web.some((r) => r.batch === BATCH && r.file === 'local-government/2001-06-07/ards-east.json' && r.kind === 'official'));
});

test('W53H-02 Dail 1973: Aontacht Eireann is 13 candidates and 12,321 first preferences, and Des Foley is non-party', () => {
  const AE = 'Aontacht Eireann (Irish Unity)';
  let candidates = 0;
  let votes = 0;
  for (const file of ['cavan', 'cork-city-north', 'cork-city-south', 'dublin-county-north', 'dublin-county-south', 'dublin-north-central',
    'dublin-north-east', 'dublin-north-west', 'dublin-south-west', 'galway-west', 'kerry-north', 'laoighis-offaly', 'louth']) {
    const path = `dail-eireann/1973-02-28/${file}.json`;
    const fix = fixOf(path);
    /** @type {{ name: string, party: string, first_pref: number }[]} */
    const rows = json(`${E}${path}`).candidates;
    for (const row of rows) {
      const set = fix?.operations.find((o) => o.op === 'candidate' && o.name === row.name)?.set;
      if ((set?.party ?? row.party) === AE) { candidates += 1; votes += Number(row.first_pref); }
    }
    if (file !== 'dublin-county-south') {
      assert.ok(inBatch(fix), `${file} carries the batch`);
      assert.ok(fix && [fix.source, ...(/** @type {{ additionalSources?: { url?: string }[] }} */ (fix).additionalSources ?? [])]
        .some((s) => String(s.url).includes('20thDail_February1973')), `${file} cites the official volume`);
    }
  }
  assert.equal(candidates, 13);
  assert.equal(votes, 12321);
  const foley = fixOf('dail-eireann/1973-02-28/dublin-county-north.json')?.operations.find((o) => o.name === 'Des Foley');
  assert.equal(foley?.set['party'], 'Non party/Independent');
});

test('W53H-03 Markey Fine Gael (1989); Wright and Beattie Independent Unionist (1998), by candidate id', () => {
  const markey = fixOf('dail-eireann/1989-06-15/louth.json');
  assert.ok(inBatch(markey));
  assert.equal(markey?.operations.find((o) => o.name === 'Bernard Markey')?.set['party'], 'Fine Gael');
  assert.match(String(markey?.source.url), /26thDail_June1989\.pdf#page=39$/);
  for (const [file, id] of [['north-antrim', '62427'], ['strangford', '52386']]) {
    const fix = fixOf(`northern-ireland-assembly/1998-06-25/${file}.json`);
    assert.ok(inBatch(fix), file);
    assert.equal(fix?.operations.find((o) => o.op === 'candidateById' && o.candidateId === id)?.set['Party_Name'], 'Independent Unionist');
  }
});

test('W53H-04 Duigenan born 17 Mar 1735 over HoP ?1737 (owner); Devonshire died 5 Dec 1755 (two sources)', () => {
  const ref = json('data/elections/persons/reference-dates.json');
  const duigenan = ref.people['125549'];
  assert.equal(duigenan.born, '1735-03-17');
  assert.equal(duigenan.hopGives.born, '?1737');
  assert.ok(duigenan.preferOver.born && ref.sources[duigenan.source]);
  assert.ok(duigenan.checkedAgainst.born.length >= 2);
  const devonshire = ref.people['902090'];
  assert.equal(devonshire.died, '1755-12-05');
  assert.ok(devonshire.preferOver.died && devonshire.url && ref.sources[devonshire.source]);
  assert.equal(devonshire.checkedAgainst.died.length, 1);
});
