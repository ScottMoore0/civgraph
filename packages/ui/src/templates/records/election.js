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
import { candidateReturnWithoutPoll, isUncontestedResult, partyHadNoPoll, UNOPPOSED_SEATS_NOTE } from '@civgraph/core/unopposed.mjs';
import { votingSystemNames, votingSystemsWithTransfers } from '@civgraph/registries/browser/election-type-names.mjs';
import {
  backlinks, createRefs, dataTable, facts, infobox, link, partyChip, prevNext, recordHeader, recordLayout, recordSection,
  refList, refMarks,
} from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups, linkedSlugs } from './links.js';
import { cardReferences, countGrid, providerGroups } from './page-facts.js';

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

/** @param {ElectionPageCandidate} c */
function votesCell(c) {
  const noPoll = candidateReturnWithoutPoll(c);
  if (noPoll) return NO_POLL_LABELS[noPoll];
  return c.firstPrefs === null ? '' : numberText(c.firstPrefs);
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
 * A contest's `contestStatus` ('uncontested' for a ward with no poll), from its stored meta.
 * @param {ElectionPageContest} contest
 */
function contestStatusOf(contest) {
  const meta = /** @type {unknown} */ (contest?.meta);
  if (meta && typeof meta === 'object') return /** @type {{ contestStatus?: unknown }} */ (meta).contestStatus;
  if (typeof meta !== 'string') return undefined;
  try { return JSON.parse(meta)?.contestStatus; } catch { return undefined; }
}

/** The voting system in words, from the election-types registry. @param {string | null | undefined} id */
const systemName = (id) => (id ? votingSystemNames[id] || id : '');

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
  const mapUrl = card?.interactiveUrl || ('electionCard' in page ? page.electionCard?.interactiveUrl : '') || `/maps/#layers=election-${election.slug}`;
  const actions = [{ href: mapUrl, label: 'Open on the map', primary: true }];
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
    const uncontested = isUncontestedResult({ contestStatus: contestStatusOf(contest), candidates });
    const poll = sharePoll(candidates, { seats: contest.seatsTotal, votingSystem: election.votingSystem, polled: !uncontested });
    const grid = countGrid(candidates, page.counts);
    const constituency = page.constituency
      || (linkedSlugs(links, 'constituencies')[0] ? { slug: /** @type {string} */ (linkedSlugs(links, 'constituencies')[0]), title: name, previous: null, next: null } : null);
    const sources = sourcesSection(refs, page.citations.map((c) => ({ ...c, contests: 1 })), 1);
    citeCard();
    const header = recordHeader({ kicker: 'Contest', title: name, actions });
    nav = prevNext({ label: 'Contests in this constituency', previous: navLink(constituency?.previous), next: navLink(constituency?.next) });
    const box = infobox({
      title: 'Contest',
      rows: [
        { label: 'Election', value: link(base, election.title || election.key) },
        { label: 'Body', value: bodyValue(page, links) },
        { label: 'Date', value: election.date ? dateText(election.date) : '' },
        { label: 'Constituency', value: constituency ? link(recordPagePath('constituencies', constituency.slug), constituency.title) : '' },
        { label: 'Seats', value: contest.seatsTotal ? numberText(contest.seatsTotal) : '' },
        { label: 'Electorate', value: contest.electorate ? numberText(contest.electorate) : '', refs: sources.first },
        { label: 'Valid poll', value: poll ? numberText(poll) : '', refs: sources.first },
        { label: 'Quota', value: contest.quota ? numberText(contest.quota) : '' },
        { label: 'Counts', value: grid.counts > 1 ? numberText(grid.counts) : '' },
        { label: 'Turnout', value: !uncontested && contest.turnoutPct ? percentText(contest.turnoutPct) : '' },
        { label: 'Poll', value: uncontested ? 'None: returned unopposed' : '' },
      ],
    });
    const candidateTable = dataTable({
      label: 'Candidates',
      cards: true,
      columns: [
        { label: 'Candidate', rowHeader: true }, { label: 'Party' }, { label: 'As printed' }, { label: 'Votes', num: true },
        ...(poll ? [{ label: '%', num: true }] : []), { label: 'Result' },
      ],
      rows: candidates.map((c) => ({
        className: elected(c.elected) ? 'cg-elected' : null,
        cells: [
          candidateName(c),
          partyChip(c.party || '', c.colour),
          c.partyAsPrinted && c.partyAsPrinted !== c.party ? c.partyAsPrinted : '',
          votesCell(c),
          ...(poll ? [c.firstPrefs === null ? '' : percentText((Number(c.firstPrefs) / poll) * 100)] : []),
          elected(c.elected) ? html`<span class="cg-elected-mark" aria-hidden="true">&#10003;</span> ${c.status || 'Elected'}` : c.status || '',
        ],
      })),
    });
    const byOrd = new Map(candidates.map((c) => [c.ord, c]));
    const countTable = grid.counts > 1 ? dataTable({
      label: 'Count by count',
      cards: true,
      columns: [{ label: 'Candidate', rowHeader: true }, ...Array.from({ length: grid.counts }, (_, i) => ({ label: `Count ${numberText(i + 1)}`, num: true }))],
      rows: grid.rows.map((r) => [personLink(byOrd.get(r.ord) || {}), ...r.totals.map((t) => (t === null ? '' : numberText(t)))]),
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
        recordSection({ id: 'candidates', title: 'Candidates', count: candidates.length || null, body: candidateTable }),
        recordSection({ id: 'counts', title: 'Count by count', count: grid.counts > 1 ? grid.counts : null, open: false, body: countTable }),
        recordSection({ id: 'seat', title: 'This seat over time', body: seat }),
        sources.section,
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
    const electorate = contests.length && contests.every((k) => Number(k.electorate) > 0) ? contests.reduce((n, k) => n + Number(k.electorate), 0) : 0;
    const header = recordHeader({ kicker: overall ? 'Overall results' : 'Election', title, actions });
    nav = prevNext({ label: 'Elections of this body', previous: navLink(page.previous), next: navLink(page.next) });
    const box = infobox({
      title: 'Election',
      rows: [
        { label: 'Election', value: overall ? link(base, election.title || election.key) : '' },
        { label: 'Body', value: bodyValue(page, links) },
        { label: 'Date', value: election.date ? dateText(election.date) : '', refs: cardRefs },
        { label: 'Seats', value: seats ? numberText(seats) : '', refs: sources.first },
        { label: 'Electoral system', value: systemName(election.votingSystem) },
        { label: 'Constituencies', value: contests.length ? numberText(contests.length) : '' },
        { label: 'Electorate', value: electorate ? numberText(electorate) : '' },
        { label: 'Valid poll', value: card?.totals?.validPoll ? numberText(card.totals.validPoll) : '', refs: sources.first },
      ],
    });
    const summary = card?.partySummary || [];
    const anyUnopposed = summary.some((p) => Number(p.unopposedSeats) > 0);
    const result = recordSection({
      id: 'result',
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
            noPoll ? '' : numberText(p.votes),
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
    const description = card?.description && card.descriptionBy
      ? recordSection({
        id: 'description',
        title: 'Description',
        note: `By ${card.descriptionBy}`,
        body: html`<blockquote class="cg-citation-block"><p>${card.description}</p></blockquote>`,
      })
      : '';
    body = recordLayout({
      header,
      infobox: box,
      main: [description, result, constituencies, areaResults(election), sources.section],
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
