// Seventy council labels of 1977 to 1997 that the first import had cut to "Independent", put back on 22 Dec 2026
// (stream w62-labels): the official declaration sheet prints the fuller label and another source gives the same.
// And the two Cavan councillors held as one man, split on the owner's decision of 23 Dec 2026.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BATCH = 'w62-labels-2026-12-22';
/** What the sheet must print for each label. @type {Record<string, RegExp>} */
const WORDING = {
  'Independent Unionist': /^(?=.*\b(ind|indp|iu|independent)\b)(?=.*(\bun\b|unionist|\bu\b|\biu\b))/i,
  'Independent Nationalist': /^ind.*nat/i,
  'Independent Republican': /^independent republican$/i,
  'Independent Socialist': /^indp\. soc\.$/i,
  'Independent Conservative': /^independent conservative/i,
  'Independent Loyalist': /^independent loyalist$/i,
};

/** The labels the owner approved on 23 Dec 2026 (groups B to H and two extras): label, then year and area, then names. @type {Record<string, Record<string, string>>} */
const APPROVED = {
  'Independent Unionist': {
    '1973 larne-area-a': 'A. Crooks', '1973 lg73-nod-area-c': 'Henry Garner', '1977 ards-area-a': 'Vera Shaw', '1977 ballymena-area-c': 'David Allen',
    '1977 belfast-area-c': 'John Webster', '1977 belfast-area-h': 'Frank Millar', '1977 castlereagh-area-b': 'Walter McFarland',
    '1977 coleraine-area-c': 'James Edwards', '1977 lg77-nod-area-a': 'Edmund Mills', '1977 lg77-nod-area-b': 'William Ash, William Alexander',
    '1977 moyle-area-b': 'Matt Colgan, Samuel Adams, Lee Walker', '1977 strabane-area-a': 'James Moore', '1981 belfast-area-e': 'Fred Proctor',
    '1981 belfast-area-h-corrected': 'Frank Millar', '1981 lg81-nod-area-a': 'Edmund Mills', '1981 lg81-nod-area-b': 'John Shields, William Johnston',
    '1981 magherafelt-area-a-corrected': 'Francis Thompson', '1981 moyle-area-b': 'Price McConaghy', '1981 newtownabbey-area-a': 'Sidney Cameron',
    '1985 ballyclare': 'Arthur Templeton, Sidney Cameron', '1985 castle': 'Frank Millar, William Gault', '1985 drum-manor': 'Samuel Parke',
    '1985 giant-s-causeway': 'Price McConaghy, Mary Morrison', '1985 lg85-nod-ballyholme-and-groomsport': 'Edmund Mills',
    '1985 shore-road': 'Desmond Dowds', '1989 antrim-town': 'James Millar', '1989 ballyclare': 'Sidney Cameron',
    '1989 castle': 'Frank Millar, Nelson McCausland', '1989 castlereagh-east': 'William Abraham', '1989 court': 'Alfie Ferguson',
    '1989 drum-manor': 'Samuel Parke', '1989 giant-s-causeway': 'Robert McIlroy, Price McConaghy', '1989 lg89-col-skerries': 'Robert Mitchell',
    '1989 pottinger': 'Dorothy Dunlop', '1993 antrim-southeast': 'Roy Thompson', '1993 ballyclare': 'Sidney Cameron',
    '1993 ballymena-south': 'William Brownlees', '1993 castle': 'Nelson McCausland', '1993 castlereagh-central': 'Grant Dillon',
    '1993 castlereagh-east': 'William Abraham', '1993 drum-manor': 'Samuel Parke',
    '1993 giant-s-causeway': 'Price McConaghy, Robert McIlroy, James Rodgers, Ronnie McIlvar', '1993 lisburn-town-north': 'Ronnie Crawford',
    '1993 macedon': 'Billy Boyd, Norman Boyd', '1993 university': 'Fraser Agnew', '1997 castlereagh-east': 'William Abraham',
    '1997 coleraine-east': 'Martin Hunter', '1997 dromore': 'Robert Hill', '1997 giant-s-causeway': 'Price McConaghy', '1997 kilroot': 'James Brown',
    '1997 lisburn-town-north': 'Ronnie Crawford, Anne Blake', '1997 macedon': 'Andrew Beattie', '1997 moyola': 'James Mulholland',
    '1997 university': 'Fraser Agnew, George Herron, Jack McDonald', '1997 victoria': 'Alan Crowe',
  },
  'Independent Democratic Unionist': {
    '1985 balmoral': 'William Stevenson', '1985 castlereagh-central': 'Cecil Moore', '1985 castlereagh-south': 'William Stevenson',
    '1989 doagh-road': 'David Hollis', '1989 manse-road': 'Thomas Buchanan', '1989 shore-road': 'William Ball',
  },
  'D.T.U.C.': {
    '1981 derry-area-b': 'Bernard McAnaney', '1981 derry-area-c': 'Ann Donnelly', '1981 derry-area-d': 'Colm Fox',
    '1981 derry-area-e': 'John Duffy, William Webster',
  },
  'Independent SDLP': {
    '1981 banbridge-area-a': 'Margaret McStraw', '1993 northland-corrected': 'William McCorriston', '1997 dunmurray-cross': 'Hugh Lewsley',
  },
  'Socialist Alliance': {
    '1981 craigavon-area-a-corrected': 'Joseph Cunningham', '1981 craigavon-area-c': 'Alan Evans, George Forker',
  },
  'Independent Nationalist': {
    '1977 strabane-area-c': 'John McCrory', '1981 strabane-area-c-corrected': 'John McCrory',
  },
  'Independent Socialist': {
    '1981 belfast-area-d': 'Paddy Devlin', '1981 belfast-area-g': 'Gerry Fitt',
  },
  'Unionist Unity': {
    '1981 carrickfergus-area-c': 'Edwin Cummings', '1981 omagh-area-a': 'Cecil Anderson',
  },
  'Anti H-Block': {
    '1981 lg81-nam-area-e': 'James Lynch', '1981 strabane-area-c-corrected': 'William Gallagher',
  },
  'Ulster Party': {
    '1993 ballymena-south': 'Agnes McLeister', '1997 ballymena-south': 'Agnes McLeister',
  },
  'Progressive Socialist': {
    '1993 enniskillen': 'Davy Kettyles', '1997 enniskillen': 'Davy Kettyles',
  },
  'Coleraine Unionist': {
    '1997 coleraine-east': 'David Gilmour', '1997 skerries': 'Thomas Mackay',
  },
  'Independent Republican': {
    '1973 craigavon-area-a': 'K. Toman',
  },
  'United Loyalist': {
    '1977 ballymena-area-a': 'William Wilson',
  },
  'National Front': {
    '1981 castlereagh-area-b-corrected': 'Michael Brooks',
  },
  'Independent Workers\' Party': {
    '1985 erne-east': 'Seamus Mullan',
  },
  'West Bank Unionist': {
    '1997 northland': 'Alexander Simpson',
  },
  'Independent Conservative': {
    '1993 lg93-nod-ballyholme-groomsport': 'Joseph Thompson',
  },
};
const APPROVED_KEYS = new Set(Object.values(APPROVED).flatMap((areas) => Object.entries(areas).flatMap(([at, names]) => names.split(', ').map((n) => `${at} ${n}`))));
const DAY = { 1973: '1973-05-30', 1977: '1977-05-18', 1981: '1981-05-20', 1985: '1985-05-15', 1989: '1989-05-17', 1993: '1993-05-19', 1997: '1997-05-21' };
/** @param {string} file */
const areaOf = (file) => { const [, date, area] = /local-government\/([\d-]+)\/(.+)\.json$/.exec(file) || []; return `${date?.slice(0, 4)} ${area}`; };
/** @typedef {{ batch: string, alsoBatches?: string[], sourceFile: string, source: { kind?: string }, additionalSources?: { kind?: string }[], operations: any[] }} Fix */
/** @type {Fix[]} */
const records = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/corrections/source-checked-fixes.json'), 'utf8')).records
  .filter((/** @type {Fix} */ r) => /local-government\/19(77|81|85|89|93|97)-/.test(r.sourceFile) && (r.batch === BATCH || r.alsoBatches?.includes(BATCH)));

test('each restored label is what the sheet prints, and the contest read by the build carries both', () => {
  /** @type {Record<string, number>} */
  const count = {};
  for (const r of records) {
    const full = path.join(ROOT, r.sourceFile);
    const raw = applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
    const rows = raw.Constituency?.countGroup || raw.candidates || [];
    for (const { op, name, set } of r.operations) {
      const wording = WORDING[set?.Party_Name];
      if (op !== 'candidate' || !wording || APPROVED_KEYS.has(`${areaOf(r.sourceFile)} ${name}`)) continue;
      assert.match(set.Party_As_Printed, wording, `${r.sourceFile} ${name}`);
      const mine = rows.filter((/** @type {any} */ x) => String(x.candidateName || x.name || `${x.Firstname} ${x.Surname}`).trim() === name);
      assert.ok(mine.length, `${r.sourceFile} ${name}`);
      for (const x of mine) assert.deepEqual([x.Party_Name, x.Party_As_Printed], [set.Party_Name, set.Party_As_Printed], `${r.sourceFile} ${name}`);
      count[set.Party_Name] = (count[set.Party_Name] || 0) + 1;
    }
    assert.ok([r.source, ...(r.additionalSources || [])].some((s) => s.kind === 'official'), `${r.sourceFile}: the official sheet is cited`);
  }
  assert.equal(records.length, 65);
  assert.deepEqual(count, {
    'Independent Unionist': 56, 'Independent Nationalist': 10, 'Independent Republican': 1,
    'Independent Socialist': 1, 'Independent Conservative': 1, 'Independent Loyalist': 1,
  });
});

test('the labels of groups B to H are as the owner approved them, each with the wording of the sheet', () => {
  let n = 0;
  for (const [label, areas] of Object.entries(APPROVED)) for (const [at, names] of Object.entries(areas)) {
    const [year, area] = at.split(' ');
    const full = path.join(ROOT, 'data/elections-source/data/elections/local-government', DAY[/** @type {keyof typeof DAY} */ (Number(year))], `${area}.json`);
    const raw = applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
    const rows = raw.Constituency?.countGroup || raw.candidates || [];
    for (const name of names.split(', ')) {
      const mine = rows.filter((/** @type {any} */ x) => String(x.candidateName || x.name || `${x.Firstname} ${x.Surname}`).trim() === name);
      assert.ok(mine.length, `${at} ${name}`);
      for (const x of mine) { assert.equal(x.Party_Name, label, `${at} ${name}`); assert.ok(x.Party_As_Printed, `${at} ${name}`); }
      n++;
    }
  }
  assert.equal(n, 108);
});

test('every source of a correction is of a kind the site knows', () => {
  const read = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
  const known = new Set(read('data/registries/source-kinds.json').kinds.map((/** @type {{ id: string }} */ k) => k.id));
  const unknown = read('data/elections/corrections/source-checked-fixes.json').records
    .flatMap((/** @type {Fix} */ r) => [r.source, ...(r.additionalSources || [])].filter((s) => s?.kind && !known.has(s.kind)).map((s) => `${r.sourceFile}: ${s.kind}`));
  assert.deepEqual(unknown, []);
});

test("Patrick Reilly of Kilnaleck has the Ballyjamesduff rows of 1955 to 1979 that are his, and Patrick O'Reilly, T.D., has the rest", () => {
  const key = 'Patrick Reilly||Ballyjamesduff 1955-1960';
  /** @type {Record<string, string[]>} */
  const want = {
    '1945-06-14': ["Patrick O'Reilly 721"], '1950-09-20': ["Patrick O'Reilly 521"],
    '1955-06-23': ["Patrick O'Reilly 827", 'Patrick Reilly 818'], '1960-06-29': ["Patrick O'Reilly 711", 'Patrick Reilly 755'],
    '1967-06-28': ["Patrick O'Reilly 923", 'P. Reilly 556'], '1974-06-18': ['Patrick Reilly 538'], '1979-06-07': ['Patrick Reilly 582'],
  };
  for (const [date, rows] of Object.entries(want)) {
    const full = path.join(ROOT, `data/elections-source/data/elections/ireland-local/${date}/ballyjamesduff.json`);
    const raw = applySourceCheckedFixes(full, JSON.parse(readFileSync(full, 'utf8')));
    const held = (raw.candidates || []).filter((/** @type {any} */ c) => /^P(atrick|\.) (O')?Reilly$/.test(c.name) && c.first_pref !== 505);
    assert.deepEqual(held.map((/** @type {any} */ c) => `${c.name} ${c.first_pref}`).sort(), [...rows].sort(), date);
  }
  const sheet = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/roi-local-counts/1979-06-07/ballyjamesduff.json'), 'utf8'));
  assert.ok(sheet.candidates.some((/** @type {any} */ c) => c.name === 'Patrick Reilly' && c.printedName === 'REILLY, Patrick'), 'the count sheet of 1979 names him as it prints him');
  const lines = (/** @type {string} */ f) => readFileSync(path.join(ROOT, 'data/elections/persons', f), 'utf8').split(/\r?\n/);
  for (const d of ['1955-06-23', '1960-06-29', '1974-06-18', '1979-06-07']) assert.ok(lines('label-blanked-identity-keys.csv').some((l) => l.startsWith(`ireland-local__${d},Ballyjamesduff,Patrick Reilly,${key},`)), d);
  assert.ok(lines('person_id_kept_apart.csv').some((l) => l.startsWith(`ei:9046 ; ie:21341,${key},`)), 'the source id that holds both men');
  assert.ok(lines('person_id_kept_apart.csv').some((l) => l.startsWith(`ie:21822,${key},`)), 'the candidate of 1985 stays apart');
  assert.ok(lines('person_id_confirmed_merges.csv').some((l) => l.startsWith('156572,179980,')), 'one published id');
});

test('James Brown is one man, and the old address 130993 leads to Patrick Reilly (owner, 23 Dec 2026, item 1e)', () => {
  const lines = (/** @type {string} */ f) => readFileSync(path.join(ROOT, 'data/elections/persons', f), 'utf8').split(/\r?\n/);
  assert.ok(lines('person_id_confirmed_merges.csv').some((l) => l.startsWith('10518,103859,James Brown,') && l.includes('item 1e')), 'the Assembly candidate of 1998 joins the Kilroot councillor, with a redirect');
  assert.ok(!lines('person_id_kept_apart.csv').some((l) => l.includes(',10518,James Brown,')), 'no longer kept apart');
  assert.ok(lines('person_id_confirmed_merges.csv').some((l) => l.startsWith('156572,130993,Patrick Reilly,') && l.includes('item 1e')));
  // Every reader of the redirects agrees: the confirmed file, the merge log and the crosswalk.
  assert.ok(lines('person_id_merges.csv').some((l) => l.startsWith('IE-EI-CROSSWALK,156572,130993,')));
  assert.ok(!lines('person_id_merges.csv').some((l) => /^[A-Z-]+,100070,130993,/.test(l)));
  assert.ok(lines('ie-ei-crosswalk.csv').some((l) => l.startsWith('ie:21341,ei:9046,') && l.endsWith(',156572,130993')));
});
