// @ts-check
/**
 * Notes written from the owner's approved patterns (24 Dec 2026: "I approve the patterns and
 * tables."). A note under a map or on a book's source is a list of parts, each a pattern filled
 * with facts: facts recorded with the note (data/owner-wording.json, an item's `parts`), or read
 * from the census table the statistic draws (`from: 'table'`: the year, the rows that share one
 * figure, the rows no map draws, the areas measured from the map). The patterns' words are keyed
 * in data/i18n/strings/patterns.txt (notes.pattern.*); their sign-off is in the register
 * (packages/core/src/owner-wording.mjs). Pure: the caller reads the files. Unit test
 * owner-notes.test.mjs.
 */

/**
 * @typedef {string | number | boolean | string[]} FactValue
 * @typedef {{ pattern: string, from?: 'table', facts?: Record<string, FactValue> }} NotePart
 * @typedef {{ year: number, measured: string[], shared: string[], sharedAdded: string[], tableOnly: string[] }} TableFacts
 *   what a census table of divisions says that its map cannot show (censusTableFacts)
 * @typedef {Record<string, string>} CensusRow  a row of a derived census table, by column
 */

/** The key of a pattern's words in data/i18n/strings/patterns.txt: A is notes.pattern.a, D.tail notes.pattern.d_tail. @param {string} id */
export const patternKey = (id) => `notes.pattern.${id.toLowerCase().replace('.', '_')}`;

/**
 * A list as the notes write it: "A", "A and B", "A, B and C".
 * @param {readonly string[]} items
 */
export function listWords(items) {
  if (items.length <= 1) return items[0] || '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/**
 * A pattern's words with its facts put in: {name} for each fact, a list written as listWords.
 * Null when a placeholder has no fact.
 * @param {string} words
 * @param {Record<string, FactValue>} facts
 * @returns {string | null}
 */
export function fillPattern(words, facts) {
  let missing = false;
  const text = words.replace(/\{(\w+)\}/g, (_, name) => {
    const value = facts[name];
    if (value === undefined || value === '' || (Array.isArray(value) && !value.length)) { missing = true; return ''; }
    return Array.isArray(value) ? listWords(value) : String(value);
  });
  return missing ? null : text;
}

/** A town's name as the notes give it: its district without "Urban District". @param {string} district */
const townOf = (district) => district.replace(/ Urban District$/, '');

/**
 * What a derived census table of divisions (data/census/derived/roi-<year>-ded.csv) says that its
 * map cannot show: the census year (the latest Population_ column); the towns whose areas are
 * measured from the map (Area_from other than Census); the towns two or more of whose divisions
 * share one row (a row named for one numbered division and the areas added to it is not counted:
 * the note's "areas added" sentence covers it; nor is one division the map draws in two parts, whose
 * rows keep its printed name: our label for several divisions says "together"); the towns whose added areas share one row ("Parts
 * of ..."); and the towns with a row no map draws (no fid_ column). Lists are sorted; tableOnly
 * keeps one name a row, so its length is the number of such rows.
 * @param {readonly CensusRow[]} rows
 * @returns {TableFacts}
 */
export function censusTableFacts(rows) {
  const columns = Object.keys(rows[0] || {});
  const year = Math.max(...columns.map((c) => /^Population_(\d{4})$/.exec(c)?.[1]).filter(Boolean).map(Number));
  const drawn = columns.filter((c) => c.startsWith('fid_'));
  /** @type {Map<string, { district: string, n: number }>} */
  const byRow = new Map();
  for (const row of rows) {
    const key = `${row['Geography']}\u0000${row['District']}`;
    const seen = byRow.get(key);
    if (seen) seen.n += 1;
    else byRow.set(key, { district: String(row['District'] || ''), n: 1 });
  }
  const shared = new Set(); const sharedAdded = new Set();
  for (const [key, { district, n }] of byRow) {
    if (n < 2) continue;
    const geography = key.split('\u0000')[0] || '';
    if (!/\btogether$/.test(geography)) continue;
    if (/^Parts of /.test(geography)) sharedAdded.add(townOf(district));
    else if (!/\bNo \d+\b/.test(geography) || /\bNos\b|all divisions/.test(geography)) shared.add(townOf(district));
  }
  const sorted = (/** @type {Iterable<string>} */ s) => [...s].sort((a, b) => a.localeCompare(b, 'en'));
  return {
    year,
    measured: sorted(new Set(rows.filter((r) => r['Area_from'] && r['Area_from'] !== 'Census').map((r) => townOf(String(r['District']))))),
    shared: sorted(shared),
    sharedAdded: sorted(sharedAdded),
    tableOnly: sorted(rows.filter((r) => !drawn.some((c) => r[c])).map((r) => townOf(String(r['District'])))),
  };
}

/**
 * A part's pattern and facts once the table's facts are in: the form it takes (D with added
 * areas is D.tail, E for one row is E.one), or null when the table gives it nothing to say.
 * @param {NotePart} part
 * @param {TableFacts | null} table  the census table of the statistic, for a part `from: 'table'`
 * @returns {{ pattern: string, facts: Record<string, FactValue> } | null}
 */
export function resolvePart(part, table) {
  const facts = { ...(part.facts || {}) };
  if (part.from !== 'table') return { pattern: part.pattern, facts };
  if (!table) return null;
  const towns = [...new Set(table.tableOnly)];
  switch (part.pattern) {
    case 'A': case 'L': return { pattern: part.pattern, facts: { ...facts, year: table.year } };
    case 'B': return table.measured.length ? { pattern: 'B', facts: { ...facts, town: table.measured } } : null;
    case 'D':
      if (!table.shared.length) return null;
      return table.sharedAdded.length ? { pattern: 'D.tail', facts: { ...facts, towns: table.shared, tail: table.sharedAdded } } : { pattern: 'D', facts: { ...facts, towns: table.shared } };
    case 'E':
      if (!towns.length) return null;
      return { pattern: table.tableOnly.length > 1 ? 'E' : 'E.one', facts: { ...facts, towns } };
    default: return null;
  }
}

/**
 * A note's text from its parts: each part's pattern filled, in order, joined by a space; with the
 * patterns it used. A part with no words for its pattern, or a fact missing, is a problem.
 * @param {readonly NotePart[]} parts
 * @param {(pattern: string) => string | null} words  a pattern's words, or null when it has none
 * @param {TableFacts | null} table
 * @returns {{ text: string, used: string[], problems: string[] }}
 */
export function composeNote(parts, words, table) {
  /** @type {string[]} */ const sentences = [];
  /** @type {string[]} */ const used = [];
  /** @type {string[]} */ const problems = [];
  for (const part of parts) {
    if (part.from === 'table' && !table) { problems.push(`pattern ${part.pattern}: no census table to read`); continue; }
    const resolved = resolvePart(part, table);
    if (!resolved) continue;
    const text = words(resolved.pattern);
    if (text === null) { problems.push(`pattern ${resolved.pattern} is not an approved pattern`); continue; }
    const filled = fillPattern(text, resolved.facts);
    if (filled === null) { problems.push(`pattern ${resolved.pattern}: a fact is missing`); continue; }
    sentences.push(filled);
    used.push(resolved.pattern);
  }
  return { text: sentences.join(' '), used, problems };
}
