#!/usr/bin/env node
/**
 * The facts Civgraph reads from the Wikidata items its persons are linked to (owner, 28 Nov 2026):
 * sex or gender (P21) with its statement, the Dictionary of Irish Biography id (P6829), and the
 * official ids that tie an item to the UK Parliament (P10428), the NI Assembly (P5870) and
 * Democracy Club (P6465). It also checks every item id Civgraph holds: a redirected item (merged
 * on Wikidata) is listed with its target, a deleted one as missing, and an item that is not an
 * instance of human (Q5) as suspicious, each with the files that hold it. Nothing in those files is
 * changed here: the Browse build follows the redirects (scripts/lib/person-gender.mjs
 * resolveQid), and the missing and suspicious ids are for the owner.
 *
 * Which items: every item id in data/elections/persons/ (the official-id crosswalk, the Wikidata
 * crosswalk of persons, the person registry's officialPersonIds, the official-id links and the
 * registered non-candidates). The files are read, never written.
 *
 * Output: data/facts/wikidata-person-facts.json, a committed input of the Browse build
 * (scripts/build/build-browse-indexes.mjs), which never calls Wikidata. It is kept out of
 * data/elections/ so that refreshing it does not make npm run rebuild re-stamp person ids.
 *
 * Politeness: one request at a time with a pause; wbgetentities (props=info only) in batches of
 * 50 with maxlag=5; the query service in chunks of 400 items. Headers from crawlHeaders() (the
 * site's Wikimedia User-Agent), no personal identifiers.
 *
 * Usage: node scripts/ingest/facts/fetch-wikidata-person-facts.mjs [--limit N]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { politeText, wikidataApi } from './polite-fetch.mjs';

const ROOT = process.cwd();
const PERSONS = 'data/elections/persons';
const OUT = 'data/facts/wikidata-person-facts.json';
const API = 'https://www.wikidata.org/w/api.php';
const SPARQL = 'https://query.wikidata.org/sparql';
const BATCH = 50;
const CHUNK = 400;
const limitAt = process.argv.indexOf('--limit');
const LIMIT = limitAt > 0 ? Number(process.argv[limitAt + 1]) || Infinity : Infinity;
const QID = /^Q[1-9]\d*$/;
/** The properties read, by the name the output gives them. */
const PROPS = /** @type {const} */ ({ gender: 'P21', dib: 'P6829', ukparliament: 'P10428', niassembly: 'P5870', democracyclub: 'P6465' });

/** @param {string} rel @param {any} fallback @returns {any} */
const readJson = (rel, fallback) => (existsSync(path.join(ROOT, rel)) ? JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) : fallback);
/** @param {string} a @param {string} b */
const byQ = (a, b) => Number(a.slice(1)) - Number(b.slice(1));

/**
 * Every item id the persons files hold, with the files holding it.
 * @returns {Map<string, Set<string>>}
 */
function heldQids() {
  /** @type {Map<string, Set<string>>} */
  const held = new Map();
  /** @param {unknown} qid @param {string} file */
  const add = (qid, file) => {
    const q = String(qid || '');
    if (!QID.test(q)) return;
    const files = held.get(q) || new Set();
    files.add(file);
    held.set(q, files);
  };
  /** @param {unknown} ids @param {string} file */
  const addIds = (ids, file) => {
    for (const id of Array.isArray(ids) ? ids : []) if (String(id).startsWith('wikidata:')) add(String(id).slice('wikidata:'.length), file);
  };
  const crosswalk = readJson(`${PERSONS}/official-person-crosswalk.json`, { ids: {}, people: {} });
  for (const q of Object.values(crosswalk.ids || {})) add(q, 'official-person-crosswalk.json');
  for (const q of Object.keys(crosswalk.people || {})) add(q, 'official-person-crosswalk.json');
  const wikidataPersons = readJson(`${PERSONS}/wikidata-persons.json`, { persons: {} });
  for (const entry of Object.values(wikidataPersons.persons || {})) add(/** @type {{ qid?: string }} */ (entry).qid, 'wikidata-persons.json');
  const registry = readJson(`${PERSONS}/person_registry.json`, { entities: [] });
  for (const entity of registry.entities || []) addIds(entity.officialPersonIds, 'person_registry.json');
  const links = readJson(`${PERSONS}/official-person-ids.json`, { links: {} });
  for (const link of Object.values(links.links || {})) {
    const l = /** @type {{ system?: string, id?: string }} */ (link);
    if (l.system === 'wikidata') add(l.id, 'official-person-ids.json');
  }
  const registered = readJson(`${PERSONS}/non-candidate-persons.json`, { persons: [] });
  for (const person of registered.persons || []) addIds(person.officialPersonIds, 'non-candidate-persons.json');
  return held;
}

/**
 * Redirects and deletions among `qids` (wbgetentities, props=info).
 * @param {string[]} qids
 * @returns {Promise<{ redirects: Record<string, string>, missing: string[] }>}
 */
async function itemStatus(qids) {
  /** @type {Record<string, string>} */
  const redirects = {};
  /** @type {string[]} */
  const missing = [];
  for (let i = 0; i < qids.length; i += BATCH) {
    const ids = qids.slice(i, i + BATCH);
    const body = await wikidataApi(API, { action: 'wbgetentities', ids: ids.join('|'), props: 'info', redirects: 'yes' });
    for (const [key, entity] of Object.entries(body.entities || {})) {
      const e = /** @type {{ id?: string, missing?: string, redirects?: { from: string, to: string } }} */ (entity);
      if (e.redirects?.from && e.redirects.to) redirects[e.redirects.from] = e.redirects.to;
      else if (e.missing !== undefined) missing.push(e.id || key);
    }
    process.stdout.write(`\r  item status ${Math.min(i + BATCH, qids.length)}/${qids.length}`);
  }
  process.stdout.write('\n');
  return { redirects, missing: missing.sort(byQ) };
}

/**
 * One query-service SELECT, as its bindings.
 * @param {string} query
 * @returns {Promise<Array<Record<string, { value: string }>>>}
 */
async function sparql(query) {
  const text = await politeText(SPARQL, { method: 'POST', body: new URLSearchParams({ query }).toString(), contentType: 'application/x-www-form-urlencoded', accept: 'application/sparql-results+json', pauseMs: 1500 });
  return JSON.parse(text).results.bindings;
}

/** @param {string} uri */
const tail = (uri) => uri.slice(uri.lastIndexOf('/') + 1);

/**
 * @typedef {{ value: string, statement: string, rank: string }} GenderStatement
 * @typedef {{ human?: boolean, gender?: GenderStatement[], dib?: string[], ukparliament?: string[], niassembly?: string[], democracyclub?: string[] }} ItemFacts
 */

/**
 * The properties' values (not deprecated) and whether each item is human, chunk by chunk.
 * @param {string[]} qids
 * @returns {Promise<Record<string, ItemFacts>>}
 */
async function itemFacts(qids) {
  /** @type {Record<string, ItemFacts>} */
  const out = {};
  for (let i = 0; i < qids.length; i += CHUNK) {
    const values = qids.slice(i, i + CHUNK).map((q) => `wd:${q}`).join(' ');
    const unions = Object.entries(PROPS).map(([name, pid]) => `{ ?item p:${pid} ?st . ?st ps:${pid} ?value ; wikibase:rank ?rank . BIND("${name}" AS ?field) }`).join(' UNION ');
    const rows = await sparql(`SELECT ?item ?field ?value ?st ?rank WHERE { VALUES ?item { ${values} } { ${unions} } UNION { ?item wdt:P31 wd:Q5 . BIND("human" AS ?field) } }`);
    for (const row of rows) {
      const item = tail(String(row['item']?.value));
      const field = String(row['field']?.value);
      const facts = out[item] || (out[item] = {});
      if (field === 'human') { facts.human = true; continue; }
      const rank = tail(String(row['rank']?.value)).replace(/Rank$/, '').toLowerCase();
      if (rank === 'deprecated') continue;
      const raw = String(row['value']?.value);
      if (field === 'gender') {
        const list = facts.gender || (facts.gender = []);
        list.push({ value: tail(raw), statement: tail(String(row['st']?.value)).replace('-', '$'), rank });
      } else {
        const key = /** @type {'dib' | 'ukparliament' | 'niassembly' | 'democracyclub'} */ (field);
        const list = facts[key] || (facts[key] = []);
        if (!list.includes(raw)) list.push(raw);
      }
    }
    process.stdout.write(`\r  item facts ${Math.min(i + CHUNK, qids.length)}/${qids.length}`);
  }
  process.stdout.write('\n');
  for (const facts of Object.values(out)) {
    facts.gender?.sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred') || a.statement.localeCompare(b.statement));
    for (const key of /** @type {const} */ (['dib', 'ukparliament', 'niassembly', 'democracyclub'])) facts[key]?.sort();
  }
  return out;
}

/**
 * English labels of `qids` (the gender values).
 * @param {string[]} qids
 * @returns {Promise<Record<string, string>>}
 */
async function labels(qids) {
  if (!qids.length) return {};
  const rows = await sparql(`SELECT ?item ?label WHERE { VALUES ?item { ${qids.map((q) => `wd:${q}`).join(' ')} } ?item rdfs:label ?label FILTER(lang(?label) = "en") }`);
  return Object.fromEntries(rows.map((row) => [tail(String(row['item']?.value)), String(row['label']?.value)]).sort(([a], [b]) => byQ(String(a), String(b))));
}

async function main() {
  const held = heldQids();
  const qids = [...held.keys()].sort(byQ).slice(0, LIMIT);
  console.log(`Wikidata items held: ${qids.length}`);
  const { redirects, missing } = await itemStatus(qids);
  const resolved = [...new Set(qids.filter((q) => !missing.includes(q)).map((q) => redirects[q] || q))].sort(byQ);
  const facts = await itemFacts(resolved);
  const genderValues = [...new Set(Object.values(facts).flatMap((f) => (f.gender || []).map((g) => g.value)))].sort(byQ);
  const genderLabels = await labels(genderValues);
  const notHuman = resolved.filter((q) => !facts[q]?.human);
  /** @param {string} q */
  const heldIn = (q) => [...(held.get(q) || [])].sort();
  const items = Object.fromEntries(resolved.filter((q) => facts[q]).map((q) => {
    const { human, ...rest } = /** @type {ItemFacts} */ (facts[q]);
    return [q, rest];
  }).filter(([, rest]) => Object.keys(/** @type {object} */ (rest)).length));
  const counts = {
    held: qids.length,
    redirected: Object.keys(redirects).length,
    missing: missing.length,
    notHuman: notHuman.length,
    withGender: Object.values(items).filter((f) => f.gender?.length).length,
    withDib: Object.values(items).filter((f) => f.dib?.length).length,
    withUkParliament: Object.values(items).filter((f) => f.ukparliament?.length).length,
    withNiAssembly: Object.values(items).filter((f) => f.niassembly?.length).length,
    withDemocracyClub: Object.values(items).filter((f) => f.democracyclub?.length).length,
  };
  const doc = {
    schemaVersion: 1,
    description: 'Facts from the Wikidata items Civgraph persons are linked to: `items` per item, `gender` its sex-or-gender statements (P21: value item, statement id, rank; deprecated ones left out, a preferred one first), `dib` the Dictionary of Irish Biography ids (P6829; the entry is https://doi.org/10.3318/dib.<id>.v1), and the official ids `ukparliament` (P10428), `niassembly` (P5870) and `democracyclub` (P6465). `labels` names the gender values. The id check: `redirects` (an item id Civgraph holds that Wikidata merged into another: followed by the Browse build, never written back), `missing` (deleted items) and `notHuman` (items that are not an instance of human), each with `heldIn`, the files under data/elections/persons/ that hold the id. Written by scripts/ingest/facts/fetch-wikidata-person-facts.mjs; read by scripts/build/build-browse-indexes.mjs through scripts/lib/person-gender.mjs.',
    source: { title: 'Wikidata', url: 'https://www.wikidata.org/', licence: 'CC0 1.0', accessed: new Date().toISOString().slice(0, 10) },
    counts,
    labels: genderLabels,
    redirects: Object.fromEntries(Object.entries(redirects).sort(([a], [b]) => byQ(a, b)).map(([from, to]) => [from, { to, heldIn: heldIn(from) }])),
    missing: Object.fromEntries(missing.map((q) => [q, { heldIn: heldIn(q) }])),
    notHuman: Object.fromEntries(notHuman.map((q) => [q, { heldIn: heldIn(q) }])),
    items,
  };
  mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  writeFileSync(path.join(ROOT, OUT), `${JSON.stringify(doc, null, 1)}\n`);
  console.log(`Wrote ${OUT}: ${JSON.stringify(counts)}`);
}

await main();
