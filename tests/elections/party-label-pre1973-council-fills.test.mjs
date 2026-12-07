// Party labels filled from newspapers for pre-1973 Northern Ireland council candidacies that had
// none (w41-council-parties, owner-approved 4 Dec 2026). Each fill comes from a report that gives
// the label for that candidate at that election (nominations, results, selection meetings or the
// new council's first meeting), never from a name, religion or another round. The file keeps the
// label as printed in Party_As_Printed, reads it as a party-registry label in Party_Name, cites the
// report in source.title and source.urls, and names each fill with its citation in correctionNote.
// A label printed with no settled reading ("Labour", where the Labour party is not named) is kept
// as printed with Party_Name blank. The candidacies held because a reading would retire a published
// person id are not filled. The rows whose labels had no registry entry were filled by
// w41-party-labels (owner approval, 5 Dec 2026; party-label-w41-new-labels.test.mjs, beside this file).
// A pre-1973 council row's identity key is its name and party ("James Blane|UUP"), so each filled
// row is listed in data/elections/persons/label-blanked-identity-keys.csv with the key it had
// before ("James Blane|"): a corrected label is not a new man.
//
//   node --test tests/elections/party-label-pre1973-council-fills.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ELECTIONS = path.join(root, 'data/elections-source/data/elections');
const NOTE = 'w41-council-parties';

/** Every name, short name and alias in the party registry. */
function registryLabels() {
  const registry = JSON.parse(readFileSync(path.join(root, 'data/elections/parties/party_registry.json'), 'utf8'));
  const labels = new Set();
  /** @param {unknown} node */
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return; }
    if (!node || typeof node !== 'object') return;
    const rec = /** @type {Record<string, any>} */ (node);
    if (typeof rec.id === 'string' && typeof rec.name === 'string') {
      labels.add(rec.name);
      if (rec.shortName) labels.add(rec.shortName);
      for (const alias of rec.aliases || []) labels.add(typeof alias === 'string' ? alias : alias.string);
    }
    Object.values(rec).forEach(walk);
  };
  walk(registry);
  return labels;
}

/**
 * One round's candidacies: name, party read, label printed, and the file's correction note.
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
        contest: String(raw.Constituency.countInfo?.Constituency_Name || ''),
        name: String(row.candidateName || ''),
        party: String(row.Party_Name || ''),
        printed: String(row.Party_As_Printed || ''),
        note: String(raw.correctionNote || ''),
        title: String(raw.source?.title || ''),
        urls: /** @type {string[]} */ (raw.source?.urls || [raw.source?.url].filter(Boolean))
      });
    }
  }
  return out;
}

/** [body, date, contest, candidate, party (blank: kept as printed only), printed, citation in source.title, url] */
const FILLED = [
  ['down-county-council', '1924-06-05', 'Gilford', 'James Blane', 'UUP', 'official Unionist', 'Belfast News-Letter, 29 March 1924, p. 4', 'https://irishnewsarchive.com/?a=d&d=BNL19240329.1.4'],
  ['down-county-council', '1924-06-05', 'Gilford', 'Robert Getgood', 'NI Labour', 'Labour', 'Belfast News-Letter, 24 May 1924, p. 8', 'https://irishnewsarchive.com/?a=d&d=BNL19240524.1.8'],
  ['strabane-urban-district-council', '1926', 'West Ward', 'Michael Furey', 'Nationalist Party', 'N.', '', ''],
  ['belfast-county-borough-council', '1929-01-15', 'Falls', "J. M'Mahon", 'Nationalist Party', 'N.', '', ''],
  ['ballymena-borough-council', '1932-01-15', 'Harryville Ward', 'George H. Billis', "Ratepayers' Association", "Ratepayers' Association", '', ''],
  ['banbridge-urban-district-council', '1929-01-15', 'Banbridge', "Robert M'Cracken", "Ratepayers' Association", 'R.A.', '', ''],
  ['newcastle-urban-district-council', '1936-05-15', 'North Ward', 'Robert J. Russell', 'UUP', 'Un.', '', ''],
  ['belfast-county-borough-council', '1914-01-15', 'Shankill', 'William George Turner', 'UUP', 'Belfast Unionist Municipal Association', '', ''],
  ['armagh-rural-district-council', '1946-10-03', 'Richhill', 'Thomas J. Spence', 'Commonwealth Labour Party', 'Com. Lab.', 'Northern Whig, 20 September 1946, p. 3', 'https://www.britishnewspaperarchive.co.uk/viewer/bl/0001542/19460920/059/0003'],
  ['londonderry-county-borough-council-aldermen', '1946-10-16', 'South', 'Patrick Fox', 'Derry Labour Party', 'Londonderry Labour Party', 'Belfast News-Letter, 3 October 1946, p. 6', 'https://irishnewsarchive.com/?a=d&d=BNL19461003.1.6'],
  ['strabane-rural-district-council', '1946-10-03', 'Lislea', 'Robert Andrew Dunn', 'Independent', 'Ind.', 'Derry Journal, 20 September 1946, p. 15', 'https://irishnewsarchive.com/?a=d&d=DYJ19460920.1.15']
];

/** Not filled: [body, date, candidate, why]. */
// H. Golding (Newry 1967), Joseph Annett (South Down RD 1930) and D. M'Clure (Magherafelt RD 1933)
// were held here until w42-ni-pairs confirmed their same-seat joins (owner's research rule, 5 Dec 2026).
const NOT_FILLED = [
  ['belfast-county-borough-council', '1949-11-17', 'William David Purdy', 'printed Labour; Irish Labour stood that year: owner, 7 Dec 2026'],
  ['belfast-county-borough-council', '1968-10-16', 'William Gunning', 'printed Labour; Republican Labour stood that year: owner, 7 Dec 2026'],
  ['ballymena-borough-council', '1936-05-15', 'Thomas Wilson', 'a joint slate, kept as printed: owner, 7 Dec 2026'],
  ['lisburn-borough-council', '1961-05-17', 'Hugh G. Bass', 'Chamber of Commerce not printed against each candidate: owner, 7 Dec 2026'],
// Daniel Finegan (Jonesborough 1908) was held here too; the owner decided on 6 Dec 2026 "Yes, file as
// Nationalist" (printed "N.", Irish News, 29 April 1908, p. 6), keeping his identity key 'Daniel Finegan|'.
  ['newry-no-2-rural-district-council', '1908-05-27', 'James Lockhart', 'held: the 1908-20 member is of Derrywilligan, the 1899-1902 one of Alderside (w41-ni-merges, w42-ni-pairs)']
];

test('the filled candidacies carry the registry label, the printed label and the citation', () => {
  for (const [body, date, contest, name, party, printed, title, url] of FILLED) {
    const rows = round(body, date).filter((r) => r.contest === contest && r.name === name);
    assert.ok(rows.length > 0, `${body} ${date} ${contest}: ${name} is on file`);
    for (const row of rows) {
      assert.equal(row.party, party, `${name}: party`);
      assert.equal(row.printed, printed, `${name}: printed label`);
      assert.ok(row.note.includes(NOTE) && row.note.includes(`${name}, `), `${name}: named in the correction note`);
      if (title) assert.ok(row.title.includes(title), `${name}: ${title} is cited`);
      if (url) assert.ok(row.urls.includes(url), `${name}: ${url} is linked`);
    }
  }
});

test('the held candidacies stay blank', () => {
  for (const [body, date, name, why] of NOT_FILLED) {
    const rows = round(body, date).filter((r) => r.name === name);
    assert.ok(rows.length > 0, `${body} ${date}: ${name} is on file`);
    for (const row of rows) assert.equal(row.party, '', `${name} stays blank (${why})`);
  }
});

/** The (election, constituency, name) rows label-blanked-identity-keys.csv lists. The name is the
 * one the records build gives the row, which may carry a forename the source file's lacks. */
function declaredKeys() {
  const text = readFileSync(path.join(root, 'data/elections/persons/label-blanked-identity-keys.csv'), 'utf8');
  const keys = new Set();
  for (const line of text.split(/\r?\n/).slice(1)) {
    if (!line) continue;
    const cells = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cell); cell = ''; } else cell += ch;
    }
    cells.push(cell);
    keys.add(`${cells[0]}\t${cells[1]}\t${cells[2]}`);
  }
  return keys;
}

test('every fill named in a correction note reads a registry label, is cited and keeps its person', () => {
  const labels = registryLabels();
  const declared = declaredKeys();
  let fills = 0;
  for (const body of readdirSync(ELECTIONS)) {
    if (!body.endsWith('-council') && !body.endsWith('-commissioners') && !body.endsWith('-aldermen')) continue;
    for (const date of readdirSync(path.join(ELECTIONS, body))) {
      if (!/^1[89]\d\d/.test(date) || date >= '1973') continue;
      for (const row of round(body, date)) {
        if (!row.note.includes(NOTE)) continue;
        const named = row.party
          ? row.note.includes(`${row.name}, ${row.party}, printed '${row.printed}' (`)
          : row.note.includes(`${row.name}, printed '${row.printed}' (`);
        if (!named || !row.printed) continue;
        fills += 1;
        if (row.party) {
          assert.ok(labels.has(row.party), `${body} ${date} ${row.name}: '${row.party}' is a registry label`);
          assert.ok(declared.has(`${body}__${date}\t${row.contest}\t${row.name}`) || [...declared].some((k) => k.startsWith(`${body}__${date}\t${row.contest}\t`) && k.endsWith(` ${row.name}`)), `${body} ${date} ${row.name}: the identity key it had is declared`);
        }
        assert.ok(row.title.length > 0, `${body} ${date} ${row.name}: the source is cited`);
      }
    }
  }
  assert.ok(fills >= 400, `the fills are found (${fills})`);
});

// The rows these fills left for want of a registry label, filled by w41-party-labels (owner approval,
// 5 Dec 2026), run with this file in test:elections-unit.
import './party-label-w41-new-labels.test.mjs';
