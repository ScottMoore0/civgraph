/**
 * Server-rendered election pages (data design stage D.8, frontend-plan F3b; Browse review phase 2,
 * C.3 and C.4), from the records tables and the election's Browse card: an election (its result
 * by party, its constituencies), its overall results, and one contest (candidates, votes, the
 * count by count). The loader (packages/api/src/pages/election.js loadElectionPage) reads D1 once
 * per page; templates never query. Facts only: label: value rows and tables, each source
 * numbered in the references at the foot.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, numberText, percentText, personRecordPath } from '@civgraph/core/format.js';
import { candidateReturnWithoutPoll, isUncontestedResult, isUnionRollRecord, NO_POLL_OUTCOME, partyHadNoPoll, partyVotesNotRecorded, UNOPPOSED_SEATS_NOTE } from '@civgraph/core/unopposed.mjs';
import { votingSystemWords, votingSystemsWithTransfers } from '@civgraph/registries/browser/election-type-names.mjs';
import { UNDER_REVIEW_TEXT, electionUnderReview } from '@civgraph/registries/browser/election-group-lists.mjs';
import { countFigures, electedOrders, ORDER_OUTCOME_TEXT, roundHeading, stageOutcomes } from '@civgraph/core/contest-outcomes.mjs';
import {
  backlinks, createRefs, dataTable, facts, infobox, link, partyChip, prevNext, quotations, recordHeader, recordLayout, recordSection,
  refList, refMarks,
} from '../components/index.js';
import { anyParty, BALLOT_TEXT, ballotsOf, ballotTable, REPEATED_BALLOT } from '@civgraph/core/repeated-ballots.mjs';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups, linkedSlugs } from './links.js';
import { cardReferences, countGrid, providerGroups } from './page-facts.js';
import { agreeingArticlesSection, contestLiteratureSection, electionLiteratureSection } from './literature.js';
import { naiLinksSection } from './nai-links.js';
import { sourceTextsSection } from './source-texts.js';

/**
 * @typedef {import('@civgraph/api/pages/election.js').ElectionPage} ElectionPage
 * @typedef {import('@civgraph/api/pages/election.js').ElectionPageCandidate} ElectionPageCandidate
 * @typedef {import('@civgraph/api/pages/election.js').ElectionPageContest} ElectionPageContest
 * @typedef {import('@civgraph/api/pages/election.js').ElectionPageCard} ElectionPageCard
 * @typedef {import('@civgraph/api/pages/election.js').ElectionPageSource} ElectionPageSource
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 * @typedef {ReturnType<typeof createRefs>} Refs
 */

/** A candidacy's `elected` flag: 1 from D1; true kept for a record built elsewhere. */
const elected = (/** @type {number | boolean | null} */ v) => v === 1 || v === true;

/**
 * A citation of the results as the citations component lists it: its title (or its site, when
 * the provenance names only a URL), linked where it has a URL, with its publisher.
 * @param {{ title?: string | null, publisher?: string | null, url?: string | null, host?: string | null }} c
 * @param {string} [note]
 * @returns {import('../components/index.js').Citation}
 */
export function citationItem(c, note) {
  const url = /^https?:\/\//i.test(String(c.url || '')) ? String(c.url) : undefined;
  const host = c.host || (url ? url.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0] : '');
  const label = String(c.title || '').trim() || host || 'Source';
  const publisher = c.publisher && !label.includes(String(c.publisher)) ? String(c.publisher) : '';
  return { label, url, note: [publisher, note].filter(Boolean).join('; ') || undefined };
}

/** What the votes column says for a seat returned without a poll (never "0"). */
const NO_POLL_LABELS = { unopposed: 'Unopposed', 'auto-returned': 'Returned automatically' };

/**
 * A count's figure where a ballot paper is worth more than one (the Seanad panels, 1,000 a paper:
 * core countFigures): the votes, and the values as printed beside them, which the page's switch
 * shows instead (owner, 28 Nov 2026; CSS only, so the votes stand without it). Elsewhere the figure.
 * @param {number} n @param {number} paperValue
 * @returns {import('@civgraph/core/html.js').SafeHtml | string}
 */
export function votesOrValues(n, paperValue) {
  if (!(paperValue > 1)) return numberText(n);
  return html`<span class="cg-as-votes">${numberText(Math.round((n / paperValue) * 100) / 100)}</span><span class="cg-as-values">${numberText(n)}</span>`;
}

/** @param {ElectionPageCandidate} c @param {number} [paperValue] */
function votesCell(c, paperValue = 1) {
  const noPoll = candidateReturnWithoutPoll(c);
  if (noPoll) return NO_POLL_LABELS[noPoll];
  return c.firstPrefs === null ? '' : votesOrValues(Number(c.firstPrefs), paperValue);
}

/**
 * The switch between a contest's votes and its printed values: a checkbox the stylesheet reads
 * (components/table.css, :has), so it needs no script.
 * @param {number} paperValue
 */
function valuesSwitch(paperValue) {
  if (!(paperValue > 1)) return '';
  return html`<p class="cg-values-switch"><label class="cg-toggle"><input type="checkbox" data-paper-values> ${`Show values (${numberText(paperValue)} per vote)`}</label></p>`;
}

/**
 * A candidate's name, linked to their page by its own slug (no redirect on the way).
 * @param {{ personId?: string | null, personSlug?: string | null, name?: string | null }} row
 */
function personLink(row) {
  const href = personRecordPath({ personId: row.personId ?? undefined, personSlug: row.personSlug ?? undefined, name: row.name ?? undefined });
  return href ? link(href, row.name || '') : row.name || '';
}

/**
 * A candidate's linked name, with the name as printed beside it where that differs (the pre-1973
 * NI councils' returns, whose cleaned name is shown: "Wm. Jas. M'Clenahan"), as the party's label
 * as printed stands beside the party.
 * @param {ElectionPageCandidate} c
 */
function candidateName(c) {
  const printed = String(c.nameAsPrinted || '').trim();
  return printed && printed !== c.name
    ? html`${personLink(c)} <span class="cg-muted">(as printed: ${printed})</span>`
    : personLink(c);
}

/**
 * A field of a contest's stored meta: its `contestStatus` ('uncontested' for a ward with no poll)
 * or its `candidatesRecorded` ('union' for a seat filed at the Union, owner decision #5)
 * or its `ballots` (a contest decided by repeated ballots).
 * @param {ElectionPageContest} contest
 * @param {'contestStatus' | 'candidatesRecorded' | 'ballots'} field
 */
function contestMetaOf(contest, field) {
  const meta = /** @type {unknown} */ (contest?.meta);
  if (meta && typeof meta === 'object') return /** @type {Record<string, unknown>} */ (meta)[field];
  if (typeof meta !== 'string') return undefined;
  try { return JSON.parse(meta)?.[field]; } catch { return undefined; }
}

/** The ballots of a contest decided by repeated ballots, from its stored meta; null for any other. @param {ElectionPageContest} contest */
const contestBallots = (contest) => ballotsOf({ ballots: contestMetaOf(contest, 'ballots') });

/**
 * The candidates of a contest decided by repeated ballots: their votes at each ballot, and under
 * them what the source gives of each. A name not on a ballot is a dash, read as BALLOT_TEXT.absent.
 * @param {readonly ElectionPageCandidate[]} candidates
 * @param {import('@civgraph/core/repeated-ballots.mjs').Ballot[]} ballots
 * @param {Map<number, { count: number, total: number | null }[]>} countsByOrd
 */
function ballotsTable(candidates, ballots, countsByOrd) {
  const table = ballotTable(candidates, ballots, (c) => ({ elected: elected(c.elected), counts: countsByOrd.get(c.ord) || [] }));
  const party = anyParty(candidates.map((c) => c.party));
  const absent = html`<span role="img" aria-label="${BALLOT_TEXT.absent}">&ndash;</span>`;
  return html`${dataTable({
    label: BALLOT_TEXT.heading,
    className: 'cg-table--ballots',
    columns: [{ label: 'Candidate', rowHeader: true }, ...(party ? [{ label: 'Party' }] : []), ...table.columns.map((label) => ({ label, num: true })), { label: 'Result' }],
    rows: [
      ...table.rows.map(({ row, votes }) => ({
        className: elected(row.elected) ? 'cg-elected' : null,
        cells: [candidateName(row), ...(party ? [partyChip(row.party || '', row.colour)] : []), ...votes.map((v) => (v === null ? absent : typeof v === 'number' ? numberText(v) : v)),
          elected(row.elected) ? html`<span class="cg-elected-mark" aria-hidden="true">&#10003;</span> Elected` : 'Not elected'],
      })),
      ...table.facts.map((f) => ({ className: 'cg-table__fact', cells: [f.label, ...(party ? [''] : []), ...f.cells.map((v) => (v === null ? BALLOT_TEXT.notRecorded : typeof v === 'number' ? numberText(v) : v)), ''] })),
    ],
  })}<p class="cg-record-section__note">&ndash; ${BALLOT_TEXT.absent}</p>`;
}

/**
 * A contest's candidates' share of the vote, only where one vote a voter makes it meaningful: a
 * single seat, or a transferable vote (first preferences). Null otherwise, or with no poll.
 * @param {readonly ElectionPageCandidate[]} candidates
 * @param {{ seats?: number | null, votingSystem?: string | null, polled: boolean }} options
 * @returns {number | null} the valid poll the shares are of
 */
export function sharePoll(candidates, { seats, votingSystem, polled }) {
  if (!polled || !candidates.length) return null;
  const oneVote = Number(seats) === 1 || votingSystemsWithTransfers.includes(String(votingSystem || ''));
  if (!oneVote || candidates.some((c) => c.firstPrefs === null || c.firstPrefs === undefined)) return null;
  const total = candidates.reduce((n, c) => n + Number(c.firstPrefs || 0), 0);
  return total > 0 ? total : null;
}

/**
 * A national contest's results by area (the presidential elections by Dáil constituency): the
 * election's area-results geography mode, from its stored meta, as one row an area with who led on
 * first preferences, the leader's share and the turnout. Empty when the election has none.
 * @param {ElectionPage['election']} election
 */
function areaResults(election) {
  const modes = /** @type {unknown} */ (election.meta?.['geographyModes']);
  const mode = /** @type {{ dataKind?: string, label?: string, results?: Array<{ constituency?: string, leadingName?: string | null, leadingPct?: number | null, turnoutPct?: number | null }> } | undefined} */ (
    Array.isArray(modes) ? modes.find((m) => m?.dataKind === 'area-results') : undefined);
  if (!mode?.results?.length) return '';
  const label = String(mode.label || 'Area');
  const title = `Results by ${label.toLowerCase()}`;
  return recordSection({
    id: 'by-area',
    title,
    count: mode.results.length,
    body: dataTable({
      label: title,
      cards: true,
      columns: [{ label, rowHeader: true }, { label: 'Led on first preferences' }, { label: 'Share', num: true }, { label: 'Turnout', num: true }],
      rows: mode.results.map((r) => [
        String(r.constituency || ''),
        String(r.leadingName || ''),
        r.leadingPct === null || r.leadingPct === undefined ? '' : percentText(r.leadingPct),
        r.turnoutPct ? percentText(r.turnoutPct) : '',
      ]),
    }),
  });
}

/**
 * The sources of the results grouped by publisher, each item numbered on the page: the section's
 * table, and the numbers of each group's first item (the infobox's result rows cite them).
 * @param {Refs} refs
 * @param {readonly ElectionPageSource[]} rows
 * @param {number} total  the election's contests (1 for a contest page)
 */
function sourcesSection(refs, rows, total) {
  const groups = providerGroups(rows, { total });
  const numbered = groups.map((g) => ({ ...g, refs: g.items.map((item) => refs.cite(item)) }));
  const section = recordSection({
    id: 'sources',
    title: 'Sources',
    count: groups.length || null,
    body: dataTable({
      label: 'Sources',
      cards: true,
      columns: [{ label: 'Publisher', rowHeader: true }, ...(total > 1 ? [{ label: 'Contests', num: true }] : []), { label: 'References' }],
      rows: numbered.map((g) => [g.provider, ...(total > 1 ? [`${numberText(g.contests)} of ${numberText(total)}`] : []), refMarks(g.refs)]),
    }),
  });
  return { section, first: numbered.map((g) => g.refs[0] ?? null) };
}

/**
 * The body named by the election and linked to its page when the record links to it.
 * @param {ElectionPage} page
 * @param {RecordLinks | null | undefined} links
 */
function bodyValue(page, links) {
  const name = page.election.body || '';
  const slug = String(page.election.meta?.bodySlug || page.card?.bodySlug || ('electionCard' in page ? page.electionCard?.bodySlug : '') || '');
  return slug && linkedSlugs(links, 'bodies').includes(slug) ? link(recordPagePath('bodies', slug), name || slug) : name;
}

/**
 * The under-review note of an election's pages (owner, 29 Nov 2026, O10: Northern Ireland's
 * council results 1921-67, the election-bodies registry's underReview), or ''.
 * @param {ElectionPage} page
 */
function reviewNote(page) {
  const slug = page.election.meta?.bodySlug || page.card?.bodySlug || String(page.election.key || '').split('__')[0];
  return electionUnderReview(slug, page.election.date) ? html`<p class="cg-notice cg-notice--warning" data-limit="review">${UNDER_REVIEW_TEXT.note}</p>` : '';
}

/**
 * The open data section of an election's page (owner decision O-A, 29 Nov 2026): where its
 * results are downloaded under CC BY 4.0 or CC BY-SA 4.0 (the Elections app's data page, which lists its files)
 * and read through the API. Referendums are not in the release.
 * @param {ElectionPage['election']} election
 */
export function openDataSection(election) {
  if (!election.key || election.kind === 'referendum') return '';
  const key = encodeURIComponent(election.key);
  return recordSection({
    id: 'data',
    title: 'Data',
    body: html`<ul class="cg-list">
      <li>${link(`/elections/data/?key=${key}`, 'Download these results (CSV and JSON)')}</li>
      <li>${link(`/api/v1/elections?view=open-data&key=${key}`, 'The same results from the API')}</li>
      <li>${link('/elections/data/', 'Every election: downloads and API')}</li>
    </ul>`,
  });
}

/** A neighbour as prevNext's link. @param {{ slug?: string, title?: string | null, date?: string | null } | null | undefined} n */
const navLink = (n) => (n?.slug ? { href: recordPagePath('elections', n.slug), label: n.title || (n.date ? dateText(n.date) : n.slug) } : null);

/**
 * @param {ElectionPage} page  loadElectionPage's answer
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 * @returns {{ body: import('@civgraph/core/html.js').SafeHtml, jsonLd: object, prevNext: import('@civgraph/core/html.js').SafeHtml | string }}
 */
export function electionBody(page, { canonical, links } = {}) {
  const { election } = page;
  const base = recordPagePath('elections', election.slug || '');
  const refs = createRefs();
  const card = page.card || null;
  const cards = [card, 'electionCard' in page ? page.electionCard : null].filter((c) => c !== null && c !== undefined);
  // The link the record gives. A record that gives none has no map to open: its areas are not on the
  // map yet, or only a round's figures are held. Without its record, the link its key makes.
  const mapUrl = cards.length ? cards.find((c) => c.interactiveUrl)?.interactiveUrl : `/maps/#layers=election-${election.slug}`;
  // Repeated ballots are the votes of a House's own members: no map to open.
  const noMap = !mapUrl || election.votingSystem === REPEATED_BALLOT || (page.kind === 'contest' && contestBallots(page.contest));
  const actions = noMap ? [] : [{ href: mapUrl, label: 'Open on the map', primary: true }];
  // The references of the card (the overview articles and Wikidata, the result pages and printed
  // works), numbered after the results' sources: a source both give is numbered once.
  const citeCard = () => cardReferences(card?.references, refs.items().map((i) => i.label)).map((r) => refs.cite(r));
  let body;
  let jsonLd;
  /** The previous and next of the series, which the page shows under the breadcrumbs. @type {import('@civgraph/core/html.js').SafeHtml | string} */
  let nav = '';
  if (page.kind === 'contest') {
    const { contest, candidates } = page;
    const name = contest.slug === 'regional-list' ? 'Regional List' : contest.name || contest.slug || '';
    // No poll held: every candidate returned unopposed. No turnout, and a row saying so.
    const union = isUnionRollRecord({ candidatesRecorded: contestMetaOf(contest, 'candidatesRecorded') });
    const uncontested = union || isUncontestedResult({ contestStatus: contestMetaOf(contest, 'contestStatus'), candidates });
    const ballots = contestBallots(contest);
    const poll = ballots ? null : sharePoll(candidates, { seats: contest.seatsTotal, votingSystem: election.votingSystem, polled: !uncontested });
    const grid = countGrid(candidates, page.counts);
    // STV: each candidate's outcome with its stage, in the body's word, and the order of election,
    // by the shared rules (core contest-outcomes.mjs, as Browse's client page). The candidates'
    // count figures by their candidacy.
    const bodySlug = String(election.meta.bodySlug || '');
    const stv = !ballots && (votingSystemsWithTransfers.includes(String(election.votingSystem || '')) || (Number(contest.quota) > 0 && grid.counts > 1));
    /** @type {Map<number, { count: number, total: number | null, transfers: number | null }[]>} */
    const countsByOrd = new Map();
    for (const k of page.counts || []) {
      const list = countsByOrd.get(k.ord) || [];
      list.push({ count: Number(k.countNumber), total: k.totalVotes ?? null, transfers: k.transfers ?? null });
      countsByOrd.set(k.ord, list);
    }
    // arch-ok R6: the field names of the stage rules' input (core stv-stages contestStages), not status values
    const staging = candidates.map((c) => ({
      elected: elected(c.elected), excluded: c.excluded === 1, electedAt: c.electedAt ?? null, excludedAt: c.excludedAt ?? null,
      electedOrder: c.electedOrder ?? null, electedOrderBasis: c.electedOrderBasis ?? null, counts: countsByOrd.get(c.ord) || [],
    }));
    const staged = stv ? stageOutcomes(staging, { quota: contest.quota, bodySlug, contest: name }) : [];
    const orderDerived = stv && electedOrders(staging, { quota: contest.quota }).some((o) => o.order !== null && o.derived);
    const { paperValue } = countFigures({ bodySlug, votingSystem: election.votingSystem, contest: name, validPoll: poll });
    /** A figure of the infobox: the votes, with the printed values beside them on a valued count. @param {number} n */
    const infoFigure = (n) => (paperValue > 1 ? `${numberText(Math.round((n / paperValue) * 100) / 100)} (${numberText(n)} as printed)` : numberText(n));
    const constituency = page.constituency
      || (linkedSlugs(links, 'constituencies')[0] ? { slug: /** @type {string} */ (linkedSlugs(links, 'constituencies')[0]), title: name, previous: null, next: null } : null);
    const sources = sourcesSection(refs, page.citations.map((c) => ({ ...c, contests: 1 })), 1);
    citeCard();
    const header = recordHeader({ kicker: 'Contest', title: name, actions });
    nav = prevNext({ label: 'Contests in this constituency', previous: navLink(constituency?.previous), next: navLink(constituency?.next) });
    const box = infobox({
      label: 'Contest',
      rows: [
        { label: 'Election', value: link(base, election.title || election.key) },
        { label: 'Body', value: bodyValue(page, links) },
        { label: 'Date', value: election.date ? dateText(election.date) : '' },
        { label: 'Constituency', value: constituency ? link(recordPagePath('constituencies', constituency.slug), constituency.title) : '' },
        { label: 'Seats', value: contest.seatsTotal ? numberText(contest.seatsTotal) : '' },
        { label: 'Electorate', value: contest.electorate ? numberText(contest.electorate) : '', refs: sources.first },
        { label: 'Valid poll', value: poll ? infoFigure(poll) : '', refs: sources.first },
        { label: 'Quota', value: contest.quota ? infoFigure(Number(contest.quota)) : '' },
        { label: 'Electoral system', value: ballots ? votingSystemWords(REPEATED_BALLOT) : '' },
        ballots ? { label: BALLOT_TEXT.heading, value: numberText(ballots.length) } : { label: 'Counts', value: grid.counts > 1 ? numberText(grid.counts) : '' },
        { label: 'Turnout', value: !uncontested && contest.turnoutPct ? percentText(contest.turnoutPct) : '' },
        { label: 'Poll', value: union ? 'None: members at the Union' : uncontested ? 'None: returned unopposed' : '' },
      ],
    });
    // A seat filled without a poll has no stage: the page says how it was filled.
    const resultText = (/** @type {typeof candidates[number]} */ c, /** @type {number} */ i) => {
      const noPoll = elected(c.elected) ? candidateReturnWithoutPoll(c) : null;
      return (noPoll && NO_POLL_OUTCOME[noPoll]) || staged[i] || c.status || (elected(c.elected) ? 'Elected' : '');
    };
    const candidateTable = dataTable({
      label: 'Candidates',
      cards: true,
      columns: [
        { label: 'Candidate', rowHeader: true }, { label: 'Party' }, { label: 'As printed' }, { label: 'Votes', num: true },
        ...(poll ? [{ label: '%', num: true }] : []), { label: 'Result' },
      ],
      rows: candidates.map((c, i) => ({
        className: elected(c.elected) ? 'cg-elected' : null,
        cells: [
          candidateName(c),
          partyChip(c.party || '', c.colour),
          c.partyAsPrinted && c.partyAsPrinted !== c.party ? c.partyAsPrinted : '',
          votesCell(c, paperValue),
          ...(poll ? [c.firstPrefs === null ? '' : percentText((Number(c.firstPrefs) / poll) * 100)] : []),
          elected(c.elected) ? html`<span class="cg-elected-mark" aria-hidden="true">&#10003;</span> ${resultText(c, i)}` : resultText(c, i),
        ],
      })),
    });
    const candidatesBody = html`${valuesSwitch(paperValue)}${candidateTable}${orderDerived ? html`<p class="cg-record-section__note" data-order-note>${ORDER_OUTCOME_TEXT.derived}</p>` : ''}`;
    const byOrd = new Map(candidates.map((c) => [c.ord, c]));
    // A round of the count in the contest's word: Stage (Northern Ireland) or Count (core contest-outcomes roundHeading).
    const roundWord = roundHeading({ bodySlug, contest: name });
    const countTable = grid.counts > 1 && !ballots ? dataTable({
      label: 'Count by count',
      cards: true,
      columns: [{ label: 'Candidate', rowHeader: true }, ...Array.from({ length: grid.counts }, (_, i) => ({ label: `${roundWord} ${numberText(i + 1)}`, num: true }))],
      rows: grid.rows.map((r) => [personLink(byOrd.get(r.ord) || {}), ...r.totals.map((t) => (t === null ? '' : votesOrValues(t, paperValue)))]),
    }) : '';
    const seat = constituency ? facts([
      { label: 'Constituency', value: link(recordPagePath('constituencies', constituency.slug), constituency.title) },
      { label: 'Previous contest', value: constituency.previous?.slug ? link(recordPagePath('elections', constituency.previous.slug), constituency.previous.title || constituency.previous.slug) : '' },
      { label: 'Next contest', value: constituency.next?.slug ? link(recordPagePath('elections', constituency.next.slug), constituency.next.title || constituency.next.slug) : '' },
    ]) : '';
    body = recordLayout({
      header,
      infobox: box,
      main: [
        reviewNote(page),
        recordSection({ id: 'candidates', title: 'Candidates', count: candidates.length || null, body: ballots ? ballotsTable(candidates, ballots, countsByOrd) : candidateTable ? candidatesBody : '' }),
        recordSection({ id: 'counts', title: 'Count by count', count: countTable ? grid.counts : null, open: false, body: countTable }),
        recordSection({ id: 'seat', title: 'This seat over time', body: seat }),
        sources.section,
        // Links to the contest's election literature (w40-leaflets).
        contestLiteratureSection(page.literature || []),
        naiLinksSection('elections', election.slug && contest.slug ? `${election.slug}-${contest.slug}` : ''),
      ],
      after: [backlinks({ groups: backlinkGroups(links) }), refList(refs)],
    });
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: `${name} – ${election.title || election.key}`,
      ...(canonical ? { url: canonical } : {}),
      ...(election.date ? { startDate: election.date } : {}),
      location: { '@type': 'Place', name },
      ...(election.body ? { organizer: { '@type': 'Organization', name: election.body } } : {}),
    };
  } else {
    const overall = page.kind === 'overall';
    const contests = page.contests;
    const sources = sourcesSection(refs, page.sources || [], contests.length);
    const cardRefs = citeCard();
    const title = overall ? `Overall results – ${election.title || election.key}` : election.title || election.key;
    const seats = Number(card?.totals?.seats) || contests.reduce((n, k) => n + (Number(k.seatsTotal) || 0), 0);
    // The 1996 Forum's regional list is the whole electorate again: it is not added twice.
    const polled = contests.filter((k) => k.slug !== 'regional-list');
    const electorate = polled.length && polled.every((k) => Number(k.electorate) > 0) ? polled.reduce((n, k) => n + Number(k.electorate), 0) : 0;
    const header = recordHeader({ kicker: overall ? 'Overall results' : 'Election', title, actions });
    nav = prevNext({ label: 'Elections of this body', previous: navLink(page.previous), next: navLink(page.next) });
    const box = infobox({
      label: 'Election',
      rows: [
        { label: 'Election', value: overall ? link(base, election.title || election.key) : '' },
        { label: 'Body', value: bodyValue(page, links) },
        { label: 'Date', value: election.date ? dateText(election.date) : '', refs: cardRefs },
        { label: 'Seats', value: seats ? numberText(seats) : '', refs: sources.first },
        { label: 'Electoral system', value: votingSystemWords(election.votingSystem) },
        { label: 'Constituencies', value: contests.length ? numberText(contests.length) : '' },
        { label: 'Electorate', value: electorate ? numberText(electorate) : '' },
        { label: 'Valid poll', value: card?.totals?.validPoll ? numberText(card.totals.validPoll) : '', refs: sources.first },
      ],
    });
    const summary = card?.partySummary || [];
    const anyUnopposed = summary.some((p) => Number(p.unopposedSeats) > 0);
    const result = recordSection({
      id: 'result',
      // the election's result stays open on a phone, after its description (FOLD_ON_PHONES)
      key: true,
      title: 'Result',
      count: summary.length || null,
      note: anyUnopposed ? UNOPPOSED_SEATS_NOTE : '',
      body: dataTable({
        label: 'Result by party',
        cards: true,
        columns: [
          { label: 'Party', rowHeader: true }, { label: 'Candidates', num: true }, { label: 'Seats', num: true },
          ...(anyUnopposed ? [{ label: 'Unopposed', num: true }] : []), { label: 'Votes', num: true }, { label: 'Share', num: true },
        ],
        rows: summary.map((p) => {
          const noPoll = partyHadNoPoll(p);
          return [
            partyChip(p.party || '', p.colour || null),
            numberText(p.stood),
            numberText(p.seats),
            ...(anyUnopposed ? [Number(p.unopposedSeats) > 0 ? numberText(p.unopposedSeats) : ''] : []),
            noPoll || partyVotesNotRecorded(p) ? '' : numberText(p.votes),
            noPoll ? '' : percentText(p.share),
          ];
        }),
      }),
    });
    /** @type {Map<number, NonNullable<typeof page.elected>>} */
    const electedBy = new Map();
    for (const row of page.elected || []) electedBy.set(row.seq, [...(electedBy.get(row.seq) || []), row]);
    const constituencies = recordSection({
      id: 'constituencies',
      title: 'Constituencies',
      count: contests.length || null,
      body: dataTable({
        label: 'Constituencies',
        cards: true,
        columns: [{ label: 'Constituency', rowHeader: true }, { label: 'Seats', num: true }, { label: 'Elected' }, { label: 'Turnout', num: true }],
        rows: contests.map((k) => {
          const winners = electedBy.get(k.seq);
          return [
            link(`${base}-${k.slug}`, k.name),
            k.seatsTotal ? numberText(k.seatsTotal) : '',
            winners?.length ? join(winners.map((w) => html`${personLink(w)}${w.party ? html` <span class="cg-muted">(${w.party})</span>` : ''}`), ', ') : k.winnerName || '',
            k.turnoutPct ? percentText(k.turnoutPct) : '',
          ];
        }),
      }),
    });
    // A person's description is quoted and credited to them; a results text the program wrote from
    // the records is plain and credited to the records (owner, 20 December 2026).
    const description = card?.description && (card.descriptionBy || card.descriptionCredit)
      ? recordSection({
        id: 'description',
        title: 'Description',
        note: card.descriptionBy ? `By ${card.descriptionBy}` : card.descriptionCredit,
        body: card.descriptionBy ? html`<blockquote class="cg-citation-block"><p>${card.description}</p></blockquote>` : html`<p>${card.description}</p>`,
      })
      : '';
    // Why the election was called and what followed, in its author's words, then in quotations; no heading without either.
    const context = card?.context
      ? recordSection({
        id: 'context',
        title: 'Context',
        note: card.context.by ? `By ${card.context.by}` : undefined,
        body: html`${card.context.text?.length ? html`<blockquote class="cg-citation-block">${card.context.text.map((p) => html`<p>${p}</p>`)}</blockquote>` : ''}${quotations(card.context.quotations)}`,
      })
      : '';
    body = recordLayout({
      header,
      infobox: box,
      main: [reviewNote(page), description, context, result, constituencies, areaResults(election), sources.section, agreeingArticlesSection(page.articles), sourceTextsSection({ bodySlug: String(election.meta?.bodySlug || page.card?.bodySlug || String(election.key || '').split('__')[0]), from: election.date, to: election.date }), electionLiteratureSection(page.literature || []), overall ? '' : naiLinksSection('elections', election.slug), openDataSection(election)],
      after: [backlinks({ groups: backlinkGroups(links) }), refList(refs)],
    });
    jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Event',
      name: title,
      ...(canonical ? { url: canonical } : {}),
      ...(election.date ? { startDate: election.date } : {}),
      ...(election.body ? { organizer: { '@type': 'Organization', name: election.body } } : {}),
    };
  }
  return { body: html`${body}`, jsonLd, prevNext: nav };
}
