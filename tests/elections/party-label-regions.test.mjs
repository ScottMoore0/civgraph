// Batch 4b: party-label readings that depend on where a contest was held, and the Lurgan and
// Portadown result files of 1947-67.
//
// A bare "Labour" means the Irish Labour Party in the Dail (normalizeParty turns the string into
// "Irish Labour"), but in a Northern Ireland council it is the NILP from 1924, a town Labour list
// with no party named before that, and Irish Labour only where the paper or the context says so.
// The rules that read it are confined to the "ni" region of data/elections/party-label-interpretations.json,
// so no Dail or Republic contest's reading changes; the tests below prove it on every source file.
//
//   node --test tests/elections/party-label-regions.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { candidateDisplayName, normalizeParty, partyColour } from '@civgraph/core/election-domain.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';
import { bracketedResultFile, seatTypeResultFile } from '../../scripts/lib/election-result-files.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const config = JSON.parse(readFileSync(path.join(root, 'data/elections/party-label-interpretations.json'), 'utf8'));
const interpreter = createPartyLabelInterpreter(config);
const ELECTIONS = path.join(root, 'data/elections-source/data/elections');
const registry = JSON.parse(readFileSync(path.join(root, 'data/elections/parties/party_registry.json'), 'utf8'));

function contest(rows) {
  return {
    Constituency: {
      countInfo: { Constituency_Name: 'Test Ward', Number_Of_Seats: '1' },
      countGroup: rows.map((row, index) => ({
        Candidate_Id: '',
        Count_Number: '1',
        Firstname: row.first || 'A.',
        Surname: row.surname,
        candidateName: `${row.first || 'A.'} ${row.surname}`,
        Party_Name: row.party || '',
        Party_As_Printed: row.printed ?? '',
        Total_Votes: String(100 - index),
        Status: 'Not Elected',
        id: index
      }))
    }
  };
}

/** The reading one candidate gets in a body on a date. */
function readAs(body, date, row) {
  const raw = contest([{ surname: 'Test', ...row }]);
  interpreter.apply({ body, date }, raw);
  return raw.Constituency.countGroup[0].Party_Name;
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) walk(file, files);
    else if (name.endsWith('.json') && !name.startsWith('_')) files.push(file);
  }
  return files;
}

test('every election body is placed inside or outside Northern Ireland, once', () => {
  const ni = new Set(config.regions.ni.bodies);
  const notNi = new Set(config.regions.notNi.bodies);
  for (const body of readdirSync(ELECTIONS)) {
    if (!statSync(path.join(ELECTIONS, body)).isDirectory()) continue;
    assert.ok(ni.has(body) !== notNi.has(body), `${body} must be in exactly one of regions.ni and regions.notNi`);
  }
  for (const body of ['dail-eireann', 'ireland-local', 'ireland-european', 'ireland-president', 'house-of-commons-of-the-united-kingdom']) {
    assert.ok(!ni.has(body), `${body} is not a Northern Ireland body`);
  }
});

// The one rule that acts outside Northern Ireland: the Independent Alliance of the 2016 Dail
// election, a grouping of independents, read as Independent (owner's decision, 13 November 2026),
// and its two candidates at the Seanad election of 2016 (owner's decision, 14 November 2026).
const INDEPENDENT_ALLIANCE = new Set(['Independent Alliance', 'Independent Alliance (Ireland)']);

/** The 2016 elections the Independent Alliance rule reads, by body: the Dail's and the Seanad's. */
const ALLIANCE_2016 = new Map([['dail-eireann', '2016-02-26'], ['seanad-eireann', '2016-04-25']]);

/** A row as the 2016 Independent Alliance rule should leave it: its label read as Independent. */
function asIndependentAlliance2016(row) {
  const field = 'Party_Name' in row || !('party' in row) ? 'Party_Name' : 'party';
  if (!INDEPENDENT_ALLIANCE.has(String(row[field] || '').trim())) return row;
  const out = { ...row, [field]: 'Independent' };
  // A row with no candidate id keeps its identity key (name and the label it had).
  if (!String(row.Candidate_Id || '').trim() && !row.person_id) out.Candidate_Id = `${candidateDisplayName(row)}|${normalizeParty(row[field])}`;
  return out;
}

test('no Dail, Republic or House of Commons contest changes its reading: a bare Labour there stays Irish Labour', () => {
  const outside = config.regions.notNi.bodies;
  let rows = 0;
  let labour = 0;
  let alliance = 0;
  /** @type {Record<string, Set<string>>} */
  const allianceRows = {};
  for (const body of outside) {
    const dir = path.join(ELECTIONS, body);
    let exists = true;
    try { statSync(dir); } catch { exists = false; }
    if (!exists) continue;
    for (const file of walk(dir)) {
      let raw;
      try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
      const date = path.relative(dir, file).split(path.sep)[0];
      const expected = ALLIANCE_2016.get(body) === date && raw && typeof raw === 'object' && !Array.isArray(raw)
        ? { ...raw, ...(Array.isArray(raw.candidates) ? { candidates: raw.candidates.map(asIndependentAlliance2016) } : {}),
          ...(raw.Constituency?.countGroup ? { Constituency: { ...raw.Constituency, countGroup: raw.Constituency.countGroup.map(asIndependentAlliance2016) } } : {}) }
        : raw;
      const before = JSON.stringify(expected);
      for (const row of [...(raw?.Constituency?.countGroup || []), ...(Array.isArray(raw?.candidates) ? raw.candidates : [])]) {
        rows += 1;
        if (/^labour$/i.test(String(row?.Party_Name ?? row?.party ?? '').trim())) labour += 1;
        // The 2016 Dail election's 21 candidates of the grouping, and the Seanad's two of 2016.
        if (INDEPENDENT_ALLIANCE.has(String(row?.Party_Name ?? row?.party ?? '').trim())) {
          alliance += 1;
          (allianceRows[body] ||= new Set()).add(String(row?.candidateName ?? row?.name ?? ''));
        }
      }
      interpreter.apply({ body, date }, raw);
      assert.equal(JSON.stringify(raw), before, `the party-label rules changed ${path.relative(ELECTIONS, file)}`);
    }
  }
  assert.ok(rows > 10000, `read the Republic's contests (${rows} rows)`);
  assert.ok(labour > 400, `including their bare Labour rows (${labour})`);
  assert.equal(allianceRows['dail-eireann']?.size, 21, 'the 2016 Dail Independent Alliance candidates, each read as Independent');
  assert.deepEqual([...(allianceRows['seanad-eireann'] || [])].sort(), ['Carol Hunt', "Deirdre O'Donovan"], 'and the two Seanad candidates of 2016');
  assert.ok(alliance >= 23, `every row of them (${alliance})`);
  assert.equal(normalizeParty('Labour'), 'Irish Labour', 'the Dail convention is unchanged');
  assert.equal(readAs('dail-eireann', '1927-06-09', { party: 'Labour' }), 'Labour');
  assert.equal(readAs('ireland-local', '1999-06-11', { party: 'Labour' }), 'Labour');
  assert.equal(readAs('house-of-commons-of-the-united-kingdom', '1915-06-11', { party: 'Labour' }), 'Labour');
});

test('a bare Labour in a Northern Ireland contest is read by place and date', () => {
  // Before the NILP (March 1924): Labour with no party named.
  assert.equal(readAs('lurgan-borough-council', '1900-01-15', { party: 'Labour' }), 'Local Labour');
  assert.equal(readAs('strabane-urban-district-council', '1923-01-05', { party: 'Labour', printed: 'Lab' }), 'Local Labour');
  // Belfast, January 1923: the Labour Party nominated no one officially (News-Letter, 6 Jan 1923).
  assert.equal(readAs('belfast-county-borough-council', '1923-01-15', { party: 'Labour', printed: 'Lab.' }), 'Local Labour');
  assert.equal(readAs('belfast-county-borough-council', '1923-01-15', { printed: 'Engineers' }), 'Local Labour');
  // Belfast 1920: the NAUL's nominees, printed apart from the Belfast Labour Party.
  assert.equal(readAs('belfast-county-borough-council', '1920-01-15', { party: 'Labour', printed: 'N.A.U.L.' }), 'National Amalgamated Union of Labour');
  // From 1924: the NILP, unless the paper printed Irish Labour or the context shows it.
  assert.equal(readAs('ballymena-borough-council', '1946', { party: 'Labour', printed: 'Lab' }), 'NI Labour');
  // Strabane, 1929 to 1967: no source read names a party (owner, 22 Dec 2026).
  assert.equal(readAs('strabane-urban-district-council', '1946', { party: 'Labour', printed: 'Lab' }), 'Local Labour');
  assert.equal(readAs('portadown-borough-council', '1967-05-17', { party: 'Labour', printed: 'L' }), 'NI Labour');
  assert.equal(readAs('armagh-urban-district-council', '1946-09-18', { party: 'Labour', printed: 'do.' }), 'NI Labour');
  assert.equal(readAs('armagh-county-council', '1949-06-02', { party: 'Labour', printed: 'Irish Labour' }), 'Irish Labour');
  assert.equal(readAs('warrenpoint-urban-district-council', '1955-05-18', { party: 'Labour', printed: 'E.L.' }), 'Irish Labour');
  assert.equal(readAs('newry-no-2-rural-district-council', '1952-06-05', { first: 'Patrick', surname: 'McEnteggart', party: 'Labour', printed: 'Lab.' }), 'Irish Labour');
  assert.equal(readAs('newry-no-2-rural-district-council', '1952-06-05', { first: 'Thomas', surname: 'Regan', party: 'Labour', printed: 'Lab.' }), 'Irish Labour');
  assert.equal(readAs('lurgan-borough-council', '1949-06-15', { party: 'Labour', printed: 'L' }), 'Local Labour');
  assert.equal(readAs('armagh-urban-district-council', '1961-05-17', { party: 'Labour', printed: 'Independent Trade Unionist' }), 'Independent Labour');
  // A reading already given (Newry 1946's NI Labour) is left alone.
  assert.equal(readAs('newry-urban-district-council', '1946-09-18', { party: 'NI Labour', printed: 'Labour' }), 'NI Labour');
});

test('no Northern Ireland source row is left reading a bare Labour', () => {
  const leftovers = [];
  for (const body of config.regions.ni.bodies) {
    const dir = path.join(ELECTIONS, body);
    try { statSync(dir); } catch { continue; }
    for (const file of walk(dir)) {
      let raw;
      try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
      interpreter.apply({ body, date: path.relative(dir, file).split(path.sep)[0] }, raw);
      for (const row of [...(raw?.Constituency?.countGroup || []), ...(Array.isArray(raw?.candidates) ? raw.candidates : [])]) {
        if (/^labour$/i.test(String(row?.Party_Name ?? row?.party ?? '').trim())) leftovers.push(path.relative(ELECTIONS, file));
      }
    }
  }
  assert.deepEqual([...new Set(leftovers)], [], 'every bare Labour in Northern Ireland has a reading');
});

test('the Belfast Socialists of 1925-31 are the NILP, and the Socialist page keeps only the Republic label', () => {
  for (const printed of ['Soc.', 'Soc', 'Socialist']) {
    assert.equal(readAs('belfast-county-borough-council', '1927-01-15', { printed }), 'NI Labour');
  }
  assert.equal(readAs('belfast-county-borough-council-aldermen', '1926-01-15', { printed: 'Socialist' }), 'NI Labour');
  const socialist = registry.entities.find((entity) => entity.id === 'socialist');
  assert.ok(socialist, 'the Socialist entity is kept');
  assert.deepEqual(Object.keys(socialist.observed?.bodies || {}).sort(), ['dail-eireann', 'ireland-european']);
});

test('ex-servicemen have a label of their own; only a printed Legion is British Legion', () => {
  assert.equal(readAs('limavady-urban-district-council', '1946-09-18', { printed: 'Ex-Servicemen' }), 'Ex-servicemen');
  assert.equal(readAs('portadown-borough-council', '1952-05-21', { printed: 'Ex-Ser.' }), 'Ex-servicemen');
  assert.equal(readAs('kilkeel-urban-district-council', '1946-09-18', { printed: 'Brit. Lgn.' }), 'British Legion');
  assert.equal(readAs('coleraine-borough-council', '1929-01-15', { printed: 'British Legion' }), 'British Legion');
});

test('Newry I.C.A. is the Irish Citizen Association; Lurgan I.C.A. stays the Independent Citizens\' Association', () => {
  assert.equal(readAs('newry-urban-district-council', '1955-05-18', { printed: 'I.C.A.' }), 'Irish Citizen Association');
  assert.equal(readAs('newry-urban-district-council', '1946-09-18', { printed: 'I.C.A.' }), 'Irish Citizen Association');
  assert.equal(readAs('lurgan-borough-council', '1964-05-20', { printed: 'I.C.A.', party: "Independent Citizens' Association" }), "Independent Citizens' Association");
  assert.equal(readAs('belfast-county-borough-council', '1923-01-15', { printed: 'Orange' }), 'Independent Unionist');
  // Unresolved until w41-party-labels added the label as printed (owner approval, 5 Dec 2026).
  assert.equal(readAs('belfast-county-borough-council-aldermen', '1946-09-18', { printed: 'Workers' }), "Workers' candidate");
});

test('each new reading has a registry entry, a colour of its own and survives normalizeParty', () => {
  const names = new Set(registry.entities.map((entity) => entity.name));
  for (const party of ['Local Labour', 'National Amalgamated Union of Labour', 'Ex-servicemen', 'Irish Citizen Association', "Independent Citizens' Association"]) {
    assert.ok(names.has(party), `${party} is in the party registry`);
    assert.equal(normalizeParty(party), party, `${party} is not folded into another party`);
    assert.notEqual(partyColour(party, 'none'), 'none', `${party} has a colour`);
  }
  assert.notEqual(partyColour('Local Labour'), partyColour('Irish Labour'));
});

test('a seat-type bracket names the result file: Portadown (councillors) is councillors.json', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'seat-type-'));
  try {
    writeFileSync(path.join(dir, 'councillors.json'), '{}');
    writeFileSync(path.join(dir, 'portadown.json'), '{}');
    assert.equal(seatTypeResultFile(dir, 'Portadown (councillors)'), path.join(dir, 'councillors.json'));
    assert.equal(seatTypeResultFile(dir, 'Portadown (aldermen)'), null, 'no aldermen.json, no match');
    assert.equal(seatTypeResultFile(dir, 'Athlone (Roscommon)'), null, 'only a seat type counts');
    assert.equal(seatTypeResultFile(dir, 'Portadown'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every Lurgan and Portadown split-list result of 1947-68 in the election index finds a file with candidates', () => {
  const index = JSON.parse(readFileSync(path.join(root, 'data/elections-source/data/elections_index.json'), 'utf8'));
  let checked = 0;
  for (const body of index.bodies) {
    for (const entry of body.dates || []) {
      for (const constituency of entry.constituencies || []) {
        // Bangor's "Ballyholme Ward (Councillors)" and the like are filed under their ward names.
        if (!/^(Lurgan|Portadown) \((aldermen|councillors)\)$/.test(constituency)) continue;
        // The builder's two lookups, in its order (election-manifest/bundle.mjs). Portadown's by-election of
        // 13 November 1968 is filed as portadown-councillors.json.
        const dateDir = path.join(ELECTIONS, body.slug, entry.date);
        const file = bracketedResultFile(dateDir, constituency) ?? seatTypeResultFile(dateDir, constituency);
        assert.ok(file, `${body.slug} ${entry.date} ${constituency} has a result file`);
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        assert.ok((raw.Constituency?.countGroup || raw.candidates || []).length > 0, `${file} has candidates`);
        checked += 1;
      }
    }
  }
  assert.equal(checked, 24, 'the 24 split-list results (Lurgan 11, Portadown 12 and its by-election of 1968)');
});

test('a bracket spelt out in the file name wins over the bracket-dropped file: Carrickfergus 1955 aldermen', () => {
  const dir = path.join(ELECTIONS, 'carrickfergus-borough-council', '1955-05-18');
  for (const ward of ['East Central Ward', 'West Ward']) {
    const file = bracketedResultFile(dir, `${ward} (Alderman)`);
    assert.ok(file, `${ward} (Alderman) has its own file`);
    const info = JSON.parse(readFileSync(file, 'utf8')).Constituency.countInfo;
    assert.equal(info.Constituency_Name, `${ward} (Alderman)`);
    assert.equal(info.Seat_Type, 'Alderman');
  }
  assert.equal(bracketedResultFile(dir, 'East Central Ward'), null, 'no bracket, no match');
  assert.equal(bracketedResultFile(dir, 'East Central Ward (Councillors)'), null, 'no such file');
});

test('the 2016 Independent Alliance reads as Independent, in the Dail and the Seanad of 2016 only', () => {
  assert.equal(readAs('seanad-eireann', '2016-04-25', { party: 'Independent Alliance' }), 'Independent');
  assert.equal(readAs('seanad-eireann', '2020-03-30', { party: 'Independent Alliance' }), 'Independent Alliance');
  // Each of the two contests carries the grouping note, as the Dail's do.
  const fixes = JSON.parse(readFileSync(path.join(root, 'data/elections/corrections/source-checked-fixes.json'), 'utf8'));
  const notes = fixes.records.filter((r) => r.batch === 'independent-alliance-seanad-2016-2026-11-14').map((r) => [path.basename(r.sourceFile), r.sourceNote.split(' was ')[0]]);
  assert.deepEqual(notes, [['industrial-and-commercial-panel.json', "Deirdre O'Donovan"], ['national-university-of-ireland.json', 'Carol Hunt']]);
  assert.equal(readAs('dail-eireann', '2016-02-26', { party: 'Independent Alliance' }), 'Independent');
  assert.equal(readAs('dail-eireann', '2016-02-26', { party: 'Independent Alliance (Ireland)' }), 'Independent');
  assert.equal(readAs('dail-eireann', '2020-02-08', { party: 'Independent Alliance' }), 'Independent Alliance');
  assert.equal(readAs('dail-eireann', '2011-02-25', { party: 'South Kerry Independent Alliance' }), 'South Kerry Independent Alliance');
  assert.equal(readAs('ireland-local', '2014-05-23', { party: 'Independent Alliance' }), 'Independent Alliance');
});
