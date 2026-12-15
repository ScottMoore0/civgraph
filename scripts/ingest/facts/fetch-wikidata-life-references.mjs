#!/usr/bin/env node
/**
 * The references Wikidata gives for the dates of birth (P569) and death (P570) Civgraph takes from
 * it, so a person page can say where a date comes from ("Date of birth: Houses of the Oireachtas
 * Members Database (via Wikidata)") rather than "Wikidata" alone (owner, 28 Nov 2026).
 *
 * Which dates: every Wikidata item in data/elections/persons/official-person-crosswalk.json `people`
 * with a birth or death date that is Wikidata's (a date given there with its own source, such as a
 * register entry, is not), and the registered non-candidates whose dates are Wikidata's
 * (non-candidate-persons.json, lifeSource "Wikidata").
 *
 * For each date, the item's statements of that property whose value is the date Civgraph holds
 * (at the statement's precision) are read, deprecated ones left out, and each reference is kept
 * as one of:
 *   { statedIn: Q.., url? }   P248 "stated in", linked by its P854 reference URL or by an
 *                             identifier in the reference made into a URL with the identifier
 *                             property's formatter URL (P1630);
 *   { property: P.., url }    an identifier alone, linked the same way;
 *   { url }                   a reference URL (P854) alone;
 *   { importedFrom: Q.., url? } P143 "imported from Wikimedia project", with its P4656 URL.
 * A date no statement gives (Civgraph's is more exact, from the Dictionary of Ulster Biography)
 * is listed under `unmatched`. The English labels of the items and properties referred to are in
 * `labels`. packages/core/src/life-dates.mjs makes the citation the pages show.
 *
 * Output: data/facts/wikidata-life-references.json, a committed input of the Browse build
 * (scripts/build/build-browse-indexes.mjs), which never calls Wikidata. It is kept out of
 * data/elections/ so that refreshing it does not make npm run rebuild re-stamp person ids.
 *
 * Politeness: one request at a time, a pause between requests, wbgetentities in batches of 50 and
 * maxlag=5. Requests take their headers from crawlHeaders() (the site's Wikimedia User-Agent) and
 * carry no personal identifiers.
 *
 * Usage: node scripts/ingest/facts/fetch-wikidata-life-references.mjs [--limit N]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crawlHeaders } from '@civgraph/config/node';

const ROOT = process.cwd();
const PERSONS = 'data/elections/persons';
const CROSSWALK = `${PERSONS}/official-person-crosswalk.json`;
const NON_CANDIDATES = `${PERSONS}/non-candidate-persons.json`;
// Not under data/elections/: a change here is no input of the person-id re-stamp
// (scripts/build/rebuild-changed.mjs ELECTION_DATA), only of the Browse build.
const OUT = 'data/facts/wikidata-life-references.json';
const API = 'https://www.wikidata.org/w/api.php';
const PAUSE_MS = 400;
const BATCH = 50;
const LIMIT = process.argv.includes('--limit') ? Number(process.argv[process.argv.indexOf('--limit') + 1]) || Infinity : Infinity;
const FIELDS = /** @type {const} */ ({ born: 'P569', died: 'P570' });

/**
 * @typedef {{ datatype?: string, datavalue?: { value?: any } }} Snak
 * @typedef {{ snaks?: Record<string, Snak[]>, 'snaks-order'?: string[] }} Reference
 * @typedef {{ id?: string, rank?: string, mainsnak?: Snak, references?: Reference[] }} Claim
 * @typedef {{ missing?: string, labels?: Record<string, { value: string }>, claims?: Record<string, Claim[]> }} Entity
 * @typedef {import('@civgraph/core/life-dates.mjs').WikidataReference} StoredReference
 */

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** @param {string} rel @param {any} fallback */
const readJson = (rel, fallback) => (existsSync(path.join(ROOT, rel)) ? JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) : fallback);

let requests = 0;
/** @param {Record<string, string>} params @returns {Promise<any>} */
async function api(params) {
  const url = `${API}?${new URLSearchParams({ format: 'json', maxlag: '5', ...params })}`;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await sleep(PAUSE_MS * Math.min(attempt + 1, 4));
    requests += 1;
    let response;
    try {
      response = await fetch(url, { headers: crawlHeaders({ Accept: 'application/json' }, { url }) });
    } catch {
      await sleep(5000);
      continue;
    }
    if (response.status === 429 || response.status >= 500) {
      await sleep((Number(response.headers.get('retry-after')) || 5) * 1000);
      continue;
    }
    if (!response.ok) throw new Error(`${response.status} ${url.slice(0, 160)}`);
    const body = /** @type {{ error?: { code?: string, info?: string } }} */ (await response.json());
    if (body?.error?.code === 'maxlag') { await sleep(10000); continue; }
    if (body?.error) throw new Error(`${body.error.code}: ${body.error.info}`);
    return body;
  }
  throw new Error(`gave up: ${url.slice(0, 160)}`);
}

/** @param {string[]} ids @param {string} props @returns {Promise<Record<string, Entity>>} */
async function entities(ids, props) {
  /** @type {Record<string, Entity>} */
  const out = {};
  const list = [...new Set(ids)].filter(Boolean);
  for (let i = 0; i < list.length; i += BATCH) {
    const body = await api({ action: 'wbgetentities', ids: list.slice(i, i + BATCH).join('|'), props, languages: 'en' });
    Object.assign(out, body.entities || {});
    if (list.length > BATCH) process.stdout.write(`\r  ${Math.min(i + BATCH, list.length)}/${list.length} (${props})`);
  }
  if (list.length > BATCH) process.stdout.write('\n');
  return out;
}

/**
 * A statement's date at its precision: "1969-02-13", "1969-02" or "1969".
 * @param {Snak | undefined} snak
 */
function statementDate(snak) {
  const value = snak?.datavalue?.value;
  const m = /^\+(\d{4})-(\d{2})-(\d{2})/.exec(String(value?.time || ''));
  if (!m) return null;
  const precision = Number(value.precision);
  if (precision >= 11) return `${m[1]}-${m[2]}-${m[3]}`;
  if (precision === 10) return `${m[1]}-${m[2]}`;
  if (precision === 9) return m[1];
  return null;
}

/** @param {Snak[] | undefined} snaks */
const firstValue = (snaks) => snaks?.find((snak) => snak.datavalue)?.datavalue?.value;

/** The person's items and the dates Civgraph holds from Wikidata. @returns {Map<string, { born?: string, died?: string }>} */
function wantedDates() {
  /** @type {Map<string, { born?: string, died?: string }>} */
  const wanted = new Map();
  const crosswalk = readJson(CROSSWALK, { people: {} });
  for (const [qid, person] of Object.entries(crosswalk.people || {})) {
    const p = /** @type {Record<string, unknown>} */ (person);
    /** @type {{ born?: string, died?: string }} */
    const entry = {};
    // A date given with its own source (bornSource/diedSource) is not Wikidata's.
    if (typeof p['born'] === 'string' && !p['bornSource']) entry.born = p['born'];
    if (typeof p['died'] === 'string' && !p['diedSource']) entry.died = p['died'];
    if (entry.born || entry.died) wanted.set(qid, entry);
  }
  const registered = readJson(NON_CANDIDATES, { persons: [] });
  for (const person of registered.persons || []) {
    if (person.lifeSource !== 'Wikidata') continue;
    const qid = (person.officialPersonIds || []).find((/** @type {string} */ id) => id.startsWith('wikidata:'))?.slice('wikidata:'.length);
    if (!qid) continue;
    const entry = wanted.get(qid) || {};
    if (person.born && !entry.born) entry.born = person.born;
    if (person.died && !entry.died) entry.died = person.died;
    if (entry.born || entry.died) wanted.set(qid, entry);
  }
  return wanted;
}

async function main() {
  const wanted = wantedDates();
  const qids = [...wanted.keys()].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))).slice(0, LIMIT);
  console.log(`Wikidata items with dates: ${qids.length}`);
  const items = await entities(qids, 'claims');

  /** @type {Record<string, Record<string, { statement: string, references: Array<StoredReference & { ids?: [string, string][] }> }>>} */
  const people = {};
  /** @type {Record<string, string[]>} */
  const unmatched = {};
  const referred = new Set();
  const idProperties = new Set();
  for (const qid of qids) {
    const item = items[qid];
    if (!item || item.missing !== undefined) continue;
    for (const [field, property] of Object.entries(FIELDS)) {
      const date = /** @type {Record<string, string | undefined>} */ (wanted.get(qid))[field];
      if (!date) continue;
      const claims = (item.claims?.[property] || []).filter((claim) => claim.rank !== 'deprecated' && statementDate(claim.mainsnak) === date);
      if (!claims.length) {
        (unmatched[qid] ||= []).push(field);
        continue;
      }
      // A preferred statement first; the references of every statement of the date are kept.
      claims.sort((a, b) => Number(b.rank === 'preferred') - Number(a.rank === 'preferred'));
      /** @type {Array<StoredReference & { ids?: [string, string][] }>} */
      const references = [];
      for (const claim of claims) {
        for (const ref of claim.references || []) {
          const snaks = ref.snaks || {};
          /** @type {StoredReference & { ids?: [string, string][] }} */
          const out = {};
          const statedIn = firstValue(snaks['P248'])?.id;
          const importedFrom = firstValue(snaks['P143'])?.id;
          const url = firstValue(snaks['P854']) || (importedFrom ? firstValue(snaks['P4656']) : undefined);
          if (statedIn) { out.statedIn = statedIn; referred.add(statedIn); }
          if (importedFrom && !statedIn) { out.importedFrom = importedFrom; referred.add(importedFrom); }
          if (typeof url === 'string') out.url = url;
          // Identifiers in the reference, made into links once the properties' formatter URLs are known.
          const ids = /** @type {[string, string][]} */ (Object.entries(snaks)
            .filter(([, list]) => list[0]?.datatype === 'external-id' && typeof firstValue(list) === 'string')
            .map(([prop, list]) => [prop, String(firstValue(list))]));
          if (ids.length) { out.ids = ids; ids.forEach(([prop]) => idProperties.add(prop)); }
          if (out.statedIn || out.importedFrom || out.url || out.ids) references.push(out);
        }
      }
      (people[qid] ||= {})[field] = { statement: String(claims[0]?.id || ''), references };
    }
  }

  // The identifier properties' labels and formatter URLs, and the referred items' labels.
  const props = await entities([...idProperties], 'labels|claims');
  /** @type {Record<string, string>} */
  const formatter = {};
  /** @type {Record<string, string>} */
  const labels = {};
  for (const [pid, entity] of Object.entries(props)) {
    const url = firstValue((entity.claims?.['P1630'] || []).filter((claim) => claim.rank !== 'deprecated').map((claim) => /** @type {Snak} */ (claim.mainsnak)));
    if (typeof url === 'string' && url.includes('$1')) formatter[pid] = url;
    if (entity.labels?.['en']?.value) labels[pid] = entity.labels['en'].value;
  }
  const named = await entities([...referred], 'labels');
  for (const [id, entity] of Object.entries(named)) if (entity.labels?.['en']?.value) labels[id] = entity.labels['en'].value;

  // The identifiers into links: the first identifier with a formatter URL, where the reference has no URL.
  let counts = { dates: 0, referenced: 0, imported: 0, unreferenced: 0, unmatched: 0 };
  for (const fields of Object.values(people)) {
    for (const statement of Object.values(fields)) {
      counts.dates += 1;
      statement.references = statement.references.map(({ ids, ...ref }) => {
        const linked = (ids || []).find(([prop]) => formatter[prop]);
        if (linked && !ref.url) {
          ref.url = /** @type {string} */ (formatter[linked[0]]).replace('$1', encodeURI(linked[1]).replace(/#/g, '%23'));
          if (!ref.statedIn) ref.property = linked[0];
        }
        return ref;
      }).filter((ref) => ref.statedIn || ref.importedFrom || ref.url);
      const refs = statement.references;
      if (refs.some((ref) => !ref.importedFrom)) counts.referenced += 1;
      else if (refs.length) counts.imported += 1;
      else counts.unreferenced += 1;
    }
  }
  counts.unmatched = Object.values(unmatched).reduce((n, list) => n + list.length, 0);
  // Only the labels the stored references use.
  const used = new Set();
  for (const fields of Object.values(people)) for (const statement of Object.values(fields)) for (const ref of statement.references) {
    for (const id of [ref.statedIn, ref.importedFrom, ref.property]) if (id) used.add(id);
  }
  const sortedLabels = Object.fromEntries(Object.entries(labels).filter(([id]) => used.has(id)).sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  const sortedPeople = Object.fromEntries(Object.entries(people).sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1))));

  const doc = {
    schemaVersion: 1,
    description: 'The references Wikidata gives for the dates of birth (P569) and death (P570) Civgraph takes from it (official-person-crosswalk.json people, and the registered non-candidates whose dates are Wikidata\'s), so a person page can cite the work a date was stated in. Per item and date: `statement` the Wikidata statement, `references` each reference as statedIn (P248 item), importedFrom (P143 item), property (an identifier property, when the reference has no stated-in item) and url (P854, an identifier made into a link with its formatter URL, or the import URL P4656). `labels` gives the English labels of those items and properties. `unmatched` lists dates no Wikidata statement gives (Civgraph holds a more exact one). Written by scripts/ingest/facts/fetch-wikidata-life-references.mjs; read by scripts/build/build-browse-indexes.mjs through packages/core/src/life-dates.mjs.',
    source: { title: 'Wikidata', url: 'https://www.wikidata.org/', licence: 'CC0 1.0', accessed: new Date().toISOString().slice(0, 10) },
    counts,
    labels: sortedLabels,
    people: sortedPeople,
    unmatched: Object.fromEntries(Object.entries(unmatched).sort(([a], [b]) => Number(a.slice(1)) - Number(b.slice(1))))
  };
  writeFileSync(path.join(ROOT, OUT), `${JSON.stringify(doc, null, 1)}\n`);
  console.log(`Wrote ${OUT}: ${counts.dates} date(s): ${counts.referenced} cited to a work or URL, ${counts.imported} imported from a Wikimedia project only, ${counts.unreferenced} with no reference; ${counts.unmatched} date(s) no statement gives. ${requests} request(s).`);
}

await main();
