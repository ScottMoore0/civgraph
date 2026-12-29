#!/usr/bin/env node
/**
 * Validate the rebuilt catalogue's arrangement (data/catalogue/catalogue.source.json) against the
 * site's map records, and its built output (data/catalogue/catalogue.json) against both.
 *
 *   node scripts/check/rules/catalogue.mjs
 *
 * Fails (exit 1) when:
 *   - a map the site can load (records.mjs) that is neither hidden nor a part of another map is in
 *     no series and not listed as to be added, or is in two places; a part is placed on its own;
 *   - a series, subject or shelf names an id that does not exist;
 *   - a subject is on no shelf or on two, or a series is in no subject or in two;
 *   - a series or subject is empty, or two series share an id, a name or a web address (slug);
 *   - a series of editions has two editions with the same label;
 *   - a thumbnail the catalogue names is not in assets/thumbnails/manifest.json;
 *   - an election names a layer the site does not have;
 *   - an old card link redirects to a series that does not exist;
 *   - a merged row's redirect (seriesRedirects) starts at a live row, loops or ends at no row;
 *   - a statistic of the statistics' arrangement names no row, a row another statistic holds, or an
 *     id another row has, or holds two rows without an id of its own; a series names no category;
 *   - the built files are stale (run build-catalogue.mjs);
 *   - a map in a series lacks a provider, a source link or something to draw, beyond the
 *     problems pinned in data/catalogue/quality-baseline.json; or is new and not signed off
 *     (catalogue.source.json `signedOff`). Re-pin with --update-baseline only deliberately.
 * Reports (without failing) the maps placed in a series but still placeholders, so that placeholders
 * are shown on purpose rather than by accident, and the statistics rows no statistic names (they are
 * topics of the series whose themes hold theirs).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { loadRecords, placeable } from '../../build/catalogue/records.mjs';
import { withStatistics } from '../../build/catalogue/statistics.mjs';
import { mapSources } from '../../lib/map-sources.mjs';
import { idsFingerprint, readSignOffs } from '../../lib/catalogue-signoffs.mjs';
import { ROW_FACT_TEXT } from '@civgraph/core/row-facts.mjs';
import { ELECTION_MANIFEST } from '@civgraph/loader/paths.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { catalogueKindIds } from '@civgraph/registries/catalogue-kinds.mjs';
import { seriesRedirectProblems } from '@civgraph/map/catalogue/route-state.mjs';
import { isAlternateDate } from '@civgraph/map/catalogue/row-model.mjs';
import { groupNiLocalRounds, niLocalGroupKey } from '@civgraph/map/ni-local-groups.mjs';

/** @typedef {import('../../build/catalogue/records.mjs').CatalogueRecord} CatalogueRecord */
/**
 * catalogue.source.json as this check reads it: everything it guards is optional.
 * @typedef {{
 *   id: string, name: string, subject?: string, scope?: string, kind?: string, arrangement: string, members: string[],
 *   toBeAdded?: string[], local?: string[], variantOf?: Record<string, string>, moreYears?: Record<string, unknown>,
 *   localOf?: Record<string, string>, countiesFrom?: Record<string, string>, labels?: Record<string, string>,
 *   versionLabels?: Record<string, string>, notes?: Record<string, string>,
 *   current?: string[], undated?: boolean | string[], noOrders?: string[], rowNames?: Record<string, string>, range?: [number, number | 'present'], credit?: unknown, placesFrom?: string, topics?: { id: string, name: string }[]
 * }} SourceSeries
 */
/** @typedef {{ id: string, kind?: string, seriesKind?: string, series?: string[], toBeAdded?: string[], categories?: { id: string, series: string[] }[] }} SourceSubject */
/**
 * @typedef {{
 *   shelves: { id: string, subjects?: string[], first?: string[], last?: string[] }[], subjects: SourceSubject[], series: SourceSeries[],
 *   hidden?: { id: string, why?: string, route?: string, to?: string }[], signedOff?: import('../../lib/catalogue-signoffs.mjs').SignOff[], electionsHidden?: string[],
 *   seriesRedirects?: Record<string, string>, statisticProblems?: string[], statisticsUnplanned?: string[]
 * }} CatalogueSource
 */
/**
 * catalogue.json, as build-catalogue.mjs writes it.
 * @typedef {{
 *   series: import('../../build/catalogue/build-catalogue.mjs').SeriesOut[],
 *   maps: Record<string, import('../../build/catalogue/build-catalogue.mjs').MapOut>,
 *   elections: import('../../build/catalogue/build-catalogue.mjs').ElectionOut[], redirects?: Record<string, string>
 * }} BuiltCatalogue
 */
/** @typedef {{ text?: unknown, links?: ({ label?: unknown, url?: string } | null)[], by?: unknown } | null} Description */
/** The record fields the quality rule reads. @typedef {{ references?: unknown[], sourceDownloads?: unknown[], source?: unknown, downloads?: object, isGroup?: unknown, variants?: { id: string }[], files?: unknown, tileUrl?: unknown, origin?: string, placeholder?: unknown }} QualityFields */

const ROOT = process.cwd();
const read = (/** @type {string} */ p) => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8'));
/** @type {import('../../build/catalogue/statistics.mjs').Statistic[]} */
const statistics = read('data/database/data-entries.json').dataEntries;
/** @type {CatalogueSource} */
const source = withStatistics(read('data/catalogue/catalogue.source.json'), statistics);
/** @type {BuiltCatalogue} */
const built = read('data/catalogue/catalogue.json');
const { records: mapById } = loadRecords(ROOT);
/** @type {Set<string>} */
const thumbs = new Set(read('site/assets/thumbnails/manifest.json'));
const layerIds = new Set((read('render/metadata/maps-test-index.json').layers || []).flatMap((/** @type {{ id: string, sourceMapId?: string }} */ l) => [l.id, l.sourceMapId].filter(Boolean)));

/** @type {string[]} */
const errors = [];
const fail = (/** @type {string} */ msg) => errors.push(msg);

// ---- the statistics' arrangement (statistics.mjs)
for (const problem of source.statisticProblems || []) fail(problem);
if (source.statisticsUnplanned?.length) console.log(`${source.statisticsUnplanned.length} statistics rows are in no statistic of the arrangement, so each is one of its own: ${source.statisticsUnplanned.join(', ')}`);

// ---- the arrangement
/** @type {Set<string>} */
const shelfIds = new Set();
/** @type {Map<string, string>} */
const subjectOnShelf = new Map();
for (const sh of source.shelves) {
  if (shelfIds.has(sh.id)) fail(`shelf ${sh.id} is defined twice`);
  shelfIds.add(sh.id);
  if (!sh.subjects?.length) fail(`shelf ${sh.id} has no subjects`);
  for (const sid of sh.subjects || []) {
    if (subjectOnShelf.has(sid)) fail(`subject ${sid} is on two shelves (${subjectOnShelf.get(sid)}, ${sh.id})`);
    subjectOnShelf.set(sid, sh.id);
  }
}
/** @type {Map<string | undefined, SourceSubject>} looked up with a series' optional subject */
const subjectById = new Map();
for (const sub of source.subjects) {
  if (subjectById.has(sub.id)) fail(`subject ${sub.id} is defined twice`);
  subjectById.set(sub.id, sub);
  if (!subjectOnShelf.has(sub.id)) fail(`subject ${sub.id} is on no shelf`);
  if (!sub.series?.length && !sub.toBeAdded?.length) fail(`subject ${sub.id} is empty`);
}
for (const sid of subjectOnShelf.keys()) if (!subjectById.has(sid)) fail(`a shelf names subject ${sid}, which does not exist`);
// A shelf's `first` and `last` rows exist and sit on that shelf.
for (const sh of source.shelves) {
  for (const key of /** @type {const} */ (['first', 'last'])) {
    for (const id of sh[key] || []) {
      const row = source.series.find((s) => s.id === id);
      if (!row) fail(`shelf ${sh.id} lists ${id} in ${key}, which is not a series`);
      else if (!(sh.subjects || []).includes(/** @type {string} */ (row.subject))) fail(`shelf ${sh.id} lists ${id} in ${key}, but that series is on another shelf`);
    }
  }
}

/** @type {Map<string, SourceSeries>} */
const seriesById = new Map();
/** @type {Map<string, string>} */
const seriesInSubject = new Map();
for (const sub of source.subjects) {
  for (const id of sub.series || []) {
    if (seriesInSubject.has(id)) fail(`series ${id} is in two subjects (${seriesInSubject.get(id)}, ${sub.id})`);
    seriesInSubject.set(id, sub.id);
  }
}
// Maps kept out of the pane on purpose (source.hidden, each with its reason). A hidden map's
// parts may then be placed as maps of their own.
/** @type {Set<string | undefined>} looked up with a record's optional partOf */
const hiddenIds = new Set((source.hidden || []).map((h) => h.id));
for (const h of source.hidden || []) {
  if (!mapById.has(h.id)) fail(`hidden names map ${h.id}, which the site does not define`);
  if (!h.why) fail(`hidden map ${h.id} gives no reason`);
  if (h.route && !/^elections(\/[a-z-]+)?$/.test(h.route)) fail(`hidden map ${h.id} sends its links to "${h.route}", which is not an elections view`);
  if (h.to && !mapById.has(h.to) && !source.series.some((s) => s.id === h.to)) fail(`hidden map ${h.id} sends its links to ${h.to}, which is neither a map nor a series`);
}
/** @type {Map<string, string>} */
const placed = new Map();
const place = (/** @type {string} */ mapId, /** @type {string} */ where) => {
  if (!mapById.has(mapId)) { fail(`${where} names map ${mapId}, which the site does not define (scripts/build/catalogue/records.mjs)`); return; }
  // has() was checked on the line before
  if (/** @type {CatalogueRecord} */ (mapById.get(mapId)).partOf && !hiddenIds.has(/** @type {CatalogueRecord} */ (mapById.get(mapId)).partOf)) fail(`${where} names ${mapId}, which is a part of ${/** @type {CatalogueRecord} */ (mapById.get(mapId)).partOf}: parts are reached through their parent`);
  if (placed.has(mapId)) fail(`map ${mapId} is in two places (${placed.get(mapId)}, ${where})`);
  placed.set(mapId, where);
};
for (const s of source.series) {
  if (seriesById.has(s.id)) fail(`series id ${s.id} is used twice`);
  seriesById.set(s.id, s);
  if (!seriesInSubject.has(s.id)) fail(`series ${s.id} is in no subject`);
  if (s.subject && seriesInSubject.get(s.id) && s.subject !== seriesInSubject.get(s.id)) fail(`series ${s.id} says subject ${s.subject} but is listed under ${seriesInSubject.get(s.id)}`);
  if (!s.members?.length && !s.toBeAdded?.length) fail(`series ${s.id} is empty`);
  if (!['editions', 'set'].includes(s.arrangement)) fail(`series ${s.id} has arrangement "${s.arrangement}"; use editions or set`);
  for (const [v, of] of Object.entries(s.variantOf || {})) {
    if (!s.members.includes(v) || !s.members.includes(of)) fail(`series ${s.id} says ${v} is a version of ${of}, but both must be its members`);
    // the loop runs only over a variantOf that is set
    if (/** @type {Record<string, string>} */ (s.variantOf)[of]) fail(`series ${s.id}: ${of} is itself a variant, so ${v} cannot be a version of it`);
  }
  for (const m of s.members || []) place(m, `series ${s.id}`);
  for (const m of s.toBeAdded || []) place(m, `series ${s.id} (to be added)`);
  for (const m of s.local || []) place(m, `series ${s.id} (local)`);
  if (s.placesFrom && !(source.hidden || []).some((h) => h.id === s.placesFrom && h.to === s.id)) fail(`series ${s.id} takes its places from ${s.placesFrom}, which must be a hidden map whose link opens this row`);
  for (const [m, more] of Object.entries(s.moreYears || {})) {
    if (!s.members.includes(m)) fail(`series ${s.id} gives more years to ${m}, which is not one of its maps`);
    if (!Array.isArray(more) || !more.every(Number.isInteger)) fail(`series ${s.id}: moreYears for ${m} must be a list of years`);
  }
  for (const [m, of] of Object.entries(s.localOf || {})) {
    if (!(s.local || []).includes(m)) fail(`series ${s.id} gives an edition to ${m}, which is not one of its council maps`);
    if (!s.members.includes(of)) fail(`series ${s.id} ties ${m} to ${of}, which is not one of its maps`);
  }
  for (const [m, from] of Object.entries(s.countiesFrom || {})) {
    if (!s.members.includes(m)) fail(`series ${s.id} gives counties to ${m}, which is not one of its maps`);
    if (!mapById.has(from)) fail(`series ${s.id} takes counties from ${from}, which the site does not define`);
  }
}
for (const id of seriesInSubject.keys()) if (!seriesById.has(id)) fail(`a subject names series ${id}, which does not exist`);
// A merged row's old id redirects to the row it went into: never from a live row, never in a loop,
// never to no row.
for (const problem of seriesRedirectProblems(source.seriesRedirects, new Set(seriesById.keys()))) fail(problem);
// Names are what readers search and scan by: two series must never share one within a scope. The
// scope (NI, ROI, All-island) is shown beside every name, so the name does not repeat it (owner,
// 1 Nov 2026): "Administrative Counties" is three series, one per scope.
// A section shows one kind, so a plan's boundaries (Boundaries) and its points and routes (Places
// & routes) may share the plan's name (Phelim Birch's review, 11 Nov 2026); the built addresses
// still differ. The Statistics section lists its series under Census and Other, always shown, and
// Phelim Birch's list has a Housing, a Health and an Education in each (21 Dec 2026): one name in one
// category is still a mistake, as is one topic's name twice in a series.
const categoryOfSeries = new Map(source.subjects.flatMap((sub) => (sub.categories || []).flatMap((c) => c.series.map((id) => /** @type {[string, string]} */ ([id, c.id])))));
const kindOfSeries = (/** @type {SourceSeries} */ s) => s.kind || subjectById.get(s.subject)?.seriesKind || (subjectById.get(s.subject)?.kind === 'Boundary' ? 'Boundary' : 'other');
/** @type {Map<string, string[]>} */
const byName = new Map();
for (const s of source.series) {
  const key = `${s.name.toLowerCase()}|${s.scope || ''}|${kindOfSeries(s)}|${categoryOfSeries.get(s.id) || ''}`;
  byName.set(key, [...(byName.get(key) || []), s.id]);
}
for (const [key, ids] of byName) if (ids.length > 1) fail(`${ids.length} series in one scope are called "${key.split('|')[0]}" (${ids.join(', ')}): give each its years or subject`);
for (const s of source.series) {
  const names = (s.topics || []).map((t) => t.name.toLowerCase());
  for (const name of new Set(names.filter((n, i) => names.indexOf(n) !== i))) fail(`series ${s.id} has two topics called "${name}"`);
}
for (const sub of source.subjects) for (const m of sub.toBeAdded || []) place(m, `subject ${sub.id} (to be added)`);

let unplaced = 0;
for (const m of placeable(mapById)) {
  if (hiddenIds.has(m.id) && placed.has(m.id)) fail(`map ${m.id} is hidden but placed in ${placed.get(m.id)}`);
  if (placed.has(m.id) || hiddenIds.has(m.id)) continue;
  unplaced += 1;
  if (unplaced <= 25) fail(`map ${m.id} (${m.name}) is not hidden but is in no series and not listed as to be added`);
}
if (unplaced > 25) fail(`… and ${unplaced - 25} more maps in no series`);
const placedHidden = [...placed.keys()].filter((id) => mapById.get(id)?.hidden);
if (placedHidden.length) fail(`${placedHidden.length} hidden maps are placed in the catalogue: ${placedHidden.slice(0, 8).join(', ')}`);

// A map's other dates, typed in by hand: each a year or a day, with a note or none.
for (const m of mapById.values()) {
  const dates = /** @type {{ alternateDates?: unknown }} */ (m).alternateDates;
  if (dates !== undefined && !(Array.isArray(dates) && dates.length && dates.every(isAlternateDate))) fail(`map ${m.id}: alternateDates must be a list of { date: YYYY or YYYY-MM-DD, note? }`);
}

// ---- the built output
/** @type {Map<string, string>} */
const slugs = new Map();
for (const s of built.series) {
  if (slugs.has(s.slug)) fail(`series ${s.id} and ${slugs.get(s.slug)} share the address ${s.slug}`);
  slugs.set(s.slug, s.id);
  if (s.arrangement === 'editions') {
    const labels = s.members.filter((m) => !m.of).map((m) => m.label);
    const dup = labels.find((l, i) => labels.indexOf(l) !== i);
    if (dup) fail(`series ${s.id} has two editions labelled ${dup}`);
  }
  if (s.thumb && !thumbs.has(s.thumb)) fail(`series ${s.id} names thumbnail ${s.thumb}, which is not in the manifest`);
}
for (const [id, rec] of Object.entries(built.maps)) if (rec.thumb && !thumbs.has(rec.thumb)) fail(`map ${id} names thumbnail ${rec.thumb}, which is not in the manifest`);
for (const e of built.elections) {
  if (!e.mapless && e.layerId && !layerIds.has(e.layerId) && !mapById.has(e.layerId)) fail(`election ${e.key} names layer ${e.layerId}, which the site does not have`);
}
// The person index points into the elections and its own tables by position: every pointer must land.
const peoplePath = path.join(ROOT, 'data/catalogue/people.json');
if (existsSync(peoplePath)) {
  /** @type {{ people: [string, string, number, number, ...unknown[]][], parties: unknown[], constituencies: unknown[] }} the row's ninth field is its contests */
  const doc = JSON.parse(readFileSync(peoplePath, 'utf8'));
  let bad = 0;
  for (const row of doc.people) {
    // indexes are numbers in a well-formed file; anything else fails Number.isInteger
    const okParty = (/** @type {number} */ i) => i === -1 || (Number.isInteger(i) && i >= 0 && i < doc.parties.length);
    const okPlace = (/** @type {number} */ i) => i === -1 || (Number.isInteger(i) && i >= 0 && i < doc.constituencies.length);
    if (!row[1] || !okParty(row[2]) || !okPlace(row[3])) bad += 1;
    // a row's ninth field is its contests, each [election, constituency, elected, party?]
    for (const c of /** @type {number[][]} */ (row[8])) if (!(/** @type {number} */ (c[0]) >= 0 && /** @type {number} */ (c[0]) < built.elections.length) || !okPlace(/** @type {number} */ (c[1])) || (c.length > 3 && !okParty(/** @type {number} */ (c[3])))) bad += 1;
  }
  if (bad) fail(`${bad} people or contests in people.json point at elections, parties or constituencies that do not exist: rebuild it`);
}
// ---- descriptions (data/catalogue/descriptions.json): each names a row, a map or an election that
// exists, and is text with links (and numbered sources) the page can show.
{
  /** @type {{ rows?: Record<string, Description>, maps?: Record<string, unknown>, elections?: Record<string, Description> }} */
  const desc = read('data/catalogue/descriptions.json');
  // A topic of a series of statistics is described as a row is.
  const seriesIds = new Set(source.series.flatMap((s) => [s.id, ...(s.topics || []).map((t) => t.id)]));
  // The election manifest is built into tmp/records by the records build (packages/loader/src/paths.mjs).
  const manifestElections = JSON.parse(readFileSync(path.resolve(ROOT, ELECTION_MANIFEST), 'utf8')).elections || [];
  const electionKeys = new Set(manifestElections.map((/** @type {{ key: string }} */ e) => e.key));
  // A round of pre-1973 council polls (ni-local__1949, ireland-local__1911) may be described too:
  // its key is the year's (packages/map/src/ni-local-groups.mjs), not an election file's.
  const roundKeys = new Set([...groupNiLocalRounds(manifestElections).keys()].map((year) => niLocalGroupKey(year)));
  const checkOne = (/** @type {string} */ where, /** @type {Description | undefined} */ d) => {
    if (!Array.isArray(d?.text) || !d.text.length || !d.text.every((p) => typeof p === 'string' && p.trim())) fail(`descriptions: ${where} has no text`);
    for (const l of d?.links || []) if (!l?.label || !/^https?:\/\//.test(l.url || '')) fail(`descriptions: ${where} has a link without a label or an http(s) address`);
    if (d?.by !== undefined && (typeof d.by !== 'string' || !d.by.trim())) fail(`descriptions: ${where} has an empty or non-text author (by)`);
  };
  // A paragraph or a source's words: text, or segments of text each with an http(s) link or none.
  const wordsOk = (/** @type {unknown} */ p) => (typeof p === 'string' && !!p.trim())
    || (Array.isArray(p) && p.length > 0 && p.every((s) => s && typeof s.text === 'string' && (s.url === undefined || /^https?:\/\//.test(s.url))) && p.some((s) => s.text.trim()));
  // Numbered source lists (Phelim Birch's "Sources:"), each source naming a map only if the
  // catalogue has it.
  const checkSources = (/** @type {string} */ where, /** @type {unknown} */ groups) => {
    if (groups === undefined) return;
    if (!Array.isArray(groups) || !groups.length) { fail(`descriptions: ${where} has an empty sources list`); return; }
    for (const g of groups) {
      if (!Array.isArray(g?.items) || !g.items.length) fail(`descriptions: ${where} has a source list with no sources`);
      for (const it of g?.items || []) {
        if (!/^\d+$/.test(String(it?.n)) || !wordsOk(it?.text)) fail(`descriptions: ${where} has a source without a number or words`);
        if (it?.map !== undefined && !built.maps[it.map]) fail(`descriptions: ${where} has a source naming map ${it.map}, which the catalogue does not have`);
      }
    }
  };
  // The words of a description that link to another row: they are in its text, and the row (and map) exist.
  const checkRefs = (/** @type {string} */ where, /** @type {{ text?: unknown[], refs?: { text?: string, row?: string, map?: string }[] }} */ d) => {
    const words = (d.text || []).map((p) => (Array.isArray(p) ? p.map((s) => s?.text || '').join('') : String(p)));
    for (const r of d.refs || []) {
      if (!r.text || !words.some((w) => w.includes(String(r.text)))) fail(`descriptions: ${where} links words that are not in its text: ${r.text}`);
      if (!r.row || !seriesIds.has(r.row)) fail(`descriptions: ${where} links to row ${r.row}, which the catalogue does not have`);
      if (r.map && !built.maps[r.map]) fail(`descriptions: ${where} links to map ${r.map}, which the catalogue does not have`);
    }
  };
  for (const [id, d] of Object.entries({ ...desc.rows, ...desc.maps })) checkRefs(`${desc.rows?.[id] ? 'row' : 'map'} ${id}`, /** @type {Parameters<typeof checkRefs>[1]} */ (d));
  for (const [id, d] of Object.entries(desc.rows || {})) { if (!seriesIds.has(id)) fail(`descriptions: row ${id} is not a catalogue series`); checkOne(`row ${id}`, d); checkSources(`row ${id}`, /** @type {{ sources?: unknown }} */ (d).sources); }
  // What a row is as a table (row-facts.json): a row of the catalogue with no text of its own, its fields
  // known, each value with where it was checked, a quotation with its credit and page.
  for (const [id, r] of Object.entries(/** @type {Record<string, import('@civgraph/core/row-facts.mjs').RowFactsRecord>} */ (read('data/catalogue/row-facts.json').rows))) {
    if (!seriesIds.has(id)) fail(`row-facts: row ${id} is not a catalogue series`);
    if (desc.rows?.[id]) fail(`row-facts: row ${id} has a description too (descriptions.json)`);
    if (!r.facts?.length) fail(`row-facts: row ${id} has no facts`);
    for (const f of r.facts || []) if (!(f.field in ROW_FACT_TEXT) || !f.value?.trim() || !f.source?.length) fail(`row-facts: row ${id} has a fact without a known field, a value or a source: ${f.field}`);
    if (r.sentence && r.quote) fail(`row-facts: row ${id} has both a sentence and a quotation`);
    if (r.sentence && !r.sentenceSource?.length) fail(`row-facts: row ${id}'s sentence has no source`);
    if (r.quote && (!r.quote.text?.trim() || !r.quote.source?.trim() || !/^https:\/\//.test(r.quote.url || ''))) fail(`row-facts: row ${id}'s quotation has no words, credit or page`);
  }
  // A map's own description (descriptions.json `maps`): a map of the catalogue, its paragraphs, its
  // sources, at least one of the two; built into map-about.json, which a Details page loads when
  // it opens, with the rows' source lists (and nothing of them left in the pane's first load).
  const aboutPath = 'data/catalogue/map-about.json';
  /** @type {{ maps?: Record<string, unknown>, rows?: Record<string, unknown> }} */
  const aboutDoc = existsSync(path.join(ROOT, aboutPath)) ? read(aboutPath) : {};
  if (!existsSync(path.join(ROOT, aboutPath)) && (Object.keys(desc.maps || {}).length || Object.values(desc.rows || {}).some((d) => /** @type {{ sources?: unknown }} */ (d).sources))) fail(`${aboutPath} is missing (run build-catalogue.mjs)`);
  // A row's sources are its maps' (each version's own list its map's), each on its map's Details page
  // and none in the opened row (owner, 26 Dec 2026); a topic's are the topic's.
  for (const [id, d] of Object.entries(desc.rows || {})) {
    const row = built.series.find((/** @type {{ id: string }} */ s) => s.id === id);
    const maps = row ? [...row.members, ...(row.local || [])].map((/** @type {{ id: string }} */ m) => m.id) : [];
    for (const g of /** @type {{ sources?: { map?: string, items: { n: string, text: unknown }[] }[] }} */ (d).sources || []) {
      if (!row) { if (seriesIds.has(id) && !aboutDoc.rows?.[id]) fail(`descriptions: topic ${id}'s sources are not built into ${aboutPath} (run build-catalogue.mjs)`); continue; }
      for (const map of g.map ? [g.map] : maps) {
        const shown = JSON.stringify(/** @type {{ sources?: unknown }} */ (aboutDoc.maps?.[map] || {}).sources || []);
        for (const it of g.items) if (!shown.includes(JSON.stringify(it.text))) fail(`descriptions: source [${it.n}] of row ${id} is not built into ${aboutPath} for its map ${map} (run build-catalogue.mjs)`);
      }
    }
  }
  for (const s of /** @type {{ id: string, about?: { sources?: unknown } }[]} */ (built.series || [])) if (s.about?.sources) fail(`catalogue.json: row ${s.id} carries its source lists, which belong in ${aboutPath}`);
  for (const [id, d] of Object.entries(/** @type {Record<string, { text?: unknown[], sources?: unknown }>} */ (desc.maps || {}))) {
    if (!built.maps[id]) fail(`descriptions: map ${id} is not a map of the catalogue`);
    if (!Array.isArray(d?.text) || !d.text.every(wordsOk)) fail(`descriptions: map ${id} has a paragraph with no words`);
    if (!d?.text?.length && !d?.sources) fail(`descriptions: map ${id} has neither text nor sources`);
    checkSources(`map ${id}`, d?.sources);
    if (built.maps[id] && !aboutDoc.maps?.[id]) fail(`descriptions: map ${id} is not built into ${aboutPath} (run build-catalogue.mjs)`);
  }
  for (const [key, d] of Object.entries(desc.elections || {})) { if (!electionKeys.has(key) && !roundKeys.has(key)) fail(`descriptions: election ${key} does not exist`); checkOne(`election ${key}`, d); }
  for (const key of source.electionsHidden || []) if (!electionKeys.has(key)) fail(`electionsHidden names election ${key}, which does not exist`);
}

// ---- curator fields: kinds, labels, versions in sets, flat sections
// The kinds of series: the catalogue-kinds registry (data/registries/catalogue-kinds.json).
/** @typedef {{ stderr?: Buffer, stdout?: Buffer, message: string }} ExecError */
const KIND_IDS = catalogueKindIds(loadRegistry('catalogue-kinds'));
const KINDS = new Set(KIND_IDS);
const KIND_CHOICE = `${KIND_IDS.slice(0, -1).join(', ')} or ${KIND_IDS.at(-1)}`;
for (const s of source.series) {
  if (s.kind && !KINDS.has(s.kind)) fail(`series ${s.id} has kind "${s.kind}"; use ${KIND_CHOICE}`);
  for (const id of Object.keys(s.labels || {})) {
    if (!s.members.includes(id) && !(s.toBeAdded || []).includes(id) && !(s.local || []).includes(id)) fail(`series ${s.id} labels ${id}, which is not one of its maps`);
  }
  for (const id of Object.keys(s.versionLabels || {})) {
    if (!s.members.includes(id) || s.variantOf?.[id]) fail(`series ${s.id} gives a version label to ${id}, which is not one of its main maps`);
  }
  // A main map with other versions says how it differs ("Ungeneralised (CSO)"), or the pane
  // could only call it "<row name> (main)" (Phelim Birch's review, 2026-10-11).
  for (const main of new Set(Object.values(s.variantOf || {}))) {
    if (!s.versionLabels?.[main]) fail(`series ${s.id}: ${main} has other versions but no versionLabels entry saying how it differs from them`);
  }
  // What the curator says of single maps (row-years.mjs, build-catalogue.mjs) names the row's own.
  const own = new Set([...s.members, ...(s.local || []), ...(s.toBeAdded || [])]);
  for (const [field, ids] of Object.entries({ current: s.current, undated: Array.isArray(s.undated) ? s.undated : [], noOrders: s.noOrders, rowNames: Object.keys(s.rowNames || {}) })) {
    for (const id of ids || []) if (!own.has(id)) fail(`series ${s.id} lists ${id} in ${field}, which is not one of its maps`);
  }
  if (s.credit !== undefined && !(typeof s.credit === 'string' && s.credit.trim())) fail(`series ${s.id}: credit must be a non-empty string`);
  if (s.range && !(Number.isInteger(s.range[0]) && (s.range[1] === 'present' || (Number.isInteger(s.range[1]) && s.range[1] >= s.range[0])))) fail(`series ${s.id}: range must be a first year and a last year, or "present"`);
  for (const id of Object.keys(s.notes || {})) {
    if (!s.members.includes(id) && !(s.local || []).includes(id)) fail(`series ${s.id} has a note on ${id}, which is not one of its maps`);
  }
}
for (const sub of source.subjects) if (sub.seriesKind && !KINDS.has(sub.seriesKind)) fail(`subject ${sub.id} has seriesKind "${sub.seriesKind}"`);

// ---- sources: every reference of ours on a map with sources of Phelim Birch's has a verdict and a
// reason (data/catalogue/reference-verdicts.json; owner, 23 Dec 2026), so none is dropped unseen; and
// every labelled source list for one version of a map names that map.
{
  const descriptions = read('data/catalogue/descriptions.json');
  const { problems, shared } = mapSources({
    rows: built.series.filter((/** @type {{ topics?: unknown }} */ s) => !s.topics), descriptions,
    references: (/** @type {string} */ id) => /** @type {any} */ (mapById.get(id))?.references || [], verdicts: read('data/catalogue/reference-verdicts.json').verdicts,
  });
  for (const problem of problems) fail(`sources: ${problem}`);
  for (const [id, d] of [...Object.entries(descriptions.rows), ...Object.entries(descriptions.maps)]) {
    for (const g of /** @type {{ sources?: { label?: string, map?: string }[] }} */ (d).sources || []) {
      if (g.label && !g.map) fail(`sources: ${id} has a list "${g.label}" and no map for it (data/intake/phelim-description-heading-matches.json groups)`);
      if (g.map && !built.maps[g.map]) fail(`sources: ${id}'s list "${g.label || ''}" is for ${g.map}, which is not in the catalogue`);
    }
  }
  if (shared.length) console.log(`sources under a row of several maps, not said which they are for, so shown on each: ${shared.map((s) => `${s.row} (${s.maps.length} maps)`).join(', ')}`);
}

// ---- quality: what every map in a series needs (Phelim Birch's review, 2026-10-06)
//
// A provider; at least one source link (references, a source download, or the statistic's
// source); and something the map can draw (a file, a tile set or a renderer layer). Failures
// already present when the rule came in are pinned in data/catalogue/quality-baseline.json and
// may only shrink. A map not in that baseline also needs a reviewer's sign-off
// (catalogue.source.json `signedOff`: {id, by, date}) before it may be placed. Statistics are
// signed off as a batch (scripts/lib/catalogue-signoffs.mjs); --signoffs lists what each covers.
const qualityIssues = (/** @type {string} */ id) => {
  /** @type {QualityFields} */
  const r = mapById.get(id) || {};
  /** @type {Partial<import('../../build/catalogue/build-catalogue.mjs').MapOut>} */
  const rec = built.maps[id] || {};
  /** @type {string[]} */
  const issues = [];
  if (!(rec.provider || []).length) issues.push('no provider');
  if (!((r.references || []).length || (r.sourceDownloads || []).length || r.source || (r.downloads && Object.keys(r.downloads).length))) issues.push('no source link');
  // A group (an edition assembled from province maps) draws through its variants' layers.
  const drawsVariants = r.isGroup && (r.variants || []).some((v) => layerIds.has(v.id));
  if (!(r.files || r.tileUrl || r.origin === 'layer' || r.origin === 'data' || layerIds.has(id) || drawsVariants || r.placeholder)) issues.push('nothing to draw');
  return issues;
};
const BASELINE = 'data/catalogue/quality-baseline.json';
/** @type {Record<string, string[]>} */
const live = {};
for (const s of source.series) for (const id of s.members) { const q = qualityIssues(id); if (q.length) live[id] = q; }
if (process.argv.includes('--update-baseline')) {
  const known = [...new Set(source.series.flatMap((s) => s.members))].sort();
  writeFileSync(path.join(ROOT, BASELINE), `${JSON.stringify({
    about: 'Maps placed before the quality rule (check-catalogue.mjs), and the problems they already had. May only shrink.',
    known, issues: live,
  }, null, 1)}
`);
  console.log(`quality baseline: ${known.length} maps, ${Object.keys(live).length} with known problems`);
}
if (existsSync(path.join(ROOT, BASELINE))) {
  /** @type {{ known?: string[], issues?: Record<string, string[]> }} */
  const base = read(BASELINE);
  const known = new Set(base.known || []);
  const { signed, batches } = readSignOffs(source.signedOff || [], statistics, known);
  for (const { row, ids, matches } of batches) {
    if (process.argv.includes('--signoffs')) console.log(`signed off ${row.date} by ${row.by}: ${ids.length} statistics\n  ${ids.join('\n  ')}`);
    if (!matches) fail(`the batch sign-off of ${row.date} covers ${row.maps} statistics (${row.sha256?.slice(0, 12)}) and its topics now have ${ids.length} (${idsFingerprint(ids).slice(0, 12)}): statistics were added or removed since, so it covers none until they are signed off again`);
  }
  for (const [id, issues] of Object.entries(live)) {
    const old = new Set(base.issues?.[id] || []);
    for (const q of issues) if (!old.has(q)) fail(`map ${id}: ${q} (every map in a series needs a provider, a source link and something to draw)`);
  }
  for (const s of source.series) for (const id of s.members) {
    if (!known.has(id) && !signed.has(id)) fail(`map ${id} is new in series ${s.id} and has no sign-off: add {"id": "${id}", "by": "...", "date": "..."} to signedOff once it has been reviewed`);
  }
} else fail(`${BASELINE} is missing: create it with --update-baseline`);

const builtSeries = new Set(built.series.map((s) => s.id));
for (const [card, sid] of Object.entries(built.redirects || {})) if (!builtSeries.has(sid)) fail(`old card ${card} redirects to series ${sid}, which does not exist`);

try {
  execFileSync(process.execPath, ['scripts/build/catalogue/build-catalogue.mjs', '--check'], { stdio: 'pipe' });
} catch (err) {
  // execFileSync throws an Error carrying the child's stderr and stdout
  fail(`the built catalogue is stale: run node scripts/build/catalogue/build-catalogue.mjs (${String(/** @type {ExecError} */ (err).stderr || /** @type {ExecError} */ (err).stdout || /** @type {ExecError} */ (err).message).trim().split('\n').pop()})`);
}

const placeholdersInSeries = source.series.flatMap((s) => s.members.filter((m) => mapById.get(m)?.['placeholder']));
const toBeAdded = source.subjects.reduce((n, s) => n + (s.toBeAdded?.length || 0), 0) + source.series.reduce((n, s) => n + (s.toBeAdded?.length || 0), 0);
console.log(`catalogue: ${source.shelves.length} shelves, ${source.subjects.length} subjects, ${source.series.length} series; `
  + `${placed.size - toBeAdded} maps in series, ${toBeAdded} listed as to be added, ${placeholdersInSeries.length} placeholders inside series (shown as "to be added").`);
if (errors.length) {
  console.error(`\n${errors.length} problem${errors.length === 1 ? '' : 's'}:`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log('catalogue: OK');
