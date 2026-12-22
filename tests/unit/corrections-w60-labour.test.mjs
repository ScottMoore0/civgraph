// The Labour candidacies of Northern Ireland (stream w60-data, from stream w60-labour's research; owner approval of
// 20 Dec 2026): 93 rows whose label is some kind of Labour, each under the party its sources give, and the party
// records behind them. Council rows before 1973 are read by printed-label rules, the rest by source-checked fixes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ELECTIONS = 'data/elections-source/data/elections/';
const BATCH = 'w60-labour-2026-12-20';
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const fixes = json('data/elections/corrections/source-checked-fixes.json');
const interpreter = createPartyLabelInterpreter(json('data/elections/party-label-interpretations.json'));
const resolver = createPartyResolver(loadRegistry('parties'));

/** The contest as the build reads it: the source-checked fixes, then the label rules. @param {string} file */
function rowsOf(file) {
  const full = path.join(ROOT, ELECTIONS, `${file}.json`);
  const [body = '', date = ''] = file.split('/');
  const raw = interpreter.apply({ body, date }, applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8'))));
  return { body, date, rows: raw.Constituency?.countGroup || raw.candidates || [] };
}
const nameOf = (/** @type {any} */ r) => String(r.candidateName || r.name || `${r.Firstname || ''} ${r.Surname || ''}`).trim();

/** @type {Record<string, Record<string, string[]>>} party id -> contest -> candidates */
const PARTIES = {
  "irish-labour": {
    "newry-urban-district-council/1949-05-18/north-ward": ["J. Ruddy", "W. Kearns", "J. Campbell", "T. Reilly", "F. Mulligan", "J. Poucher"],
    "newry-urban-district-council/1949-05-18/south-ward": ["W. Feely", "M. Murphy", "J. Walsh", "T. Morgan", "D. Mulholland", "J. Patterson"],
    "newry-urban-district-council/1949-05-18/west-ward": ["T. Kelly", "T. Markey", "J. M'Camley", "J. M'Conville", "H. Reilly", "T. Quinn"],
    "newry-urban-district-council/1958-05-21/south-ward": ["O. McKevitt", "Francis Mulligan", "B. Maguire", "T. Morgan", "J. O'Neill", "J. Pearce"],
    "newry-urban-district-council/1958-05-21/west-ward": ["T. Kelly", "T. Markey", "R. Dixon", "E. Ruddy", "G. Mulholland", "J. Campbell"],
  },
  "ni-labour": {
    "newry-urban-district-council/1929-01-15/west-ward": ["Myles Connell", "John Kelly", "John Callery", "Thomas Burns", "Michael Mackin", "George Marchant"],
    "londonderry-county-borough-council-aldermen/1929-01-15/south": ["W. J. Bradley"],
    "londonderry-county-borough-council-aldermen/1929-01-15/west": ["Patrick Meenan"],
    "londonderry-county-borough-council/1929-01-15/south": ["W. J. M'Nulty", "Manasses Doherty"],
    "londonderry-county-borough-council/1929-01-15/west": ["Patrick Healy", "M. M'Menamin"],
    "belfast-county-borough-council/1968-10-16/pottinger": ["William Gunning"],
  },
  "local-labour": {
    "local-government/1995-05-31/balmoral": ["Niall Cusack"],
    "local-government/1993-10-21/cityside": ["P. Muldowney"],
    "local-government/1981-05-20/down-area-b": ["Malachi Curran"],
    "local-government/1993-05-19/balmoral": ["Niall Cusack"],
    "local-government/1993-05-19/pottinger": ["Colin Ballentine"],
    "local-government/1993-05-19/cityside": ["Anthony Martin"],
    "local-government/1993-05-19/northland-corrected": ["Patrick Muldowney", "Richard Foster"],
    "local-government/1993-05-19/shantallow": ["Robert Lindsay"],
    "local-government/1993-05-19/waterside": ["William Anderson"],
    "local-government/1997-05-21/magherafelt-town": ["Harry Hutchinson"],
  },
  "newtownabbey-labour": {
    "local-government/1986-05-01/antrim-line": ["James Devlin"],
  },
  "independent-labour": {
    "house-of-commons-of-the-united-kingdom/1983-06-09/strangford": ["Samuel Heath"],
    "house-of-commons-of-the-united-kingdom/1990-05-17/upper-bann": ["Erskine Holmes"],
    "northern-ireland-assembly/1998-06-25/south-down": ["Patrick O'Connor"],
    "parliament-of-northern-ireland/1958-03-20/belfast-central": ["Frank Hanna"],
    "parliament-of-northern-ireland/1962-05-31/belfast-falls": ["John Joseph Brennan"],
    "european-parliament/1994-06-09/northern-ireland": ["Niall Cusack"],
    "local-government/1973-05-30/strabane-area-a": ["Robert King"],
    "local-government/1981-05-20/lg81-nam-area-b": ["Johnny Ward"],
    "local-government/1985-05-15/lg85-nam-crotlieve": ["Johnny Ward"],
    "local-government/1989-05-17/cusher": ["Eugene Turley"],
    "local-government/1993-05-19/lg93-nam-newry-town": ["Noel Sloan"],
  },
  "labour-party-of-northern-ireland": {
    "northern-ireland-assembly/1998-06-25/belfast-south": ["Niall Cusack"],
  },
  "ind-labour-group": {
    "house-of-commons-of-the-united-kingdom/1959-10-08/belfast-west": ["John Brennan"],
    "belfast-county-borough-council-aldermen/1958-05-21/smithfield": ["E. F. M'Entee"],
    "belfast-county-borough-council/1958-05-21/falls": ["Charles Daley", "G. Lavery", "P. Brennan"],
    "belfast-county-borough-council/1958-05-21/smithfield": ["J. Brennan", "J. M'Donagh", "P. Bunting"],
  },
  "labour-party-of-northern-ireland-1985": {
    "local-government/1985-05-15/balmoral": ["Stanley Graham"],
    "local-government/1985-05-15/coleraine-town": ["Timothy Blackman"],
    "local-government/1985-05-15/newtownards": ["Hugh McMullan"],
    "local-government/1985-05-15/oldpark": ["Paddy Devlin"],
  },
  "labour-87": {
    "local-government/1989-05-17/coleraine-town": ["Timothy Blackman"],
    "local-government/1989-05-17/lg89-col-skerries": ["Roberta Woods"],
  },
  "belfast-labour": {
    "belfast-county-borough-council/1924-01-15/clifton": ["Samuel Geddis"],
    "belfast-county-borough-council/1924-01-15/court": ["Clarke Scott"],
    "belfast-county-borough-council/1924-01-15/pottinger": ["James Atchison Kennedy"],
    "belfast-county-borough-council/1924-01-15/victoria": ["John Beattie"],
    "belfast-county-borough-council/1924-01-15/dock": ["John William Milan"],
    "belfast-county-borough-council/1924-01-15/woodvale": ["William Addis"],
  },
  "labour-and-trade-union-group": {
    "house-of-commons-of-the-united-kingdom/1974-10-10/londonderry": ["Richard Foster"],
  },
  "militant-labour": {
    "local-government/1993-05-19/cookstown-central": ["Harry Hutchinson"],
    "local-government/1993-05-19/laganbank": ["Peter Hadden"],
    "local-government/1993-05-19/upper-falls": ["Billy Lynn"],
  },
  "antrim-labour-leag": {
    "local-government/1981-05-20/antrim-area-c": ["John Gibbons"],
  },
  "fer-lab-league": {
    "local-government/1981-05-20/fermanagh-area-e": ["Thomas Campbell"],
  },
};

test('93 Labour candidacies, each under its own party', () => {
  let n = 0;
  for (const [id, contests] of Object.entries(PARTIES)) {
    for (const [file, names] of Object.entries(contests)) {
      const { body, date, rows } = rowsOf(file);
      for (const name of names) {
        const mine = rows.filter((/** @type {any} */ r) => nameOf(r) === name);
        assert.ok(mine.length, `${file} ${name}`);
        for (const row of mine) assert.equal(resolver.resolve(row.Party_Name ?? row.party, { body, date }).id, id, `${file} ${name}`);
        n += 1;
      }
    }
  }
  assert.equal(n, 93);
});

test('what the batch leaves alone: the labels around the changed ones', () => {
  const party = (/** @type {string} */ file, /** @type {string} */ name) => rowsOf(file).rows.find((/** @type {any} */ r) => nameOf(r) === name)?.Party_Name;
  assert.equal(party('belfast-county-borough-council/1924-01-15/cromac', 'John Malcolm'), 'Belfast Labour'); // settled on 22 Dec 2026 (w61-facts)
  assert.equal(party('newry-urban-district-council/1949-05-18/south-ward', "E. M'Ateer"), 'Independent Labour');
  assert.equal(party('belfast-county-borough-council/1958-05-21/falls', 'J. Macgougan'), 'Irish Labour');
});

test('a row without a candidate id keeps the key its person is registered under', () => {
  const kelly = rowsOf('newry-urban-district-council/1949-05-18/west-ward').rows.find((/** @type {any} */ r) => nameOf(r) === 'T. Kelly');
  assert.deepEqual([kelly.Party_Name, kelly.Party_As_Printed, kelly.Candidate_Id], ['Irish Labour', 'Lab.', 'T. Kelly|NI Labour']);
});

test('two sources each; where they are the sheet and ARK alone, the record says so', () => {
  const mine = fixes.records.filter((/** @type {any} */ r) => r.batch === BATCH || (r.alsoBatches || []).includes(BATCH));
  assert.equal(mine.length, 36);
  for (const r of mine) {
    const publishers = new Set([r.source, ...(r.additionalSources || [])].map((s) => s.publisher));
    assert.ok(publishers.size >= 2, r.sourceFile);
    if (r.batch === BATCH && [...publishers].every((p) => /^(Electoral Office|ARK)/.test(p))) assert.match(r.reason, /ARK may have worked from it/, r.sourceFile);
  }
  const rules = json('data/elections/party-label-interpretations.json').rules.filter((/** @type {any} */ r) => /w60-labour; owner approval of 20 Dec 2026/.test(r.evidence));
  assert.equal(rules.length, 9);
});

test('the party records: two Labour Parties of Northern Ireland, two spare records gone, Republican Labour', () => {
  const at = (/** @type {string} */ label, /** @type {string} */ date) => resolver.resolve(label, { body: 'local-government', date }).id;
  assert.equal(at('Labour Party of Northern Ireland', '1985-05-15'), 'labour-party-of-northern-ireland-1985');
  assert.equal(at('Labour Party of Northern Ireland', '1998-06-25'), 'labour-party-of-northern-ireland');
  assert.equal(at('Northern Ireland Labour Party', '1973-05-30'), 'ni-labour');
  assert.equal(at('Irish Labour Party', '1973-05-30'), 'irish-labour');
  assert.equal(at('Antrim Labour Leag.', '1981-05-20'), 'antrim-labour-leag');
  assert.equal(at('Fer. Lab. League', '1981-05-20'), 'fer-lab-league');
  const { entities } = json('data/elections/parties/party_registry.json');
  const byId = new Map(entities.map((/** @type {any} */ e) => [e.id, e]));
  for (const gone of ['northern-ireland-labour-party', 'irish-labour-party']) assert.equal(byId.has(gone), false, gone);
  assert.deepEqual([byId.get('antrim-labour-leag').name, byId.get('fer-lab-league').name], ['Antrim Labour League', 'Fermanagh Labour League']);
  // No founding date is settled for Republican Labour: in print by 1956, not founded in 1960 or 1964.
  assert.equal(byId.get('republican-labour').founded, null);
  const { events } = json('data/elections/parties/party-events.json');
  assert.equal(events.some((/** @type {any} */ e) => e.partyId === 'republican-labour' && e.type === 'founded'), false);
  const merger = events.find((/** @type {any} */ e) => e.id === 'labour-87:founded:1987-03');
  assert.ok(merger.relatedParties.some((/** @type {any} */ p) => p.partyId === 'labour-party-of-northern-ireland-1985'));
});
