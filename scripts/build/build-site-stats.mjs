#!/usr/bin/env node
/**
 * The six headline figures on the landing page, computed once from their sources.
 *
 * WHY
 *
 * The landing page carried six hard-coded numbers. By the time anyone checked them,
 * three were wrong: "19,199 candidates" against 29,697 actual candidacy rows,
 * "3,304 election contests" against 4,706, and "40,329 catalogued sources" against
 * 40,543. The two that were right -- 795 maps and 11,960 people -- were right by
 * luck, not by construction, because nothing recomputed them when the data moved.
 *
 * A wrong number on a landing page is worse than a wrong number anywhere else. It is
 * the first claim a reader tests, and Civgraph's whole argument is that its figures
 * are traceable to a source.
 *
 * "candidates" was also the wrong WORD. The `candidates` table holds one row per
 * person per contest, so the figure is candidacies; the distinct-people figure is a
 * different table entirely. Labelling both "candidates" and "people" invited exactly
 * the question a reviewer asked twice: is one just the other counted repeatedly?
 * The label here is `candidacies` so the two cannot be read as the same quantity.
 *
 * This follows the rule already written into build-render-time-series-chains.mjs:
 * a number that appears in more than one place is computed ONCE, from the file, and
 * read by everyone else. That comment records three different answers to "how many
 * maps" produced by three different computations of it. Six more figures computed at
 * each call site would repeat that in six new ways.
 *
 * DEFINITIONS -- these are judgement calls, so they are stated rather than implied:
 *
 *   public maps        the maps the catalogue shows a reader: every series' maps and
 *                      council maps in data/catalogue/catalogue.json, each once
 *                      (catalogueMapIds in src/public-map.mjs). The catalogue's sections
 *                      add up to the same number. Until 11 Nov 2026 this was the
 *                      publicMapCount stamped in the render metadata by the public-map
 *                      rule (909 against the sections' 820: maps the catalogue lists as
 *                      to be added or keeps out by its review); the owner decided the
 *                      figure counts what the catalogue shows.
 *                      Since 8 Dec 2026 without the statistics, which are counted apart (owner).
 *   statistics         (opt-in, the About page) the census and deprivation statistics the
 *                      catalogue shows, each drawn on a boundary map.
 *   maps to be added   (opt-in, the About page) the maps the catalogue lists as still to
 *                      be added and does not show as maps.
 *   elections          (opt-in, the About page) an election is counted when Civgraph holds who
 *                      won its seats, by candidate or by party (owner, 22 Dec 2026). So: each
 *                      election file once, except that the pre-1973 council polls of one
 *                      calendar year are one election, their round (owner, 13 Dec 2026:
 *                      "Northern Ireland local elections 1949", 81 polls, counts once); and each
 *                      election held as party totals only (data/elections/party-totals/*.json,
 *                      the Cork Corporation's polls of 1929-1967) that fell on a day of its own,
 *                      one on a polling day of the Irish local elections being counted with that
 *                      day (countedPartyTotalsRounds, packages/core/src/party-totals.mjs). The
 *                      statistics-only polling days hold no winners and are not counted. Until
 *                      13 Dec 2026 this was the number of election files (2,754). The rule is
 *                      countedElections (packages/map/src/ni-local-groups.mjs), which also
 *                      gives each entry's kind and contest type for the split below.
 *   general elections, by-elections, recall petitions
 *                      (opt-in, the About page; owner, 13 Dec 2026) the elections counted
 *                      above, split by contestType and kind (electionTypeCounts,
 *                      packages/core/src/election-type-counts.mjs): a recall petition is
 *                      apart though its kind is "by-election". Referendums, party ballots and
 *                      the 1801 union roll are in the elections total and in none of the three.
 *                      The split is of the elections as listed (`electionEntries`, a round one
 *                      general election), so the three add up with the rest to that total.
 *   election contests  one constituency in one election -- a `results[]` entry. NOT
 *                      the 281 election events, which is a different (smaller) claim.
 *   candidacies        one person standing in one contest -- a `results[].candidates[]`
 *                      entry. A person who stood five times counts five times.
 *   people             distinct individuals in the persons browse index.
 *   scanned books      entries in books.json.
 *   catalogued sources entries in the sources browse index.
 *
 * Fails rather than guessing. A build that emits a plausible-looking wrong number is
 * how the current figures got onto the page in the first place, so a missing or
 * unreadable source is a hard error here, never a default or a skip.
 *
 * Usage:
 *   node scripts/build/build-site-stats.mjs                 # compute and write the stamp
 *   node scripts/build/build-site-stats.mjs --apply <html>  # stamp the numbers into a page
 *   node scripts/build/build-site-stats.mjs --check <html>  # fail if a page has drifted
 *   ... --check <html> --partial                            # a page stating only some figures
 *   ... --check <html> --require publicMaps,statistics      # a page stating exactly these figures
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { BROWSE_DIR, ELECTION_BUNDLE_DIR, GRAPH_DIR } from '@civgraph/loader/paths.mjs';
import { catalogueMapIds, catalogueStatisticIds, catalogueToBeAddedIds } from '@civgraph/map/public-map.mjs';
import { countedElections, isNiLocalCouncilRound } from '@civgraph/map/ni-local-groups.mjs';
import { electionTypeCounts } from '@civgraph/core/election-type-counts.mjs';
import { PARTY_TOTALS_BODIES, countedPartyTotalsRounds, partyTotalsFile } from '@civgraph/core/party-totals.mjs';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'data/database/site-stats.json');

const args = process.argv.slice(2);
const argVal = (/** @type {string} */ name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** @type {(message: string) => never} */
const fail = (message) => {
  console.error(`FAIL: ${message}`);
  process.exit(1);
};

const readJson = (/** @type {string} */ rel) => {
  const full = path.resolve(ROOT, rel);
  if (!existsSync(full)) {
    fail(`${rel} does not exist, so its figure cannot be computed.\n`
      + '  Run `npm run build:browse` first -- the browse indexes are generated, not committed.');
  }
  try {
    return JSON.parse(readFileSync(full, 'utf8'));
  } catch (error) {
    fail(`${rel} could not be parsed: ${/** @type {Error | undefined} */ (error)?.message || error}`);
  }
};

const optionalJson = (/** @type {string} */ rel) => {
  const full = path.resolve(ROOT, rel);
  if (!existsSync(full)) return null;
  try {
    return JSON.parse(readFileSync(full, 'utf8'));
  } catch {
    return null;
  }
};

// --- the six figures --------------------------------------------------------

// The maps the catalogue shows, by the one definition (src/public-map.mjs catalogueMapIds): the
// --check below compares every page with this same computation.
const mapsMeta = readJson('render/metadata/maps-test.json');
const paneCatalogue = readJson('data/catalogue/catalogue.json');
const publicMaps = catalogueMapIds(paneCatalogue).size;
const mapsToBeAdded = catalogueToBeAddedIds(paneCatalogue).size;
const statistics = catalogueStatisticIds(paneCatalogue).size;

// Relative and with forward slashes: it is written into the committed site-stats.json, which
// must not carry this machine's absolute path.
const ELECTION_DIR = path.relative(ROOT, path.resolve(ROOT, ELECTION_BUNDLE_DIR)).replace(/\\/g, '/');
const electionDirFull = path.resolve(ROOT, ELECTION_DIR);
if (!existsSync(electionDirFull)) fail(`${ELECTION_DIR} does not exist, so contests and candidacies cannot be counted.`);

let contests = 0;
let candidacies = 0;
let electionFiles = 0;
/** What each election file is counted by (countedElections reads these). @type {Record<string, unknown>[]} */
const electionHeads = [];
for (const file of readdirSync(electionDirFull).filter((f) => f.endsWith('.json'))) {
  const election = readJson(path.join(ELECTION_DIR, file));
  electionFiles += 1;
  const { key, body, bodySlug, bodyGroup, date, kind, contestType } = election;
  electionHeads.push({ key, body, bodySlug, bodyGroup, date, kind, contestType });
  for (const result of election.results || []) {
    contests += 1;
    candidacies += (result.candidates || []).length;
  }
}
if (electionFiles === 0) fail(`${ELECTION_DIR} holds no election files.`);
// The elections as listed: a round of pre-1973 council polls is one (owner, 13 Dec 2026).
// The elections held as party totals only (owner, 22 Dec 2026, w62-1901-cork): Civgraph holds who
// won their seats, by party, so each is an election, except one on a polling day of the Irish local
// elections already counted (core party-totals.mjs countedPartyTotalsRounds). No contests or
// candidacies: they add to the elections figure alone.
const partyTotalsRounds = PARTY_TOTALS_BODIES.flatMap((body) => countedPartyTotalsRounds(readJson(partyTotalsFile(body))));
const electionEntries = countedElections([...electionHeads, ...partyTotalsRounds]);
const roundPolls = electionHeads.filter((head) => isNiLocalCouncilRound(head)).length;
const rounds = electionEntries.length - partyTotalsRounds.length - (electionFiles - roundPolls);
// The elections by type (owner, 13 Dec 2026): of the same entries the elections figure counts.
/** @type {import('@civgraph/core/election-type-counts.mjs').ElectionTypeCounts} */
let electionTypes;
try {
  electionTypes = electionTypeCounts(electionEntries);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}

const browseIndex = readJson(path.join(BROWSE_DIR, 'index.json'));
// The graph is the ONE input this does not insist on.
//
// data/graph is generated by `npm run build:graph`, which is not part of `npm run build`,
// and it is gitignored -- so on a clean checkout it does not exist when this runs. Making
// it a hard error broke the Cloudflare Pages build while passing locally, where the graph
// happened to have been built by hand. Every other source here is either committed or
// generated earlier in the same chain.
//
// So the graph figure is skipped when the graph is absent rather than failing. It is an
// opt-in figure on one page; a page that claims it is still checked whenever it can be.
const graphManifest = optionalJson(path.join(GRAPH_DIR, 'manifest.json'));
const catalogue = readJson('data/database/maps.json');
const persons = readJson(path.join(BROWSE_DIR, 'persons.json'));
const sources = readJson(path.join(BROWSE_DIR, 'sources.json'));
// The people who stood at least once (owner, 21 Dec 2026: Home's "election candidates"): the
// persons index less the registered people who never stood (office-holders, nonCandidate), counted
// from the index's own shards, so the figure is whatever Browse lists.
let candidatePeople = 0;
for (const shard of persons.shards || []) {
  const doc = readJson(path.join(BROWSE_DIR, String(persons.indexShardDir || '').replace(/^\/data\/browse\/?/, ''), shard.name));
  for (const person of doc.items || doc) if (Number(person.totals?.stood) > 0) candidatePeople += 1;
}
const books = readJson('data/database/books.json');

// numbers once the loop below has deleted the optional figures whose source is absent
/** @type {Record<string, number>} */
const stats = {
  publicMaps,
  electionContests: contests,
  candidacies,
  people: persons.total,
  candidates: candidatePeople,
  scannedBooks: (books.books || []).length,
  cataloguedSources: sources.total,
  // Opt-in figures: stated on some pages, not all. See CORE_KEYS.
  elections: electionEntries.length,
  generalElections: electionTypes.generalElections,
  byElections: electionTypes.byElections,
  recallPetitions: electionTypes.recallPetitions,
  mapsToBeAdded,
  statistics,
  catalogueEntries: (catalogue.maps || []).length,
  renderedLayers: (mapsMeta.layers || []).length,
  proniRecords: browseIndex.counts?.proni,
  graphEntities: graphManifest?.entities?.total,
  // About said "1.29 million statements" while the graph's own manifest and the downloads said
  // 2,154,607 (QA 2026-11-11, M3): the figure is now read from the manifest like the entities.
  graphStatements: graphManifest?.statements?.total,
};

// Every page carrying figures states these six; the rest are opt-in and only checked
// where a page actually claims them. Requiring all eleven everywhere would fail the
// About page for not mentioning scanned books, which is not a defect.
const CORE_KEYS = new Set(['publicMaps', 'electionContests', 'candidacies', 'people',
  'scannedBooks', 'cataloguedSources']);

// An optional figure whose source is absent is dropped, not zeroed: a stat that silently
// reads 0 is exactly the kind of plausible-looking wrong number this file exists to stop.
for (const key of Object.keys(stats)) {
  if (stats[key] === null || stats[key] === undefined) delete stats[key];
}
for (const [key, value] of Object.entries(stats)) {
  if (!Number.isFinite(value) || value <= 0) fail(`${key} came out as ${value}, which cannot be right.`);
}

// The label is part of the claim, so it lives with the number rather than in the page.
/** @type {Record<string, string>} */
const LABELS = {
  publicMaps: 'public maps',
  electionContests: 'election contests',
  candidacies: 'candidacies',
  people: 'people',
  candidates: 'election candidates',
  scannedBooks: 'scanned books',
  cataloguedSources: 'catalogued sources',
  elections: 'elections',
  generalElections: 'general elections',
  byElections: 'by-elections',
  recallPetitions: 'recall petitions',
  mapsToBeAdded: 'maps to be added',
  statistics: 'statistics',
  catalogueEntries: 'catalogue entries',
  renderedLayers: 'rendered layers',
  proniRecords: 'PRONI records',
  graphEntities: 'graph entities',
  graphStatements: 'graph statements',
};

/** @type {Record<string, string>} */
const PROVENANCE = {
  publicMaps: 'data/catalogue/catalogue.json :: series[].members[] + series[].local[], distinct ids (src/public-map.mjs catalogueMapIds)',
  statistics: "data/catalogue/catalogue.json :: maps of kind 'statistic' (src/public-map.mjs catalogueStatisticIds)",
  mapsToBeAdded: 'data/catalogue/catalogue.json :: series[].todo[] not shown as a map (src/public-map.mjs catalogueToBeAddedIds)',
  electionContests: `${ELECTION_DIR}/*.json :: count of results[] across ${electionFiles} election files`,
  candidacies: `${ELECTION_DIR}/*.json :: total results[].candidates[] entries`,
  people: 'data/browse/persons.json :: total',
  candidates: 'data/browse/person-shards/*.json :: items with totals.stood > 0 (the people with a candidacy; not the registered office-holders)',
  scannedBooks: 'data/database/books.json :: books[]',
  cataloguedSources: 'data/browse/sources.json :: total',
  elections: `${ELECTION_DIR}/*.json :: ${electionFiles} files, each calendar year's pre-1973 council polls counted once, as their round (countedElections, packages/map/src/ni-local-groups.mjs); and ${partyTotalsRounds.length} elections held as party totals only, on days of their own (data/elections/party-totals/*.json, countedPartyTotalsRounds); by type: ${electionTypes.generalElections} general, ${electionTypes.byElections} by-elections, ${electionTypes.recallPetitions} recall petitions, ${Object.entries(electionTypes.others).map(([type, n]) => `${n} ${type}`).join(', ') || 'nothing else'}`,
  generalElections: `${ELECTION_DIR}/*.json :: the elections as listed (a round one), contestType "election", kind "general" (electionTypeCounts, packages/core/src/election-type-counts.mjs)`,
  byElections: `${ELECTION_DIR}/*.json :: contestType "election", kind "by-election" (electionTypeCounts)`,
  recallPetitions: `${ELECTION_DIR}/*.json :: contestType "recall-petition" (electionTypeCounts)`,
  catalogueEntries: 'data/database/maps.json :: maps[]',
  renderedLayers: 'render/metadata/maps-test.json :: layers[]',
  proniRecords: 'data/browse/index.json :: counts.proni',
  graphEntities: 'data/graph/manifest.json :: entities.total',
  graphStatements: 'data/graph/manifest.json :: statements.total',
};

const fmt = (/** @type {number} */ n) => n.toLocaleString('en-GB');

// --- --apply / --check ------------------------------------------------------

/**
 * Rewrites `data-count="N">formatted<` in place, keyed by the label that follows it,
 * so a page stops carrying hand-typed numbers. Keying on the label rather than on
 * position means reordering the stats row cannot silently swap two figures.
 */
function stampInto(/** @type {string} */ html) {
  /** @type {string[]} */
  const changes = [];
  /** @type {Set<string>} */
  const satisfied = new Set();

  // Two forms are accepted, because two pages state the same numbers in different markup.
  //
  // The stats row keys on its visible label, which only exists on a page built that way.
  // The About page states the same figures in a prose table, and leaving that unguarded
  // is precisely how they drifted, so any element may opt in with data-stat="<key>".
  // A figure is guarded if EITHER form carries it.
  for (const [key, value] of Object.entries(stats)) {
    const byAttribute = new RegExp(`(<[^>]*\\bdata-stat="${key}"[^>]*>)([\\d,]+)(<)`, 'g');
    html = html.replace(byAttribute, (/** @type {string} */ _m, /** @type {string} */ open, /** @type {string} */ old, /** @type {string} */ close) => {
      satisfied.add(key);
      // An element that also counts up to its figure (data-count, the Home page's stats row) gets
      // the same number there, so the animation ends on the stamped figure.
      const countOld = /\bdata-count="(\d+)"/.exec(open)?.[1];
      if (old !== fmt(value) || (countOld !== undefined && countOld !== String(value))) changes.push(`${LABELS[key]}: ${old} -> ${fmt(value)}`);
      return `${open.replace(/\bdata-count="\d+"/, `data-count="${value}"`)}${fmt(value)}${close}`;
    });

    const byLabel = new RegExp(
      `(data-count=")(\\d+)(">)([\\d,]+)(</div><div class="stat__l">${LABELS[key]}</div>)`,
      'g',
    );
    html = html.replace(byLabel, (/** @type {string} */ _m, /** @type {string} */ a, /** @type {string} */ oldCount, /** @type {string} */ b, /** @type {string} */ oldText, /** @type {string} */ c) => {
      satisfied.add(key);
      if (String(value) !== oldCount || fmt(value) !== oldText) {
        changes.push(`${LABELS[key]}: ${oldText} -> ${fmt(value)}`);
      }
      return `${a}${value}${b}${fmt(value)}${c}`;
    });
  }

  if (!satisfied.size) {
    changes.push('MISSING: the page carries none of these figures in a form this can check. '
      + 'Add data-stat="<key>" to the element holding each one.');
  } else if (REQUIRED) {
    for (const key of REQUIRED) {
      if (!satisfied.has(key)) changes.push(`MISSING: no "${LABELS[key] || key}" figure found in the page`);
    }
  } else if (!PARTIAL) {
    for (const key of Object.keys(stats)) {
      if (!CORE_KEYS.has(key)) continue;
      if (!satisfied.has(key)) changes.push(`MISSING: no "${LABELS[key]}" figure found in the page`);
    }
  }
  return { html, changes };
}

// --partial: the page states only some figures (until 18 Dec 2026 the Apps page named the PRONI total and nothing
// else); those it states are still checked and stamped, but the six core figures are not required.
const PARTIAL = args.includes('--partial');
// --require k1,k2: the page states exactly these figures, each of which must be there (the Home page,
// since 18 Dec 2026: Phelim Birch's four, maps, statistical tables, elections & referendums and
// election candidates, are publicMaps, statistics, elections and candidates: the people who stood, owner 21 Dec 2026). Stricter than --partial.
const REQUIRED = argVal('--require')?.split(',').map((k) => k.trim()).filter(Boolean) || null;
if (REQUIRED) {
  const unknown = REQUIRED.filter((k) => !(k in LABELS));
  if (unknown.length) fail(`--require: no such figure: ${unknown.join(', ')}`);
}
const applyTarget = argVal('--apply');
const checkTarget = argVal('--check');

if (applyTarget || checkTarget) {
  const target = /** @type {string} */ (applyTarget || checkTarget); // one of them is set
  if (!existsSync(target)) fail(`${target} does not exist.`);
  const before = readFileSync(target, 'utf8');
  const { html, changes } = stampInto(before);
  const missing = changes.filter((c) => c.startsWith('MISSING:'));
  const drifted = changes.filter((c) => !c.startsWith('MISSING:'));

  console.log(`Site stats ${applyTarget ? 'apply' : 'check'}: ${target}`);
  for (const change of changes) console.log(`  - ${change}`);

  if (checkTarget) {
    if (missing.length || drifted.length) {
      fail(`${target} does not match the computed figures.\n`
        + '  Regenerate it: node scripts/build/build-site-stats.mjs --apply <html>');
    }
    console.log('\nPASS: the page carries the computed figures.');
    process.exit(0);
  }

  if (missing.length) fail('the page is missing stats the build computes; not written.');
  if (!drifted.length) {
    console.log('\nAlready current; nothing written.');
    process.exit(0);
  }
  writeFileSync(target, html);
  console.log(`\nWrote ${drifted.length} corrected figure(s) into ${target}.`);
  process.exit(0);
}

// --- write the stamp --------------------------------------------------------

const stamp = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  description:
    'Headline site figures, computed once from their sources so no page hard-codes them. '
    + 'See scripts/build/build-site-stats.mjs for what each one counts.',
  stats,
  labels: LABELS,
  provenance: PROVENANCE,
};

// Rewritten only when a figure actually moved. `generatedAt` alone changing on every
// build would leave this file permanently dirty in `git status`, which trains everyone
// to ignore it -- and this is a file whose whole job is to be noticed when it changes.
const previous = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
const unchanged = previous && JSON.stringify(previous.stats) === JSON.stringify(stats);
if (!unchanged) writeFileSync(OUT, `${JSON.stringify(stamp, null, 2)}\n`);

console.log('Site stats');
for (const [key, value] of Object.entries(stats)) {
  console.log(`  ${/** @type {string} */ (LABELS[key]).padEnd(20)} ${fmt(value).padStart(8)}   ${PROVENANCE[key]}`);
}
console.log(`\n  elections: ${fmt(electionFiles)} files; ${fmt(roundPolls)} council polls counted as ${fmt(rounds)} rounds; ${fmt(partyTotalsRounds.length)} held as party totals; ${fmt(electionEntries.length)} as listed (by type above)`);
console.log(unchanged
  ? `\nUnchanged; ${path.relative(ROOT, OUT)} left as it is.`
  : `\nWrote ${path.relative(ROOT, OUT)}`);
