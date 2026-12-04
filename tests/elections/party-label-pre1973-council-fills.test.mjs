// Party labels filled from newspapers for pre-1973 Northern Ireland council candidacies that had
// none (w41-council-parties, owner-approved 4 Dec 2026). Each fill comes from a report that gives
// the label for that candidate at that election (nominations, results, selection meetings or the
// new council's first meeting), never from a name, religion or another round. The file keeps the
// label as printed in Party_As_Printed, reads it as a party-registry label in Party_Name, cites the
// report in source.title and source.urls, and names each fill with its citation in correctionNote.
// A label printed with no settled reading ("Labour", where the Labour party is not named) is kept
// as printed with Party_Name blank. Labels with no registry entry wait for the owner and are not
// filled, nor are the candidacies held because a reading would retire a published person id.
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
  ['down-county-council', '1924-06-05', 'Gilford', 'Robert Getgood', '', 'Labour', 'Belfast News-Letter, 24 May 1924, p. 8', 'https://irishnewsarchive.com/?a=d&d=BNL19240524.1.8'],
  ['strabane-urban-district-council', '1926', 'West Ward', 'Michael Furey', 'Nationalist Party', 'N.', '', ''],
  ['belfast-county-borough-council', '1929-01-15', 'Victoria', 'Charles E. Bourke', 'UUP', 'U.', '', ''],
  ['ballymena-borough-council', '1932-01-15', 'Harryville Ward', 'George H. Billis', "Ratepayers' Association", "Ratepayers' Association", '', ''],
  ['banbridge-urban-district-council', '1929-01-15', 'Banbridge', "Robert M'Cracken", "Ratepayers' Association", 'R.A.', '', ''],
  ['newcastle-urban-district-council', '1936-05-15', 'North Ward', 'Robert J. Russell', 'UUP', 'Un.', '', ''],
  ['belfast-county-borough-council', '1914-01-15', 'Shankill', 'William George Turner', 'UUP', 'Belfast Unionist Municipal Association', '', '']
];

/** Not filled: [body, date, candidate, why]. */
const NOT_FILLED = [
  ['omagh-rural-district-council', '1930-06-04', "Daniel M'Crea", 'held: the same-seat join would retire published id 144904'],
  ['newry-urban-district-council', '1967-05-17', 'H. Golding', 'held: the same-seat join would retire published id 143306'],
  ['south-down-rural-district-council', '1930-05-30', 'Joseph Annett', 'held: the same-seat join would retire published id 146402'],
  ['magherafelt-rural-district-council', '1933-06-02', "D. M'Clure", 'held: the same-seat join would retire published id 150756'],
  ['ballymena-borough-council', '1929-01-15', 'William Aiken', "the label 'ex-Service' has no registry entry"],
  ['ballymena-borough-council', '1923-01-15', 'John A. Woodside', 'the Chamber of Commerce has no registry entry'],
  ['newry-no-2-rural-district-council', '1905-05-25', 'P. Rice', 'the United Irish League has no registry entry']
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

test('the held and unregistered candidacies stay blank', () => {
  for (const [body, date, name, why] of NOT_FILLED) {
    const rows = round(body, date).filter((r) => r.name === name);
    assert.ok(rows.length > 0, `${body} ${date}: ${name} is on file`);
    for (const row of rows) assert.equal(row.party, '', `${name} stays blank (${why})`);
  }
});

test('every fill named in a correction note reads a registry label and is cited', () => {
  const labels = registryLabels();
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
        if (row.party) assert.ok(labels.has(row.party), `${body} ${date} ${row.name}: '${row.party}' is a registry label`);
        assert.ok(row.title.length > 0, `${body} ${date} ${row.name}: the source is cited`);
      }
    }
  }
  assert.ok(fills >= 400, `the fills are found (${fills})`);
});
