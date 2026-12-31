#!/usr/bin/env node
/**
 * Build the election provenance: one record per election contest saying where its figures come from
 * and how far that has been checked. It is written in the split form of
 * packages/loader/src/election-provenance.mjs (an index at PROVENANCE_FILE and one part per decade in
 * PROVENANCE_PART_DIR, each well under Pages' 25 MiB file limit), plus the per-election shards.
 *
 * Three layers go in, against the contract in data/database/election-provenance.schema.json:
 *
 *   import             the source_url recorded when the contest was imported. Present for most
 *                      Republic of Ireland contests (electionsireland.org) and the referendums;
 *                      absent from every Northern Ireland body, whose files carry no source field.
 *                      Recorded, never checked.
 *   bibliography       a printed work whose own stated coverage includes this body and date,
 *                      declared in data/elections/walker-volumes.json. Cited, never checked: the
 *                      volume demonstrably covers the contest, but its figures have not been read
 *                      page by page against ours. The books themselves are in copyright and are
 *                      NOT published by this project -- only these citations are.
 *   wikipedia-citation the sources Wikipedia cites for the same contest, harvested by
 *                      scripts/ingest/wikipedia/harvest_wikipedia_cited_sources.py and fetched by Civgraph, which
 *                      compared each one against the candidates and votes it holds. Those that
 *                      matched are marked checked, and are the only citations this project can
 *                      stand behind.
 *
 * The wikipedia-citation layer comes from data/review-inputs/wikipedia-cited-sources/contest-sources.json,
 * which is working material and is not committed. Only the citation fields are carried across --
 * titles, publishers, URLs, what was checked -- never text copied from a source, and never the
 * candidate lists the review file holds for comparison.
 *
 * A contest is identified by its path under data/elections-source/data/elections, the only
 * identifier every body shares. Rows in the review file whose contest could not be matched
 * (civgraph: null) are dropped, and their number is reported.
 *
 *   node scripts/build/build-election-provenance.mjs            write the files
 *   node scripts/build/build-election-provenance.mjs --check    rebuild and fail on drift; write nothing
 *
 * --check is the gate: it fails when the built files no longer match what the inputs produce, or a
 * file would break its size budget, so provenance cannot fall out of step with the data unnoticed.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PROVENANCE_FILE, PROVENANCE_PART_DIR, PROVENANCE_SHARD_DIR, rel } from '@civgraph/loader/paths.mjs';
import {
  budgetProblems, provenanceFiles, readProvenance, slimProvenance, writeProvenance,
} from '@civgraph/loader/election-provenance.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { unregisteredSourceKinds, withArticleKind } from '@civgraph/registries/source-kinds.mjs';
import { withLinkHealth } from '@civgraph/core/link-health.mjs';
import { SITE } from '@civgraph/config/config.js';
import { creditsFromLedger, withCredit } from '../lib/credited-sources.mjs';
import { figureStatements } from '../lib/figure-statements.mjs';
import { addedNote, best, onlyElectorate, onlyVoters, ordered, statusOf, withCorrections } from '../lib/provenance-order.mjs';
import { ownSources } from '../lib/provenance-own-sources.mjs';
import { withOwnLink } from '../lib/provenance-own-links.mjs';

const ELECTIONS = path.join('data', 'elections-source', 'data', 'elections');
const REVIEW = path.join('data', 'review-inputs', 'wikipedia-cited-sources', 'contest-sources.json');
const BIBLIOGRAPHY = path.join('data', 'elections', 'walker-volumes.json');
const BIBLIOGRAPHY_VERIFIED = path.join('data', 'elections', 'walker-verified-contests.json');
// Contests compared by eye with Walker's printed page, the agreeing ones joining the verified list
// (differences are noted): the 93 contested 1832-1880 contests whose import said Walker had no
// figures for the seat, and the contests withheld from the open-data downloads that stream C5
// read against his tables (4 Dec 2026).
const BIBLIOGRAPHY_FIGURE_CHECKS = [
  path.join('data', 'elections', 'walker-1832-1880-figure-checks.json'),
  path.join('data', 'elections', 'walker-withheld-checks.json'),
];
// The History of Parliament page each 1801-1832 Irish contest cites, with what was compared
// against it and what was taken from it (scripts/ingest/walker/import_walker_1801_1831.py).
const HOP_CITATIONS = path.join('data', 'elections', 'hop', 'hop-contest-citations.json');
// Re-readings of those pages (stream C5, 4 Dec 2026), laid over the import's citations: a record
// here sets the citation's checked flag and check text, and adds the citation where the import
// gave none.
const HOP_CHECKS = path.join('data', 'elections', 'hop', 'hop-contest-checks.json');
// Sources Civgraph fetched and compared figure by figure (data/elections/web-checked-sources.json):
// checked only where every compared figure agreed; otherwise the check says what differed.
const WEB_CHECKED = path.join('data', 'elections', 'web-checked-sources.json');
// Bodies whose contest files name the works their figures were read from (sources + checked).
const FILE_SOURCE_BODIES = new Set(['irish-house-of-commons']);
// The legislation each election was held under (legislation.gov.uk), keyed by body__date: listed on
// every contest of the election as contests[].legislation, with the instruments themselves once
// under the top-level legislation map. Not a source of the figures, so it never changes a status.
const LEGISLATION = path.join('data', 'elections', 'legislation-citations.json');
// Links the link review found dead, each with the copy to show instead (scripts/build/build-dead-links.mjs):
// a citation of one is marked urlDead and carries that copy as its archiveUrl.
const DEAD_LINKS = path.join('data', 'database', 'dead-links.json');
// The newspaper archives' codes for their papers: which archive address is the page a source names.
const ARCHIVE_PAPERS = path.join('data', 'elections', 'newspaper-archive-papers.json');
// The corrections found by checking contests against a named source (applySourceCheckedFixes in the
// election manifest lays them over the imported files): each record's source, and its additional
// sources, become citations of the contest it corrects (Elections review of 28 Nov 2026, C1). A
// fill from a source (gap-fill: the import had no figures) is transcribed, not checked; any other
// correction was made by checking the contest against the source, for what the category names. A
// figure the contest did not have is added, not corrected, and its note says so (ADDED).
const CORRECTIONS_FILE = path.join('data', 'elections', 'corrections', 'source-checked-fixes.json');
// The Dáil and Seanad 2020 contests read against How Ireland Voted 2020 (2021): agreement, and
// each figure the volume gives differently (bibliographyLayer).
const HIV2020_CHECKS = path.join('data', 'elections', 'hiv2020-checks.json');
// The notices that print the names and descriptions on the ballot paper, shown beside a candidate's
// usual name and party, and the declarations that print the order members were elected in
// (applyBallotNames, applyBallotDescriptions and applyOrderOfElection in the election manifest).
const BALLOT_FILES = ['ballot-names.json', 'ballot-descriptions.json', 'order-of-election.json'].map((f) => path.join('data', 'elections', f));
const CONTEST_PREFIX = 'data/elections-source/data/elections/';
// Count sidecars the election manifest lays over a body's contests, read from an official results
// book: each names the book and page its counts and poll figures are taken from. A sidecar from
// anywhere else (the European counts of 1999-2009 and 2024 are ElectionsIreland.org's) is not a book.
const COUNT_BOOKS = { 'ireland-local': path.join('data', 'elections', 'roi-local-counts'), 'ireland-european': path.join('data', 'elections', 'europe-counts') };
const COUNT_BOOK_HOST = 'opendata.housing.gov.ie';
// The Dail count files whose counts are a Wikipedia table's: the article is cited for them, and their
// licence follows it (open-data-terms.json bindsCounts; owner approval of 7 Dec 2026). A count file
// replaced by one from an official source names that source, and the citation goes with the old file.
const WIKIPEDIA_COUNTS = { body: 'dail-eireann', root: path.join('data', 'elections', 'dail-wikipedia-counts'), host: 'en.wikipedia.org' };
// The Dail count files read from a returning officer's own result sheet (import_dail_byelection_sheets.py, OWN_SHEETS).
const RETURNING_OFFICERS = new Set(['dublincountyreturningofficer.com', 'corkreturningofficer.com']);
/** @param {string | null | undefined} url a citation's address without its page */
const bookOf = (url) => String(url || '').replace(/#.*$/, '');
// The results compilations used with credit to their compiler (owner, 29 Nov 2026): the public
// source ledger's 'used-with-credit' entries. Every citation of one names the compiler.
const SOURCE_LEDGER = path.join('data', 'database', 'source-ledger.json');
/** What a correction of each category checked, as its citation says it. */
const CORRECTION_SUPPLIES = /** @type {Record<string, string>} */ ({
  'gap-fill': 'candidates, votes and winners', winners: 'who was elected', winner: 'who was elected',
  names: 'candidate names', 'candidate-name': 'candidate names', party: 'party labels', 'party-labels': 'party labels',
  figures: 'figures', arithmetic: 'figures', votes: 'votes', 'first-preferences': 'first preferences',
  electorate: 'electorate', quota: 'quota', stages: 'count stages', count: 'count stages',
  'missing-candidates': 'missing candidates', 'auto-return': "the Ceann Comhairle's automatic return",
  date: 'date', 'person-identity': 'candidate identity', 'source-check': 'figures', constituency: 'constituency', 'total-poll-added': 'total poll',
});
/** The categories whose figure the contest did not have. */
const ADDED = new Set(['total-poll-added']);
const OUT = PROVENANCE_FILE;
// Per-election shards for the browser. The whole document is 25 MB, far too much to fetch, so the app
// loads only the election it is showing, keyed by the constituency name it already has.
const SHARD_DIR = PROVENANCE_SHARD_DIR;
const CHECK = process.argv.includes('--check');

/**
 * A source of a contest's figures, as every layer writes it (an undefined title or publisher is left out of the JSON).
 * @typedef {{ title: string | null | undefined, publisher: string | null | undefined, url: string | null, archiveUrl: string | null, host: string | null,
 *   kind: string | null, origin: string, basis: string | null, scope: string | null, checked: boolean, check: string | null,
 *   match: string | null, document: { url: string, archiveUrl: string | null, label: string | null } | null,
 *   supplies?: string[], locator?: string | null, edition?: string | null, accessed?: string, urlDead?: true,
 *   electorateOnly?: true, added?: string }} Source electorateOnly: named for the electorate or the number who voted and nothing else (provenance-order.mjs); added: the figure a correction added from it; neither is written out
 */
/** A printed source recorded in a contest file. @typedef {import('../lib/provenance-own-sources.mjs').PrintedSource} PrintedSource */
/** A work a contest file names as its source (the Irish Parliament polls). @typedef {{ title?: string, publisher?: string, kind?: string, url?: string, note?: string }} FileSource */
/** A contest file, the fields read. @typedef {{ constituency?: unknown, Constituency?: unknown, source_url?: unknown, source?: PrintedSource, sources?: FileSource[], checked?: unknown, figureSources?: unknown }} ContestFile */
/** @typedef {{ file: string, body: string, date: string, constituency: string, sourceUrl: string | null, printed: PrintedSource | null, fileSources: FileSource[], fileCheck: string | null, doc: ContestFile }} DiskContest */
/**
 * A source in the Wikipedia review file.
 * @typedef {{ url?: string, title?: string, publisher?: string, archiveUrl?: string, host?: string, kind?: string, basis?: string, scope?: string,
 *   checkedByCivgraph?: unknown, check?: string, document?: { url: string, archiveUrl?: string, label?: string } }} ReviewSource
 */
/**
 * A row of the Wikipedia review file (contest-sources.json).
 * @typedef {{ civgraph?: { file?: string, match?: string | null } | null, verifyingSources?: ReviewSource[], citedSources?: ReviewSource[],
 *   relatedWikipedia?: string | { url?: string } | null }} ReviewRow
 */
/** @typedef {{ sources: Source[], relatedWikipedia: string | null }} WikiEntry */
/** A volume's coverage: a body and dates, and (where it gives figures for some of a day's contests only) their files. @typedef {{ body: string, from: string, to: string, section?: string, files?: string[] }} VolumeRule */
/**
 * A printed volume of walker-volumes.json.
 * @typedef {{ id?: string, title: string, publisher?: string, url?: string, archiveUrl?: string, kind?: string, editor?: string,
 *   year?: number | string, rules?: VolumeRule[] }} Volume
 */
/** A contest read against a volume. @typedef {{ file?: string, status?: string, figuresAgreed?: number, page?: number, unopposed?: boolean }} VerifiedRecord */
/**
 * A record of the corrections overlays (data/elections/corrections/*.json): each file's records carry the fields its
 * overlay reads.
 * @typedef {{ status?: string, sourceFile?: string, source?: { title?: string }, proposedValue: number, currentValue: number, electorate: number,
 *   resolvedBy?: { author?: string, title?: string, year?: number | string, locator?: string }, field?: string, candidate?: string, page?: unknown,
 *   walkerCode?: string, imported?: string, gallagher?: GallagherFigures, site?: { validVotes?: number, electorate?: unknown }, decision?: string,
 *   heldAgrees?: boolean, volume?: string, held?: number, totalPoll?: number, spoilt?: number, note?: string, table?: string, confidence?: string,
 *   replaces?: number, heldSource?: { volume: string, page: number, via?: string }, alsoPrintedIn?: Array<{ volume: string, page: number, cite: string, reads?: string }> }} CorrectionRecord
 */
/**
 * An 1863 contest's figure in H.C. 1864 (350) (walker-1973-electorates.json, return1864).
 * @typedef {{ sourceFile: string, electorate: number, column1862: number, scan?: string }} Return1864Contest
 */
/** @typedef {{ validVotes?: number, electorate: number }} GallagherFigures */
/** @typedef {{ records?: CorrectionRecord[], provenance?: { source?: { title?: string } }, source?: { title?: string }, return1864?: { id: string, page: number, contests: Return1864Contest[] } }} CorrectionsFile */
/**
 * A general-election article of wikipedia-uk-elections-ireland.json.
 * @typedef {{ isRedirect?: boolean, year?: number, title: string, category?: string, url?: string,
 *   citations?: { url?: string, title?: string, archiveUrl?: string }[] }} ArticleRecord
 */
/** @typedef {{ url?: string | undefined, sources: Source[] }} ArticleEntry */
/**
 * A History of Parliament contest citation.
 * @typedef {{ file: string, supplies?: string[], title: string, publisher?: string, url: string, checked?: unknown, check?: string,
 *   editor?: string, year?: number | string }} HopRecord
 */
/**
 * A source Civgraph fetched and compared (web-checked-sources.json).
 * @typedef {{ file: string, title?: string, publisher?: string, url?: string, archiveUrl?: string, kind?: string, scope?: string,
 *   checked?: unknown, check?: string, compared?: string[], disagreements?: unknown[], accessed?: string }} WebCheckRecord
 */
/** A source as a ballot file names it: its id, or its id and page. @typedef {string | { id: string, page: string }} BallotSource */
/** @typedef {{ id: string, label?: string, url?: string, basis?: string, note?: string, elections?: string[] }} LegislationItem */
/**
 * A contest's entry in a per-election shard.
 * @typedef {{ constituency: string, status: string, relatedWikipedia: string | null, source: Record<string, unknown>, otherSources: number,
 *   figureNotes?: { title: string | null | undefined, text: string }[] }} ShardContest
 */
/** @typedef {{ schemaVersion: number, key: string, contests: Record<string, ShardContest> }} Shard */

const readJson = (/** @type {string} */ p) => JSON.parse(readFileSync(p, 'utf8'));
// an undefined url throws in new URL, and has no host
const hostOf = (/** @type {string | undefined} */ url) => { try { return new URL(/** @type {string} */ (url)).host; } catch { return null; } };

/** Every contest on disk, with the source_url its file carries (null where there is none). */
function contestsOnDisk() {
  /** @type {DiskContest[]} */
  const out = [];
  for (const body of readdirSync(ELECTIONS, { withFileTypes: true })) {
    if (!body.isDirectory()) continue;
    for (const date of readdirSync(path.join(ELECTIONS, body.name), { withFileTypes: true })) {
      if (!date.isDirectory()) continue;
      for (const f of readdirSync(path.join(ELECTIONS, body.name, date.name))) {
        if (!f.endsWith('.json') || f.startsWith('_')) continue;
        const rel = `${body.name}/${date.name}/${f}`;
        /** @type {ContestFile} */
        let doc = {};
        try { doc = readJson(path.join(ELECTIONS, body.name, date.name, f)); } catch { /* unreadable: still list it */ }
        const named = typeof doc.constituency === 'string' ? doc.constituency
          : typeof doc.Constituency === 'string' ? doc.Constituency
            : f.replace(/\.json$/, '').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        out.push({
          file: rel,
          body: body.name,
          date: date.name,
          constituency: named,
          sourceUrl: typeof doc.source_url === 'string' ? doc.source_url : null,
          // A printed source the figures were transcribed from (a newspaper report), recorded
          // in the contest file as {title, publisher, check}.
          printed: doc.source && typeof doc.source === 'object' && doc.source.title ? doc.source : null,
          // The works an Irish Parliament poll names as its sources, with what was read from them
          // (checked: "figures read from the article's page"): cited as the sources its figures
          // were transcribed from. Other bodies' files that carry a sources list (the 1801-1831
          // Westminster imports) are cited through their own layers (hop, bibliography) instead.
          // A file that says which of its sources gave each figure (figureSources) cites them all.
          fileSources: (doc.figureSources || (FILE_SOURCE_BODIES.has(body.name) && typeof doc.checked === 'string')) && Array.isArray(doc.sources)
            ? doc.sources.filter((s) => s && typeof s === 'object' && s.title && s.title !== doc.source?.title) : [],
          fileCheck: typeof doc.checked === 'string' ? doc.checked : null,
          doc,
        });
      }
    }
  }
  return out.sort((a, b) => a.file.localeCompare(b.file));
}

/**
 * Add a source to a list, or upgrade the one already there for the same URL. The same URL can
 * reach us twice -- two rows of the review file can cover one contest, and one of them may cite a
 * source without having checked it. The reading that was checked has to win, or the contest loses
 * its verification to a duplicate that happened to arrive first.
 * @param {Source[]} list
 * @param {Source} s
 */
function addSource(list, s) {
  const at = list.findIndex((p) => p.url === s.url);
  if (at < 0) list.push(s);
  else if (s.checked && !/** @type {Source} */ (list[at]).checked) list[at] = s;
}

/**
 * Citation rows from the review file, keyed by contest path. Returns [map, stats].
 * @returns {[Map<string, WikiEntry>, { present: boolean, rows: number, unmatched: number, licence: string | null }]}
 */
function wikipediaLayer() {
  if (!existsSync(REVIEW)) return [new Map(), { present: false, rows: 0, unmatched: 0, licence: null }];
  /** @type {{ licence?: unknown } & (ReviewRow[] | Record<string, unknown>)} */
  const doc = readJson(REVIEW);
  // the rows are the list itself, or the longest list in the file
  /** @type {ReviewRow[]} */
  const rows = Array.isArray(doc) ? doc
    : Object.values(doc).filter(Array.isArray).sort((a, b) => b.length - a.length)[0] ?? [];
  const licence = typeof doc?.licence === 'string' ? doc.licence : null;
  /** @type {Map<string, WikiEntry>} */
  const map = new Map();
  let unmatched = 0;
  for (const row of rows) {
    const file = row?.civgraph?.file;
    if (!file) { unmatched += 1; continue; }
    const match = row?.civgraph?.match ?? null;
    /** @type {Source[]} */
    const sources = [];
    for (const [list, checkedDefault] of /** @type {[ReviewSource[] | undefined, boolean][]} */ ([[row.verifyingSources, true], [row.citedSources, false]])) {
      for (const s of list ?? []) {
        if (!s?.url) continue;
        addSource(sources, {
          // Wikipedia writes a bar inside a citation as its {{!}} template.
          title: s.title?.replaceAll('{{!}}', '|') ?? null,
          publisher: s.publisher ?? null,
          url: s.url,
          archiveUrl: s.archiveUrl ?? null,
          host: s.host ?? hostOf(s.url),
          kind: s.kind ?? null,
          origin: 'wikipedia-citation',
          basis: s.basis ?? null,
          scope: s.scope ?? null,
          checked: typeof s.checkedByCivgraph === 'boolean' ? s.checkedByCivgraph : checkedDefault,
          check: s.check ?? null,
          match,
          document: s.document ? {
            url: s.document.url,
            archiveUrl: s.document.archiveUrl ?? null,
            label: s.document.label ?? null,
          } : null,
        });
      }
    }
    // Checked sources first, then the rest; both keep the order the harvest gave them.
    sources.sort((a, b) => Number(b.checked) - Number(a.checked));
    const related = typeof row.relatedWikipedia === 'string' ? row.relatedWikipedia
      : row.relatedWikipedia?.url ?? null;
    const prev = map.get(file);
    if (prev) { for (const s of sources) addSource(prev.sources, s); continue; }
    map.set(file, { sources, relatedWikipedia: related });
  }
  return [map, { present: true, rows: rows.length, unmatched, licence }];
}

/**
 * Printed works whose stated coverage includes a contest. Coverage is declared per body and date
 * range in walker-volumes.json, read from each volume's own contents page; nothing is inferred
 * from the scans. A contest can be covered by more than one volume -- the 1918 general election is
 * in both -- and each is cited separately, because they are different books a reader may consult.
 * @returns {[Map<string, unknown> | ((body: string, date: string, file: string) => Source[]), { present: boolean, volumes: number, rows?: number, rules?: number }]}
 */
function bibliographyLayer() {
  if (!existsSync(BIBLIOGRAPHY)) return [new Map(), { present: false, volumes: 0, rows: 0 }];
  /** @type {{ volumes?: Volume[] }} */
  const doc = readJson(BIBLIOGRAPHY);
  /** @type {{ v: Volume, r: VolumeRule, files: Set<string> | null }[]} */
  const rules = [];
  for (const v of doc.volumes ?? []) {
    for (const r of v.rules ?? []) rules.push({ v, r, files: r.files ? new Set(r.files.map((f) => f.replace(CONTEST_PREFIX, ''))) : null });
  }
  // Contests whose figures have actually been read against the volume and agreed.
  // Without this every citation says `checked: false`, which understates what is known:
  // a citation nobody has opened and one whose figures were compared and matched are
  // different claims. A contest is listed only where every compared figure agreed.
  /** @type {Map<string, VerifiedRecord>} */
  const verified = new Map();
  if (existsSync(BIBLIOGRAPHY_VERIFIED)) {
    for (const r of /** @type {{ records?: VerifiedRecord[] }} */ (readJson(BIBLIOGRAPHY_VERIFIED)).records ?? []) {
      // The verified list records a repo-relative path; a contest here is keyed by
      // its path relative to the elections directory. Without trimming the prefix the
      // two never meet and every citation stays unchecked.
      if (r.file) verified.set(String(r.file).replace('data/elections-source/data/elections/', ''), r);
    }
  }
  /** @type {VerifiedRecord[]} */
  const figureChecks = BIBLIOGRAPHY_FIGURE_CHECKS.flatMap((file) => (existsSync(file) ? /** @type {{ records?: VerifiedRecord[] }} */ (readJson(file)).records ?? [] : []));
  for (const r of figureChecks) {
    // a missing count compares as none
    if (r.file && r.status === 'agrees' && /** @type {number} */ (r.figuresAgreed) > 0) verified.set(String(r.file).replace('data/elections-source/data/elections/', ''), r);
  }
  // Figures the manifest build takes FROM a volume (the Walker corrections overlay), and figures
  // where the volume and Civgraph disagree and the disagreement is still open. Both belong on the
  // citation: the first says what the reader is looking at came from this book, the second that
  // this book says otherwise.
  /** @type {Map<string, Map<string, string[]>>} */
  const supplied = new Map();
  /**
   * @param {string | undefined} file
   * @param {string | undefined} title
   * @param {string} text
   */
  const note = (file, title, text) => {
    if (!file || !title) return;
    const key = String(file).replace('data/elections-source/data/elections/', '');
    const byTitle = supplied.get(key) ?? new Map();
    byTitle.set(title, [...(byTitle.get(title) ?? []), text]);
    supplied.set(key, byTitle);
  };
  /** @type {(name: string) => CorrectionsFile | null} */
  const corrections = (name) => {
    const full = path.join('data', 'elections', 'corrections', name);
    return existsSync(full) ? readJson(full) : null;
  };
  for (const r of corrections('walker-electorate-review.json')?.records ?? []) {
    if (r.status === 'applied') note(r.sourceFile, r.source?.title, `electorate ${r.proposedValue.toLocaleString('en-GB')} taken from this volume`);
    if (r.status === 'held') note(r.sourceFile, r.source?.title, `this volume gives an electorate of ${r.proposedValue.toLocaleString('en-GB')}; the difference is unresolved`);
    // Settled by a third compilation that agrees with the figure shown: say so, and which.
    if (r.status === 'resolved-kept') {
      note(r.sourceFile, r.source?.title, `this volume gives an electorate of ${r.proposedValue.toLocaleString('en-GB')}; `
        + `${r.resolvedBy?.author ?? 'a third source'}, ${r.resolvedBy?.title ?? ''} (${r.resolvedBy?.year ?? ''}), ${r.resolvedBy?.locator ?? ''}, gives ${r.currentValue.toLocaleString('en-GB')}, the figure shown`);
    }
  }
  const pre1918 = corrections('walker-pre1918-electorates.json');
  // each loop below runs only over a file that was read
  // A record names its own volume where it is not the file's (Belfast East 1931, from the 1918-92 volume);
  // where the import already holds the same figure (the Dail 1918 files), the volume agrees rather than supplies it.
  for (const r of pre1918?.records ?? []) {
    note(r.sourceFile, r.source?.title ?? /** @type {CorrectionsFile} */ (pre1918).provenance?.source?.title,
      `electorate ${r.electorate.toLocaleString('en-GB')} ${r.heldAgrees ? 'agrees with' : 'taken from'} this volume`);
  }
  // Walker's tables of the Irish electorate (Irish Historical Studies, 1973), cited by table and page:
  // the electorate taken from the article where the contest held none; the same figure as the one
  // held (the citation is then checked); or a different one, given beside the figure shown.
  const ihs1973 = (doc.volumes ?? []).find((v) => v.id === 'ihs-walker-1973');
  /** @type {Map<string, string>} */
  const ihs1973Checked = new Map();
  // Walker's 1978 volume is named where its figure is the one shown beside the article's, or the one
  // the article's replaced (the 1880 contests), or where it prints the figure filled (Cavan 1885).
  const walker1978 = (doc.volumes ?? []).find((v) => v.id === 'walker-1801-1922');
  const ihs1973File = corrections('walker-1973-electorates.json');
  for (const r of ihs1973File?.records ?? []) {
    const at = `Table ${r.table}, p. ${r.page}${r.confidence === 'medium' ? "; digits of the scan repaired from the table's totals" : ''}`;
    const figure = r.electorate.toLocaleString('en-GB');
    // Dod's Parliamentary Companion beside an 1880 figure, as its scan reads, and (Dundalk) the Précis of Official Papers.
    const dod = (r.alsoPrintedIn ?? []).filter((x) => x.volume !== 'walker-1801-1922').map((x) => `; ${x.cite} reads ${x.reads}`).join('');
    if (r.status === 'applied' && r.replaces != null) {
      note(r.sourceFile, ihs1973?.title, `electorate ${figure} taken from this article (${at}; the Home Office return H.C. 1880 (117)) in place of the ${r.replaces.toLocaleString('en-GB')} imported (${r.decision})${dod}`);
      if (r.heldSource) note(r.sourceFile, walker1978?.title, `this volume gives an electorate of ${r.replaces.toLocaleString('en-GB')} (p. ${r.heldSource.page}); the figure shown is Irish Historical Studies 18 (1973), Table ${r.table}`);
    } else if (r.status === 'applied') {
      note(r.sourceFile, ihs1973?.title, `electorate ${figure} taken from this article (${at})`);
      for (const x of (r.alsoPrintedIn ?? []).filter((y) => y.volume === 'walker-1801-1922')) note(r.sourceFile, walker1978?.title, `electorate ${figure} agrees with this volume (p. ${x.page})`);
    }
    if (r.status === 'agrees') {
      note(r.sourceFile, ihs1973?.title, `electorate ${figure} agrees with this article (${at})`);
      ihs1973Checked.set(String(r.sourceFile).replace(CONTEST_PREFIX, ''), `electorate read from the article (${at}) and agreed with ours`);
    }
    if (r.status === 'held' && r.heldSource) {
      note(r.sourceFile, ihs1973?.title, `this article gives an electorate of ${figure} (${at}; the Home Office return H.C. 1880 (117))${dod}; the figure shown is kept (owner, 13 Dec 2026)`);
      note(r.sourceFile, walker1978?.title, `electorate ${/** @type {number} */ (r.held).toLocaleString('en-GB')} shown is this volume's (p. ${r.heldSource.page}); Irish Historical Studies 18 (1973), Table ${r.table}, gives ${figure}`);
    } else if (r.status === 'held') {
      note(r.sourceFile, ihs1973?.title, `this article gives an electorate of ${figure} (${at}); the figure shown is kept until a second source settles it`);
    }
  }
  // H.C. 1864 (350): the 1863 column is the source of each 1863 contest's electorate (owner, 13 Dec 2026).
  const return1864 = ihs1973File?.return1864;
  const return1864Volume = (doc.volumes ?? []).find((v) => v.id === return1864?.id);
  /** @type {Map<string, string>} */
  const return1864Checked = new Map();
  for (const c of return1864?.contests ?? []) {
    const other = c.column1862 === c.electorate ? 'the same' : c.column1862.toLocaleString('en-GB');
    const scan = c.scan ? ` (${c.scan})` : '';
    note(c.sourceFile, return1864Volume?.title, `electorate ${c.electorate.toLocaleString('en-GB')} agrees with this return's 1863 column (p. ${return1864?.page})${scan}; its 1862 column gives ${other}`);
    return1864Checked.set(String(c.sourceFile).replace(CONTEST_PREFIX, ''), `electorate read from the return's 1863 column (p. ${return1864?.page})${scan} and agreed with ours`);
  }
  const seats = corrections('walker-seat-corrections.json');
  for (const r of seats?.records ?? []) {
    if (r.status === 'applied') note(r.sourceFile, /** @type {CorrectionsFile} */ (seats).provenance?.source?.title, `seat count (${r.proposedValue}) taken from this volume`);
  }
  // Figures this volume prints differently, found when the 93 contests above were compared (p. = printed page):
  // taken from it where settled for it, otherwise its figure is given beside the one shown.
  const figureFixes = corrections('walker-1832-1880-figure-corrections.json');
  for (const r of figureFixes?.records ?? []) {
    const what = r.field === 'electorate' ? 'electorate' : `${r.candidate}'s vote`;
    const n = (/** @type {unknown} */ v) => Number(v).toLocaleString('en-GB');
    if (r.status === 'applied') note(r.sourceFile, /** @type {CorrectionsFile} */ (figureFixes).source?.title, `${what} ${n(r.proposedValue)} taken from this volume (p. ${r.page}); imported as ${n(r.currentValue)}`);
    if (r.status === 'held') note(r.sourceFile, /** @type {CorrectionsFile} */ (figureFixes).source?.title, `this volume gives ${r.field === 'electorate' ? 'an electorate of' : `${r.candidate}`} ${n(r.proposedValue)} (p. ${r.page}); the figure shown is kept until a second source settles it`);
  }
  // Party labels the overlay takes from this volume in place of the import's.
  const parties = corrections('walker-party-corrections.json');
  for (const r of parties?.records ?? []) {
    if (r.status === 'applied') note(r.sourceFile, /** @type {CorrectionsFile} */ (parties).source?.title, `${r.candidate}'s party (${r.proposedValue}) taken from this volume, which prints ${r.walkerCode} (p. ${r.page}); imported as ${r.imported}`);
  }

  // Gallagher, Irish Elections 1922-44: a contest is checked where his valid poll is ours; the
  // electorates the overlay takes from him, and the tiebreaks decided for him, are noted; the
  // 1923-44 by-elections were built from him and cross-checked against two other sources.
  const gallagher = (doc.volumes ?? []).find((v) => v.id === 'gallagher-1922-44');
  /** @type {Map<string, string>} */
  const gallagherChecked = new Map();
  if (gallagher) {
    for (const r of corrections('gallagher-dail-electorates.json')?.records ?? []) {
      const key = String(r.sourceFile || '').replace('data/elections-source/data/elections/', '');
      // an empty fallback: its electorate is read only for a fill or a decision, which carry the figures
      const g = r.gallagher ?? /** @type {GallagherFigures} */ ({});
      if (g.validVotes && r.site?.validVotes === g.validVotes) {
        gallagherChecked.set(key, 'valid poll read from the volume and agreed with ours');
      }
      if (r.status === 'fill') note(r.sourceFile, gallagher.title, `electorate ${g.electorate.toLocaleString('en-GB')} taken from this volume`);
      if (r.decision === 'gallagher') {
        note(r.sourceFile, gallagher.title, `electorate ${g.electorate.toLocaleString('en-GB')} taken from this volume in place of ${Number(r.site?.electorate).toLocaleString('en-GB')}`);
      }
    }
    const byes = path.join('data', 'elections', 'gallagher-byelections-1923-44.json');
    if (existsSync(byes)) {
      const slug = (/** @type {unknown} */ s) => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      for (const b of /** @type {{ records?: { date: string, constituency: string }[] }} */ (readJson(byes)).records ?? []) {
        gallagherChecked.set(`dail-eireann/${b.date}/${slug(b.constituency)}.json`,
          'results taken from this volume and cross-checked against ElectionsIreland and Wikipedia');
      }
    }
    note('data/elections-source/data/elections/dail-eireann/1932-02-16/carlow-kilkenny.json', gallagher.title,
      "Richard Holohan's result and Denis Gorey's final count restored from this volume (p. 126); the Wikipedia table lost them");
  }

  // Elliott, Northern Ireland Parliamentary Election Results 1921-1972: contests whose results
  // were read from the volume and agreed (data/elections/elliott-verified-contests.json).
  /** @type {Map<string, string>} */
  const elliottChecked = new Map();
  const elliottVolume = (doc.volumes ?? []).find((v) => v.id === 'elliott-1921-72');
  for (const r of corrections('elliott-stormont-electorates.json')?.records ?? []) {
    note(r.sourceFile, elliottVolume?.title, `electorate ${Number(r.electorate).toLocaleString('en-GB')} taken from this volume (the same figure on David Boothroyd's Stormont results site)`);
  }
  const ELLIOTT_VERIFIED = path.join('data', 'elections', 'elliott-verified-contests.json');
  if (existsSync(ELLIOTT_VERIFIED)) {
    for (const r of /** @type {{ records?: VerifiedRecord[] }} */ (readJson(ELLIOTT_VERIFIED)).records ?? []) {
      // a missing count compares as none
      if (r.file && (r.unopposed || /** @type {number} */ (r.figuresAgreed) > 0)) {
        elliottChecked.set(String(r.file).replace('data/elections-source/data/elections/', ''),
          `${r.unopposed ? 'unopposed' : `${r.figuresAgreed} figures`}, p. ${r.page}`);
      }
    }
  }

  // Gallagher, Marsh and Reidy, How Ireland Voted 2020: the Dáil and Seanad 2020 contests read
  // against its appendix A and chapter 12 (data/elections/hiv2020-checks.json). A contest that
  // agrees marks the citation checked; each figure it gives differently is noted beside ours.
  /** @type {Map<string, string>} */
  const hivChecked = new Map();
  // A contest compared but not agreed in full: what agreed and what did not, said on the unchecked citation.
  /** @type {Map<string, string>} */
  const hivCompared = new Map();
  const hivVolume = (doc.volumes ?? []).find((v) => v.id === 'hiv-2020');
  if (hivVolume && existsSync(HIV2020_CHECKS)) {
    /** @type {{ records?: { file: string, status: string, check: string, differences?: { note: string }[] }[] }} */
    const hiv = readJson(HIV2020_CHECKS);
    for (const r of hiv.records ?? []) {
      const key = r.file.replace(CONTEST_PREFIX, '');
      (r.status === 'agrees' ? hivChecked : hivCompared).set(key, r.check);
      for (const d of r.differences ?? []) note(r.file, hivVolume.title, d.note);
    }
  }

  // Dáil Éireann's official result volumes (Election Results and Transfer of Votes, 1973-97):
  // contests whose count sheet was read from the volume, every count closing by its own
  // arithmetic (data/elections/oireachtas-dail-count-sheets.json, written by
  // scripts/ingest/oireachtas/import_dail_count_sheets.py).
  /** @type {Map<string, string>} */
  const oireachtasChecked = new Map();
  const OIREACHTAS_SHEETS = path.join('data', 'elections', 'oireachtas-dail-count-sheets.json');
  if (existsSync(OIREACHTAS_SHEETS)) {
    for (const r of /** @type {{ records?: { file: string, pdfPage: number, method?: string }[] }} */ (readJson(OIREACHTAS_SHEETS)).records ?? []) {
      oireachtasChecked.set(r.file, `every count read from the volume (PDF page ${r.pdfPage})${r.method === 'eye' ? ', the whole sheet by eye,' : r.method === 'ocr-arithmetic+eye' ? ', some figures by eye from the page,' : ''} and checked by the sheet's own arithmetic; the counts shown are taken from it`);
    }
  }

  // The bye-election sheets of the 1954-69 volumes, read by eye (import_dail_byelection_sheets.py).
  const OIREACHTAS_BYES = path.join('data', 'elections', 'oireachtas-dail-byelection-sheets.json');
  if (existsSync(OIREACHTAS_BYES)) {
    /** @type {{ records: { file: string, pdfPage: number, issuedBy?: string }[], singleCount: { file: string, pdfPage: number }[] }} */
    const byes = readJson(OIREACHTAS_BYES);
    for (const r of byes.records.filter((x) => !x.issuedBy)) oireachtasChecked.set(r.file, `every count read by eye from the volume (PDF page ${r.pdfPage}) and checked by the sheet's own arithmetic; the counts shown are taken from it`);
    for (const r of byes.singleCount) oireachtasChecked.set(r.file, `first preferences read from the volume (PDF page ${r.pdfPage}), which prints one count only, and agreed with ours`);
  }
  // The Dail electorates of 1948-89 (the official volumes, and Walker for 1948 and 1951).
  for (const r of corrections('dail-electorates-1948-89.json')?.records ?? []) {
    const volume = (doc.volumes ?? []).find((v) => v.id === r.volume);
    const n = (/** @type {unknown} */ v) => Number(v).toLocaleString('en-GB');
    const page = `(${String(r.volume).startsWith('walker') ? 'p.' : 'PDF page'} ${r.page})`;
    const poll = r.totalPoll ? `; total votes ${n(r.totalPoll)} and invalid votes ${n(r.spoilt)} taken from it` : '';
    const what = r.status === 'kept' ? `this volume gives an electorate of ${n(r.electorate)} ${page}; the figure shown is ElectionsIreland's`
      : `electorate ${n(r.electorate)} ${r.status === 'agrees' ? 'agrees with' : 'taken from'} this volume ${page}${r.status === 'replace' ? `; imported as ${n(r.held)}` : ''}${poll}`;
    note(r.sourceFile, volume?.title, r.note ? `${what}. ${r.note.replace(/\.$/, '')}` : what);
  }

  // The total poll and spoiled votes Nealon's Guides supplied (1997, and the European elections of 1999 and 2009).
  for (const r of corrections('nealon-polls.json')?.records ?? []) {
    const n = (/** @type {unknown} */ v) => Number(v).toLocaleString('en-GB');
    note(r.sourceFile, (doc.volumes ?? []).find((v) => v.id === r.volume)?.title, `total votes ${n(r.totalPoll)} and invalid votes ${n(r.spoilt)} taken from this volume (p. ${r.page})`);
  }

  /**
   * @param {string} body
   * @param {string} date
   * @param {string} file
   */
  const forContest = (body, date, file) => {
    const day = String(date).slice(0, 10);
    /** @type {Source[]} */
    const out = [];
    for (const { v, r, files } of rules) {
      if (r.body !== body || day < r.from || day > r.to) continue;
      // A rule that names its contests (a source giving figures for some of a day's contests only).
      if (files && !files.has(file)) continue;
      const notes = supplied.get(file)?.get(v.title) ?? [];
      // Each volume answers for its own check: Walker's list says nothing about Gallagher.
      const walkerCheck = String(v.id || '').startsWith('walker') ? (verified.get(file) ?? null) : null;
      const ownCheck = v.id === 'gallagher-1922-44' ? (gallagherChecked.get(file) ?? null)
        : v.id === 'elliott-1921-72' ? (elliottChecked.get(file) ?? null)
          : v.id === 'ihs-walker-1973' ? (ihs1973Checked.get(file) ?? null)
          : v.id === 'hc-1864-350' ? (return1864Checked.get(file) ?? null)
          : v.id === 'hiv-2020' ? (hivChecked.get(file) ?? null)
          : String(v.id || '').startsWith('oireachtas-dail-results-') ? (oireachtasChecked.get(file) ?? null) : null;
      out.push({
        ...(notes.length ? { supplies: notes } : {}),
        title: v.title,
        publisher: v.publisher,
        url: v.url ?? null,
        archiveUrl: v.archiveUrl ?? null,
        host: v.url ? new URL(v.url).host : null,
        kind: v.kind ?? 'academic',
        origin: 'bibliography',
        basis: 'stated-coverage',
        scope: 'this contest',
        checked: Boolean(walkerCheck || ownCheck),
        check: walkerCheck
          ? `${walkerCheck.figuresAgreed} figure(s) read from the volume and agreed with ours`
          : ownCheck
          ?? (v.id === 'hiv-2020' ? hivCompared.get(file) : null)
          ?? 'the volume covers this body and date; its figures have not been checked against ours',
        match: null,
        document: null,
        locator: r.section ?? null,
        edition: [v.editor, v.year].filter(Boolean).join(', ') || null,
      });
    }
    return out;
  };
  return [forContest, { present: true, volumes: (doc.volumes ?? []).length, rules: rules.length }];
}

/**
 * The Wikipedia article for a whole general election, and the sources it cites.
 *
 * Harvested by scripts/ingest/walker/harvest_wikipedia_full.py from the two categories of UK general
 * elections in Ireland and Northern Ireland, and committed, so this layer -- unlike the
 * per-contest wikipedia-citation layer above -- builds without any working material.
 *
 * These are ARTICLE-scope citations: given for the election as a whole, not for one seat. They
 * sort below anything narrower and never make a contest verified. Thirteen category entries are
 * redirects to the UK-wide article (no Ireland-specific article exists for 1802-1852); they carry
 * no citations and are skipped.
 *
 * An article is matched to the Civgraph election of the same body whose date falls in its year,
 * taking the date with the most contests so by-elections in the same year are not mistaken for
 * the general election. Where two general elections share a year (1910, 1974) the month in the
 * title decides.
 */
const WIKIPEDIA_ELECTIONS = path.join('data', 'elections', 'wikipedia-uk-elections-ireland.json');
const MONTHS = { january: '01', february: '02', october: '10', december: '12' };

/** @returns {[Map<string, unknown> | ((body: string, date: string) => ArticleEntry | null), { present: boolean, articles: number, matched: number }]} */
function wikipediaArticleLayer() {
  if (!existsSync(WIKIPEDIA_ELECTIONS)) return [new Map(), { present: false, articles: 0, matched: 0 }];
  /** @type {{ records?: ArticleRecord[] }} */
  const doc = readJson(WIKIPEDIA_ELECTIONS);
  /** @type {Map<string, ArticleEntry>} */
  const byElection = new Map();
  let matched = 0;
  const datesOf = (/** @type {string} */ body) => {
    const dir = path.join(ELECTIONS, body);
    if (!existsSync(dir)) return [];
    return readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}/.test(d.name))
      .map((d) => ({ date: d.name, n: readdirSync(path.join(dir, d.name)).filter((f) => f.endsWith('.json')).length }));
  };
  for (const rec of doc.records ?? []) {
    if (rec.isRedirect || !rec.year) continue;
    const month = Object.entries(MONTHS).find(([name]) => rec.title.toLowerCase().startsWith(name))?.[1];
    const prefix = month ? `${rec.year}-${month}` : String(rec.year);
    const bodies = ['house-of-commons-of-the-united-kingdom'];
    // Civgraph files the 1918 general election under dail-eireann as well, because its
    // returned members formed the First Dail.
    if (rec.category === 'Ireland' && rec.year === 1918) bodies.push('dail-eireann');
    /** @type {Source[]} */
    const cites = [];
    const seen = new Set();
    for (const c of rec.citations ?? []) {
      const key = c.url || c.title;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      cites.push({
        title: c.title ?? null,
        publisher: null,
        url: c.url ?? null,
        // An archived copy recorded against the citation (a Wayback capture checked to hold the page).
        archiveUrl: c.archiveUrl ?? null,
        host: c.url ? hostOf(c.url) : null,
        kind: null,
        origin: 'wikipedia-citation',
        basis: 'article-citation',
        scope: 'article',
        checked: false,
        check: `cited by the Wikipedia article on this election (${rec.title}); not checked against our figures`,
        match: null,
        document: null,
      });
    }
    for (const body of bodies) {
      const candidates = datesOf(body).filter((d) => d.date.startsWith(prefix));
      if (!candidates.length) continue;
      const best = /** @type {{ date: string; n: number; }} */ (candidates.sort((a, b) => b.n - a.n)[0]);
      if (best.n < 5) continue;                       // no general election on this body that year
      byElection.set(`${body}__${best.date}`, { url: rec.url, sources: cites });
      matched += 1;
    }
  }
  const forContest = (/** @type {string} */ body, /** @type {string} */ date) => byElection.get(`${body}__${date}`) ?? null;
  return [forContest, { present: true, articles: (doc.records ?? []).filter((r) => !r.isRedirect).length, matched }];
}

/**
 * The History of Parliament: a printed history (1986, 2009) whose constituency pages are online.
 * Unlike a bibliography rule this is cited per contest, to the page itself, and says whether its
 * members and figures were read against ours. Citations only: the Trust's text is never copied.
 */
function hopLayer() {
  /** @type {Map<string, HopRecord>} */
  const records = new Map();
  for (const file of [HOP_CITATIONS, HOP_CHECKS]) {
    if (!existsSync(file)) continue;
    for (const r of /** @type {{ records?: HopRecord[] }} */ (readJson(file)).records ?? []) {
      const prior = records.get(r.file);
      // a re-reading keeps what the import took from the page
      const supplies = prior?.supplies ?? r.supplies;
      records.set(r.file, prior ? { ...prior, ...r, ...(supplies ? { supplies } : {}) } : r);
    }
  }
  /** @type {Map<string, Source>} */
  const map = new Map();
  for (const r of records.values()) {
    map.set(r.file, {
      ...(r.supplies?.length ? { supplies: r.supplies } : {}),
      title: r.title,
      publisher: r.publisher,
      url: r.url,
      archiveUrl: null,
      host: hostOf(r.url),
      kind: 'academic',
      origin: 'bibliography',
      basis: 'contest-page',
      scope: 'this contest',
      checked: Boolean(r.checked),
      check: r.check ?? null,
      match: null,
      document: null,
      locator: null,
      edition: [r.editor, r.year].filter(Boolean).join(', ') || null,
    });
  }
  return map;
}

/** web-check: a source fetched by Civgraph and compared with the contest's own figures. */
function webCheckLayer() {
  /** @type {Map<string, Source[]>} */
  const map = new Map();
  if (!existsSync(WEB_CHECKED)) return map;
  for (const r of /** @type {{ records?: WebCheckRecord[] }} */ (readJson(WEB_CHECKED)).records ?? []) {
    const disagreed = (r.disagreements || []).length;
    /** @type {Source} */
    const entry = {
      title: r.title ?? null,
      publisher: r.publisher ?? null,
      url: r.url ?? null,
      archiveUrl: r.archiveUrl ?? null,
      host: hostOf(r.url),
      kind: r.kind ?? null,
      origin: 'web-check',
      basis: 'figures-compared',
      scope: r.scope ?? 'this contest',
      checked: Boolean(r.checked),
      check: r.check ?? (disagreed ? `compared; ${disagreed} figure(s) differ` : 'compared; all figures agree'),
      match: r.checked ? 'exact' : null,
      document: null,
      ...(r.accessed ? { accessed: r.accessed } : {}),
      ...(r.checked && onlyElectorate(r.compared) ? { electorateOnly: /** @type {const} */ (true) } : {}),
    };
    const list = map.get(r.file) ?? [];
    // One source compared twice, once for more than the electorate, was compared for more.
    const twins = list.filter((p) => p.url && p.url === entry.url && p.checked);
    if (entry.checked && !entry.electorateOnly) for (const p of twins) delete p.electorateOnly;
    if (twins.some((p) => !p.electorateOnly)) delete entry.electorateOnly;
    list.push(entry);
    map.set(r.file, list);
  }
  return map;
}

/**
 * import: contest path -> the results book its counts and poll figures are taken from.
 * @returns {Map<string, Source>}
 */
function countBooksLayer() {
  /** @type {Map<string, Source>} */
  const map = new Map();
  for (const [body, root] of Object.entries(COUNT_BOOKS)) {
    for (const date of existsSync(root) ? readdirSync(root) : []) {
      for (const name of readdirSync(path.join(root, date))) {
        const book = /** @type {{ source: string, pageTitle: string, pageUrl: string, pages: string, sectionTitle?: string, meta?: { spoiled?: number } }} */ (readJson(path.join(root, date, name)));
        if (hostOf(book.pageUrl) !== COUNT_BOOK_HOST) continue;
        map.set(`${body}/${date}/${name}`, {
          title: `${book.pageTitle}, ${book.pages}${book.sectionTitle ? ` (${book.sectionTitle})` : ''}`,
          publisher: book.source,
          url: book.pageUrl,
          archiveUrl: null,
          host: hostOf(book.pageUrl),
          kind: 'official',
          origin: 'import',
          basis: 'transcribed',
          scope: 'this contest',
          checked: true,
          check: 'every count read from this book and checked by its own arithmetic; the counts shown are taken from it',
          match: null,
          document: null,
          // The books before 1999 print no spoilt votes for an area.
          supplies: ['every count', book.meta?.spoiled === undefined ? 'electorate, valid poll and quota' : 'electorate, valid poll, spoilt votes and quota'],
        });
      }
    }
  }
  const { body, root, host } = WIKIPEDIA_COUNTS;
  for (const date of readdirSync(root).filter((d) => /^\d{4}-/.test(d))) {
    for (const name of readdirSync(path.join(root, date))) {
      const table = /** @type {{ source: string, pageTitle: string, pageUrl: string }} */ (readJson(path.join(root, date, name)));
      const from = hostOf(table.pageUrl);
      const official = RETURNING_OFFICERS.has(String(from));
      if (from !== host && !official) continue;
      map.set(`${body}/${date}/${name}`, {
        title: table.pageTitle,
        publisher: table.source,
        url: table.pageUrl,
        archiveUrl: null,
        host: from,
        kind: official ? 'official' : null,
        origin: 'import',
        basis: 'transcribed',
        scope: 'this contest',
        checked: official,
        check: official ? "every count read from this sheet and checked by the sheet's own arithmetic; the counts shown are taken from it"
          : 'the counts shown are taken from this article; not checked against an official count sheet',
        match: null,
        document: null,
        supplies: official ? ['every count', 'electorate, valid poll, spoilt votes and quota'] : ['every count'],
      });
    }
  }
  return map;
}

/**
 * correction: contest path -> the sources its source-checked corrections name.
 * @returns {Map<string, Source[]>}
 */
function correctionsLayer() {
  /** @type {Map<string, Source[]>} */
  const map = new Map();
  if (!existsSync(CORRECTIONS_FILE)) return map;
  /** @typedef {{ title?: string, publisher?: string, url?: string, archiveUrl?: string, kind?: string, accessed?: string }} CorrectionSource */
  const records = /** @type {{ records?: Array<{ sourceFile?: string, category?: string, source?: CorrectionSource, additionalSources?: CorrectionSource[] }> }} */ (readJson(CORRECTIONS_FILE)).records ?? [];
  for (const r of records) {
    if (!r.sourceFile || !r.source?.title) continue;
    const file = r.sourceFile.startsWith(CONTEST_PREFIX) ? r.sourceFile.slice(CONTEST_PREFIX.length) : r.sourceFile;
    const fill = r.category === 'gap-fill';
    const added = ADDED.has(r.category || '');
    const supplies = CORRECTION_SUPPLIES[r.category || ''] || 'the corrected figures';
    const list = map.get(file) ?? [];
    [r.source, ...(r.additionalSources ?? [])].forEach((src, i) => {
      if (!src?.title) return;
      const main = i === 0;
      /** @type {Source} */
      const entry = {
        title: src.title,
        publisher: src.publisher ?? null,
        url: src.url ?? null,
        archiveUrl: src.archiveUrl ?? null,
        host: hostOf(src.url),
        kind: src.kind ?? null,
        origin: 'correction',
        basis: fill || added ? 'transcribed' : 'corrected',
        scope: 'this contest',
        checked: main && !fill,
        check: !main ? `also consulted for the correction of the ${supplies}`
          : fill ? `${supplies} taken from this source, where the import had none`
            : added ? addedNote(supplies)
              : `checked against this source, and corrected: ${supplies}`,
        match: null,
        document: null,
        supplies: [supplies],
        ...(added && main ? { added: supplies } : {}),
        ...(src.accessed ? { accessed: src.accessed } : {}),
      };
      const same = list.findIndex((p) => (p.url && p.url === entry.url) || (!p.url && !entry.url && p.title === entry.title));
      if (same < 0) list.push(entry);
      else {
        const prior = /** @type {Source} */ (list[same]);
        prior.supplies = [...new Set([...(prior.supplies ?? []), supplies])];
        if (entry.checked && !prior.checked) list[same] = { ...entry, supplies: prior.supplies };
      }
    });
    map.set(file, list);
  }
  for (const s of [...map.values()].flat()) if (onlyVoters(s.supplies)) s.electorateOnly = true;
  return map;
}

/**
 * ballot-paper: contest path -> the notices its ballot names, descriptions and order of election are read from. They print no
 * figures, so none is marked checked. Only a source with a `kind` is listed: the older descriptions name
 * the Electoral Office's result sheets, which most of their contests cite already under another address.
 * @returns {Map<string, Source[]>}
 */
function ballotPaperLayer() {
  /** @type {Map<string, Source[]>} */
  const map = new Map();
  for (const file of BALLOT_FILES) {
    if (!existsSync(file)) continue;
    const { sources, contests } = /** @type {{ sources: Record<string, { title: string, publisher?: string, url?: string, kind?: string }>, contests: Record<string, { source: BallotSource | BallotSource[] }> }} */ (readJson(file));
    for (const [contest, { source }] of Object.entries(contests)) {
      const key = contest.slice(CONTEST_PREFIX.length);
      for (const cited of [source].flat()) {
        const src = sources[typeof cited === 'string' ? cited : cited.id];
        if (!src?.kind) continue;
        const list = map.get(key) ?? [];
        if (list.some((s) => sameNotice(s, src))) continue;
        list.push({
          title: src.title, publisher: src.publisher ?? null, url: src.url ?? null, archiveUrl: null, host: hostOf(src.url),
          kind: src.kind, origin: 'ballot-paper', basis: 'transcribed', scope: 'this contest', checked: false, check: null, match: null, document: null,
        });
        map.set(key, list);
      }
    }
  }
  return map;
}

/** One notice: several newspapers print the same title, so the publisher tells them apart. @param {{ title?: string | null | undefined, publisher?: string | null | undefined }} a @param {{ title?: string | null | undefined, publisher?: string | null | undefined }} b */
const sameNotice = (a, b) => a.title === b.title && (a.publisher ?? null) === (b.publisher ?? null);

/** legislation: body__date -> the instrument ids it was held under, and the instruments by id. */
function legislationLayer() {
  /** @type {Map<string, string[]>} */
  const byElection = new Map();
  /** @type {Record<string, { label?: string | undefined, url?: string | undefined, basis: string | null, note: string | null }>} */
  const items = {};
  if (!existsSync(LEGISLATION)) return { byElection, items };
  for (const item of /** @type {{ items?: LegislationItem[] }} */ (readJson(LEGISLATION)).items ?? []) {
    items[item.id] = { label: item.label, url: item.url, basis: item.basis ?? null, note: item.note ?? null };
    for (const key of item.elections ?? []) {
      if (!byElection.has(key)) byElection.set(key, []);
      // the key was set on the line before if it was missing
      /** @type {string[]} */ (byElection.get(key)).push(item.id);
    }
  }
  return { byElection, items };
}

function build() {
  const disk = contestsOnDisk();
  /** @type {import('@civgraph/core/link-health.mjs').DeadLinks} */
  const deadLinks = existsSync(DEAD_LINKS) ? readJson(DEAD_LINKS).links ?? {} : {};
  const legislation = legislationLayer();
  const webChecked = webCheckLayer();
  const [wiki, stats] = wikipediaLayer();
  const [bibliographyFor, bibStats] = bibliographyLayer();
  const [articleFor, articleStats] = wikipediaArticleLayer();
  const hop = hopLayer();
  const corrections = correctionsLayer();
  const countBooks = countBooksLayer();
  const ballotPapers = ballotPaperLayer();
  const credits = existsSync(SOURCE_LEDGER) ? creditsFromLedger(readJson(SOURCE_LEDGER)) : [];
  const statements = figureStatements();
  const papers = /** @type {import('../lib/provenance-own-links.mjs').ArchivePapers} */ (readJson(ARCHIVE_PAPERS));
  /** The source shown with each contest, by its file. @type {Map<string, Source>} */
  const shown = new Map();
  const contests = disk.map((c) => {
    const extra = wiki.get(c.file);
    /** @type {Source[]} */
    let sources = ownSources(c);
    for (const src of c.fileSources) {
      sources.push({
        title: src.title,
        publisher: src.publisher ?? null,
        url: src.url ?? null,
        archiveUrl: null,
        host: hostOf(src.url),
        kind: src.kind ?? null,
        origin: 'import',
        basis: 'transcribed',
        scope: 'this contest',
        checked: true,
        check: c.fileCheck,
        match: 'exact',
        document: null,
        // the note gives the page first ("p. 106; facts only, ...")
        locator: src.note ? String(src.note).split(';')[0]?.trim() || null : null,
      });
    }
    const book = countBooks.get(c.file);
    if (book) {
      // A correction from the same page is the same citation: it adds what it corrected.
      const also = (corrections.get(c.file) ?? []).find((s) => s.url === book.url)?.supplies ?? [];
      sources.push({ ...book, supplies: [...new Set([...(book.supplies ?? []), ...also])] });
    }
    for (const s of webChecked.get(c.file) ?? []) {
      // A comparison with the very book the counts are taken from says nothing more.
      if (book && bookOf(s.url) === bookOf(book.url)) continue;
      if (!sources.some((p) => p.url && p.url === s.url)) sources.push(s);
    }
    sources = withCorrections(sources, corrections.get(c.file) ?? []);
    sources.push(...(extra?.sources ?? []));
    // Printed citations last: they are the broadest claim, and anything fetched and compared
    // should sort above them.
    if (typeof bibliographyFor === 'function') sources.push(...bibliographyFor(c.body, c.date, c.file));
    // has() was checked first
    if (hop.has(c.file)) sources.push(/** @type {Source} */ (hop.get(c.file)));
    // Article-level citations last of all: the broadest claim of any layer.
    const article = typeof articleFor === 'function' ? articleFor(c.body, c.date) : null;
    for (const s of article?.sources ?? []) {
      if (!sources.some((p) => (p.url && p.url === s.url) || (!p.url && !s.url && p.title === s.title))) {
        sources.push(s);
      }
    }
    for (const s of ballotPapers.get(c.file) ?? []) {
      if (!sources.some((p) => sameNotice(p, s))) sources.push(s);
    }
    const status = statusOf(sources);
    // Anything checked outranks anything not, but a source of the electorate alone follows the source of the votes.
    // Its own source takes its link last, so that a row which already has the link stays as it is.
    sources.splice(0, sources.length, ...ordered(withOwnLink(sources, c.printed, papers)));
    // Which of them each figure came from, where the record proves it. For the record only: the shards
    // the pages read do not carry it.
    const figures = statements.statement(c.file, c.doc, sources);
    const written = sources.map(({ electorateOnly, added, ...s }) => withLinkHealth(withCredit(withArticleKind(s), credits), deadLinks, SITE.dataOrigin));
    const first = best(sources);
    if (first) shown.set(c.file, /** @type {Source} */ (written[sources.indexOf(first)]));
    return {
      file: c.file,
      body: c.body,
      date: c.date,
      constituency: c.constituency,
      status,
      relatedWikipedia: extra?.relatedWikipedia ?? article?.url ?? null,
      sources: written,
      ...(figures ? { figures } : {}),
      ...(legislation.byElection.has(`${c.body}__${c.date}`) ? { legislation: legislation.byElection.get(`${c.body}__${c.date}`) } : {}),
    };
  });
  const usedLegislation = Object.fromEntries(Object.entries(legislation.items)
    .filter(([id]) => contests.some((c) => c.legislation?.includes(id))));

  /** @type {Record<string, { contests: number, withAnySource: number, verified: number }>} */
  const byBody = {};
  for (const c of contests) {
    const b = (byBody[c.body] ??= { contests: 0, withAnySource: 0, verified: 0 });
    b.contests += 1;
    if (c.sources.length) b.withAnySource += 1;
    if (c.status === 'verified') b.verified += 1;
  }
  return {
    bibStats,
    articleStats,
    figureProof: statements.why,
    figureErrors: statements.errors,
    doc: {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      licence: stats.licence ?? 'Citations only: titles, publishers and URLs. No text is reproduced from the cited sources.',
      counts: {
        contests: contests.length,
        withAnySource: contests.filter((c) => c.sources.length).length,
        verified: contests.filter((c) => c.status === 'verified').length,
        byBody,
      },
      legislation: usedLegislation,
      contests,
    },
    stats,
    shown,
  };
}

const { doc, shown, stats, bibStats, articleStats, figureProof, figureErrors } = build();
const summary = () => {
  const { counts } = doc;
  console.log(`  contests            ${counts.contests}`);
  console.log(`  with any source     ${counts.withAnySource} (${(100 * counts.withAnySource / counts.contests).toFixed(1)}%)`);
  console.log(`  verified            ${counts.verified} (${(100 * counts.verified / counts.contests).toFixed(1)}%)`);
  if (!stats.present) console.log(`  ! ${REVIEW} is absent: the citation layer is missing from this build`);
  else console.log(`  review rows ${stats.rows}, of which ${stats.unmatched} matched no contest and were dropped`);
  if (bibStats?.present) console.log(`  bibliography        ${bibStats.volumes} volume(s), ${bibStats.rules} coverage rule(s)`);
  const said = doc.contests.filter((c) => c.figures);
  console.log(`  figures' sources    ${said.filter((c) => 'all' in (c.figures ?? {})).length} contest(s) in full, ${said.filter((c) => !('all' in (c.figures ?? {}))).length} in part`);
  if (process.argv.includes('--figure-proof')) for (const [reason, n] of Object.entries(figureProof).sort((a, b) => b[1] - a[1])) console.log(`    ${String(n).padStart(6)}  ${reason}`);
  if (articleStats?.present) console.log(`  wikipedia articles  ${articleStats.articles} article(s), matched to ${articleStats.matched} election(s)`);
  else console.log(`  ! ${BIBLIOGRAPHY} is absent: no printed citations in this build`);
  for (const [body, b] of Object.entries(counts.byBody).sort((a, b) => b[1].contests - a[1].contests)) {
    console.log(`    ${body.padEnd(46)} ${String(b.contests).padStart(5)} contests  ${String(b.withAnySource).padStart(5)} sourced  ${String(b.verified).padStart(5)} verified`);
  }
};

const stable = (/** @type {object} */ d) => JSON.stringify({ ...d, generatedAt: null });

/** The app renders a constituency name; this is the key both sides can compute from it. */
const nameKey = (/** @type {string} */ s) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/**
 * One small file per election holding the best source for each of its contests (best(), in
 * provenance-order.mjs). Keyed by constituency name, so the app can look up what it is showing
 * without knowing anything about contest file paths.
 * @param {ReturnType<typeof build>['doc']} provenance
 * @param {Map<string, Source>} shown
 */
function buildShards(provenance, shown) {
  /** @type {Map<string, Shard>} */
  const byKey = new Map();
  for (const c of provenance.contests) {
    if (!c.sources.length) continue;
    const key = `${c.body}__${c.date}`;
    // every contest with a source has one
    const from = /** @type {Source} */ (shown.get(c.file));
    const shard = byKey.get(key) ?? { schemaVersion: 1, key, contests: {} };
    shard.contests[nameKey(c.constituency)] = {
      constituency: c.constituency,
      status: c.status,
      relatedWikipedia: c.relatedWikipedia,
      source: {
        title: from.title,
        publisher: from.publisher,
        url: from.url,
        archiveUrl: from.archiveUrl,
        // Only on a dead link: the map shows its archived copy first.
        ...(from.urlDead ? { urlDead: true } : {}),
        host: from.host,
        scope: from.scope,
        checked: from.checked,
        check: from.check,
        // A printed source has no URL, so these two carry what identifies it instead:
        // where in the volume the contest is tabulated, and which edition.
        locator: from.locator ?? null,
        edition: from.edition ?? null,
      },
      otherSources: c.sources.length - 1,
    };
    // Figures a printed volume supplied, or disputes, whatever source ranks first.
    const notes = c.sources.flatMap((s) => (s.supplies ?? []).map((text) => ({ title: s.title, text })));
    if (notes.length) /** @type {ShardContest} */ (shard.contests[nameKey(c.constituency)]).figureNotes = notes;
    byKey.set(key, shard);
  }
  return byKey;
}

const shardText = (/** @type {Shard} */ shard) => `${JSON.stringify({
  ...shard,
  contests: Object.fromEntries(Object.keys(shard.contests).sort().map((k) => [k, shard.contests[k]])),
}, null, 1)}\n`;

// Every citation's kind is one the source-kinds registry holds (data/registries/source-kinds.json),
// so each shows with its label: a contest file's source.kind spelt some new way fails here first.
const unregistered = unregisteredSourceKinds(loadRegistry('source-kinds'), doc.contests.flatMap((c) => c.sources));
if (unregistered.length) {
  console.error(`election provenance: source kind(s) not in data/registries/source-kinds.json: ${unregistered.map(([kind, n]) => `${kind} (${n})`).join(', ')}`);
  process.exit(1);
}

// A contest file or a correction that says which source each figure came from must say it by the rules.
if (figureErrors.length) {
  console.error(`election provenance: ${figureErrors.length} statement(s) of figures' sources are wrong:\n  ${figureErrors.slice(0, 20).join('\n  ')}`);
  process.exit(1);
}

const shards = buildShards(doc, shown);
const shardFiles = () => (existsSync(SHARD_DIR) ? readdirSync(SHARD_DIR).filter((f) => f.endsWith('.json')) : []);

if (CHECK) {
  const committed = readProvenance();
  if (!committed) {
    console.error(`${rel(OUT)} does not exist. Run: node scripts/build/build-election-provenance.mjs`);
    process.exit(1);
  }
  summary();
  const staleShards = shardFiles().length !== shards.size
    || [...shards].some(([key, shard]) => {
      const p = path.join(SHARD_DIR, `${key}.json`);
      return !existsSync(p) || readFileSync(p, 'utf8') !== shardText(shard);
    });
  const problems = budgetProblems(provenanceFiles(doc));
  if (problems.length) {
    console.error(`\nelection provenance would be over budget (Pages refuses files over 25 MiB):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  // A single file from before the split reads the same, but is stale until it is rewritten.
  const split = 'contestParts' in JSON.parse(readFileSync(OUT, 'utf8'));
  if (!split || stable(committed) !== stable(slimProvenance(doc)) || staleShards) {
    const what = !split ? `${rel(OUT)} is a single file, not the split form` : staleShards ? 'the built shards no longer match their inputs' : 'the built files no longer match their inputs';
    console.error(`\nelection provenance is stale: ${what}.`);
    console.error('Run: node scripts/build/build-election-provenance.mjs');
    process.exit(1);
  }
  console.log(`\nelection provenance is up to date (${shards.size} per-election shards).`);
} else {
  // Unchanged but for its timestamp, the provenance is left as it is: rewritten on every build, it
  // made every commit carry a provenance change and every Pages deploy rebuild for nothing.
  let previous = null;
  try { previous = readProvenance(); } catch { /* a half-written or stale build: write it afresh */ }
  const published = slimProvenance(doc);
  const files = provenanceFiles(doc);
  const problems = budgetProblems(files);
  if (problems.length) {
    console.error(`election provenance would be over budget (Pages refuses files over 25 MiB):\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  // The split form is written whenever it is not on disk yet (a build tree from before it).
  const split = existsSync(OUT) && 'contestParts' in JSON.parse(readFileSync(OUT, 'utf8'));
  let note = 'unchanged';
  if (!previous || !split || stable(previous) !== stable(published)) {
    const out = writeProvenance(doc);
    note = `${out.written.length} of ${files.parts.length} parts rewritten${out.removed.length ? `, ${out.removed.length} removed` : ''}, ${out.bytes} bytes in all`;
  }
  mkdirSync(SHARD_DIR, { recursive: true });
  const wanted = new Set([...shards.keys()].map((k) => `${k}.json`));
  for (const f of shardFiles()) {
    if (!wanted.has(f)) unlinkSync(path.join(SHARD_DIR, f));
  }
  for (const [key, shard] of shards) writeFileSync(path.join(SHARD_DIR, `${key}.json`), shardText(shard));
  console.log(`wrote ${rel(OUT)} and ${files.parts.length} parts in ${rel(PROVENANCE_PART_DIR)} (${note}), and ${shards.size} per-election shards in ${rel(SHARD_DIR)}`);
  summary();
}
