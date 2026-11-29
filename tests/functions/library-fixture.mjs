// A small combined libraries catalogue in the schema scripts/records/library/build_app_db.py writes (LIBRARY_DB),
// made from the same schema files (library-schema.sql, library-fts.sql), for the libraries endpoints' tests:
// three libraries (qub, galway, ul), 30 works, every third held by two libraries and every fifth by all three.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_DIR = new URL('../../scripts/records/library/', import.meta.url);
export const SCHEMA = readFileSync(new URL('library-schema.sql', SCHEMA_DIR), 'utf8');
export const FTS = readFileSync(new URL('library-fts.sql', SCHEMA_DIR), 'utf8');

export const LIBRARIES = [
  { id: 'qub', name: 'Queen’s University Belfast', short: 'QUB', library: 'Queen’s University Belfast Library', suffix: '8046', credit: 'QUB credit line.' },
  { id: 'galway', name: 'University of Galway', short: 'Galway', library: 'University of Galway Library', suffix: '1234', credit: 'Galway credit line.' },
  { id: 'ul', name: 'University of Limerick', short: 'UL', library: 'Glucksman Library, University of Limerick', suffix: '3496', credit: 'UL credit line.' },
];
const TITLES = ['Belfast elections', 'Home rule debates', 'Townlands of Down', 'Census of Ireland', 'Poor law unions'];
const TAGS = ['C', 'BG', 'E', 'F', 'D'];
const FORMATS = ['Book', 'Book', 'Map', 'Journal or series', 'Book'];

/** The MMS ID of work `w` at a library. @param {number} w @param {{ suffix: string }} lib */
export const mmsOf = (w, lib) => `99${String(1000000 + w)}0${lib.suffix}`;

/** The libraries holding work `w`. @param {number} w */
export const holdersOf = (w) => (w % 5 === 0 ? LIBRARIES : w % 3 === 0 ? [LIBRARIES[0], LIBRARIES[2]] : [LIBRARIES[w % 2 ? 1 : 0]]).filter(Boolean);

/** The catalogue, in memory. */
export function catalogue() {
  const db = new DatabaseSync(':memory:');
  db.exec(SCHEMA);
  const src = db.prepare('INSERT INTO lib_source (id, position, name, short, library, catalogue_url, snapshot, credit, records, catalogue_total) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const rec = db.prepare(`INSERT INTO lib_rec (source, mms_id, work, title, author, imprint, year, date_text, format, language, shelf, subjects, scope,
    tags, scope_reason, scope_method, detail, holding_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const work = db.prepare('INSERT INTO lib_work (rowid, work_key, sources, n_sources, sort_title, year, format, tags, title, author, subjects, notes, facets) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
  /** @type {Record<string, number>} */
  const stats = { records: 0, works: 0, 'works:multi': 0 };
  for (let w = 1; w <= 30; w += 1) {
    const holders = /** @type {typeof LIBRARIES} */ (holdersOf(w));
    const k = w % 5;
    const title = `${TITLES[k]} ${w}`;
    const tags = TAGS[k] ?? '';
    for (const lib of holders) {
      const detail = JSON.stringify({ extent: '120 p.', notes: [`A ${lib.short} note`], holdings: [{ library: `${lib.short} Main`, location: 'Stacks', call: `JN ${w}` }], oclc: w % 2 ? ['(OCoLC)123'] : [] });
      // each library catalogues the work in its own words: the title's end differs
      rec.run(lib.id, mmsOf(w, lib), w, `${title} : ${lib.short} edition`, `Author ${w}`, `Belfast : Press, ${1850 + w}`, 1850 + w, `${1850 + w}.`,
        FORMATS[k] ?? 'Book', 'English', `SH ${w}`, 'Elections--Ireland', 1, tags, 'Irish subject', 'rules', detail,
        `https://example.org/${lib.id}/${mmsOf(w, lib)}`);
      stats.records = (stats.records ?? 0) + 1;
      stats[`records:${lib.id}`] = (stats[`records:${lib.id}`] ?? 0) + 1;
      stats[`works:${lib.id}`] = (stats[`works:${lib.id}`] ?? 0) + 1;
    }
    const facets = ['scopein', ...holders.map((l) => `src${l.id}`), ...tags.split('').map((t) => `tag${t.toLowerCase()}`)].join(' ');
    work.run(w, `work:${w}`, holders.map((l) => l.id).join(' '), holders.length, `${title} : ${holders[0]?.short} edition`, 1850 + w,
      FORMATS[k] ?? 'Book', tags, holders.map((l) => `${title} : ${l.short} edition`).join(' | '), `Author ${w}`, 'Elections--Ireland',
      holders.map((l) => `A ${l.short} note`).join(' | '), facets);
    stats.works = (stats.works ?? 0) + 1;
    if (holders.length > 1) stats['works:multi'] = (stats['works:multi'] ?? 0) + 1;
    for (const t of tags) stats[`tag:${t}`] = (stats[`tag:${t}`] ?? 0) + 1;
  }
  LIBRARIES.forEach((l, i) => src.run(l.id, i + 1, l.name, l.short, l.library, `https://example.org/${l.id}/`, 'Nov 2026', l.credit, stats[`records:${l.id}`] ?? 0, 1000 * (i + 1)));
  const st = db.prepare('INSERT INTO lib_stats VALUES (?, ?)');
  for (const [key, n] of Object.entries(stats)) st.run(key, n);
  db.exec(FTS);
  return db;
}
