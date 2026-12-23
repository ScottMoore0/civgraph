// The record corrections of 22 Dec 2026 (stream w61-facts; owner approval of that day): labels of the Assembly of
// 1973 and the Convention of 1975, the district councils of 1973, the Labour rows the first Labour batch left open,
// Kelly at Dublin St James's in 1918 and Trotter at Lurgan in 2011. Each contest is read as the build reads it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { applyBallotDescriptions, applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELECTIONS = 'data/elections-source/data/elections/';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const interpreter = createPartyLabelInterpreter(json('data/elections/party-label-interpretations.json'));
const resolver = createPartyResolver(loadRegistry('parties'));

/** The contest as the build reads it: the source-checked fixes, the label rules, the ballot descriptions. @param {string} file */
function contestOf(file) {
  const full = path.join(ROOT, ELECTIONS, `${file}.json`);
  const [body = '', date = ''] = file.split('/');
  return applyBallotDescriptions(full, interpreter.apply({ body, date }, applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')))));
}
const rowsOf = (/** @type {any} */ raw) => raw.Constituency?.countGroup || raw.candidates || [];
const nameOf = (/** @type {any} */ r) => String(r.candidateName || r.name || `${r.Firstname || ''} ${r.Surname || ''}`).trim();

/** @type {Record<string, Record<string, string[]>>} party id -> contest -> candidates */
const PARTIES = {
  uup: { 'northern-ireland-constitutional-convention/1975-05-01/belfast-west': ['Jean Coulter'], 'northern-ireland-assembly/1973-06-28/belfast-west': ['John Laird'] },
  'vanguard-unionist-progressive-party': { 'northern-ireland-assembly/1973-06-28/belfast-west': ['Jean Coulter'], 'local-government/1973-05-30/craigavon-area-b': ['John Wright'] },
  loyalist: { 'northern-ireland-assembly/1973-06-28/belfast-east': ['William Annon'], 'northern-ireland-assembly/1973-06-28/belfast-north': ['Tommy Lyttle'] },
  'independent-loyalist': { 'northern-ireland-assembly/1973-06-28/belfast-east': ['Samuel Smyth'], 'northern-ireland-constitutional-convention/1975-05-01/belfast-north': ['Noel Trimble'] },
  independent: {
    'northern-ireland-assembly/1973-06-28/fermanagh-and-south-tyrone': ['Jack Hassard'], 'northern-ireland-constitutional-convention/1975-05-01/belfast-west': ['Tom Conaty'],
    'northern-ireland-constitutional-convention/1975-05-01/belfast-east': ['William Elliott'], 'local-government/1973-05-30/dungannon-area-b': ["P. O'Neill"],
  },
  'independent-unionist': {
    'northern-ireland-assembly/1973-06-28/belfast-west': ['Hugh Smyth'], 'local-government/1973-05-30/belfast-area-a': ['John Keenan'], 'local-government/1973-05-30/belfast-area-e': ['Hugh Smyth'],
    'local-government/1973-05-30/belfast-area-g': ['Samuel Millar'], 'local-government/1973-05-30/belfast-area-h': ['John McCauley', 'David Riddelsdell'], 'local-government/1973-05-30/coleraine-area-a': ['William Watt'],
    'local-government/1973-05-30/fermanagh-area-e': ['George Cathcart'], 'local-government/1973-05-30/banbridge-area-a': ['Hugh Anderson'],
  },
  'independent-nationalist': { 'local-government/1973-05-30/omagh-area-d': ['Michael McAteer'] },
  'independent-republican': { 'local-government/1973-05-30/moyle-area-a': ['P. McCambridge'], 'local-government/1973-05-30/craigavon-area-c-corrected': ['P. J. McNally'] },
  'local-labour': {
    'strabane-urban-district-council/1929/south-ward': ['Michael Furey', 'Michael Bradley', 'Thomas McGarrigle'], 'strabane-urban-district-council/1936/east-ward': ['Bernard Mulhern', 'John Kelly'],
    'strabane-urban-district-council/1936/west-ward': ['Michael Furey', 'A. Vaughan'], 'strabane-urban-district-council/1939/east-ward': ['John Kelly', 'T.A. Forbes'],
    'strabane-urban-district-council/1939/south-ward': ['Thomas McGarrigle', 'Thomas Maguire'], 'strabane-urban-district-council/1939/west-ward': ['Hugh Carlin', 'A Vaughan', 'Michael Furey'],
    'strabane-urban-district-council/1946/east-ward': ['James Bradley', 'Bernard Mulhern', 'BJ Kelly'], 'strabane-urban-district-council/1946/south-ward': ['Thomas Maguire', 'Thomas McGarrigle'],
    'strabane-urban-district-council/1946/west-ward': ['A Vaughan', 'John McGonigle'], 'strabane-urban-district-council/1952/west-ward': ['Bernard Mulhern'],
    'strabane-urban-district-council/1964-05-20/south-ward': ['J J Christy'], 'strabane-urban-district-council/1967/west-ward': ['Bernard Mulhern'],
    'belfast-county-borough-council/1949-11-17/victoria': ['William David Purdy'], 'armagh-county-council/1946-10-03/lurgan': ['Robert J. Mitchell'], 'down-county-council/1946-10-03/warrenpoint': ['Michael Fay'],
    'local-government/1989-05-17/downpatrick': ['William Hampton'], 'local-government/1997-05-21/downpatrick': ["Patrick O'Connor", 'Edna Furey', 'Michael Kearney'],
    'local-government/1997-05-21/omagh-town': ['Johnny McLaughlin'], 'local-government/1997-05-21/omagh-west-tyrone': ['Amanda McLaughlin'],
  },
  'ni-labour': { 'local-government/1977-05-18/armagh-area-d': ['Paddy Grimes'], 'local-government/1981-05-20/armagh-area-d': ['Carson Greer'] },
  'belfast-labour': { 'belfast-county-borough-council/1924-01-15/cromac': ['John Malcolm'] },
  'irish-labour': { 'down-county-council/1952-06-05/newry': ['T. Kelly'] },
  'community-labour': {
    'local-government/1997-05-21/craigavon-central': ['Alan Evans', 'William McAvoy'], 'local-government/1997-05-21/loughside': ['Mary Sheen'], 'local-government/1997-05-21/lurgan': ['James Devlin'],
    'local-government/1997-05-21/portadown': ['Carol Lindsay'],
  },
  'upper-bann-labour': { 'local-government/1997-05-21/loughside': ['Hugh Casey', 'Mark McKavanagh'], 'local-government/1997-05-21/lurgan': ['Gillian Kirk'] },
  'east-belfast-labour': { 'local-government/1997-05-21/pottinger': ['Sean McGouran'] },
  'foyle-labour': { 'local-government/1997-05-21/northland': ['Anthony Martin', "Geraldine O'Neill"], 'local-government/1997-05-21/shantallow': ['Charles McDaid', 'Robert Lindsay', 'Patrick Muldowney'] },
  'labour-foyle-c-l-p': { 'local-government/1997-05-21/waterside': ['Kenneth Adams'] },
  ukip: { 'local-government/2011-05-05/lurgan': ['Barbara Trotter'] },
};

for (const [party, contests] of Object.entries(PARTIES)) {
  test(`corrected labels: ${party}`, () => {
    for (const [file, names] of Object.entries(contests)) {
      const rows = rowsOf(contestOf(file));
      const [body = '', date = ''] = file.split('/');
      for (const name of names) {
        const mine = rows.filter((/** @type {any} */ r) => nameOf(r) === name);
        assert.ok(mine.length, `${file} has ${name}`);
        for (const r of mine) assert.equal(resolver.resolve(r.Party_Name ?? r.party, { body, bodyGroup: null, date }).id, party, `${name}, ${file}`);
      }
    }
  });
}

test('no council candidate of 1997 is left under the Forum\'s Labour Coalition', () => {
  for (const file of ['craigavon-central', 'loughside', 'lurgan', 'portadown', 'pottinger', 'northland', 'shantallow', 'waterside', 'downpatrick', 'omagh-town', 'omagh-west-tyrone']) {
    assert.ok(!rowsOf(contestOf(`local-government/1997-05-21/${file}`)).some((/** @type {any} */ r) => r.Party_Name === 'Labour Coalition'), file);
  }
});

test('a corrected label takes no colour from the party it was held under', () => {
  const trotter = rowsOf(contestOf('local-government/2011-05-05/lurgan')).find((/** @type {any} */ r) => nameOf(r) === 'Barbara Trotter');
  assert.equal(trotter.Party_Colour, '#6D3177');
  const coulter = rowsOf(contestOf('northern-ireland-constitutional-convention/1975-05-01/belfast-west')).find((/** @type {any} */ r) => nameOf(r) === 'Jean Coulter');
  assert.equal(coulter.Party_Colour, '#48A5EE');
});

test('Belfast West 1973 names the West Belfast Loyalist Coalition and keeps its members\' parties', () => {
  const contest = contestOf('northern-ireland-assembly/1973-06-28/belfast-west');
  assert.match(contest.note, /West Belfast Loyalist Coalition/);
  for (const name of ['John Laird', 'Jean Coulter', 'Hugh Smyth']) {
    assert.match(rowsOf(contest).find((/** @type {any} */ r) => nameOf(r) === name).Ballot_Description, /Loyalist Coalition/, name);
  }
});

test('Kelly polled 1,368 at Dublin St James\'s in 1918, in both copies, and the other printed figures are noted', () => {
  const dail = contestOf('dail-eireann/1918-12-14/dublin-st-jamess');
  assert.equal(dail.candidates.find((/** @type {any} */ c) => c.name === 'John Kelly').first_pref, 1368);
  const westminster = contestOf('house-of-commons-of-the-united-kingdom/1918-12-14/dublin-st-james-s');
  assert.equal(rowsOf(westminster).find((/** @type {any} */ r) => nameOf(r) === 'John Saturnus Kelly').Total_Votes, '1,368');
  for (const contest of [dail, westminster]) assert.match(contest.note, /1,369.*1,556/);
});

test('the thirteen Labour addresses that are the same party open that party', () => {
  const folds = json('data/registries/parties/label-folds.json');
  const ids = new Map(json('data/elections-source/data/party-ids.json').party_ids.map((/** @type {any} */ p) => [p.canonical_name, p.party_id.replace('party:', '')]));
  /** @type {Record<string, string[]>} */
  const want = {
    'labour-87': ['labour-party-87', 'ms-the-labour-party-87', 'dr-the-labour-party'],
    'newtownabbey-labour': ['n-abbey-labour-party', 'n-abbey-lab-party', 'n-abby-labour-party', 'newtownabbey-lab-p', 'newtownabbey-labour-party-n-i-l-p'],
    'ni-labour': ['n-i-labour-party', 'northern-ireland-labour-party-ards-branch', 'northern-ireland-labour-party'],
    'republican-labour': ['republican-labour-party'], 'independent-labour': ['ind-labour'],
  };
  for (const [target, slugs] of Object.entries(want)) {
    const has = [...(folds.folds[target]?.labels || []).map((/** @type {string} */ l) => ids.get(l)), ...(folds.retiredSlugs[target]?.slugs || [])];
    for (const slug of slugs) assert.ok(has.includes(slug), `${slug} -> ${target}`);
  }
  for (const kept of ['community-labour', 'upper-bann-labour', 'foyle-labour', 'labour-foyle-c-l-p', 'east-belfast-labour']) assert.equal(resolver.resolve(kept.replaceAll('-', ' ')).id === 'labour-coalition', false, kept);
});

test('the 1974 electorates take the figure two official sources give, and the results book where they do not agree', () => {
  /** @type {Record<string, number>} */
  const want = {
    ennis: 18428, tuam: 19717, 'carrick-on-shannon': 5878, castleblaney: 7051, monaghan: 10191, dungarvan: 9327, kilmacthomas: 7051, ballymote: 9144, rathkeale: 10928, // changed
    kilmallock: 10227, newcastle: 12777, // the book agrees with the figure held
    bruff: 11241, sligo: 15682, gorey: 13469, 'new-ross': 14068, wexford: 16804, // the book, on the owner's decision of 22 Dec 2026: three sources gave three figures
  };
  const dir = path.join(ROOT, ELECTIONS, 'ireland-local', '1974-06-18');
  for (const [slug, electorate] of Object.entries(want)) {
    const full = path.join(dir, `${slug}.json`);
    assert.equal(Number(applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8'))).meta.electorate), electorate, slug);
  }
  const batch = json('data/elections/corrections/source-checked-fixes.json').records.filter((/** @type {any} */ r) => [r.batch, ...(r.alsoBatches || [])].includes('w61-electorates-1974-2026-12-22'));
  assert.equal(batch.length, 26);
});

test('the council areas settled from newspapers (sixteen filed, two corrected) add up: votes to the valid poll, members to the seats', () => {
  const areas = {
    '1934-06-26': ['sligo', 'bailieborough', 'nenagh', 'borrisoleigh', 'loughrea'], '1955-06-23': ['ballyjamesduff', 'loughrea', 'swinford', 'ferbane', 'elphin', 'borrisokane'],
    '1960-06-23': ['clane', 'carrickmacross'], '1960-06-29': ['ballyjamesduff', 'ballinasloe', 'castlebar', 'cork-rural', 'castlerea'],
  };
  for (const [day, slugs] of Object.entries(areas)) {
    for (const slug of slugs) {
      const doc = contestOf(`ireland-local/${day}/${slug}`);
      /** @type {any[]} */
      const candidates = doc.candidates;
      assert.equal(candidates.reduce((sum, c) => sum + c.first_pref, 0), doc.meta.valid_poll, `${day} ${slug}: votes`);
      assert.equal(candidates.filter((c) => c.status === 'Elected').length, doc.seats, `${day} ${slug}: members`);
      assert.equal(new Set(candidates.map((c) => c.name)).size, candidates.length, `${day} ${slug}: names`);
      if (slug === 'sligo') assert.equal(doc.meta.valid_poll, 5707);
      if (slug === 'carrickmacross') assert.equal(doc.meta.valid_poll, 5697);
    }
  }
});

test('two party labels of 1960 are the newspapers\', not IrelandElection.com\'s', () => {
  const party = (/** @type {string} */ slug, /** @type {string} */ name) => contestOf(`ireland-local/1960-06-29/${slug}`).candidates.find((/** @type {any} */ c) => c.name === name)?.party;
  assert.equal(party('castlebar', 'Michael Fadden'), 'Clann na Talmhan');
  assert.equal(party('ballyjamesduff', "Patrick O'Reilly"), 'Fine Gael');
  assert.equal(party('ballyjamesduff', 'Patrick Reilly'), 'Clann na Poblachta');
});

test('Unionist Unity is a description of five unionists of 1973, each with the wording printed, apart from the nationalist Unity', () => {
  const want = { 'fermanagh-area-a': { 'Jack Leahy': 'Un. Unity', 'Samuel Hutchinson': 'Un. Unity' }, 'omagh-area-a': { 'Cecil Anderson': 'Unity Un.' }, 'omagh-area-b': { 'Joseph Anderson': 'Unity Un.', 'Fred Giboney': 'Unity Col.' } };
  for (const [area, printed] of Object.entries(want)) {
    const rows = rowsOf(contestOf(`local-government/1973-05-30/${area}`));
    for (const [name, label] of Object.entries(printed)) {
      const mine = rows.filter((/** @type {any} */ r) => nameOf(r) === name);
      assert.ok(mine.length, name);
      for (const r of mine) assert.deepEqual([r.Party_Name, r.Party_As_Printed], ['Unionist Unity', label], name);
    }
  }
  const at = (/** @type {string} */ label) => resolver.resolve(label, { body: 'local-government', bodyGroup: null, date: '1973-05-30' }).id;
  assert.equal(at('Unionist Unity'), 'unionist-unity');
  assert.equal(at('Unity (Northern Ireland)'), 'unity');
  assert.equal(at('Unity'), 'unity');
  const entity = json('data/elections/parties/party_registry.json').entities.find((/** @type {any} */ e) => e.id === 'unionist-unity');
  assert.equal(entity.type, 'independent-label'); // a ballot description, not an organisation
});
