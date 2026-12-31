#!/usr/bin/env node
// @ts-check
/**
 * Refuse while any wording written for the owner is a draft (packages/core/src/owner-wording.mjs;
 * data/owner-wording.json). The publish runs it before anything else (scripts/publish/publish.sh)
 * and stops on a refusal; so does a map's name, topic, legend note or value label that is
 * new or changed and not on the register (config/live-wording-baseline.json has those of before); npm run check:owner-wording runs it alone.
 *
 *   node scripts/check/rules/owner-wording.mjs           exit 1 while any item is a draft or changed
 *   node scripts/check/rules/owner-wording.mjs --list    print every item and its text; exit 0
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { patternKey } from '@civgraph/core/owner-notes.mjs';
import { referenceFieldsText } from '@civgraph/core/reference-fields.mjs';
import { rowFactsText } from '@civgraph/core/row-facts.mjs';
import { codeLabel, notePart, ordersText, pageText, shownNames, unregisteredNames, unregisteredWords, wordingList, wordingRefusals } from '@civgraph/core/owner-wording.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { tableOfEntry } from '../../lib/owner-note-sources.mjs';
import { parseStringFile } from '../../i18n/string-files.mjs';
import { NO_MAP_SENTENCE } from '../../lib/listed-sources.mjs';
import { sourceTextHtml } from '../../lib/source-text-html.mjs';
import { wordingPlaces } from '../../lib/wording-places.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REGISTER = 'data/owner-wording.json';
const register = /** @type {import('@civgraph/core/owner-wording.mjs').WordingRegister} */ (JSON.parse(readFileSync(path.join(ROOT, REGISTER), 'utf8')));

/** @type {Map<string, string>} every keyed line's English, across the string files */
const keyed = new Map();
/** @type {Set<string>} the English of every other line */
const unkeyed = new Set();
const stringsDir = path.join(ROOT, 'data/i18n/strings');
for (const file of readdirSync(stringsDir).filter((f) => f.endsWith('.txt'))) {
  const { rows } = parseStringFile(readFileSync(path.join(stringsDir, file), 'utf8'), { where: file, languages: ['en', 'ga', 'sco'], source: 'en' });
  for (const row of rows) if (row.key) keyed.set(row.key, row.text['en'] || ''); else if (row.text['en']) unkeyed.add(row.text['en']);
}
/** @type {Map<string, Record<string, unknown>>} every statistic by id */
const entries = new Map();
const partsDir = path.join(ROOT, 'data/database/data-entries');
for (const file of readdirSync(partsDir).filter((f) => f.endsWith('.json'))) {
  const doc = /** @type {{ dataEntries: Record<string, unknown>[] }} */ (JSON.parse(readFileSync(path.join(partsDir, file), 'utf8')));
  for (const entry of doc.dataEntries) entries.set(String(entry['id']), entry);
}

/** @type {Map<string, { id: string, name?: string, hidden?: boolean, dataNote?: string, references?: { label: string, note?: string }[], boundaryOrders?: { divisions: string, made: string, purposes?: string[][] }[], boundaryOrdersSource?: string }>} every map by id */
const maps = new Map((/** @type {{ maps: { id: string, name?: string, hidden?: boolean, dataNote?: string, references?: { label: string, note?: string }[], boundaryOrders?: { divisions: string, made: string, purposes?: string[][] }[], boundaryOrdersSource?: string }[] }} */ (JSON.parse(readFileSync(path.join(ROOT, 'data/database/maps.json'), 'utf8')))).maps.map((map) => [map.id, map]));
/** @type {Map<string, Record<string, unknown>>} the notes on electorates by id */
const electorateNotes = new Map(/** @type {{ notes: Record<string, unknown>[] }} */ (JSON.parse(readFileSync(path.join(ROOT, 'data/elections/electorate-notes.json'), 'utf8'))).notes.map((note) => [String(note['id']), note]));

/** @type {Record<string, import('@civgraph/core/row-facts.mjs').RowFactsRecord>} what a catalogue row is, as a table, by row */
const rowFacts = JSON.parse(readFileSync(path.join(ROOT, 'data/catalogue/row-facts.json'), 'utf8')).rows;
/** Every kind of source's label by id. */
const sourceKinds = new Map(loadRegistry('source-kinds').kinds.map((kind) => [kind.id, kind.label]));

/** Every voting system's name by id. */
const votingSystems = /** @type {Record<string, { name: string }>} */ (loadRegistry('election-types').votingSystems);

/** @type {Map<string, string>} the note of every term from the council minute books and the books on Drogheda and of every chair of the Dáil and Seanad, by the term's id */
const tenureNotes = new Map(['council-minute-books', 'books-county-histories', 'drogheda-corporation-1649-1842', 'oireachtas-chairs'].flatMap((file) =>
  /** @type {{ tenures: { id: string, note?: string | null }[] }} */ (JSON.parse(readFileSync(path.join(ROOT, `data/offices/tenures/${file}.json`), 'utf8'))).tenures.map((t) => /** @type {[string, string]} */ ([t.id, t.note || '']))));
/** @type {Map<string, string>} every office's name by id */
const officeNames = new Map(/** @type {{ offices: { id: string, name: string }[] }} */ (JSON.parse(readFileSync(path.join(ROOT, 'data/offices/offices.json'), 'utf8'))).offices.map((o) => [o.id, o.name]));
/** @type {Map<string, { reason?: string, operations?: { path?: string, value?: unknown }[] }[]>} the correction records of a contest, by its place under data/elections */
const corrections = new Map();
for (const record of /** @type {{ records: { sourceFile: string, reason?: string }[] }} */ (JSON.parse(readFileSync(path.join(ROOT, 'data/elections/corrections/source-checked-fixes.json'), 'utf8'))).records) {
  const contest = record.sourceFile.replace(/^data\/elections-source\/data\/elections\//, '').replace(/\.json$/, '');
  corrections.set(contest, [...(corrections.get(contest) || []), record]);
}
/** @type {Record<string, { label: string }>} the classes of source in the election downloads' terms */
const electionTerms = JSON.parse(readFileSync(path.join(ROOT, 'data/elections/open-data-terms.json'), 'utf8')).classes;

/** Words that are neither keyed nor in the places below: tables, page descriptions, offices, notes on contests. */
const morePlaces = wordingPlaces(ROOT);

/** @param {string} place */
function textAt(place) {
  const [kind, ...rest] = place.split(':');
  if (kind === 'i18n') return keyed.get(rest.join(':')) ?? null;
  if (kind === 'i18n-line') return unkeyed.has(rest.join(':')) ? rest.join(':') : null;
  if (kind === 'row-facts') return rowFactsText(rowFacts[rest.join(':')]);
  if (kind === 'electorate-note') {
    const value = electorateNotes.get(String(rest[0]))?.[String(rest[1])];
    return typeof value === 'string' ? value : null;
  }
  if (kind === 'data-entry') {
    // data-entry:<id>:<field>, the field a path into the entry (cellText.Join.same).
    const [id, field] = rest;
    /** @type {unknown} */
    let value = entries.get(String(id));
    for (const step of String(field).split('.')) value = value && typeof value === 'object' ? /** @type {Record<string, unknown>} */ (value)[step] : undefined;
    return typeof value === 'string' ? value : null;
  }
  if (kind === 'facts-text') {
    const [file, key] = rest;
    const at = path.join(ROOT, 'data/facts', `${file}.json`);
    if (!/^[a-z0-9-]+$/.test(String(file)) || !existsSync(at)) return null;
    const text = /** @type {{ texts?: Record<string, string> }} */ (JSON.parse(readFileSync(at, 'utf8'))).texts?.[String(key)];
    return typeof text === 'string' ? text : null;
  }
  if (kind === 'map-reference') {
    // map-reference:<map id>:<the start of the reference's label>.
    const [id, ...label] = rest;
    const reference = maps.get(String(id))?.references?.find((r) => r.label.startsWith(label.join(':')));
    // A reference's facts as fields (packages/core/src/reference-fields.mjs) are its text: "Label: value" each.
    return reference?.note || referenceFieldsText(/** @type {{ fields?: import('@civgraph/core/reference-fields.mjs').ReferenceFields }} */ (reference || {}).fields) || null;
  }
  if (kind === 'map-name') return maps.get(rest.join(':'))?.name ?? null;
  if (kind === 'map-data-note') return maps.get(rest.join(':'))?.dataNote ?? null;
  if (kind === 'map-orders') return ordersText(maps.get(rest.join(':')));
  if (kind === 'election-terms') return electionTerms[rest.join(':')]?.label ?? null;
  if (kind === 'voting-system') return votingSystems[rest.join(':')]?.name ?? null;
  if (kind === 'source-kind') return sourceKinds.get(rest.join(':')) ?? null;
  // The listed sources' one sentence (check:medium-priority-publication holds each record to it).
  if (kind === 'listed-source-note') return NO_MAP_SENTENCE;
  if (kind === 'contest-correction') {
    // contest-correction:<body>/<date>/<contest file, without .json>:<field>: the reason, or a text the record sets.
    const [contest, field] = rest;
    const texts = (corrections.get(String(contest)) || []).flatMap((r) => field === 'reason' ? [r.reason] : (r.operations || []).filter((o) => o.path === field).map((o) => o.value));
    return typeof texts[0] === 'string' && texts.length === 1 ? texts[0] : null;
  }
  if (kind === 'contest-source-check' || kind === 'contest-source-note' || kind === 'contest-name') {
    // <kind>:<body>/<date>/<contest file, without .json>: the check note of the contest's own source, the note on how the contest is held, or its name.
    const contest = rest.join(':');
    const at = path.join(ROOT, 'data/elections-source/data/elections', `${contest}.json`);
    if (!/^[a-z0-9-]+\/[0-9-]+\/[a-z0-9-]+$/.test(contest) || !existsSync(at)) return null;
    const held = /** @type {{ constituency?: string, source?: { check?: string }, sourceNote?: string }} */ (JSON.parse(readFileSync(at, 'utf8')));
    const check = kind === 'contest-name' ? held.constituency : kind === 'contest-source-note' ? held.sourceNote : held.source?.check;
    return typeof check === 'string' ? check : null;
  }
  if (kind === 'tenure-note') return notePart(tenureNotes.get(rest.slice(0, -1).join(':')), String(rest.at(-1))); // a term's id has colons of its own
  if (kind === 'office-name') return officeNames.get(rest.join(':')) ?? null;
  if (kind === 'code-label') {
    // code-label:<a page's code, under site or packages>:<the words>.
    const at = path.join(ROOT, String(rest[0]));
    if (!/^(site|packages)\/[a-z0-9/.-]+\.m?js$/.test(String(rest[0])) || String(rest[0]).includes('..') || !existsSync(at)) return null;
    return codeLabel(readFileSync(at, 'utf8'), rest.slice(1).join(':'));
  }
  if (kind === 'page-text') {
    // page-text:<a page of site/pages, without .html>:<the paragraph's id>.
    const at = path.join(ROOT, 'site/pages', `${rest[0]}.html`);
    return /^[a-z0-9-]+$/.test(String(rest[0])) && existsSync(at) ? pageText(readFileSync(at, 'utf8'), rest.slice(1).join(':')) : null;
  }
  if (kind === 'source-text') {
    // source-text:<file of data/texts, without .md>:<the start of the note>: Civgraph's words in square brackets.
    const [file, ...start] = rest;
    const text = readFileSync(path.join(ROOT, 'data/texts', `${file}.md`), 'utf8');
    return sourceTextHtml(text).notes.find((n) => n.startsWith(start.join(':'))) ?? null;
  }
  return morePlaces(place) ?? null;
}

if (process.argv.includes('--list')) {
  for (const item of wordingList(register, textAt)) console.log(`${item.status.padEnd(8)} ${item.id}\n         ${item.text}\n         at ${item.at.join(', ')}\n`);
  process.exit(0);
}
// The patterns' words as the site uses them, and the census table of the statistic at a place (for notes made from patterns).
/** @param {string} id */
const patternWords = (id) => keyed.get(patternKey(id)) ?? null;
/** @param {string} place */
const tableAt = (place) => {
  const [kind, id] = place.split(':');
  return kind === 'data-entry' ? tableOfEntry(ROOT, entries.get(String(id))) : null;
};
const baseline = JSON.parse(readFileSync(path.join(ROOT, 'config/live-wording-baseline.json'), 'utf8'));
const refusals = [...wordingRefusals(register, textAt, { patternWords, tableAt }), ...unregisteredNames(register, shownNames(entries.values(), maps.values()), baseline), ...unregisteredWords(register, entries.values(), baseline)];
if (refusals.length) {
  console.error(`owner-wording: ${refusals.length} item(s) of ${REGISTER} stop the publish:`);
  for (const line of refusals) console.error(`  - ${line}`);
  process.exit(1);
}
console.log(`owner-wording: all ${register.items.length} item(s) approved as they stand`);
