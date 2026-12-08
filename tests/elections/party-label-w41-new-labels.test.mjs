// New party labels for pre-1973 Northern Ireland council candidacies, and four small council items
// (w41-party-labels, owner approval of 5 Dec 2026).
//
// The labels the newspapers print that the party registry lacked are added, each kept as printed in
// Party_As_Printed: the United Irish League and the Ancient Order of Hibernians as party-registry
// entries, the local labels as local entries in the registry's existing pattern (one label for the
// separate local bodies of one kind, as Ratepayers' Association is), and a variant of a kind the
// registry already holds (ex-Service, Ind. Farmers) under that label. The 37 rows the wave-40
// staging held for want of a label are filled in their files, each cited and named in the file's
// correctionNote, with the identity key it had declared in label-blanked-identity-keys.csv, so no
// person moves; the rows that carried a printed label already are read by rules in
// data/elections/party-label-interpretations.json (party-label-pre1973-councils.test.mjs, beside this file).
//
// The small items: Donaghadee 1964 filed as a partial round of three members; Antrim's 1977 Area B
// named, its old address redirecting; Gallagher (Tyrone CC 1967) and Barry (Warrenpoint 1949) keep the
// results-day label with a note giving the nominations' one. Hugh Speers (Magherafelt RD 1933) is held
// as the owner's decision 4.2 of 19 Nov 2026 filed him (UUP), for the owner to confirm.
//
// Run by test:elections-unit through party-label-pre1973-council-fills.test.mjs, which imports it.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { normalizeParty, partyColour } from '@civgraph/core/election-domain.mjs';
import { resolveElectionSlugAlias } from '@civgraph/core/election-slug-aliases.js';
import { resolveEntitySlugAlias } from '@civgraph/core/entity-slug-aliases.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ELECTIONS = path.join(root, 'data/elections-source/data/elections');
const NOTE = 'w41-party-labels, 5 Dec 2026';
/** @param {string} rel */
const readJson = (rel) => JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
const registry = readJson('data/elections/parties/party_registry.json');

/** [registry id, label the candidacies read, has a palette colour of its own] */
const ADDED = [
  ['united-irish-league', 'United Irish League', true],
  ['ancient-order-of-hibernians', 'Ancient Order of Hibernians', true],
  ['radical', 'Radical', false],
  ['chamber-of-commerce', 'Chamber of Commerce', true],
  ['farmers-union', "Farmers' Union", true],
  ['ulster-loyalist', 'Ulster Loyalist', true],
  ['unofficial-nationalist', 'Unofficial Nationalist', true],
  ['unofficial-labour', 'Unofficial Labour', true],
  ['mid-antrim-labour-party', 'Mid-Antrim Labour Party', true],
  ['shankill-redevelopment', 'Shankill Redevelopment', true],
  ['comrades-of-the-great-war', 'Comrades of the Great War', true],
  ['tenants-association', "Tenants' Association", true],
  ['business', 'Business', true],
  ['catholic-representative', 'Catholic Representative', true],
  ['democratic-nationalist', 'Democratic Nationalist', true],
  ['workers-candidate', "Workers' candidate", true],
  ['peoples-party', "People's Party", true], // w48-councils-fix, owner approval of 7 Dec 2026
  ['united-loyalist-unionist', 'United Loyalist Unionist', true]
];

test('each new label is a reviewed registry entry, not folded into another party, with its colour', () => {
  const byId = new Map(registry.entities.map((/** @type {any} */ e) => [e.id, e]));
  for (const [id, label, coloured] of ADDED) {
    const entity = byId.get(id);
    assert.ok(entity, `${id} is in the party registry`);
    assert.equal(entity.name, label, `${id} is named ${label}`);
    assert.equal(entity.provisional, false, `${id} is reviewed`);
    assert.ok(entity.aliases.some((/** @type {any} */ a) => (typeof a === 'string' ? a : a.string) === label), `${id} lists ${label}`);
    assert.ok(String(entity.notes || '').length > 0 && String(entity.source || '').length > 0, `${id} has a note and a source`);
    assert.equal(normalizeParty(label), label, `${label} is not folded into another party`);
    if (coloured) assert.notEqual(partyColour(label, 'none'), 'none', `${label} has a colour`);
  }
  assert.equal(byId.get('united-irish-league').type, 'party');
  assert.equal(byId.get('ancient-order-of-hibernians').type, 'party');
});

/**
 * One round's rows: contest, name, party read, label printed, the file's correction note and title.
 * @param {string} body
 * @param {string} date
 */
function round(body, date) {
  const dir = path.join(ELECTIONS, body, date);
  const out = [];
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.json') || file.startsWith('_')) continue;
    const raw = JSON.parse(readFileSync(path.join(dir, file), 'utf8'));
    for (const row of raw?.Constituency?.countGroup || []) {
      out.push({
        file,
        contest: String(raw.Constituency.countInfo?.Constituency_Name || ''),
        name: String(row.candidateName || ''),
        party: String(row.Party_Name || ''),
        printed: String(row.Party_As_Printed || ''),
        colour: String(row.Party_Colour || ''),
        note: String(raw.correctionNote || ''),
        title: String(raw.source?.title || '')
      });
    }
  }
  return out;
}

/** The 37 staged rows: [body, date, contest, candidate, party, printed, cited]. */
const FILLED = [
  ['ballymena-borough-council', '1920-01-15', 'Harryville Ward', 'Andrew McQuiston', 'Ex-servicemen', "Soldiers' candidate", 'Ballymena Observer, 16 January 1920, p. 8'],
  ['ballymena-borough-council', '1923-01-15', 'Harryville Ward', "Andrew M'Quiston", 'Ex-servicemen', "ex-service men's candidate", 'Belfast News-Letter, 17 January 1923, p. 6'],
  ['ballymena-borough-council', '1923-01-15', 'Market Ward', 'James Davis Caruth', 'Chamber of Commerce', 'Chamber of Commerce nominee', 'Belfast News-Letter, 17 January 1923, p. 6'],
  ['ballymena-borough-council', '1923-01-15', 'Town Hall Ward', "Samuel J. M'Connell", 'Chamber of Commerce', 'Chamber of Commerce nominee', 'Belfast News-Letter, 17 January 1923, p. 6'],
  ['ballymena-borough-council', '1923-01-15', 'Town Hall Ward', "Albert L. M'Clelland", 'Chamber of Commerce', 'Chamber of Commerce nominee', 'Belfast News-Letter, 17 January 1923, p. 6'],
  ['ballymena-borough-council', '1923-01-15', 'Town Hall Ward', 'John A. Woodside', 'Chamber of Commerce', 'Chamber of Commerce nominee', 'Belfast News-Letter, 17 January 1923, p. 6'],
  ['ballymena-borough-council', '1929-01-15', 'Harryville Ward', 'William Aiken', 'Ex-servicemen', 'ex-Service', 'Belfast News-Letter, 17 January 1929, p. 13'],
  ['ballymena-borough-council', '1929-01-15', 'Harryville Ward', 'James L. Russell', 'Ex-servicemen', 'ex-Service', 'Belfast News-Letter, 17 January 1929, p. 13'],
  ['ballymena-borough-council', '1929-01-15', 'Town Hall Ward', 'Wm. Cairns', 'Ex-servicemen', 'ex-Service', 'Belfast News-Letter, 17 January 1929, p. 13'],
  ['ballymena-borough-council', '1967-05-17', 'Market Ward', 'Robert McDonald', 'Mid-Antrim Labour Party', 'Lab.', 'Belfast News-Letter, 4 May 1967, p. 7'],
  ['ballymena-borough-council', '1967-05-17', 'Town Hall Ward', 'William Carson Craig', 'Mid-Antrim Labour Party', 'Lab.', 'Belfast News-Letter, 4 May 1967, p. 7'],
  ['ballymena-borough-council', '1967-05-17', 'Town Hall Ward', 'William Dempster', 'Mid-Antrim Labour Party', 'Lab.', 'Belfast News-Letter, 4 May 1967, p. 7'],
  ['ballymoney-urban-district-council', '1929-01-15', 'Ballymoney', 'Jackson Greene', 'Ex-servicemen', "ex-Servicemen's candidate", 'Irish News, 17 January 1929, p. 7'],
  ['belfast-county-borough-council', '1970-10-07', 'Shankill', 'Jean Moore', 'Shankill Redevelopment', 'Shankill Re-development', 'Irish News, 9 October 1970, p. 10'],
  ['belfast-county-borough-council', '1970-10-07', 'Shankill', 'Agnes Steele', 'Shankill Redevelopment', 'Shankill Re-development', 'Irish News, 9 October 1970, p. 10'],
  ['carrickfergus-borough-council', '1952-05-21', 'North Ward', 'Henry Barstow', "Tenants' Association", "Sunnylands Tenants' Association", 'Irish News, 22 May 1952, p. 7'],
  ['carrickfergus-borough-council', '1952-05-21', 'North Ward', 'Charles Lockton', "Tenants' Association", "Sunnylands Tenants' Association", 'Irish News, 22 May 1952, p. 7'],
  ['carrickfergus-borough-council', '1955-05-18', 'North Ward (Alderman)', 'H. E. Aitken', "Tenants' Association", "Tenants' Association", 'Irish News, 19 May 1955, p. 5'],
  ['carrickfergus-borough-council', '1955-05-18', 'North Ward (Councillors)', 'D. Allen', "Tenants' Association", "Tenants' Association", 'Irish News, 19 May 1955, p. 5'],
  ['carrickfergus-borough-council', '1955-05-18', 'North Ward (Councillors)', "W. J. M'Cann", "Tenants' Association", "Tenants' Association", 'Irish News, 19 May 1955, p. 5'],
  ['clogher-rural-district-council', '1911-05-25', 'Ballygawley', 'Thomas Droogan', 'Ancient Order of Hibernians', 'Hibernian', 'Belfast News-Letter, 27 May 1911, p. 7'],
  ['clogher-rural-district-council', '1911-05-25', 'Clogher', 'Joseph Smith', 'Radical', 'R.', 'Belfast News-Letter, 27 May 1911, p. 7'],
  ['limavady-urban-district-council', '1920-01-15', 'Limavady', 'F. M. Macrory', 'Comrades of the Great War', 'Comrades', 'Irish Weekly and Ulster Examiner, 24 January 1920, p. 6'],
  ['londonderry-county-council', '1961-06-01', 'Dungiven', 'D. J. Farren', 'Unofficial Nationalist', 'unofficial Nationalist', 'Irish News, 3 June 1961, p. 5'],
  ['londonderry-county-council', '1961-06-01', 'Faughanvale', "Joseph C. M'Loughlin", 'Unofficial Labour', 'Unofficial Labour', 'Irish News, 3 June 1961, p. 5'],
  ['newry-no-1-rural-district-council', '1961-06-01', 'Damolly', 'Thomas W. Henning', 'Independent Farmer', 'Ind. Farmers', 'Irish News, 3 June 1961, p. 5'],
  ['newry-no-2-rural-district-council', '1905-05-25', 'Ballymoyer', "John M'Parland", 'United Irish League', 'U.I.L.', 'Irish News, 27 May 1905, p. 6'],
  ['newry-no-2-rural-district-council', '1905-05-25', 'Ballymoyer', 'John Cowan', 'United Irish League', 'U.I.L.', 'Irish News, 27 May 1905, p. 6'],
  ['newry-no-2-rural-district-council', '1905-05-25', 'Forkhill', 'P. Rice', 'United Irish League', 'U.I.L.', 'Irish News, 27 May 1905, p. 6'],
  ['newry-no-2-rural-district-council', '1905-05-25', 'Jonesborough', 'Daniel Finnegan', 'United Irish League', 'U.I.L.', 'Irish News, 27 May 1905, p. 6'],
  ['newry-no-2-rural-district-council', '1905-05-25', 'Lathbirget', 'B. Murphy', 'United Irish League', 'U.I.L.', 'Irish News, 27 May 1905, p. 6'],
  ['newry-urban-district-council', '1929-01-15', 'West Ward', "Hugh J. M'Conville", 'Unofficial Nationalist', 'N.', 'Belfast News-Letter, 18 January 1929, p. 14'],
  ['newry-urban-district-council', '1929-01-15', 'West Ward', "Michael J. M'Govern", 'Unofficial Nationalist', 'N.', 'Belfast News-Letter, 18 January 1929, p. 14'],
  ['newry-urban-district-council', '1929-01-15', 'West Ward', 'Joseph Magee', 'Unofficial Nationalist', 'N.', 'Belfast News-Letter, 18 January 1929, p. 14'],
  ['newry-urban-district-council', '1929-01-15', 'West Ward', 'Michael Flanagan', 'Unofficial Nationalist', 'N.', 'Belfast News-Letter, 18 January 1929, p. 14'],
  ['newry-urban-district-council', '1929-01-15', 'West Ward', "Joseph D. M'Evoy", 'Unofficial Nationalist', 'N.', 'Belfast News-Letter, 18 January 1929, p. 14'],
  ['newry-urban-district-council', '1929-01-15', 'West Ward', "Richard O'Hagan", 'Unofficial Nationalist', 'N.', 'Belfast News-Letter, 18 January 1929, p. 14']
];

/** The (election, constituency, name) rows label-blanked-identity-keys.csv declares. */
function declaredKeys() {
  const keys = new Set();
  for (const line of readFileSync(path.join(root, 'data/elections/persons/label-blanked-identity-keys.csv'), 'utf8').split(/\r?\n/).slice(1)) {
    const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)?.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')) || [];
    if (cells.length >= 3) keys.add(`${cells[0]}\t${cells[1]}\t${cells[2]}`);
  }
  return keys;
}

test('the 37 staged rows read their label, keep the printed one, are cited and keep their person', () => {
  const declared = declaredKeys();
  assert.equal(FILLED.length, 37);
  for (const [body, date, contest, name, party, printed, cited] of FILLED) {
    const rows = round(body, date).filter((r) => r.contest === contest && r.name === name);
    assert.ok(rows.length > 0, `${body} ${date} ${contest}: ${name} is on file`);
    for (const row of rows) {
      assert.equal(row.party, party, `${name}: party`);
      assert.equal(row.printed, printed, `${name}: printed label`);
      assert.notEqual(row.colour, '', `${name}: a colour`);
      assert.ok(row.note.includes(NOTE) && row.note.includes(`${name}, ${party}, printed '${printed}' (`), `${name}: named in the correction note`);
      assert.ok(row.title.includes(cited), `${name}: ${cited} is cited`);
    }
    assert.ok(declared.has(`${body}__${date}\t${contest}\t${name}`), `${body} ${date} ${name}: the identity key it had is declared`);
  }
});

test('Gallagher keeps the results-day label; Barry is Irish Labour (owner approval of 8 Dec 2026); each note gives the other label', () => {
  const tyrone = readJson('data/elections-source/data/elections/tyrone-county-council/1967-06-01/strabane.json');
  const gallagher = tyrone.Constituency.countGroup.find((/** @type {any} */ r) => r.candidateName === 'John Gallagher');
  assert.equal(gallagher.Party_As_Printed, 'N.D.P.');
  assert.ok(tyrone.note.includes("'J. Gallagher, Nat.'") && tyrone.note.includes('Ulster Herald, 20 May 1967, p. 14'));
  const warrenpoint = readJson('data/elections-source/data/elections/warrenpoint-urban-district-council/1949-05-18/west-ward.json');
  const barry = warrenpoint.Constituency.countGroup.find((/** @type {any} */ r) => r.candidateName === 'P. Barry');
  assert.equal(barry.Party_As_Printed, 'I.L.P.');
  assert.equal(barry.Party_Name, 'Irish Labour');
  assert.ok(warrenpoint.note.includes("prints 'Ind. Lab.'"));
  assert.ok(warrenpoint.note.includes("'Patrick Berry ...'") && warrenpoint.note.includes('5 May 1949, p. 5'));
});

test('Hugh Speers (Magherafelt RD 1933) is held as the owner filed him on 19 Nov 2026', () => {
  const raw = readJson('data/elections-source/data/elections/magherafelt-rural-district-council/1933-06-02/bellaghy.json');
  const speers = raw.Constituency.countGroup[0];
  assert.equal(speers.candidateName, 'Hugh Speers');
  assert.equal(speers.Party_As_Printed, 'Nat.', 'the printed label is kept');
  assert.equal(speers.Party_Name, 'UUP', 'owner decision 4.2 of 19 Nov 2026: listed for the owner, not changed');
});

test('Donaghadee 1964 is a partial round of the three members the sources name', () => {
  const dir = 'data/elections-source/data/elections/donaghadee-urban-district-council/1964-05-20';
  const north = readJson(`${dir}/north-ward.json`);
  const south = readJson(`${dir}/south-ward.json`);
  assert.deepEqual(north.Constituency.countGroup.map((/** @type {any} */ r) => r.candidateName), ['Dr. Elizabeth Long']);
  assert.deepEqual(south.Constituency.countGroup.map((/** @type {any} */ r) => r.candidateName), ['Mrs. G. M. Stone', 'John Scott']);
  for (const raw of [north, south]) {
    assert.ok(raw.note.includes('This round is partial'), 'the note says it is partial');
    for (const row of raw.Constituency.countGroup) assert.equal(row.Status, 'Elected');
  }
  const line = readJson('data/elections/round-completeness.json').rounds['donaghadee-urban-district-council__1964-05-20'];
  assert.equal(line.complete, false);
  assert.ok(line.text.startsWith('Members only'));
  assert.equal(readJson('config/election-seat-shortfalls.json').shortfalls['donaghadee-urban-district-council__1964-05-20'], 6);
  const index = readJson('data/elections-source/data/elections_index.json');
  const body = index.bodies.find((/** @type {any} */ b) => b.slug === 'donaghadee-urban-district-council');
  assert.ok(body.dates.some((/** @type {any} */ d) => d.date === '1964-05-20'), 'the round is in the elections index');
});

test("Antrim's 1977 Area B takes its name, and its old addresses redirect", () => {
  const fixes = readJson('data/elections/corrections/source-checked-fixes.json');
  const fix = fixes.records.find((/** @type {any} */ r) => r.sourceFile.endsWith('local-government/1977-05-18/lg77-ant-area-b.json'));
  assert.ok(fix.operations.some((/** @type {any} */ op) => op.op === 'set' && op.path === 'Constituency.countInfo.Constituency_Name' && op.value === 'Antrim Area B'));
  assert.ok(existsSync(path.join(ELECTIONS, 'local-government/1977-05-18/lg77-ant-area-b.json')), 'the imported file stays as imported');
  const old = 'local-government-local-government-districts-1977-05-18-lg77-ant-area-b';
  assert.equal(resolveElectionSlugAlias(old), 'local-government-local-government-districts-1977-05-18-antrim-area-b');
  assert.equal(resolveEntitySlugAlias('constituencies', 'local-government-lg77-ant-area-b'), 'local-government-antrim-area-b');
});
