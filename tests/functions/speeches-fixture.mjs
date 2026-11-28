// A small Seanad speech database in the schema scripts/records/speeches/build-speeches-db.py writes
// (SPEECHES_SEANAD_DB), for the Lawmakers speech-search tests: three sitting days, two debate
// sections each, speeches by three speakers (one with no Civgraph person), one in Irish.
import { DatabaseSync } from 'node:sqlite';
import { facetHash } from '@civgraph/api/handlers/speeches/_query.js';

export const SCHEMA = `
CREATE TABLE speeches (speech_id TEXT NOT NULL, body TEXT NOT NULL, date TEXT NOT NULL, year INTEGER NOT NULL, section INTEGER,
  ord INTEGER NOT NULL, lang TEXT NOT NULL, debate_title TEXT, speaker_name TEXT, speaker_key TEXT, person_id TEXT, ext_id TEXT,
  party TEXT, constituency TEXT, role TEXT, n_words INTEGER, text TEXT NOT NULL, source_url TEXT, facets TEXT NOT NULL);
CREATE TABLE speech_speakers (speaker_key TEXT PRIMARY KEY, name TEXT NOT NULL, person_id TEXT, ext_id TEXT, party TEXT,
  speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_date TEXT, last_date TEXT);
CREATE TABLE speech_parties (party TEXT PRIMARY KEY, speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_date TEXT, last_date TEXT);
CREATE TABLE speech_years (year INTEGER PRIMARY KEY, speeches INTEGER NOT NULL, words INTEGER NOT NULL, first_rowid INTEGER NOT NULL,
  last_rowid INTEGER NOT NULL);
CREATE TABLE speech_stats (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE UNIQUE INDEX speeches_id ON speeches(speech_id);
CREATE INDEX speeches_section ON speeches(date, section, ord);
CREATE VIRTUAL TABLE speeches_fts USING fts5(text, facets, content='speeches', content_rowid='rowid',
  tokenize='unicode61 remove_diacritics 2');`;

const SPEAKERS = [
  { key: 'p101847', name: "Denis O'Donovan", person: 'p101847', party: 'Fianna Fáil', seat: 'Agricultural Panel' },
  { key: 'p108630', name: 'Alice-Mary Higgins', person: 'p108630', party: 'Independent', seat: 'National University of Ireland' },
  { key: 'oireachtas:Frances-Black.S.2016-04-25', name: 'Frances Black', person: null, party: 'Independent', seat: 'Industrial and Commercial Panel' },
];
const TEXTS = [
  'The House will discuss housing and the neutrality of the State.',
  'Permanent neutrality is part of our tradition; housing is a crisis.',
  'I welcome the Minister to the House.',
  'Home rule was debated at length in another place.',
  'Is mór an cheist í an Ghaeilge sa Dáil.',
];

/** The database, in memory, and what it holds. */
export function speechesDb() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const add = db.prepare(`INSERT INTO speeches (rowid, speech_id, body, date, year, section, ord, lang, debate_title, speaker_name, speaker_key,
    person_id, ext_id, party, constituency, role, n_words, text, source_url, facets) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const dates = ['1985-03-01', '2019-05-02', '2026-10-21'];
  let rowid = 0;
  /** @type {Record<number, [number, number, number]>} */
  const years = {};
  for (const date of dates) {
    for (const section of [1, 2]) {
      for (let k = 0; k < 3; k += 1) {
        rowid += 1;
        const sp = /** @type {(typeof SPEAKERS)[number]} */ (SPEAKERS[k]);
        const ord = (section - 1) * 3 + k + 1;
        const ga = rowid % 9 === 0;
        const text = /** @type {string} */ (TEXTS[ga ? 4 : (rowid % 4)]);
        const lang = ga ? 'ga' : 'en';
        const id = `seanad/${date}/spk_${ord}${ga ? '#ga' : ''}`;
        add.run(rowid, id, 'seanad', date, Number(date.slice(0, 4)), section, ord, lang, section === 1 ? 'Order of Business' : 'Neutrality: Motion',
          sp.name, sp.key, sp.person, sp.person ? null : sp.key, sp.party, sp.seat, null, text.split(' ').length, text,
          `https://www.oireachtas.ie/en/debates/debate/seanad/${date}/${section}/`, `k${facetHash(sp.key)} p${facetHash(sp.party)} l${lang}`);
        const y = Number(date.slice(0, 4));
        const was = years[y] || [0, rowid, rowid];
        years[y] = [was[0] + 1, was[1], rowid];
      }
    }
  }
  const sp = db.prepare('INSERT INTO speech_speakers VALUES (?,?,?,?,?,?,?,?,?)');
  for (const s of SPEAKERS) sp.run(s.key, s.name, s.person, s.person ? null : s.key, s.party, 6, 60, dates[0], dates[2]);
  db.prepare('INSERT INTO speech_parties VALUES (?,?,?,?,?)').run('Fianna Fáil', 6, 60, dates[0], dates[2]);
  db.prepare('INSERT INTO speech_parties VALUES (?,?,?,?,?)').run('Independent', 12, 120, dates[0], dates[2]);
  const yr = db.prepare('INSERT INTO speech_years VALUES (?,?,?,?,?)');
  for (const [y, [n, first, last]] of Object.entries(years)) yr.run(Number(y), n, n * 10, first, last);
  const st = db.prepare('INSERT INTO speech_stats VALUES (?,?)');
  for (const [k, v] of Object.entries({ body: 'seanad', first: dates[0], last: dates[2], speeches: String(rowid), words: String(rowid * 10), built: '2026-11-28' })) st.run(k, v);
  db.exec("INSERT INTO speeches_fts(speeches_fts) VALUES('rebuild')");
  return db;
}
