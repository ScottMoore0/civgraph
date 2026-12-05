// The January 1920 urban council rounds filed by w41-missing-rounds (owner approval of 5 Dec 2026:
// "add the council rounds that are absent although labelled sources exist"). Twenty-one councils
// elected under proportional representation on 15 January 1920 had no round in the data although
// the newspapers print their results. This pins each round's areas and seats, that every area
// elects exactly its seats, that unopposed areas mark every member, that every candidacy keeps its
// printed name and label beside the cleaned name, that every round cites a dated page, and that the
// round-status and round-completeness rows agree with the files. Item 16 of the owner's answers (5 Dec 2026)
// added the Newtownards Castle Area (two nominees for three seats, one seat recorded short) and Donaghadee
// (the one contested area, filed as partial).
//
//   node --test tests/elections/ni-council-rounds-1920.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ELECTIONS = path.join(root, 'data/elections-source/data/elections');
const DATE = '1920-01-15';
const readJson = (/** @type {string} */ p) => JSON.parse(readFileSync(path.join(root, p), 'utf8'));

/** council slug -> { area: [seats, unopposed, seats short?] }, whether the round is partial, and the expected
 * area count where it differs from the areas filed (null: not known) */
const ROUNDS = {
  'antrim-town-commissioners': { areas: { Antrim: [9, false] }, partial: true },
  'aughnacloy-town-commissioners': { areas: { Aughnacloy: [9, false] }, partial: false },
  'ballyclare-urban-district-council': { areas: { Ballyclare: [9, false] }, partial: false },
  'ballymoney-urban-district-council': { areas: { 'North Ward': [6, false], 'South Ward': [6, false] }, partial: true },
  'banbridge-urban-district-council': { areas: { 'North-West Ward': [5, true], 'South-West Ward': [6, true], 'East Ward': [4, true] }, partial: false },
  'carrickfergus-borough-council': { areas: { 'Central Ward': [5, false], 'East Ward': [5, false], 'West Ward': [8, false] }, partial: true },
  'coleraine-borough-council': { areas: { 'West Area': [4, false], 'North-East Area': [7, false], 'South-East Area': [7, false] }, partial: false },
  'cookstown-urban-district-council': { areas: { 'North Ward': [6, false], 'South Ward': [6, false] }, partial: true },
  'donaghadee-urban-district-council': { areas: { 'North Ward': [6, false] }, partial: true, expectedAreas: null },
  'downpatrick-urban-district-council': { areas: { 'North Ward': [5, false], 'South Ward': [7, false] }, partial: false },
  'dromore-urban-district-council': { areas: { Dromore: [9, true] }, partial: false },
  'dungannon-urban-district-council': { areas: { 'Central Ward': [8, false], 'East Ward': [6, true], 'West Ward': [7, true] }, partial: true },
  'enniskillen-borough-council': { areas: { 'East Ward': [7, false], 'North Ward': [7, false], 'South Ward': [7, false] }, partial: false },
  'holywood-urban-district-council': { areas: { Holywood: [9, false] }, partial: true },
  'larne-borough-council': { areas: { 'Central Ward': [4, false], 'Curran Ward': [3, false], 'Gardenmore Ward': [4, false], 'Townparks Ward': [4, false] }, partial: true },
  'newcastle-urban-district-council': { areas: { 'South Ward': [6, false], 'North Ward': [6, true] }, partial: true },
  'newry-urban-district-council': { areas: { 'North Ward': [4, false], 'South Ward': [6, false], 'West Ward': [8, false] }, partial: true },
  'newtownards-borough-council': { areas: { 'Castle Ward': [3, true, 1], 'Central Ward': [6, false], 'Victoria Ward': [6, false] }, partial: false },
  'omagh-urban-district-council': { areas: { 'North Ward': [7, false], 'South Ward': [7, false], 'West Ward': [7, false] }, partial: true },
  'portrush-urban-district-council': { areas: { 'North Ward': [6, false], 'West Ward': [3, false], 'East Ward': [6, true] }, partial: false },
  'portstewart-urban-district-council': { areas: { 'West Ward': [6, false], 'East Ward': [6, false] }, partial: false },
  'warrenpoint-urban-district-council': { areas: { 'East Ward': [5, false], 'West Ward': [7, false] }, partial: false },
};

/** @param {string} slug */
function contests(slug) {
  const dir = path.join(ELECTIONS, slug, DATE);
  assert.ok(existsSync(dir), `${slug} ${DATE} is filed`);
  return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(path.join(dir, f), 'utf8')));
}

test('each 1920 round holds its areas, and every area elects exactly its seats', () => {
  for (const [slug, spec] of Object.entries(ROUNDS)) {
    const files = contests(slug);
    const byArea = new Map(files.map((c) => [c.Constituency.countInfo.Constituency_Name, c]));
    assert.deepEqual([...byArea.keys()].sort(), Object.keys(spec.areas).sort(), `${slug}: areas`);
    for (const [area, [seats, unopposed, short = 0]] of Object.entries(spec.areas)) {
      const c = byArea.get(area);
      assert.equal(c.Constituency.countInfo.Number_Of_Seats, String(seats), `${slug} ${area}: seats`);
      const rows = c.Constituency.countGroup;
      assert.equal(rows.filter((r) => r.Status === 'Elected').length, seats - short, `${slug} ${area}: elected = seats, less any recorded short`);
      assert.equal(c.Constituency.countInfo.Seats_Unfilled, short ? String(short) : undefined, `${slug} ${area}: seats unfilled`);
      for (const r of rows) {
        assert.ok(['Elected', 'Not Elected'].includes(r.Status), `${slug} ${area} ${r.candidateName}: status`);
        assert.ok(r.Name_As_Printed && r.Surname && r.candidateName, `${slug} ${area}: printed and cleaned names`);
        assert.equal(typeof r.Party_As_Printed, 'string', `${slug} ${area} ${r.candidateName}: printed label kept`);
        assert.equal(r.unopposed === true, unopposed, `${slug} ${area} ${r.candidateName}: unopposed mark`);
      }
      if (unopposed) assert.equal(rows.length, seats - short, `${slug} ${area}: an unopposed area lists only its members`);
      assert.match(c.source.title, /\b1920, p\. \d+/, `${slug} ${area}: a dated page citation`);
      assert.match(c.source.url, /^https:\/\/(irishnewsarchive\.com|www\.britishnewspaperarchive\.co\.uk)\//, `${slug} ${area}: source url`);
      assert.match(c.note, /polled 15 January 1920/, `${slug} ${area}: note`);
    }
  }
});

test('first counts, where filed, are as printed', () => {
  const votes = (slug, area) => Object.fromEntries(contests(slug).find((c) => c.Constituency.countInfo.Constituency_Name === area)
    .Constituency.countGroup.map((r) => [r.Name_As_Printed, Number(r.Candidate_First_Pref_Votes)]));
  const east = votes('enniskillen-borough-council', 'East Ward');
  assert.equal(Object.values(east).reduce((a, b) => a + b, 0), 532, 'Enniskillen East adds to the printed valid poll');
  assert.equal(Object.values(votes('enniskillen-borough-council', 'North Ward')).reduce((a, b) => a + b, 0), 481);
  assert.equal(votes('newry-urban-district-council', 'North Ward')['P. Lavery'], 199);
  assert.equal(Object.values(votes('donaghadee-urban-district-council', 'North Ward')).reduce((a, b) => a + b, 0), 246, 'Donaghadee North adds to the printed valid poll');
});

test('round-status and round-completeness agree with the files', () => {
  const status = readJson('data/elections/ni-local/round-status.json').rounds;
  const completeness = readJson('data/elections/round-completeness.json').rounds;
  for (const [slug, spec] of Object.entries(ROUNDS)) {
    const row = status.find((r) => r.slug === slug && r.round === DATE);
    assert.ok(row, `${slug}: a round-status row`);
    assert.equal(row.work, spec.partial ? 'partial' : 'done', `${slug}: work`);
    assert.equal(row.excluded, undefined, `${slug}: not excluded`);
    const expected = spec.expectedAreas === undefined ? Object.keys(spec.areas).length : spec.expectedAreas;
    assert.equal(row.expectedAreas, expected ?? undefined, `${slug}: expected areas`);
    const line = completeness[`${slug}__${DATE}`];
    if (spec.partial) {
      assert.ok(line && line.complete === false && line.text, `${slug}: a completeness line says what is missing`);
      assert.equal(line.present, Object.keys(spec.areas).length);
      assert.equal(line.expected, expected);
    } else {
      assert.equal(line, undefined, `${slug}: no completeness line for a complete round`);
    }
  }
});
