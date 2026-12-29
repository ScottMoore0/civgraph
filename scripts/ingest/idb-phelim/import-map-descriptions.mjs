#!/usr/bin/env node
/**
 * Imports Phelim Birch's per-map descriptions and source lists, word for word, from his
 * descriptions document exported as Word, into data/catalogue/descriptions.json: `maps`, keyed by
 * map id, and the source lists under a row heading as its row's `sources` (owner, 10 Dec 2026:
 * "Yes, please proceed").
 *
 *   node scripts/ingest/idb-phelim/import-map-descriptions.mjs --docx <file.docx> [--write [--rows-only]] [--report <dir>]
 *     [--from "<row heading>" --to "<row heading>"]
 *
 * Without --write it only reports. --report writes the import's account into <dir>: what was taken,
 * what was left out and why (map-descriptions-import.json, and unmatched.tsv for the owner).
 *
 * What is left out, never rewritten: anything red (his note: "Anything in red is AI-written and is
 * to be rewritten manually"), a whole map's text if any of it is red; the texts under a row whose
 * description another author wrote (the rows credited to Scott Moore), until the owner says whose
 * they are; placeholders ("(To be written by Scott)"); headings that match no map, or more than one,
 * or that two headings share (matcher: map-description-match.mjs). A heading the matcher's rules
 * cannot place may be resolved by hand, with how, in data/intake/phelim-description-heading-matches.json.
 * That list is used only while its `apply` is true: until then (owner, 18 Dec 2026: the hand matches
 * wait for Phelim's confirmation by email) the headings it resolves are left out and listed as
 * awaiting confirmation, even where a map has since taken the heading's words as its name and the
 * rules would now place it. To switch them on, set `apply` to true and run the import again.
 * The import replaces what an earlier run wrote (`maps`, rows' `sources`), so a later export of the
 * document re-imports cleanly. With --rows-only it writes the rows' texts and sources alone and
 * leaves every map's text as it stands.
 *
 * A source number his document leaves empty and one of his comments answers is filled from
 * data/intake/phelim-source-credits.json (source-credits.mjs). The links he asked for in his comments
 * come from data/intake/phelim-description-links.json (source-links.mjs).
 *
 * --from and --to import only the rows between two of their row headings (both included), so one section
 * can be taken when they have finished it and the rest later (owner, 23 Dec 2026: Historic Geographies and
 * Government & Administration). Everything outside them stays as it is; the whole document is still
 * read, so that names and headings resolve as in a whole import. A map whose heading has gone from
 * those rows keeps its text and is reported (`gone`).
 *
 * Their details lists ("Creator: ...", "Licence: ..."; Dec 2026) go with the map they describe
 * (`details`), and a category's own list with its row, each value as they wrote it. A source list or
 * details list for one version of a map ("Sources (Fingal):") carries that version's map (`map`), from
 * the hand list's `groups`; one that names none belongs to its heading's map.
 *
 * A row's own text (rows[id].text) is his text under the row heading, less the lines that only give a
 * link, word for word (w59, 18 Dec 2026: his edits since 8 Dec). Where his document says the row needs
 * none ("(Redundant category, no description needed)") or has nothing under the row heading, the row's
 * text is removed (owner, 18 Dec 2026: his decision about his own text). A row keeps the text it has
 * where his document has "(To be written by Scott)", where any of it is red, and where another author
 * wrote the row's text.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { catalogueRows, docxParagraphs, hasContent, isLinkLine, isNote, isPlaceholder, isRedundantNote, plain } from './descriptions-docx.mjs';
import { withCredits } from './source-credits.mjs';
import { withLinks } from './source-links.mjs';
import { byAnother, closestMap, keepDetails, keepParagraph, keepSources, mapNamedBy, versionOf, withVersions, matchByHand, matchMap, matchRows, rowMaps, rowNameIndex, squash } from './map-description-match.mjs';

/** @typedef {import('./descriptions-docx.mjs').DocRow} DocRow */
/** @typedef {import('./descriptions-docx.mjs').DocMap} DocMap */
/** @typedef {import('./map-description-match.mjs').CatalogueLike} CatalogueLike */
/** @typedef {import('./map-description-match.mjs').KeptGroup} KeptGroup */
/**
 * A map's description as descriptions.json keeps it.
 * @typedef {{ row: string, heading: string, text: (string | import('./descriptions-docx.mjs').Segment[])[], sources?: KeptGroup[], details?: import('./map-description-match.mjs').KeptDetails[] }} MapDescription
 */

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const DOCX = opt('--docx');
const REPORT = opt('--report');
const WRITE = args.includes('--write');
const ROWS_ONLY = args.includes('--rows-only');
const FROM = opt('--from');
const TO = opt('--to');
if (!DOCX) { console.error('usage: import-map-descriptions.mjs --docx <file.docx> [--write [--rows-only]] [--report <dir>]'); process.exit(2); }

const ROOT = process.cwd();
const DESCRIPTIONS = path.join(ROOT, 'data/catalogue/descriptions.json');
const HAND = path.join(ROOT, 'data/intake/phelim-description-heading-matches.json');
const CREDITS = path.join(ROOT, 'data/intake/phelim-source-credits.json');
/** The links he asked for in his comments (source-links.mjs). */
const LINKS = path.join(ROOT, 'data/intake/phelim-description-links.json');

/**
 * The named files of a .docx (a zip), inflated.
 * @param {Buffer} buf @param {string[]} names
 * @returns {Map<string, string>}
 */
function readZipTexts(buf, names) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  /** @type {Map<string, string>} */
  const out = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) throw new Error('bad zip directory');
    const method = buf.readUInt16LE(pos + 10);
    const size = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const local = buf.readUInt32LE(pos + 42);
    const name = buf.toString('utf8', pos + 46, pos + 46 + nameLen);
    if (names.includes(name)) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      out.set(name, (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8'));
    }
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const docxBytes = readFileSync(DOCX);
const sha256 = createHash('sha256').update(docxBytes).digest('hex');
const files = readZipTexts(docxBytes, ['word/document.xml', 'word/_rels/document.xml.rels']);
const paragraphs = docxParagraphs(files.get('word/document.xml') || '', files.get('word/_rels/document.xml.rels') || '');

// The catalogue part: from the first row (Provinces; Townlands until 21 Dec 2026) to "Handy references", the note before the
// elections (and, should that note go, the first general election).
const rows = catalogueRows(paragraphs, {
  first: paragraphs.some((p) => p.style === 'Heading3' && plain(p.runs).trim() === 'Provinces') ? 'Provinces' : 'Townlands',
  stop: (p) => plain(p.runs).trim() === 'Handy references' || (p.style === 'Heading3' && /general election$/.test(plain(p.runs).trim())),
});

/** Row headings his document has with a slip in them, by the hand list (`headingSlips`). */
for (const slip of JSON.parse(readFileSync(HAND, 'utf8')).headingSlips || []) for (const row of rows) if (row.heading === slip.heading) row.heading = slip.row;

// The rows this run imports: all, or those from --from to --to.
const headings = rows.map((r) => r.heading);
const [first, last] = [FROM ? headings.indexOf(FROM) : 0, TO ? headings.indexOf(TO) : rows.length - 1];
if (first < 0 || last < first) { console.error(`--from "${FROM}" and --to "${TO}" are not two row headings of the document, in order`); process.exit(2); }
const chosen = new Set(rows.slice(first, last + 1));
const partial = chosen.size < rows.length;

/** @type {CatalogueLike} */
const catalogue = JSON.parse(readFileSync(path.join(ROOT, 'data/catalogue/catalogue.json'), 'utf8'));
const descriptionsText = readFileSync(DESCRIPTIONS, 'utf8');
/** @type {{ author?: string, rows: Record<string, { text: string[], by?: string, sources?: KeptGroup[], details?: import('./map-description-match.mjs').KeptDetails[] }>, maps?: Record<string, MapDescription>, elections?: unknown, [k: string]: unknown }} */
const descriptions = JSON.parse(descriptionsText);
const author = String(descriptions.author || '').trim();
/** @type {{ apply?: boolean, rowNames?: { name: string, row: string }[], matches: { row: string, heading: string, nth?: number, id: string, how: string }[], rows?: { row: string, id: string, how: string }[], rowTextsHeld?: { rows: string[], why: string }, mapTextsTheirs?: { rows: string[], why: string }, groups?: import('./map-description-match.mjs').VersionGroup[] }} */
const hand = JSON.parse(readFileSync(HAND, 'utf8'));
/** Whether the hand list's matches are imported, or wait for Phelim's confirmation (its `apply`). */
const handApplied = hand.apply === true;

const rowMatches = matchRows(rows, catalogue, descriptions, handApplied ? hand.rows : []);
/** Rows of his document whose own text waits (the hand list's `rowTextsHeld`): their maps' texts do not. */
const heldText = new Set(hand.rowTextsHeld?.rows || []);
const names = rowNameIndex(rowMatches, catalogue, hand.rowNames);
/** The maps by the name their details lists give each ("Administrative Counties (Éire), 1942"), which their sources use. @type {Map<string, string>} */
const listNames = new Map();
const named = (/** @type {string} */ text) => mapNamedBy(text, names, catalogue) || listNames.get(squash(text)) || null;

/** A row whose description another author wrote: its maps' texts wait for the owner's word, unless
 * their details list for the map says whose its description is ("Description: Phelim Birch"). */
const heldRow = (/** @type {string | null} */ id) => !!id && byAnother(descriptions.rows[id], author);
/** Rows of another author whose maps' texts and sources are his all the same (the hand list's `mapTextsTheirs`; owner, 26 Dec 2026). */
const mapsTheirs = new Set(hand.mapTextsTheirs?.rows || []);
const heldMaps = (/** @type {string | null} */ id) => heldRow(id) && !mapsTheirs.has(String(id));

/** Who their details lists say wrote the description above them. @param {{ details: import('./descriptions-docx.mjs').DetailList[] }} body */
const writerOf = (body) => body.details.map((d) => d.fields.find((f) => f.name === 'description')).map((f) => (f ? plain(f.segments).trim() : '')).find(Boolean) || '';

/** @type {Record<string, MapDescription>} */
const maps = {};
/** @type {Map<string, DocMap[]>} */
const claims = new Map();
/** @type {Map<DocMap, { row: DocRow, id: string }>} */
const taken = new Map();
/** @type {Record<string, KeptGroup[]>} */
const rowSources = {};
/** @type {Record<string, import('./map-description-match.mjs').KeptDetails[]>} */
const rowDetails = {};
/** The sources under a row of one map that has no description on the site: that map's; with its text, where the site has no such row to show it. @type {{ row: DocRow, id: string, rowId: string, text?: boolean }[]} */
const soleMapSources = [];
const account = {
  document: { file: path.basename(DOCX), sha256, rows: rows.length, maps: rows.reduce((n, r) => n + r.maps.length, 0) },
  /** @type {{ row: string, heading: string, why: string, candidates: string[], closest?: string }[]} */
  unmatched: [],
  /** @type {{ row: string, heading: string, colours: string[] }[]} */
  red: [],
  /** @type {{ row: string, rowId: string, by: string, heading: string, id: string | null }[]} */
  held: [],
  /** @type {{ row: string, heading: string }[]} */
  empty: [],
  /** @type {{ row: string, heading: string, text: string }[]} */
  placeholders: [],
  /** @type {{ row: string, heading: string, empty: string[] }[]} */
  emptyNumbers: [],
  /** @type {{ row: string, heading: string, text: string, map: string }[]} */
  linked: [],
  /** @type {{ row: string, heading: string, text: string }[]} */
  unlinked: [],
  /** @type {{ row: string, heading: string, text: string }[]} */
  trailing: [],
  /** @type {{ row: string, id: string | null, how: string, why?: string, candidates: string[] }[]} */
  rows: [],
  /** @type {{ row: string, rowId: string, why: string }[]} */
  rowSourcesLeft: [],
  /** @type {{ row: string, heading: string, id: string, rowId: string, how: string }[]} */
  imported: [],
  /** @type {{ row: string, rowId: string, before: string[] | null, after: string[] }[]} */
  rowTexts: [],
  /** @type {{ row: string, rowId: string, why: string, document: string[] }[]} */
  rowTextsKept: [],
  /** @type {{ row: string, rowId: string, text: string }[]} */
  rowLinkLines: [],
  /** @type {{ row: string, rowId: string, why: string, removed: string[] }[]} */
  rowTextsRemoved: [],
  /** Headings the hand list resolves, left out while it is not applied. @type {{ row: string, heading: string, id: string, rowId: string, how: string }[]} */
  awaitingConfirmation: [],
  /** Maps with a text on the site whose heading is no longer in the rows this run read; they keep it. @type {{ id: string, row: string, heading: string }[]} */
  gone: [],
};
/** Row texts this run sets, by row id. @type {Record<string, string[]>} */
const rowTexts = {};
/** Rows whose text this run removes. @type {Set<string>} */
const rowTextsRemoved = new Set();

for (const row of rows) {
  if (!chosen.has(row)) continue;
  const rm = /** @type {import('./map-description-match.mjs').RowMatch} */ (rowMatches.get(row));
  account.rows.push({ row: row.heading, id: rm.id, how: rm.how, ...(rm.why ? { why: rm.why } : {}), candidates: rm.candidates });
  // The row's own text, less the lines that only give a link.
  if (rm.id) {
    const words = row.paragraphs.filter((p) => !isLinkLine(p)).map((p) => plain(p).trim()).filter(Boolean);
    for (const p of row.paragraphs) if (isLinkLine(p)) account.rowLinkLines.push({ row: row.heading, rowId: rm.id, text: plain(p).trim() });
    const before = descriptions.rows[rm.id]?.text || null;
    const rowId = rm.id;
    const kept = (/** @type {string} */ why) => { if (words.length || before) account.rowTextsKept.push({ row: row.heading, rowId, why, document: words }); };
    const removed = (/** @type {string} */ why) => { if (!before) return kept(why); rowTextsRemoved.add(rowId); account.rowTextsRemoved.push({ row: row.heading, rowId, why, removed: before }); };
    if (heldRow(rm.id)) kept(`row described by ${descriptions.rows[rm.id]?.by}`);
    else if (row.red.length) kept(`red (${row.red.join(', ')})`);
    else if (heldText.has(row.heading)) kept(String(hand.rowTextsHeld?.why));
    else if (!words.length) removed('no text under the heading in his document');
    else if (words.every(isRedundantNote)) removed(`his note: ${words.join(' ')}`);
    else if (words.some(isNote)) kept(`his note: ${words.filter(isNote).join(' ')}`);
    else if (JSON.stringify(words) !== JSON.stringify(before)) { rowTexts[rm.id] = words; account.rowTexts.push({ row: row.heading, rowId: rm.id, before, after: words }); }
  }
  // The row's own source lists (its text is on the site already, rows).
  if (row.sources.some((g) => g.items.length)) {
    const sole = !rm.id && !row.maps.length && handApplied ? matchByHand(row.heading, '', hand.matches, catalogue) : null;
    if (sole?.id) soleMapSources.push({ row, id: sole.id, rowId: sole.rowId || '', text: !row.red.length && !heldText.has(row.heading) });
    else if (!rm.id) account.rowSourcesLeft.push({ row: row.heading, rowId: '', why: rm.why || 'row not matched' });
    else if (row.red.length) account.rowSourcesLeft.push({ row: row.heading, rowId: rm.id, why: `red (${row.red.join(', ')})` });
    else if (heldMaps(rm.id) && writerOf(row) !== descriptions.rows[rm.id]?.by) account.rowSourcesLeft.push({ row: row.heading, rowId: rm.id, why: `row described by ${descriptions.rows[rm.id]?.by}: credit to be settled` });
    else if (!descriptions.rows[rm.id]) {
      // A row of one map with no description on the site: its sources are that map's.
      const s = catalogue.series.find((x) => x.id === rm.id);
      const only = s && rowMaps(s).length === 1 ? /** @type {import('./map-description-match.mjs').CatalogueMember} */ (rowMaps(s)[0]) : null;
      if (only && !row.maps.length) soleMapSources.push({ row, id: only.id, rowId: rm.id });
      else account.rowSourcesLeft.push({ row: row.heading, rowId: rm.id, why: 'the row has no description on the site to carry them, and is not a row of one map' });
    } else {
      const kept = keepSources(row.sources, named);
      rowSources[rm.id] = kept.groups;
      for (const l of kept.linked) account.linked.push({ row: row.heading, heading: '', ...l });
      for (const u of kept.unlinked) account.unlinked.push({ row: row.heading, heading: '', text: u });
    }
  }
  // The row's details lists: the category's own, or (a row whose maps have no headings) its maps'.
  if (rm.id && row.details.length) rowDetails[rm.id] = keepDetails(row.details);
  /** How often each heading has stood in the row so far. @type {Map<string, number>} */
  const seen = new Map();
  for (const dm of row.maps) {
    const nth = (seen.get(dm.heading) || 0) + 1;
    seen.set(dm.heading, nth);
    const where = { row: row.heading, heading: dm.heading };
    for (const g of dm.sources) if (g.empty.length) account.emptyNumbers.push({ ...where, empty: g.empty.map((n) => `${g.label ? `(${g.label}) ` : ''}[${n}]`) });
    for (const t of dm.trailing) account.trailing.push({ ...where, text: plain(t) });
    if (isPlaceholder(dm)) { account.placeholders.push({ ...where, text: dm.paragraphs.map(plain).join(' ') }); continue; }
    if (!hasContent(dm)) { account.empty.push(where); continue; }
    const series = rm.id ? catalogue.series.find((s) => s.id === rm.id) : null;
    // A heading under a row that matched none is matched nowhere (matchRows has tried its maps).
    /** @type {import('./map-description-match.mjs').MapMatch} */
    let mm = series ? matchMap(dm.heading, series, catalogue.maps) : { id: null, how: '', candidates: [], why: '' };
    let rowId = series ? series.id : '';
    /** A match by hand while the hand list is not applied. @type {{ id: string, rowId: string, how: string } | null} */
    let awaiting = null;
    const byHand = matchByHand(row.heading, dm.heading, hand.matches, catalogue, nth);
    if (!mm.id || !handApplied || byHand.nth) {
      if (byHand.id && handApplied) { mm = byHand; rowId = byHand.rowId || rowId; }
      else if (byHand.id) awaiting = { id: byHand.id, rowId: byHand.rowId || rowId, how: byHand.how };
    }
    if (heldMaps(rm.id) && !(writerOf(dm) === author || (writerOf(dm) === 'N/A' && !dm.paragraphs.length))) { account.held.push({ ...where, rowId, by: String(descriptions.rows[rowId]?.by), id: mm.id || null }); continue; }
    if (dm.red.length) { account.red.push({ ...where, colours: dm.red }); continue; }
    if (awaiting) { account.awaitingConfirmation.push({ ...where, ...awaiting }); continue; }
    if (!mm.id) {
      const pool = series ? rowMaps(series).map((m) => `${m.id} (${m.label})`) : [];
      const near = series ? closestMap(dm.heading, series, catalogue.maps) : null;
      account.unmatched.push({ ...where, why: series ? /** @type {string} */ (mm.why) : `row: ${rm.why}`, candidates: series ? (mm.candidates.length ? mm.candidates : [...new Set(pool)]) : rm.candidates, ...(near ? { closest: `${near.id} (${near.label}; ${near.share} of the words)` } : {}) });
      continue;
    }
    claims.set(mm.id, [...(claims.get(mm.id) || []), dm]);
    taken.set(dm, { row, id: mm.id });
    account.imported.push({ ...where, id: mm.id, rowId, how: mm.how });
  }
}

for (const { row, id, rowId, text } of soleMapSources) {
  if (claims.has(id)) { account.rowSourcesLeft.push({ row: row.heading, rowId, why: `its one map ${id} has a text under another heading` }); continue; }
  const words = text ? row.paragraphs.filter((p) => !isRedundantNote(plain(p).trim())) : [];
  /** @type {DocMap} */
  const dm = { heading: '', order: row.order, paragraphs: words.every(isLinkLine) ? [] : words, sources: row.sources, details: [], trailing: [], red: [] };
  claims.set(id, [dm]);
  taken.set(dm, { row, id });
  account.imported.push({ row: row.heading, heading: '', id, rowId, how: text ? 'the text and sources under a row of one map' : 'the sources under a row of one map' });
}

// A map two headings name: neither is imported, unless what they say is the same word for word
// (the document repeats a row under two sections), when it is imported once, from the first.
const sameBody = (/** @type {DocMap} */ a, /** @type {DocMap} */ b) => JSON.stringify([a.paragraphs, a.sources.map((g) => [g.label, g.items])]) === JSON.stringify([b.paragraphs, b.sources.map((g) => [g.label, g.items])]);
for (const [id, dms] of claims) {
  if (dms.length < 2) continue;
  const first = /** @type {DocMap} */ (dms[0]);
  if (dms.every((dm) => sameBody(dm, first))) {
    for (const dm of dms.slice(1)) taken.delete(dm);
    account.imported = account.imported.filter((x, i, all) => x.id !== id || all.findIndex((y) => y.id === id) === i);
    continue;
  }
  for (const dm of dms) {
    const t = /** @type {{ row: DocRow, id: string }} */ (taken.get(dm));
    taken.delete(dm);
    account.unmatched.push({ row: t.row.heading, heading: dm.heading, why: `${dms.length} headings name map ${id}`, candidates: [id] });
  }
  account.imported = account.imported.filter((x) => x.id !== id);
}

for (const [dm, { id }] of taken) {
  for (const d of dm.details) {
    const name = d.fields.find((f) => f.name === 'name');
    if (name) listNames.set(squash(plain(name.segments)), versionOf(hand.groups || [], id, d.label) || id);
  }
}
for (const [dm, { row, id }] of [...taken].sort((a, b) => a[0].order - b[0].order)) {
  const kept = keepSources(dm.sources, named);
  for (const l of kept.linked) account.linked.push({ row: row.heading, heading: dm.heading, ...l });
  for (const u of kept.unlinked) account.unlinked.push({ row: row.heading, heading: dm.heading, text: u });
  maps[id] = { row: row.heading, heading: dm.heading, text: dm.paragraphs.map(keepParagraph), ...(kept.groups.length ? { sources: kept.groups } : {}), ...(dm.details.length ? { details: keepDetails(dm.details) } : {}) };
}
if (partial) {
  const his = new Set([...chosen].map((r) => r.heading));
  for (const [id, d] of Object.entries(descriptions.maps || {})) if (!maps[id] && his.has(d.row)) account.gone.push({ id, row: d.row, heading: d.heading });
}

const summary = {
  rows: rows.length,
  rowsMatched: account.rows.filter((r) => r.id).length,
  mapHeadings: account.document.maps,
  imported: Object.keys(maps).length,
  red: account.red.length,
  held: account.held.length,
  unmatched: account.unmatched.length,
  empty: account.empty.length,
  placeholders: account.placeholders.length,
  rowSources: Object.keys(rowSources).length,
  rowSourcesLeft: account.rowSourcesLeft.length,
  sourcesLinkedToMaps: account.linked.length,
  detailsLists: Object.values(maps).reduce((n, m) => n + (m.details?.length || 0), 0) + Object.values(rowDetails).reduce((n, d) => n + d.length, 0),
  gone: account.gone.length,
  mapsByHand: account.imported.filter((x) => x.how.startsWith('by hand')).length,
  rowTextsChanged: account.rowTexts.filter((x) => x.before).length,
  rowTextsNew: account.rowTexts.filter((x) => !x.before).length,
  rowTextsKept: account.rowTextsKept.length,
  rowTextsRemoved: account.rowTextsRemoved.length,
  handListApplied: handApplied,
  awaitingConfirmation: account.awaitingConfirmation.length,
};
console.log(JSON.stringify(summary));

if (REPORT) {
  mkdirSync(REPORT, { recursive: true });
  writeFileSync(path.join(REPORT, 'map-descriptions-import.json'), `${JSON.stringify({ summary, ...account }, null, 1)}\n`);
  const tsv = ['heading\trow\twhy\tclosest map by shared words (a suggestion for the owner, not imported)\tcandidate ids', ...account.unmatched.map((u) => [u.heading, u.row, u.why, u.closest || '', u.candidates.join('; ')].join('\t'))].join('\n');
  writeFileSync(path.join(REPORT, 'unmatched.tsv'), `${tsv}\n`);
}

if (WRITE) {
  const { credits } = JSON.parse(readFileSync(CREDITS, 'utf8'));
  /** @type {import('./source-links.mjs').DescriptionLinks} */
  const links = JSON.parse(readFileSync(LINKS, 'utf8'));
  // `maps` after `rows`, in the document's order; the rows' sources replaced by this run's.
  /** @type {Record<string, unknown>} */
  const next = {};
  for (const [k, v] of Object.entries(descriptions)) {
    if (k === 'maps') continue;
    if (k === 'rows') {
      /** @type {Record<string, unknown>} */
      const r = {};
      /** Rows this run read: only their sources and details are replaced. */
      const read = new Set([...chosen].map((row) => rowMatches.get(row)?.id).filter(Boolean));
      for (const [id, d] of Object.entries(descriptions.rows)) {
        if (partial && !read.has(id)) { r[id] = d; continue; }
        const { sources: _old, details: _lists, ...text } = d;
        const rest = rowDetails[id] ? { ...text, details: rowDetails[id] } : text;
        if (rowTextsRemoved.has(id)) {
          // The row's text goes, and its link list with it; a row with nothing left is dropped.
          const { text: _text, links: _links, ...left } = /** @type {Record<string, unknown>} */ (rest);
          const keep = rowSources[id] ? { ...left, sources: rowSources[id] } : left;
          if (Object.keys(keep).length) r[id] = keep;
          continue;
        }
        const withText = rowTexts[id] ? { ...rest, text: rowTexts[id] } : rest;
        r[id] = rowSources[id] ? { ...withText, sources: rowSources[id] } : withText;
      }
      // Rows his document describes that had no text on the site, in the document's order.
      for (const [id, text] of Object.entries(rowTexts)) if (!descriptions.rows[id]) r[id] = { text, ...(rowDetails[id] ? { details: rowDetails[id] } : {}), ...(rowSources[id] ? { sources: rowSources[id] } : {}) };
      const mapsNow = ROWS_ONLY ? descriptions.maps || {} : partial ? { ...descriptions.maps, ...maps } : maps;
      // A map that is now a version under another's heading (the hand list's groups) has its text there.
      for (const g of hand.groups || []) if (partial && g.map !== g.in && maps[g.in] && !maps[g.map]) delete mapsNow[g.map];
      /** @typedef {Record<string, { sources?: KeptGroup[], details?: import('./map-description-match.mjs').KeptDetails[] }>} Listed */
      next[k] = withVersions(/** @type {Listed} */ (withLinks(/** @type {Record<string, import('./source-links.mjs').Described>} */ (r), links.rows, links)), (id, label) => versionOf(hand.groups || [], id, label));
      next['maps'] = withVersions(/** @type {Listed} */ (withLinks(withCredits(mapsNow, credits), links.maps, links)), (id, label) => versionOf(hand.groups || [], id, label));
      continue;
    }
    next[k] = v;
  }
  const out = `${JSON.stringify(next, null, 1)}\n`;
  if (out !== descriptionsText) writeFileSync(DESCRIPTIONS, out);
  console.log(out === descriptionsText ? 'descriptions.json unchanged' : 'descriptions.json written');
}
