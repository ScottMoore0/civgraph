/**
 * The data of one server-rendered election page (data design stage D.8, frontend-plan F3b; Browse
 * review phase 2, 28 Nov 2026): the loader the election templates
 * (packages/ui/src/templates/records/election.js) render from. It reads D1 once per page;
 * templates never query (PKG-1 moved it here from the template module).
 *
 * Beyond the records tables an election page reads its Browse card (party summary, totals,
 * references), the elections before and after it of the same body and kind, and everyone it
 * returned; a contest page its card, its count-by-count totals and its constituency's record
 * (browse_entities), whose contest list gives the contests before and after it there. A database
 * without a table the page reads beyond the records (one built before migration 0008) gives the
 * page without that part, never an error.
 */
import { parseJson, withoutMarkers } from '../handlers/_records.js';
import { asStore } from '@civgraph/storage/d1.js';
import { ELECTION_PAGES } from '../queries/pages.js';
import { ELECTIONS_API } from '../queries/elections.js';
import { BROWSE_ENTITIES } from '../queries/browse-entities.js';
import { RECORD_PAGE_QUERIES } from '../queries/record-pages.js';
import { literatureByCandidacy, literatureItems } from '@civgraph/core/election-literature.mjs';

/**
 * The rows the ELECTION_PAGES queries return (their SELECT lists, over RecordsDb's tables).
 * @typedef {import('@civgraph/types').RecordsDb.RElectionsRow} RElectionsRow
 * @typedef {import('@civgraph/types').RecordsDb.ContestsRow} ContestsRow
 * @typedef {import('@civgraph/types').RecordsDb.CandidaciesRow} CandidaciesRow
 * @typedef {import('@civgraph/types').RecordsDb.CitationsRow} CitationsRow
 * @typedef {Pick<RElectionsRow, 'key' | 'slug' | 'body' | 'date' | 'kind' | 'meta'> & { title: RElectionsRow['display_title'], votingSystem: RElectionsRow['voting_system'] }} ElectionPageRow
 * @typedef {{ description?: string, bodySlug?: string, [key: string]: unknown }} ElectionPageMeta  r_elections.meta, parsed
 * @typedef {Omit<ElectionPageRow, 'meta'> & { meta: ElectionPageMeta }} ElectionPageElection
 *   the election, its meta parsed (loader markers dropped)
 * @typedef {Pick<ContestsRow, 'seq' | 'name' | 'slug' | 'electorate' | 'quota' | 'meta'> & { seatsTotal: ContestsRow['seats_total'], turnoutPct: ContestsRow['turnout_pct'], sourceFile: ContestsRow['source_file'] }} ElectionPageContest
 * @typedef {Pick<CandidaciesRow, 'ord' | 'name' | 'colour' | 'elected' | 'status'> & { personId: CandidaciesRow['person_id'], personSlug?: string | null, party: CandidaciesRow['party_label'], partyAsPrinted: CandidaciesRow['party_as_printed'], nameAsPrinted?: CandidaciesRow['name_as_printed'], firstPrefs: CandidaciesRow['first_prefs'], finalVotes: CandidaciesRow['final_votes'], electedAt?: CandidaciesRow['elected_at'], excluded?: CandidaciesRow['excluded'], excludedAt?: CandidaciesRow['excluded_at'], electedOrder?: number | null, electedOrderBasis?: string | null }} ElectionPageCandidate
 *   electedOrder and its basis are the build's (candidacies.meta): the order of election, 'source' or 'derived'
 * @typedef {Pick<CitationsRow, 'title' | 'publisher' | 'url'> & { host?: CitationsRow['host'], kind?: CitationsRow['kind'] }} ElectionPageCitation
 * @typedef {ElectionPageCitation & { contests: number }} ElectionPageSource  an election's source, with how many of its contests cite it
 * @typedef {Pick<ContestsRow, 'seq' | 'name' | 'slug' | 'electorate'> & { seatsTotal: ContestsRow['seats_total'], turnoutPct?: ContestsRow['turnout_pct'], winnerParty: ContestsRow['winner_party'], winnerName: ContestsRow['winner_name'] }} ElectionPageContestItem
 * @typedef {{ seq: number, name: string, personId: string | null, personSlug: string | null, party: string | null, colour: string | null }} ElectionPageElected
 *   someone the election returned, by contest
 * @typedef {{ slug: string, title: string | null, date: string | null }} ElectionPageNeighbour  an election of the same body and kind
 * @typedef {{ ord: number, countNumber: number, totalVotes: number | null, transfers?: number | null }} ElectionPageCount  one candidate's total (and transfer) at one count
 * @typedef {{ slug?: string, title?: string, date?: string | null }} ConstituencyContestRef  one of a constituency record's contests
 * @typedef {{ slug: string, title: string, previous: ConstituencyContestRef | null, next: ConstituencyContestRef | null }} ElectionPageConstituency
 *   the contest's constituency page, with the contests before and after this one there
 * @typedef {{ title?: string, description?: string, descriptionBy?: string, descriptionCredit?: string, context?: { text?: string[], by?: string, quotations?: import('@civgraph/ui/templates/components/index.js').Quotation[] }, interactiveUrl?: string, bodySlug?: string,
 *   partySummary?: Array<{ party?: string, seats?: number, stood?: number, votes?: number, share?: number, colour?: string, unopposedSeats?: number, votesNotRecorded?: number }>,
 *   totals?: { seats?: number, validPoll?: number, constituencies?: number },
 *   references?: Array<{ label?: string, url?: string, source?: string, role?: string, note?: string }>,
 *   thumbnail?: { kind?: string, url?: string, alt?: string } }} ElectionPageCard  the election_cards card fields the page reads
 * @typedef {{ card?: ElectionPageCard | null, previous?: ElectionPageNeighbour | null, next?: ElectionPageNeighbour | null }} ElectionPageExtras
 * @typedef {import('@civgraph/core/article-agreements.mjs').AgreeingArticle} AgreeingArticle  an academic article that agrees with the election's figures
 * @typedef {import('@civgraph/core/election-literature.mjs').LiteratureItem} LiteratureItem  a link to an item of election literature (w40-leaflets)
 * @typedef {({ kind: 'contest', election: ElectionPageElection, contest: ElectionPageContest, candidates: ElectionPageCandidate[], citations: ElectionPageCitation[],
 *     counts?: ElectionPageCount[], constituency?: ElectionPageConstituency | null, electionCard?: ElectionPageCard | null, literature?: LiteratureItem[] }
 *   | { kind: 'overall' | 'election', election: ElectionPageElection, contests: ElectionPageContestItem[], sources?: ElectionPageSource[], elected?: ElectionPageElected[], literature?: LiteratureItem[], articles?: AgreeingArticle[] }) & ElectionPageExtras} ElectionPage
 */

/**
 * A query's answer, or `fallback` when it fails (a table the database does not have yet).
 * @template T
 * @param {Promise<T>} promise
 * @param {T} fallback
 * @returns {Promise<T>}
 */
const orElse = (promise, fallback) => promise.catch(() => fallback);

/**
 * A card's JSON parsed, or null.
 * @param {Record<string, unknown> | null | undefined} row
 * @returns {ElectionPageCard | null}
 */
const cardOf = (row) => /** @type {ElectionPageCard | null} */ (parseJson(row?.['card'] ?? null));

/**
 * The articles of an election's detail, from the JSON the query extracts.
 * @param {Record<string, unknown> | null | undefined} row
 * @returns {AgreeingArticle[]}
 */
const agreeingArticles = (row) => {
  const list = parseJson(row?.['articles'] ?? null);
  return Array.isArray(list) ? /** @type {AgreeingArticle[]} */ (list) : [];
};

/**
 * The constituency page of a contest, by its slug (the body's slug and the contest's), with the
 * contests before and after this one in its list; null when there is none.
 * @param {import('@civgraph/storage/store.js').RecordStore} db
 * @param {string} bodySlug
 * @param {string} contestSlug  the contest's own slug (contests.slug)
 * @param {string} pageSlug     the contest page's slug (the election's slug and the contest's)
 * @returns {Promise<ElectionPageConstituency | null>}
 */
async function constituencyOf(db, bodySlug, contestSlug, pageSlug) {
  if (!bodySlug || !contestSlug) return null;
  const row = await orElse(db.first(BROWSE_ENTITIES.bySlug, ['constituencies', `${bodySlug}-${contestSlug}`]), null);
  const detail = /** @type {{ slug?: string, title?: string, body?: { slug?: string }, contests?: ConstituencyContestRef[] } | null} */ (parseJson(row?.['detail'] ?? null));
  if (!detail?.slug || (detail.body?.slug && detail.body.slug !== bodySlug)) return null;
  const list = Array.isArray(detail.contests) ? detail.contests : [];
  const i = list.findIndex((c) => c.slug === pageSlug);
  // The list is newest first: the contest before this one is the next in the list.
  const pick = (/** @type {ConstituencyContestRef | undefined} */ c) => (c?.slug ? { slug: c.slug, title: c.title || c.slug, date: c.date || null } : null);
  return {
    slug: detail.slug,
    title: detail.title || detail.slug,
    previous: i >= 0 ? pick(list[i + 1]) : null,
    next: i > 0 ? pick(list[i - 1]) : null,
  };
}

/**
 * Everything one election page needs, or null. `meta` is lookupElection's answer for the slug.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {{ slug: string, electionKey?: string | null, contestSeq?: number | null } | null | undefined} meta
 * @returns {Promise<ElectionPage | null>}
 */
export async function loadElectionPage(source, meta) {
  if (!meta?.electionKey) return null;
  const db = asStore(source);
  const e = /** @type {ElectionPageRow | null} */ (/** @type {unknown} */ (await db.first(ELECTION_PAGES.election, [meta.electionKey])));
  if (!e) return null;
  const election = { ...e, meta: /** @type {ElectionPageMeta} */ (withoutMarkers(/** @type {Record<string, unknown>} */ (parseJson(e.meta, {})))) };
  const electionSlug = String(e.slug || '');
  const neighbours = /** @type {Promise<[ElectionPageNeighbour | null, ElectionPageNeighbour | null, ElectionPageCard | null]>} */ (Promise.all([
    orElse(db.first(RECORD_PAGE_QUERIES.previousElection, [e.key]), null),
    orElse(db.first(RECORD_PAGE_QUERIES.nextElection, [e.key]), null),
    orElse(db.first(RECORD_PAGE_QUERIES.electionCard, [electionSlug]), null).then(cardOf),
  ]));
  if (Number.isInteger(meta.contestSeq)) {
    // meta.contestSeq is the seq of a contest lookupElection found, so its row is there.
    const [contest, candidates, counts, contestCard, [previous, next, electionCard]] = /** @type {[ElectionPageContest, ElectionPageCandidate[], ElectionPageCount[], ElectionPageCard | null, [ElectionPageNeighbour | null, ElectionPageNeighbour | null, ElectionPageCard | null]]} */ (/** @type {unknown} */ (await Promise.all([
      db.first(ELECTION_PAGES.contest, [e.key, meta.contestSeq]),
      db.all(ELECTION_PAGES.candidates, [e.key, meta.contestSeq]),
      orElse(db.all(RECORD_PAGE_QUERIES.contestCounts, [e.key, meta.contestSeq]), []),
      orElse(db.first(RECORD_PAGE_QUERIES.electionCard, [meta.slug]), null).then(cardOf),
      neighbours,
    ])));
    const [provenance, constituency, literature] = await Promise.all([
      /** @type {Promise<ElectionPageCitation[]>} */ (contest?.sourceFile
        ? db.all(ELECTION_PAGES.citations, [String(contest.sourceFile).replace(/^data\/elections-source\/data\/elections\//, '')])
        : Promise.resolve([])),
      constituencyOf(db, String(election.meta.bodySlug || electionCard?.bodySlug || ''), String(contest?.slug || ''), meta.slug),
      // Election literature of the contest (w40-leaflets): none from a database without the table.
      orElse(db.all(ELECTIONS_API.contestLiterature, [e.key, meta.contestSeq]), []).then(literatureItems),
    ]);
    return {
      kind: 'contest', election, contest, candidates, citations: provenance, counts, constituency,
      card: contestCard, electionCard, previous, next, literature,
    };
  }
  const [contests, sources, elected, [previous, next, card]] = /** @type {[ElectionPageContestItem[], ElectionPageSource[], ElectionPageElected[], [ElectionPageNeighbour | null, ElectionPageNeighbour | null, ElectionPageCard | null]]} */ (/** @type {unknown} */ (await Promise.all([
    orElse(db.all(RECORD_PAGE_QUERIES.electionContests, [e.key]), null).then((rows) => rows || db.all(ELECTION_PAGES.contests, [e.key])),
    // The original sources of the results (QA H5): each contest's citations, most cited first.
    db.all(ELECTIONS_API.electionCitations, [e.key]),
    orElse(db.all(RECORD_PAGE_QUERIES.electionElected, [e.key]), []),
    neighbours,
  ])));
  // Election literature about the election as a whole (w40-leaflets): manifestos, referendum leaflets.
  const literature = literatureItems(await orElse(db.all(ELECTIONS_API.electionLiterature, [e.key]), []));
  const overall = /-overall-results$/.test(meta.slug);
  // The academic articles that agree with the election's figures (w64-papers): the election's own page only.
  const articles = overall ? [] : agreeingArticles(await orElse(db.first(RECORD_PAGE_QUERIES.electionArticles, [electionSlug]), null));
  return { kind: overall ? 'overall' : 'election', election, contests, sources, elected, card, previous, next, literature, articles };
}

/**
 * The citations of every contest a person stood in (QA H5), for the person page's Sources.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string | number | null | undefined} personId
 * @returns {Promise<Array<{ electionKey: string, seq: number, constituency: string, citations: ElectionPageCitation[] }>>}
 */
export async function loadPersonContestSources(source, personId) {
  if (personId === null || personId === undefined || personId === '') return [];
  const rows = /** @type {Array<ElectionPageCitation & { electionKey: string, seq: number, constituency: string }>} */ (/** @type {unknown} */ (await asStore(source).all(ELECTIONS_API.personCitations, [String(personId)])));
  /** @type {Map<string, { electionKey: string, seq: number, constituency: string, citations: ElectionPageCitation[] }>} */
  const byContest = new Map();
  for (const { electionKey, seq, constituency, ...citation } of rows) {
    const id = `${electionKey}|${seq}`;
    if (!byContest.has(id)) byContest.set(id, { electionKey, seq, constituency, citations: [] });
    byContest.get(id)?.citations.push(citation);
  }
  return [...byContest.values()];
}

/**
 * The election literature of every contest a person stood in (w40-leaflets), by candidacy, for the
 * person page; [] from a database without the table.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string | number | null | undefined} personId
 * @returns {Promise<ReturnType<typeof literatureByCandidacy>>}
 */
export async function loadPersonLiterature(source, personId) {
  if (personId === null || personId === undefined || personId === '') return [];
  return literatureByCandidacy(await orElse(asStore(source).all(ELECTIONS_API.personLiterature, [String(personId)]), []));
}
