// Stage: the election manifest -> Browse election, contest and NI local-group records.
import { existsSync, readFileSync } from 'node:fs';
import { canonicalElectionTitle, compareElectionsNewestFirst, electionResultEntryLabel } from '../../lib/election-names.mjs';
import { localPathForUrl } from '@civgraph/loader/paths.mjs';
import { buildNiLocalGroupEntry, groupNiLocalRounds, isIrelandLocalYear, niLocalGroupScopeNote } from '@civgraph/map/ni-local-groups.mjs';
import { isUncontestedResult, partyVotesNotRecorded } from '@civgraph/core/unopposed.mjs';
import { ROOT, SAMPLE_RELATED_LIMIT } from './context.mjs';
import { cleanText, normalizeArray, normalizeReferences, electionGeographyLabel, compactJoin, compactObject, slugify, mainElectionLayerId, interactiveLayerUrl, sumNumbers } from './records.mjs';
import { readJson } from './json-io.mjs';
import { readRoundCompleteness } from '../../lib/round-completeness.mjs';
import { readElectionAbouts } from '../../lib/election-about.mjs';
import { articlesByElection } from '@civgraph/core/article-agreements.mjs';
import { councilStatisticsByElection, pollDayRounds } from '@civgraph/core/council-statistics.mjs';
import { statisticsByElection } from '@civgraph/core/ballot-paper-statistics.mjs';
import { dateText } from '@civgraph/core/format.js';
import { spellByeElection } from '@civgraph/core/bye-election.mjs';
import { roiLocalDayTitle } from '@civgraph/core/roi-local-years.mjs';
import { PARTY_TOTALS_BODIES, partyTotalsFile, partyTotalsRecords } from '@civgraph/core/party-totals.mjs';
import { partyColourForId } from '@civgraph/core/election-domain.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { parseStringFile } from '../../i18n/string-files.mjs';
import { thumbnailForCandidates } from './thumbnails.mjs';
import { isNorthernIrelandForumRegionalList, buildElectionReferences, buildElectionResultReferences, resolvedElectionArticle } from './election-references.mjs';
/** @typedef {import('./types.mjs').ManifestEntry} ManifestEntry */
/** @typedef {import('./types.mjs').ElectionDetail} ElectionDetail */
/** @typedef {import('./types.mjs').ElectionArticle} ElectionArticle */
/** @typedef {import('./types.mjs').NiElectionRecord} NiElectionRecord */
/** @typedef {import('./types.mjs').AboutCache} AboutCache */
/** @typedef {import('./types.mjs').BrowseElection} BrowseElection */

// What an election's page says of it (scripts/lib/election-about.mjs): a person's description with
// its links (Phelim Birch's descriptions document), or the results text the program writes from the
// records where there is none, each credited; and the Context section, where one is written.
// (A function, read on first use: main() runs before this module's later constants exist.)
/**
 * @param {string} key
 */
function electionAboutFor(key) {
  const cache = /** @type {AboutCache} */ (electionAboutFor);
  cache.of ||= readElectionAbouts(ROOT);
  return cache.of(key);
}

/** The record fields of what an election's page says of it. @param {ReturnType<typeof electionAboutFor>} about */
function aboutFields(about) {
  return { description: about?.text?.join(' '), descriptionBy: about?.by, descriptionCredit: about?.credit, context: about?.context };
}

/**
 * A national contest's results by area (the presidential elections by Dáil constituency), from the
 * manifest entry's geography modes: the area geography's label, map and size, and the map link
 * that opens the election on it. The table itself comes from /_api/elections?view=areas.
 * @param {ManifestEntry} entry
 * @param {string} layerId
 */
function areaResultsOf(entry, layerId) {
  const mode = (entry.geographyModes || []).find((m) => m?.dataKind === 'area-results');
  if (!mode) return undefined;
  return compactObject({
    modeId: mode.id,
    label: mode.label,
    sourceMapId: mode.sourceMapId,
    areas: mode.totalConstituencies,
    matched: mode.matchedCount,
    counts: mode.numCounts,
    interactiveUrl: interactiveLayerUrl(layerId, { electionGeographyMode: mode.id })
  });
}

/**
 * @param {{ elections?: ManifestEntry[] }} manifest
 * @param {Set<string>} thumbnailIds
 * @returns {BrowseElection[]}
 */
export function buildElections(manifest, thumbnailIds) {
  return (manifest.elections || []).map((entry) => {
    const about = electionAboutFor(entry.key);
    const title = cleanText(entry.displayTitle || canonicalElectionTitle(entry) || entry.body || entry.bodySlug || entry.key);
    const layerId = mainElectionLayerId(entry);
    // A date whose first four characters are a number is there.
    const decade = Number.isFinite(Number(entry.date?.slice(0, 4))) ? `${Math.floor(Number(/** @type {string} */ (entry.date).slice(0, 4)) / 10) * 10}s` : null;
    return compactObject({
      id: entry.key,
      key: entry.key,
      type: 'election',
      entryKind: 'election',
      title,
      body: cleanText(entry.body || title),
      bodySlug: entry.bodySlug || slugify(title),
      date: entry.date || null,
      year: entry.year || Number(entry.date?.slice(0, 4)) || null,
      decade,
      subtitle: cleanText(entry.displaySubtitle || ''),
      ...aboutFields(about),
      provider: cleanText(entry.displayProvider || entry.body || ''),
      category: 'Elections',
      geography: electionGeographyLabel(entry),
      contestType: entry.contestType || null,
      kind: entry.kind || null,
      votingSystem: entry.votingSystem || null,
      contestStatus: entry.contestStatus || null,
      candidateRowsExpected: entry.candidateRowsExpected,
      transferDataExpected: entry.transferDataExpected,
      votesPerElector: entry.votesPerElector,
      constituencies: normalizeArray(entry.constituencies).slice(0, SAMPLE_RELATED_LIMIT),
      totalConstituencies: entry.totalConstituencies || entry.constituencies?.length || 0,
      matchedCount: entry.matchedCount || 0,
      unmatchedCount: entry.unmatchedCount || 0,
      sourceMapId: entry.sourceMapId || null,
      layerId: entry.layerId || null,
      labelProperty: entry.labelProperty || null,
      areaResults: areaResultsOf(entry, layerId),
      loadable: Boolean(entry.loadable),
      placeholder: Boolean(entry.placeholder),
      status: entry.placeholder ? 'not yet converted' : entry.loadable ? 'available' : 'metadata only',
      resultUrl: entry.resultUrl || null,
      anchorUrl: entry.anchorUrl || null,
      references: normalizeReferences([
        ...(entry.references || []),
        ...(about?.links || []),
        // The election's Wikidata item, where Wikipedia has an article for it (2026-10-13); the
        // guard found the article, so the lookups after it do too.
        ...(resolvedElectionArticle(entry.key)?.qid ? [{ label: `Wikidata: ${/** @type {ElectionArticle} */ (resolvedElectionArticle(entry.key)).qid}`, url: `https://www.wikidata.org/wiki/${/** @type {ElectionArticle} */ (resolvedElectionArticle(entry.key)).qid}`, source: 'Wikidata' }] : []),
      ]),
      previousKey: entry.previousKey || null,
      thumbnail: thumbnailForCandidates(thumbnailIds, [entry.sourceMapId, entry.layerId], title, 'election'),
      // An election the map cannot show (its areas are not on the map yet, or a House voted in repeated
      // ballots) has no link to it: the link opened an error (29 Dec 2026).
      interactiveUrl: entry.placeholder ? undefined : interactiveLayerUrl(layerId),
      browseUrl: `/browse/elections/${encodeURIComponent(entry.key)}`
    });
  // Every election has a title (its key at worst).
  }).filter((entry) => entry.key).sort((a, b) => compareElectionsNewestFirst(a, b) || /** @type {string} */ (a.title).localeCompare(/** @type {string} */ (b.title)));
}

/**
 * A council poll's figures from its contests: seats, contests, the contests returned unopposed
 * (no poll held, isUncontestedResult: one rule for every page) and candidacies. Pure.
 * @param {import('./types.mjs').ContestResult[] | null | undefined} results
 * @returns {{ seats: number, contests: number, unopposed: number, candidacies: number }}
 */
export function pollFigures(results) {
  const rows = Array.isArray(results) ? results : [];
  return {
    seats: rows.reduce((n, row) => n + (Number(row?.seatsTotal) || 0), 0),
    contests: rows.length,
    unopposed: rows.filter((row) => isUncontestedResult(/** @type {Parameters<typeof isUncontestedResult>[0]} */ (row))).length,
    candidacies: rows.reduce((n, row) => n + (Array.isArray(row?.candidates) ? row.candidates.length : 0), 0),
  };
}

/**
 * A round's figures: its polls and the sums of their figures. Pure.
 * @param {{ seats?: number, contests?: number, unopposed?: number, candidacies?: number }[]} polls
 */
export function roundFigures(polls) {
  /** @param {'seats' | 'contests' | 'unopposed' | 'candidacies'} field */
  const sum = (field) => polls.reduce((n, poll) => n + (Number(poll[field]) || 0), 0);
  return { polls: polls.length, contests: sum('contests'), unopposed: sum('unopposed'), candidacies: sum('candidacies'), seats: sum('seats') };
}

/**
 * A year of pre-1973 Northern Ireland council elections as one Browse record: the round (owner,
 * 13 Dec 2026: the polls of one calendar year are one round, one election). It lists the councils
 * that polled, each linking to its own poll's page with its date, seats, contests and the contests
 * returned unopposed; the round's figures; the parties' seats and votes over all of them; and the
 * map link that opens the year grouped (packages/map/app/ni-local-view.js). Its description is
 * the owner's, from data/catalogue/descriptions.json `elections` under the round's key
 * (ni-local__1949, ireland-local__1911). Until 20 December 2026 the code composed none where he had
 * not written one. The owner changed that rule that day: a year from 1921 then shows which councils
 * voted and when, written by rule from the records and credited to them
 * (scripts/build/build-election-texts.mjs). A year before 1921 still shows none.
 * A pre-partition year carries the owner's scope note (niLocalGroupScopeNote).
 * @param {BrowseElection[]} parentElections
 * @param {Map<string | undefined, ElectionDetail>} [details]  each poll's bundle (readElectionDetails)
 * @returns {BrowseElection[]}
 */
export function buildNiLocalGroupRecords(parentElections, details = new Map()) {
  // groupNiLocalRounds reads a round's key, date, body and bodySlug; its ElectionRecord asks for
  // whole party-table rows, which a Browse record's compacted rows need not have.
  const groups = groupNiLocalRounds(/** @type {(BrowseElection & NiElectionRecord)[]} */ (parentElections));
  return [...groups].map(([year, rounds]) => {
    const group = buildNiLocalGroupEntry(year, rounds);
    const parties = new Map();
    for (const round of rounds) {
      for (const row of round.partySummary || []) {
        if (!row.party) continue;
        if (!parties.has(row.party)) parties.set(row.party, { party: row.party, stood: 0, seats: 0, votes: 0, unopposedSeats: 0, colour: row.colour });
        const sum = parties.get(row.party);
        sum.stood += Number(row.stood) || 0;
        sum.seats += Number(row.seats) || 0;
        sum.votes += Number(row.votes) || 0;
        // Seats returned unopposed: counted as seats, never as votes (election-domain buildPartySummary).
        sum.unopposedSeats += Number(row.unopposedSeats) || 0;
      }
    }
    const totalVotes = [...parties.values()].reduce((n, row) => n + row.votes, 0);
    const partySummary = [...parties.values()]
      .sort((a, b) => b.seats - a.seats || b.votes - a.votes)
      .map((row) => compactObject({ ...row, unopposedSeats: row.unopposedSeats || undefined, share: totalVotes && row.votes ? Math.round((row.votes / totalVotes) * 10000) / 100 : undefined }));
    const councils = rounds.map((round) => compactObject({
      key: round.key,
      title: round.title,
      body: round.body,
      date: round.date,
      subtitle: round.subtitle,
      ...pollFigures(details.get(round.key)?.results),
      browseUrl: round.browseUrl
    }));
    const about = electionAboutFor(group.key);
    const thumbnail = rounds.find((round) => round.thumbnail)?.thumbnail;
    const params = new URLSearchParams({ electionBody: group.body, electionDate: group.date });
    return compactObject({
      id: group.key,
      key: group.key,
      slug: slugify(group.key),
      // A pre-1921 year was briefly ni-local-YYYY (never published): that address still finds it.
      previousSlugs: (group.previousKeys || []).flatMap((key) => [slugify(key), key]),
      type: 'election',
      entryKind: 'election',
      title: group.displayTitle,
      body: group.body,
      bodySlug: group.bodySlug,
      date: group.date,
      year: Number(year),
      decade: `${Math.floor(Number(year) / 10) * 10}s`,
      subtitle: group.displaySubtitle,
      ...aboutFields(about),
      scopeNote: niLocalGroupScopeNote(year, rounds) || undefined,
      roundFigures: roundFigures(councils),
      provider: group.body,
      category: 'Elections',
      geography: isIrelandLocalYear(year) ? 'Ireland' : 'Northern Ireland',
      contestType: 'election',
      kind: 'general',
      // Searched: a council's name finds its year.
      constituencies: [...new Set(rounds.map((round) => round.body))],
      totalConstituencies: group.councilCount,
      loadable: true,
      status: 'available',
      partySummary: partySummary.slice(0, 24),
      councils,
      roundKeys: group.roundKeys,
      references: about?.links?.length ? normalizeReferences(about.links) : undefined,
      thumbnail,
      interactiveUrl: `/maps/#${params.toString()}`,
      browseUrl: `/browse/elections/${encodeURIComponent(group.key)}`
    });
  }).sort((a, b) => compareElectionsNewestFirst(a, b));
}

// Corrections to an election's title that the source files cannot carry. The fifteen
// by-elections of 23 January 1986, held on one day when the unionist MPs resigned their seats
// over the Anglo-Irish Agreement, are filed as a general election and were titled "1986 UK
// general election in Northern Ireland" on every Browse page that named them.
// (A function, not a module const: main() runs on import, before a later const is initialised.)
/**
 * @param {string | undefined} key
 */
function electionTitleOverride(key) {
  // An undefined key finds no override.
  return /** @type {Record<string, { title: string, kind: string } | undefined>} */ ({
    'house-of-commons-of-the-united-kingdom__1986-01-23': { title: '1986 Northern Ireland by-elections', kind: 'by-election' }
  })[/** @type {string} */ (key)];
}

/**
 * One spelling for one body: the sources mix "bye-election" and "by-election" (bye-election.mjs).
 * @param {unknown} title @param {unknown} body
 */
const readerElectionTitle = (title, body) => spellByeElection(cleanText(title), body);

/**
 * Titles and dates as a reader sees them, applied before contests, parties and people copy the
 * title. The detail's displayTitle is set too, because buildParties and buildPersons read it.
 * A referendum's `date` arrives with its question appended ("2024-03-08-care", from the key),
 * which the cards printed as the date; only the date part is kept. The detail's own date is
 * left alone: the map layer ids are made from it.
 * @param {BrowseElection[]} elections
 * @param {Map<string | undefined, ElectionDetail>} details
 */
export function applyElectionReaderFixes(elections, details) {
  for (const election of elections) {
    const override = electionTitleOverride(election.key);
    const title = override?.title || readerElectionTitle(election.title, election.key);
    election.title = title;
    if (override?.kind) election.kind = override.kind;
    const isoDate = /^\d{4}(?:-\d{2}(?:-\d{2})?)?/.exec(String(election.date || ''))?.[0] || null;
    if (election.date && isoDate !== election.date) election.date = isoDate;
    const detail = details.get(election.key);
    if (detail) {
      detail.displayTitle = title;
      if (override?.kind) detail.kind = override.kind;
    }
  }
}

/**
 * @param {BrowseElection[]} elections
 * @returns {Map<string, ElectionDetail>}
 */
export function readElectionDetails(elections) {
  const detailFiles = new Map();
  for (const election of elections) {
    const fullPath = localPathForUrl(election.resultUrl || `/render/metadata/elections-test2/${election.key}.json`);
    // existsSync(null) is false: past this line the path is a string.
    if (!existsSync(/** @type {string} */ (fullPath))) continue;
    try {
      const detail = /** @type {ElectionDetail} */ (JSON.parse(readFileSync(/** @type {string} */ (fullPath), 'utf8')));
      detailFiles.set(election.key, detail);
      Object.assign(election, compactObject({
        title: cleanText(detail.displayTitle || canonicalElectionTitle(detail) || detail.body || election.title),
        body: cleanText(detail.body || election.body),
        provider: cleanText(detail.displayProvider || election.provider),
        subtitle: cleanText(detail.displaySubtitle || election.subtitle),
        availableStyleModes: normalizeArray(detail.availableStyleModes),
        // Every party (at most 24 in one election): a cut at 16 lost a seat won by the 17th (the
        // Kerry Independent Alliance, locals of 2024: 949 seats, 948 in the chart) and left the
        // smallest parties without their names (w47-elections-bugs).
        partySummary: normalizeArray(detail.mainLikePartySummary || detail.partySummary).map((party) => compactObject({
          party: party.party,
          // The party's id and the labels as printed it counts (the one party resolver).
          partyId: party.partyId,
          labels: party.labels?.length ? party.labels : undefined,
          seats: party.seats ?? party.elected,
          stood: party.stood,
          votes: party.votes ?? party.firstPrefs,
          share: party.share,
          unopposedSeats: party.unopposedSeats || undefined,
          votesNotRecorded: party.votesNotRecorded || undefined,
          colour: party.colour || party.color
        })),
        totals: compactObject({
          seats: detail.mainLikeTotals?.seats || sumNumbers(detail.partySummary, 'seats'),
          validPoll: detail.mainLikeTotals?.validPoll || (normalizeArray(detail.partySummary).some((party) => partyVotesNotRecorded(party)) ? undefined : sumNumbers(detail.partySummary, 'votes')),
          constituencies: detail.totalConstituencies || detail.constituencies?.length || election.totalConstituencies
        }),
        // The Republic's local elections: how many local electoral areas voted that year (the
        // bundle's totalAreas, from the elections index), null where it is not on file (1942-67),
        // so the Elections app can say "results for N of M" (w46-elections-ready).
        ...(election.bodySlug === 'ireland-local' ? { localElectoralAreas: { total: detail.totalAreas || null } } : {}),
        references: buildElectionReferences(election, detail)
      }));
    } catch (error) {
      // the read, the parse and the builders above throw Errors
      console.warn(`Could not read election detail ${fullPath}: ${/** @type {Error} */ (error).message}`);
    }
  }
  return detailFiles;
}

/**
 * @param {BrowseElection[]} parentElections
 * @param {Map<string, ElectionDetail>} electionDetails
 * @returns {BrowseElection[]}
 */
export function buildElectionResultSubEntries(parentElections, electionDetails) {
  const byKey = new Map(parentElections.map((election) => [election.key, election]));
  /** @type {BrowseElection[]} */
  const entries = [];
  for (const [key, detail] of electionDetails) {
    const parent = byKey.get(key);
    if (!parent) continue;
    const parentTitle = cleanText(detail.displayTitle || parent.title || canonicalElectionTitle(detail));
    const common = {
      parentElectionKey: parent.key,
      parentTitle,
      // the parent was found by its key
      parentBrowseUrl: `/browse/elections/${encodeURIComponent(/** @type {string} */ (parent.slug || parent.key))}`,
      body: parent.body,
      bodySlug: parent.bodySlug,
      bodyGroup: parent.bodyGroup,
      date: parent.date,
      year: parent.year,
      decade: parent.decade,
      provider: parent.provider,
      category: parent.category,
      geography: parent.geography,
      sourceMapId: parent.sourceMapId,
      layerId: parent.layerId,
      contestType: parent.contestType || detail.contestType || null,
      kind: parent.kind || detail.kind || null,
      votingSystem: parent.votingSystem || detail.votingSystem || null,
      contestStatus: parent.contestStatus || detail.contestStatus || null,
      candidateRowsExpected: parent.candidateRowsExpected ?? detail.candidateRowsExpected,
      transferDataExpected: parent.transferDataExpected ?? detail.transferDataExpected,
      votesPerElector: parent.votesPerElector || detail.votesPerElector || null,
      loadable: parent.loadable,
      placeholder: parent.placeholder,
      status: parent.status,
      resultUrl: parent.resultUrl,
      anchorUrl: parent.anchorUrl,
      references: parent.references,
      thumbnail: parent.thumbnail,
      interactiveUrl: parent.interactiveUrl
    };
    entries.push(compactObject({
      ...common,
      id: `${parent.key}::overall`,
      key: `${parent.key}::overall`,
      slug: `${slugify(parent.key)}-overall-results`,
      type: 'election',
      entryKind: 'election-overall-result',
      resultKind: 'overall',
      resultName: 'Overall results',
      title: electionResultEntryLabel(parentTitle, null, { overall: true }),
      subtitle: compactJoin(['Overall election result', parent.subtitle]),
      description: `Overall results for ${parentTitle}.`,
      totalConstituencies: detail.totalConstituencies || parent.totalConstituencies,
      matchedCount: detail.matchedCount ?? parent.matchedCount,
      unmatchedCount: detail.unmatchedCount ?? parent.unmatchedCount,
      partySummary: parent.partySummary,
      totals: parent.totals,
      references: buildElectionResultReferences(parent, detail, null, { overall: true }),
      resultMetadata: compactObject({
        kind: 'overall',
        partySummaryRows: normalizeArray(detail.mainLikePartySummary || detail.partySummary).length,
        constituencyResults: normalizeArray(detail.results).length
      }),
      browseUrl: `/browse/elections/${encodeURIComponent(`${slugify(parent.key)}-overall-results`)}`
    }));

    for (const result of normalizeArray(detail.results)) {
      const resultName = cleanText(result.constituency || result.featureName || result.matchName);
      if (!resultName) continue;
      const regionalList = isNorthernIrelandForumRegionalList(detail, resultName);
      const displayResultName = regionalList ? 'Regional List' : resultName;
      const slug = `${slugify(parent.key)}-${slugify(displayResultName)}`;
      entries.push(compactObject({
        ...common,
        id: `${parent.key}::${slugify(displayResultName)}`,
        key: `${parent.key}::${slugify(displayResultName)}`,
        slug,
        type: 'election',
        entryKind: 'election-constituency-result',
        resultKind: regionalList ? 'regional-list' : parent.bodyGroup === 'local-government' ? 'dea-result' : 'constituency-result',
        resultName: displayResultName,
        sourceResultName: resultName,
        title: electionResultEntryLabel(parentTitle, displayResultName, { regionalList }),
        subtitle: compactJoin([regionalList ? 'Regional List result' : 'Constituency / DEA result', parentTitle]),
        description: `${displayResultName} result in ${parentTitle}.`,
        constituency: resultName,
        featureId: result.featureId || null,
        featureName: result.featureName || null,
        matched: Boolean(result.matched),
        localBody: result.localBody || null,
        contestType: result.contestType || parent.contestType || detail.contestType || null,
        kind: result.kind || parent.kind || detail.kind || null,
        votingSystem: result.votingSystem || parent.votingSystem || detail.votingSystem || null,
        contestStatus: result.contestStatus || parent.contestStatus || detail.contestStatus || null,
        candidateRowsExpected: result.candidateRowsExpected ?? parent.candidateRowsExpected ?? detail.candidateRowsExpected,
        transferDataExpected: result.transferDataExpected ?? parent.transferDataExpected ?? detail.transferDataExpected,
        votesPerElector: result.votesPerElector || parent.votesPerElector || detail.votesPerElector || null,
        partySummary: normalizeArray(result.partySummary || result.summary || result.parties).slice(0, 16),
        references: buildElectionResultReferences(parent, detail, result),
        resultMetadata: compactObject({
          kind: regionalList ? 'regional-list' : 'constituency',
          constituency: resultName,
          featureName: result.featureName,
          matched: Boolean(result.matched),
          localBody: result.localBody,
          sourceFile: result.sourceFile
        }),
        browseUrl: `/browse/elections/${encodeURIComponent(slug)}`
      }));
    }
  }
  return entries.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(a.title || '').localeCompare(String(b.title || '')));
}

/**
 * Belfast Gazette polling-district schedules and an election's "Rules and costs" (returning
 * officers' charges, candidates' expense limits, Exchequer issues for returning officers'
 * expenses), each with its Gazette citation. The committed file is built from the Gazette
 * extracts by scripts/ingest/gazette-spn/build_gazette_election_extras.py, so this build never needs the
 * Gazette folder. Fields are added only where there is data.
 * @param {BrowseElection[]} parents
 * @param {BrowseElection[]} contests
 */
export function applyGazetteElectionExtras(parents, contests) {
  const extras = readJson('data/elections/gazette-election-extras.json', { elections: {}, contests: {} });
  const electionExtras = extras.elections || {};
  const contestExtras = extras.contests || {};
  const seen = new Set();
  for (const parent of parents) {
    const extra = electionExtras[/** @type {string} */ (parent.key)];   // an election record has its key
    if (!extra) continue;
    seen.add(parent.key);
    if (extra.pollingDistricts?.rows?.length) parent.gazettePollingDistricts = extra.pollingDistricts;
    if (extra.rulesAndCosts?.length) parent.gazetteRulesAndCosts = extra.rulesAndCosts;
  }
  for (const contest of contests) {
    const extra = contestExtras[/** @type {string} */ (contest.key)];
    if (!extra) continue;
    seen.add(contest.key);
    if (extra.pollingDistricts?.rows?.length) contest.gazettePollingDistricts = extra.pollingDistricts;
  }
  const missing = [...Object.keys(electionExtras), ...Object.keys(contestExtras)].filter((key) => !seen.has(key));
  if (missing.length) console.warn(`Gazette election extras with no Browse record: ${missing.join(', ')}`);
}

/**
 * Northern Ireland council rounds 1921-67 that hold only some of the council's divisions or
 * wards (data/elections/round-completeness.json): the election page and each of its results
 * carry the round's one line, "Results for 3 of 22 district electoral divisions. ...", so a
 * partial round is not read as the whole result. The map panel shows the same line.
 * @param {BrowseElection[]} parents
 * @param {BrowseElection[]} contests
 */
export function applyRoundCompleteness(parents, contests) {
  const rounds = readRoundCompleteness(ROOT);
  const seen = new Set();
  for (const parent of parents) {
    const text = rounds[/** @type {string} */ (parent.key)]?.text;   // an election record has its key
    if (!text) continue;
    seen.add(parent.key);
    parent.completenessNote = text;
  }
  for (const contest of contests) {
    const text = rounds[/** @type {string} */ (contest.parentElectionKey)]?.text;   // a contest names its election
    if (text) contest.completenessNote = text;
  }
  const missing = Object.keys(rounds).filter((key) => !seen.has(key));
  if (missing.length) console.warn(`Round completeness lines with no Browse election: ${missing.join(', ')}`);
}

/**
 * The Republic's local elections the Department of Housing's council statistics cover
 * (data/elections/roi-local-department-statistics.json, CC BY-SA 4.0): each election's table of
 * councils, by election key, for its Browse detail (councilStatistics), which the Elections app's
 * round page shows above the contests (stream w52-local-stat-rounds, owner's "1. B" of 10 Dec
 * 2026). In 1934, 1955 and 1960 the councils polled on different days: each settled polling day
 * (data/elections/roi-local-poll-dates.json) is a round of its own, ireland-local__<date> (OT28),
 * with only that day's councils (stream w52-local-stat-dates, owner's "1" of 10 Dec 2026). A
 * table whose key has no Browse election and is no such day is warned about and left out.
 * @param {BrowseElection[]} parents
 * @returns {{ byKey: Map<string, import('@civgraph/core/council-statistics.mjs').DayStatistics>, days: Array<{ key: string, date: string, year: number }> }}
 */
export function readCouncilStatistics(parents) {
  const doc = /** @type {import('@civgraph/core/council-statistics.mjs').StatisticsDocument} */ (readJson('data/elections/roi-local-department-statistics.json', { publisher: '', licence: { name: '', url: '' }, rounds: [] }));
  const datesDoc = /** @type {import('@civgraph/core/council-statistics.mjs').PollDatesDocument} */ (readJson('data/elections/roi-local-poll-dates.json', { years: [] }));
  /** @type {Map<string, import('@civgraph/core/council-statistics.mjs').DayStatistics>} */
  const byKey = councilStatisticsByElection(doc);
  const keys = new Set(parents.map((parent) => parent.key));
  const missing = [...byKey.keys()].filter((key) => !keys.has(key));
  if (missing.length) console.warn(`Council statistics with no Browse election: ${missing.join(', ')}`);
  for (const key of missing) byKey.delete(key);
  const days = [];
  for (const day of pollDayRounds(doc, datesDoc)) {
    // A day Civgraph already holds contests for keeps its election; its table is that day's.
    byKey.set(day.key, day.table);
    if (!keys.has(day.key)) days.push({ key: day.key, date: day.date, year: day.year });
  }
  return { byKey, days };
}

/**
 * Rejected ballot papers by reason, postal and proxy votes, and the 1998 referendum's electorate
 * and poll by constituency (data/elections/ballot-paper-statistics.json): each election's tables,
 * by election key, for its Browse detail (ballotPaperStatistics), which the Elections app's pages
 * show. A round whose key has no Browse election is warned about and left out.
 * @param {BrowseElection[]} parents
 */
export function readBallotPaperStatistics(parents) {
  const doc = /** @type {import('@civgraph/core/ballot-paper-statistics.mjs').StatisticsDocument} */ (readJson('data/elections/ballot-paper-statistics.json', { licence: { name: '', url: '' }, rounds: [] }));
  const byKey = statisticsByElection(doc, (file) => /** @type {{ rows?: import('@civgraph/core/ballot-paper-statistics.mjs').TurnoutFileRow[] }} */ (readJson(file, {})).rows || null);
  const keys = new Set(parents.map((parent) => parent.key));
  for (const key of [...byKey.keys()].filter((k) => !keys.has(k))) {
    console.warn(`Ballot paper statistics with no Browse election: ${key}`);
    byKey.delete(key);
  }
  return byKey;
}

/**
 * The academic articles whose figures for a whole election agree with the sum of its contests
 * (data/elections/article-agreements.json, w64-papers): each election's articles, by election key,
 * for its Browse detail (agreeingArticles), which the Elections app and the election's record page
 * list. Once for each election, never on its contests. A key with no Browse election is warned
 * about and left out.
 * @param {BrowseElection[]} parents
 */
export function readAgreeingArticles(parents) {
  const doc = /** @type {import('@civgraph/core/article-agreements.mjs').AgreementsDocument} */ (readJson('data/elections/article-agreements.json', { works: {}, elections: {} }));
  const byKey = articlesByElection(doc);
  const keys = new Set(parents.map((parent) => parent.key));
  for (const key of [...byKey.keys()].filter((k) => !keys.has(k))) {
    console.warn(`Articles agreeing with no Browse election: ${key}`);
    byKey.delete(key);
  }
  return byKey;
}

/**
 * The statistics-only rounds: a polling day of 1934, 1955 or 1960 that Civgraph holds the
 * Department's council figures for and no contests. Each is an election record of the
 * ireland-local body at its own address (/elections/ireland-local-<date>/); it has no contests,
 * no candidates and no seats, and says so (statisticsOnly).
 * @param {Array<{ key: string, date: string, year: number }>} days
 * @param {Map<string, import('@civgraph/core/council-statistics.mjs').DayStatistics>} byKey
 * @returns {BrowseElection[]}
 */
export function buildStatisticsOnlyRounds(days, byKey) {
  return days.map(({ key, date, year }) => {
    const table = byKey.get(key);
    const councils = (table?.groups || []).flatMap((group) => group.rows.map((row) => (group.kind === 'county-borough' ? `${row.name} county borough` : row.name)));
    const title = roiLocalDayTitle(date);
    return compactObject({
      id: key,
      key,
      type: 'election',
      entryKind: 'election',
      title,
      body: 'Irish local elections',
      bodySlug: 'ireland-local',
      date,
      year,
      decade: `${Math.floor(year / 10) * 10}s`,
      subtitle: `Council statistics only: ${councils.length} council${councils.length === 1 ? '' : 's'}`,
      description: `The councils that polled on ${dateText(date)} in the ${year} local elections, with each council's electorate and poll as the Department of Housing gives them. Civgraph holds no contests for this day.`,
      provider: 'Irish local elections',
      category: 'Elections',
      geography: 'Ireland',
      contestType: 'election',
      kind: 'general',
      statisticsOnly: true,
      // No constituencies: the graph makes a contest of each one, and these days have none.
      constituencies: [],
      totalConstituencies: 0,
      matchedCount: 0,
      unmatchedCount: 0,
      loadable: false,
      placeholder: false,
      status: 'metadata only',
      resultEntryCount: 0,
      browseUrl: `/browse/elections/${encodeURIComponent(key)}`
    });
  }).sort((a, b) => compareElectionsNewestFirst(a, b));
}

/**
 * The keyed English texts of the Elections strings file (data/i18n/strings/elections.txt), for
 * the texts a Browse record carries: the drafts the owner approves (data/owner-wording.json).
 * @returns {Map<string, string>}
 */
function electionStrings() {
  const text = readFileSync(`${ROOT}/data/i18n/strings/elections.txt`, 'utf8');
  const { rows } = parseStringFile(text, { where: 'data/i18n/strings/elections.txt', languages: ['en', 'ga', 'sco'], source: 'en' });
  return new Map(rows.filter((row) => row.key).map((row) => [/** @type {string} */ (row.key), row.text['en'] || '']));
}

/**
 * The elections held as party totals only (packages/core/src/party-totals.mjs; owner, 22 Dec
 * 2026, w62-1901-cork): one Browse election record a poll, under its own body, with the party
 * rows and no contests. A missing file is no rounds.
 * @returns {BrowseElection[]}
 */
export function buildPartyTotalsRounds() {
  const files = PARTY_TOTALS_BODIES.map((body) => partyTotalsFile(body)).filter((file) => existsSync(`${ROOT}/${file}`));
  if (!files.length) return [];
  const resolver = createPartyResolver(/** @type {import('@civgraph/registries/party-resolver.mjs').PartyResolverRegistry} */ (/** @type {unknown} */ (loadRegistry('parties'))));
  const strings = electionStrings();
  const text = (/** @type {string} */ key) => {
    const value = strings.get(key);
    if (!value) throw new Error(`data/i18n/strings/elections.txt has no @${key}`);
    return value;
  };
  const fill = (/** @type {string} */ key, /** @type {Record<string, string | number>} */ values) => text(key).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ''));
  return files.flatMap((file) => {
    const doc = /** @type {import('@civgraph/core/party-totals.mjs').PartyTotalsDocument} */ (readJson(file, { rounds: [] }));
    return /** @type {BrowseElection[]} */ (/** @type {unknown} */ (partyTotalsRecords(doc, {
      resolve: (label, context) => resolver.resolve(label, context),
      colourOf: (id) => partyColourForId(id),
      title: (year) => fill('elections.party_totals.title', { year, body: doc.body.name }),
      subtitle: (seats) => fill('elections.party_totals.subtitle', { seats }),
      description: (year) => fill('elections.party_totals.description', { year, body: doc.body.name }),
    })));
  }).sort((a, b) => compareElectionsNewestFirst({ date: String(a.date || ''), key: String(a.key || '') }, { date: String(b.date || ''), key: String(b.key || '') }));
}
