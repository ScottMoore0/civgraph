#!/usr/bin/env node
/**
 * Gender as the official and candidate registers record it, for the persons Civgraph can tie to
 * them by id (owner, 28 Nov 2026):
 *   ukparliament   the UK Parliament Members API `gender` ("M"/"F"), per member id: the ids the
 *                  persons hold (official-person-ids, the person registry) and those their Wikidata
 *                  items give (P10428, data/facts/wikidata-person-facts.json);
 *   niassembly     the NI Assembly's member list (AIMS GetAllMembers): each member's own prefix
 *                  (Mr, Mrs, Ms, Miss, Dr ...), per PersonId; a prefix that says nothing of gender
 *                  (Dr, Rev, Professor) is kept as given and read as no value;
 *   democracyclub  the gender field of Democracy Club's candidate CSV export, only where their
 *                  data holds a value, per person id, for the election dates Civgraph's Democracy
 *                  Club links name.
 * Nothing is inferred: a blank stays blank.
 *
 * Output: data/facts/official-gender.json, a committed input of the Browse build, kept out of
 * data/elections/ so that refreshing it does not make npm run rebuild re-stamp person ids.
 *
 * Politeness: one request at a time with a pause (Members API 300 ms, Democracy Club 2 s, the
 * NI Assembly one request). crawlHeaders() gives these hosts no User-Agent of ours, so the
 * client library's default goes, and no personal identifier is sent.
 *
 * Usage: node scripts/ingest/facts/fetch-official-gender.mjs [--only ukparliament|niassembly|democracyclub]
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { politeText } from './polite-fetch.mjs';

const ROOT = process.cwd();
const PERSONS = 'data/elections/persons';
const OUT = 'data/facts/official-gender.json';
const WIKIDATA_FACTS = 'data/facts/wikidata-person-facts.json';
const MEMBERS_API = 'https://members-api.parliament.uk/api/Members/';
const AIMS = 'https://data.niassembly.gov.uk/members.asmx/GetAllMembers_JSON';
const DC_EXPORT = 'https://candidates.democracyclub.org.uk/data/export_csv/';
const onlyAt = process.argv.indexOf('--only');
const ONLY = onlyAt > 0 ? String(process.argv[onlyAt + 1]) : '';

/** @param {string} rel @param {any} fallback @returns {any} */
const readJson = (rel, fallback) => (existsSync(path.join(ROOT, rel)) ? JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8')) : fallback);
/** @param {string} a @param {string} b */
const numeric = (a, b) => Number(a) - Number(b) || a.localeCompare(b);

/**
 * The ids of one system the persons files hold, and those the Wikidata items give.
 * @param {string} system
 * @param {'ukparliament' | 'democracyclub'} wikidataField
 * @returns {Set<string>}
 */
function heldIds(system, wikidataField) {
  const ids = new Set();
  const prefix = `${system}:`;
  /** @param {unknown} list */
  const addAll = (list) => { for (const id of Array.isArray(list) ? list : []) if (String(id).startsWith(prefix)) ids.add(String(id).slice(prefix.length)); };
  const links = readJson(`${PERSONS}/official-person-ids.json`, { links: {} });
  for (const link of Object.values(links.links || {})) {
    const l = /** @type {{ system?: string, id?: string }} */ (link);
    if (l.system === system && l.id) ids.add(String(l.id));
  }
  for (const id of Object.keys(readJson(`${PERSONS}/official-person-crosswalk.json`, { ids: {} }).ids || {})) if (id.startsWith(prefix)) ids.add(id.slice(prefix.length));
  for (const entity of readJson(`${PERSONS}/person_registry.json`, { entities: [] }).entities || []) addAll(entity.officialPersonIds);
  for (const person of readJson(`${PERSONS}/non-candidate-persons.json`, { persons: [] }).persons || []) addAll(person.officialPersonIds);
  for (const item of Object.values(readJson(WIKIDATA_FACTS, { items: {} }).items || {})) {
    for (const id of /** @type {Record<string, string[]>} */ (item)[wikidataField] || []) ids.add(String(id));
  }
  return ids;
}

/** @returns {Promise<Record<string, { gender: string | null, name: string }>>} */
async function ukParliament() {
  const ids = [...heldIds('ukparliament', 'ukparliament')].filter((id) => /^\d+$/.test(id)).sort(numeric);
  console.log(`UK Parliament member ids: ${ids.length}`);
  /** @type {Record<string, { gender: string | null, name: string }>} */
  const out = {};
  let done = 0;
  for (const id of ids) {
    try {
      const body = JSON.parse(await politeText(`${MEMBERS_API}${id}`, { pauseMs: 300 }));
      const value = body?.value || {};
      out[id] = { gender: value.gender === 'M' || value.gender === 'F' ? value.gender : null, name: String(value.nameDisplayAs || '') };
    } catch (error) {
      console.log(`\n  member ${id}: ${/** @type {Error} */ (error).message}`);
    }
    done += 1;
    if (done % 25 === 0) process.stdout.write(`\r  members ${done}/${ids.length}`);
  }
  process.stdout.write('\n');
  return out;
}

/** @returns {Promise<Record<string, { prefix: string, name: string }>>} */
async function niAssembly() {
  const body = JSON.parse(await politeText(AIMS, { pauseMs: 300 }));
  /** @type {Record<string, { prefix: string, name: string }>} */
  const out = {};
  for (const m of body?.AllMembersList?.Member || []) {
    if (!m.PersonId) continue;
    out[String(m.PersonId)] = { prefix: String(m.MemberPrefix || '').trim(), name: `${String(m.MemberFirstName || '').trim()} ${String(m.MemberLastName || '').trim()}`.trim() };
  }
  console.log(`NI Assembly members: ${Object.keys(out).length}`);
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => numeric(a, b)));
}

/**
 * The fields of one CSV line (RFC 4180 quoting).
 * @param {string} line
 * @returns {string[]}
 */
function csvFields(line) {
  /** @type {string[]} */
  const out = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { field += '"'; i += 1; } else if (ch === '"') quoted = false; else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { out.push(field); field = ''; } else field += ch;
  }
  out.push(field);
  return out;
}

/** @returns {Promise<Record<string, { gender: string, name: string, elections: string[] }>>} */
async function democracyClub() {
  const ids = heldIds('democracyclub', 'democracyclub');
  const links = readJson(`${PERSONS}/official-person-ids.json`, { links: {} });
  const dates = [...new Set(Object.values(links.links || {}).filter((l) => /** @type {{ system?: string }} */ (l).system === 'democracyclub')
    .map((l) => String(/** @type {{ election?: string }} */ (l).election || '').split('__')[1] || '').filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))].sort();
  console.log(`Democracy Club person ids: ${ids.size}; election dates: ${dates.length}`);
  /** @type {Record<string, { gender: string, name: string, elections: string[] }>} */
  const out = {};
  for (const date of dates) {
    const text = await politeText(`${DC_EXPORT}?${new URLSearchParams({ format: 'csv', election_date: date, extra_fields: 'gender' })}`, { pauseMs: 2000, accept: 'text/csv' });
    const lines = text.split(/\r?\n/).filter(Boolean);
    const head = csvFields(lines[0] || '');
    const col = (/** @type {string} */ name) => head.indexOf(name);
    const [pid, pname, ballot, gender] = [col('person_id'), col('person_name'), col('ballot_paper_id'), col('gender')];
    if (pid < 0 || gender < 0) throw new Error(`Democracy Club export for ${date}: no person_id or gender column`);
    let kept = 0;
    for (const line of lines.slice(1)) {
      const f = csvFields(line);
      const id = String(f[pid] || '');
      const value = String(f[gender] || '').trim();
      if (!ids.has(id) || !value) continue;
      const entry = out[id] || (out[id] = { gender: value, name: String(f[pname] || ''), elections: [] });
      // Two values for one person are kept as "a|b" for the build to flag.
      if (entry.gender.toLowerCase() !== value.toLowerCase() && !entry.gender.split('|').includes(value)) entry.gender = `${entry.gender}|${value}`;
      const b = String(f[ballot] || '');
      if (b && !entry.elections.includes(b)) entry.elections.push(b);
      kept += 1;
    }
    console.log(`  ${date}: ${lines.length - 1} rows, ${kept} with a gender for a person Civgraph holds`);
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => numeric(a, b)));
}

async function main() {
  const prior = readJson(OUT, {});
  const today = new Date().toISOString().slice(0, 10);
  const doc = {
    schemaVersion: 1,
    description: 'Gender as official and candidate registers record it, per register id. `ukparliament`: the UK Parliament Members API gender (M/F) by member id. `niassembly`: the prefix each Member of the NI Assembly is listed with (AIMS GetAllMembers), by PersonId; Mr/Mrs/Ms/Miss/Sir/Lord say a gender, Dr/Rev/Professor/Rt Hon do not. `democracyclub`: the gender field Democracy Club holds for the candidate (blank values are not kept), by person id, with the ballots it was read from. Written by scripts/ingest/facts/fetch-official-gender.mjs; read by scripts/build/build-browse-indexes.mjs through scripts/lib/person-gender.mjs.',
    sources: {
      ukparliament: { title: 'UK Parliament Members API', publisher: 'UK Parliament', url: 'https://members-api.parliament.uk/', licence: 'Open Parliament Licence v3.0', licenceUrl: 'https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/', accessed: ONLY && ONLY !== 'ukparliament' ? prior.sources?.ukparliament?.accessed : today },
      niassembly: { title: 'Northern Ireland Assembly Open Data: GetAllMembers', publisher: 'Northern Ireland Assembly', url: AIMS, licence: 'Open Government Licence v3.0', licenceUrl: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/', accessed: ONLY && ONLY !== 'niassembly' ? prior.sources?.niassembly?.accessed : today },
      democracyclub: { title: 'Democracy Club candidates (CSV export, gender field)', publisher: 'Democracy Club', url: 'https://candidates.democracyclub.org.uk/data/', licence: 'CC BY 4.0 (Democracy Club API terms, read 28 Nov 2026; the owner accepted CC BY-SA terms should they apply)', licenceUrl: 'https://candidates.democracyclub.org.uk/api/docs/terms/', attribution: 'Democracy Club (https://democracyclub.org.uk)', accessed: ONLY && ONLY !== 'democracyclub' ? prior.sources?.democracyclub?.accessed : today },
    },
    ukparliament: !ONLY || ONLY === 'ukparliament' ? await ukParliament() : prior.ukparliament || {},
    niassembly: !ONLY || ONLY === 'niassembly' ? await niAssembly() : prior.niassembly || {},
    democracyclub: !ONLY || ONLY === 'democracyclub' ? await democracyClub() : prior.democracyclub || {},
  };
  mkdirSync(path.dirname(path.join(ROOT, OUT)), { recursive: true });
  writeFileSync(path.join(ROOT, OUT), `${JSON.stringify(doc, null, 1)}\n`);
  console.log(`Wrote ${OUT}: ukparliament ${Object.keys(doc.ukparliament).length}, niassembly ${Object.keys(doc.niassembly).length}, democracyclub ${Object.keys(doc.democracyclub).length}`);
}

await main();
