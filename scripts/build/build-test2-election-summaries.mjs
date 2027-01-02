#!/usr/bin/env node
/**
 * Build compact sidecars for /test2 election entries. Full election bundles
 * remain lazy-loaded, but these summaries give the route quick metadata for
 * catalogue/diagnostic work without parsing every result bundle at startup.
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeNewGeneratedJson, writeStableGeneratedJson } from '../lib/stable-generated-json.mjs';
import { ELECTION_BUNDLE_DIR, ELECTION_MANIFEST, ELECTION_SUMMARY_DIR } from '@civgraph/loader/paths.mjs';
import { declareRoot, inUnit, readThisRunCache, unitPlan } from '@civgraph/loader/units.mjs';
import { localPathForUrl } from '@civgraph/loader/paths.mjs';
import { electedSeatCount, seatCountsByParty } from '@civgraph/core/election-domain.mjs';
import { stagesRecorded } from '@civgraph/core/stv-stages.mjs';
import { contestPollStatus, missingFirstPrefs } from '@civgraph/core/unopposed.mjs';
import { ballotsOf } from '@civgraph/core/repeated-ballots.mjs';
import { votingSystemsWithTransfers } from '@civgraph/registries/browser/election-type-names.mjs';

const MANIFEST_PATH = ELECTION_MANIFEST;
const SUMMARY_DIR = ELECTION_SUMMARY_DIR;

/**
 * @typedef {{ status?: unknown, elected?: unknown, party?: unknown }} Candidate
 * @typedef {{ candidates?: Candidate[], animationPayload?: unknown, [field: string]: unknown }} ElectionResult
 * @typedef {{ results?: unknown, [field: string]: unknown }} ResultBundle
 * @typedef {{ key?: string, resultUrl?: string, [field: string]: unknown }} ManifestEntry
 */

function readJson(/** @type {string} */ file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

/**
 * @param {string} file
 * @param {unknown} value
 * @param {boolean} [freshDir]
 */
function writeSummaryJson(file, value, freshDir = false) {
  if (freshDir) writeNewGeneratedJson(file, value);
  else writeStableGeneratedJson(file, value);
}


function safeFileName(/** @type {unknown} */ key) {
  return String(key || 'election').replace(/[^A-Za-z0-9_.-]+/g, '-');
}

function numberOrNull(/** @type {unknown} */ value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function electedCandidates(/** @type {ElectionResult} */ result) {
  const candidates = Array.isArray(result?.candidates) ? result.candidates : [];
  return candidates.filter((/** @type {Candidate} */ candidate) => {
    const status = String(candidate.status || '').toLowerCase();
    // "Not elected" contains "elected": it was counted as elected until 14 Nov 2026.
    return candidate.elected === true || (status.includes('elected') && !status.includes('not elected'));
  });
}

/** The seats the elected filled: a party list (the 1996 Forum) counts the members it returned. */
function electedCount(/** @type {ElectionResult} */ result) {
  return electedSeatCount(electedCandidates(result));
}

/**
 * The seats each party won in a multi-member contest (core's seatCountsByParty), so a reader can tell a
 * tie at the top from "most seats"; null for a single seat or a contest with nobody elected.
 * The elected are the result's own list where it has one (summarizeResult's), else its
 * candidates marked elected.
 */
function partySeats(/** @type {ElectionResult} */ result) {
  if ((numberOrNull(result['seatsTotal']) || 1) <= 1) return null;
  const elected = Array.isArray(result['elected']) && result['elected'].length ? /** @type {Candidate[]} */ (result['elected']) : electedCandidates(result);
  return elected.length ? seatCountsByParty(elected) : null;
}

function partyCount(/** @type {ElectionResult} */ result) {
  /** @type {Set<string>} */
  const parties = new Set();
  for (const candidate of result?.candidates || []) {
    if (candidate?.party) parties.add(String(candidate.party));
  }
  return parties.size;
}

/**
 * Whether a result gets `stagesRecorded`: its voting system transfers votes (the registry's
 * `transfers`; not the Dail's 1918 first-past-the-post contests), votes were cast (some candidate
 * has first preferences) and there were more candidates than seats.
 * @param {ElectionResult} result
 */
function stagesFieldApplies(result) {
  if (!votingSystemsWithTransfers.includes(String(result['votingSystem'] || ''))) return false;
  const candidates = Array.isArray(result?.candidates) ? /** @type {Array<{ firstPrefs?: unknown }>} */ (result.candidates) : [];
  const seats = numberOrNull(result['seatsTotal']) || 1;
  return candidates.length > seats && candidates.some((c) => (numberOrNull(c.firstPrefs) || 0) > 0);
}

/** A polled contest some of whose candidates' first preferences no source gives (core missingFirstPrefs). @param {ElectionResult} result */
function votesPartlyRecorded(result) {
  // Repeated ballots have no first preferences to be missing (core repeated-ballots.mjs).
  if (ballotsOf(result)) return false;
  const candidates = /** @type {Array<Record<string, unknown>>} */ (Array.isArray(result?.candidates) ? result.candidates : []);
  return missingFirstPrefs(candidates, result['seatsTotal']).length > 0 && contestPollStatus({ ...result, candidates }) === 'polled';
}

function summarizeResult(/** @type {ElectionResult} */ result) {
  return {
    constituency: result['constituency'] || result['matchName'] || result['featureName'] || '',
    matchName: result['matchName'] || null,
    featureName: result['featureName'] || null,
    localCouncil: result['localCouncil'] || null,
    district: result['district'] || null,
    seatsTotal: numberOrNull(result['seatsTotal']),
    seatsWon: numberOrNull(result['seatsWon']),
    validPoll: numberOrNull(result['validPoll']),
    quota: numberOrNull(result['quota']),
    winnerParty: result['winnerParty'] || null,
    // The parties level on most seats, where more than one is (API v1 tiedParties, owner 13 Dec
    // 2026); absent otherwise, and the API answers null (handlers/elections withTiedParties).
    ...(Array.isArray(result['tiedParties']) && result['tiedParties'].length > 1 ? { tiedParties: result['tiedParties'] } : {}),
    winnerName: result['winnerName'] || null,
    leadingParty: result['leadingParty'] || null,
    leadingName: result['leadingName'] || null,
    leadingVotes: numberOrNull(result['leadingVotes']),
    leadingPct: numberOrNull(result['leadingPct']),
    turnoutPct: numberOrNull(result['turnoutPct']),
    majority: numberOrNull(result['majority']),
    candidateCount: Array.isArray(result.candidates) ? result.candidates.length : 0,
    electedCount: electedCount(result),
    partyCount: partyCount(result),
    hasAnimation: Boolean(result.animationPayload),
    // A polled contest with more candidates than seats: whether its count is on record stage by
    // stage (core stagesRecorded), for the Elections app's coverage note (w46-elections-ready).
    ...(stagesFieldApplies(result) ? { stagesRecorded: stagesRecorded(/** @type {Array<{ firstPrefs?: unknown, counts?: Array<{ count: number }> }>} */ (result.candidates || []), { seats: result['seatsTotal'], quota: result['quota'] }) } : {}),
    // Only the winners are on record (packages/core/src/unopposed.mjs isWinnersOnlyRecord): the
    // row reads "votes not recorded", never "returned unopposed".
    ...(result['candidatesRecorded'] ? { candidatesRecorded: result['candidatesRecorded'] } : {}),
    ...(votesPartlyRecorded(result) ? { votesPartlyRecorded: true } : {}),
    // Decided by repeated ballots: how many (core repeated-ballots.mjs); there is no valid poll.
    ...(ballotsOf(result) ? { ballots: ballotsOf(result)?.length } : {}),
    seatsByParty: partySeats(result),
    electorate: numberOrNull(result['electorate']) || null,
    totalPoll: numberOrNull(result['totalPoll']) || null
  };
}

/**
 * @param {ManifestEntry} entry
 * @param {ResultBundle} bundle
 */
function summarizeBundle(entry, bundle) {
  const results = Array.isArray(bundle?.results) ? bundle.results : [];
  return {
    key: entry.key,
    body: entry['body'],
    date: entry['date'],
    displayTitle: entry['displayTitle'] || bundle['displayTitle'] || entry['body'],
    displaySubtitle: entry['displaySubtitle'] || '',
    displayProvider: entry['displayProvider'] || entry['body'],
    sourceMapId: entry['sourceMapId'] || bundle['sourceMapId'] || null,
    layerId: entry['layerId'] || bundle['layerId'] || null,
    resultCount: results.length,
    matchedCount: numberOrNull(entry['matchedCount']),
    unmatchedCount: numberOrNull(entry['unmatchedCount']),
    totalConstituencies: numberOrNull(entry['totalConstituencies']),
    hasAnyAnimation: results.some((/** @type {ElectionResult | null} */ result) => result?.animationPayload),
    results: results.map(summarizeResult)
  };
}

async function build() {
  const manifest = readJson(MANIFEST_PATH);
  // Units (records:build, @civgraph/loader/units.mjs): the summary of an election the manifest step
  // kept is kept too (its entry and its bundle are as they were); the rest are written again.
  const plan = unitPlan();
  for (const root of [ELECTION_BUNDLE_DIR, SUMMARY_DIR]) declareRoot(root);
  /** @type {{ rebuilt?: string[] } | null} */
  const manifestRun = plan?.mode === 'units' ? readThisRunCache(plan, 'elections-manifest') : null;
  const rebuilt = manifestRun?.rebuilt ? new Set(manifestRun.rebuilt) : null;
  const freshDir = !rebuilt;
  if (freshDir) rmSync(SUMMARY_DIR, { recursive: true, force: true });
  mkdirSync(SUMMARY_DIR, { recursive: true });
  /** @type {Set<string>} */
  const files = new Set();
  /** @typedef {{ key: string, entry: ManifestEntry, source: string, target: string, size: number }} SummaryTask */
  /** @type {SummaryTask[]} */
  const tasks = [];

  const elections = (manifest.elections || []).map((/** @type {ManifestEntry} */ entry) => {
    if (!entry.resultUrl) return entry;
    const source = localPathForUrl(entry.resultUrl);
    if (!source || !existsSync(source)) return entry;
    const fileName = `${safeFileName(entry.key)}.json`;
    const summaryUrl = `/render/metadata/elections-test2-summaries/${fileName}`;
    files.add(fileName);
    const target = path.join(SUMMARY_DIR, fileName);
    if (rebuilt && !rebuilt.has(String(entry.key)) && existsSync(target)) return { ...entry, summaryUrl };
    const size = statSync(source).size;
    tasks.push({ key: String(entry.key), entry, source, target, size });
    return { ...entry, summaryUrl };
  });

  const workerCount = Math.min(Math.max(1, availableParallelism()), 16, Math.ceil(tasks.length / 24));
  if (workerCount <= 1 || tasks.length < 48) {
    for (const task of tasks) {
      inUnit(task.key, () => writeSummaryJson(task.target, summarizeBundle(task.entry, readJson(task.source)), freshDir));
    }
  } else {
    const ordered = [...tasks].sort((a, b) => b.size - a.size);
    /** @type {SummaryTask[][]} */
    const buckets = Array.from({ length: workerCount }, () => []);
    const bucketLoads = new Array(workerCount).fill(0);
    for (const task of ordered) {
      let best = 0;
      for (let w = 1; w < workerCount; w += 1) {
        if (bucketLoads[w] < bucketLoads[best]) best = w;
      }
      /** @type {SummaryTask[]} */ (buckets[best]).push(task);
      bucketLoads[best] += Math.max(1, task.size);
    }

    const baseTrace = process.env['CIVGRAPH_TRACE_FILE'];
    const scriptUrl = new URL(import.meta.url);
    /** @type {string[]} */
    const workerTraceFiles = [];
    /** @type {Worker[]} */
    const workers = [];
    try {
      await Promise.all(buckets.map((chunk, wIdx) => new Promise((resolve, reject) => {
        const wTrace = baseTrace ? `${baseTrace}.w${wIdx}` : undefined;
        if (wTrace) {
          rmSync(wTrace, { force: true });
          workerTraceFiles.push(wTrace);
        }
        const env = wTrace ? { ...process.env, CIVGRAPH_TRACE_FILE: wTrace } : process.env;
        const worker = new Worker(scriptUrl, { env, workerData: { tasks: chunk, freshDir } });
        workers.push(worker);
        worker.on('error', reject);
        worker.on('exit', (code) => {
          if (code !== 0) reject(new Error(`election-summaries worker ${wIdx} exited ${code}`));
          else resolve(undefined);
        });
      })));
    } finally {
      await Promise.allSettled(workers.map((w) => w.terminate()));
      if (baseTrace) {
        for (const wTrace of workerTraceFiles) {
          if (existsSync(wTrace)) {
            appendFileSync(baseTrace, readFileSync(wTrace, 'utf8'));
            rmSync(wTrace, { force: true });
          }
        }
      }
    }
  }
  const written = tasks.length;
  // A kept run removes the summaries of elections it no longer has (a full run emptied the folder).
  if (rebuilt) {
    for (const file of readdirSync(SUMMARY_DIR)) if (file.endsWith('.json') && !files.has(file)) rmSync(path.join(SUMMARY_DIR, file), { force: true });
  }

  writeStableGeneratedJson(MANIFEST_PATH, {
    ...manifest,
    elections
  });
  console.log(`Test2 election summaries: ${written} files`);
}

if (!isMainThread && parentPort) {
  const { tasks, freshDir } = /** @type {{ tasks: Array<{ key: string, entry: ManifestEntry, source: string, target: string }>, freshDir: boolean }} */ (workerData);
  for (const task of tasks) {
    inUnit(task.key, () => writeSummaryJson(task.target, summarizeBundle(task.entry, readJson(task.source)), freshDir));
  }
  parentPort.postMessage(tasks.length);
} else {
  build().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
