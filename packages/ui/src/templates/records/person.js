/**
 * The server-rendered person page: /browse/persons/<slug> (Browse review phase 2, C.3 and C.4).
 *
 * Reads the browse_persons record (the JSON the Browse app renders from), the citations of the
 * person's contests (the page loader adds them as contestSources) and the record's links (what
 * links here, and the constituency pages it links to). Facts only: label: value rows, tables
 * and lists, each fact's source numbered in the references at the foot. Everything is in the
 * HTML; nothing needs JavaScript.
 *
 * The sections follow the phase-0 order of the client's page: the electoral career, the offices
 * and other facts, the register of interests, the sources; then the statements, what links here
 * and the references.
 */
import { escapeHtml, html, join, raw } from '@civgraph/core/html.js';
import { partyAbbrHtml, printedPartyWording } from '@civgraph/core/party-names.mjs';
import bodyShortLabels from '@civgraph/registries/browser/body-short-labels.mjs';
import { circaText, dateText, genderLabel, numberText, percentText, slugify, yearSpan } from '@civgraph/core/format.js';
import { candidateReturnWithoutPoll } from '@civgraph/core/unopposed.mjs';
import { lifeCitationText } from '@civgraph/core/life-dates.mjs';
import { divisionVoteText } from '@civgraph/core/division-votes.mjs';
import {
  backlinks, createRefs, dataTable, foldedList, infobox, link, notice, portrait, recordHeader, recordLayout, recordSection, refList, refMarks,
  statements, timeline,
} from '../components/index.js';
import { PORTRAITS, SITE } from '@civgraph/config';
import { portraitView } from '@civgraph/core/portrait.mjs';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups, linkedSlugs } from './links.js';
import { citationItem } from './election.js';
import { personLiteratureSection } from './literature.js';
import { bodyNameOfKey, bodySlugOfKey, oldestFirst, constituencyPath, ownIndexSource, partySpans, profileIdentifier, profileIds, providerGroups, runsText, seatRuns, leadingYear } from './page-facts.js';

/**
 * The browse_persons record fields this page reads (scripts/build/build-browse-indexes.mjs
 * writes them; every one may be absent).
 * @typedef {{ name?: string, count: number }} NamedCount  a party, constituency, ... with its count
 * @typedef {object} PersonCandidacy  one of record.elections
 * @property {string} [key]            the election key
 * @property {string} [title]
 * @property {string} [date]
 * @property {number | null} [year]
 * @property {string} [constituency]
 * @property {string} [party]
 * @property {string} [partyAsPrinted]
 * @property {string} [candidateName]  the candidacy's own cleaned name (the pre-1973 NI councils)
 * @property {string} [nameAsPrinted]  the candidacy's name as the source printed it, where it differs
 * @property {string} [status]
 * @property {boolean} [elected]
 * @property {number | null} [firstPrefs]
 * @property {number | null} [share]
 * @property {string} [interactiveUrl]
 * @typedef {{ kind?: string, text?: string }} PersonNote
 * @typedef {{ title?: string, url?: string, page?: string, note?: string }} FactCitation  a citation of the facts model
 * @typedef {{ officeSlug?: string, office?: string, institution?: string, start?: string, end?: string, held?: string,
 *   note?: string, sharedWith?: { personSlug?: string, name?: string }[], began?: string, ended?: string, citations?: FactCitation[] }} PersonOffice  one of record.offices
 * @typedef {{ kind?: string, title?: string, body?: string, start?: string, end?: string, held?: string, ended?: string,
 *   note?: string, citations?: FactCitation[] }} PersonHonour
 * @typedef {{ kind?: string, party?: string, partySlug?: string, start?: string, end?: string, span?: string,
 *   startEvent?: string, endEvent?: string, citations?: FactCitation[] }} PersonAffiliation
 * @typedef {object} PersonRecord
 * @property {string} [name]
 * @property {string} [title]
 * @property {string} [slug]
 * @property {string} [id]            the person id (the card's id)
 * @property {{ stood?: number, elected?: number, firstPrefs?: number }} [totals]
 * @property {PersonCandidacy[]} [elections]
 * @property {string} [wikidata]
 * @property {boolean} [spanImplausible]
 * @property {string} [reviewNote]
 * @property {PersonNote[]} [notes]  notes held on this person alone (the Wikidata crosswalk's
 *   identityNote and dateNote): who the record is, why a date differs from another source's
 * @property {string} [born]
 * @property {string} [died]
 * @property {string} [bornSource]
 * @property {boolean} [bornApprox]  the source gives the birth only roughly: shown "c. 1962"
 * @property {boolean} [diedApprox]
 * @property {string} [bornApproxTo]  the last year of an approximate span: shown "c. 1970–73"
 * @property {string} [diedApproxTo]
 * @property {string} [diedSource]
 * @property {import('@civgraph/core/life-dates.mjs').LifeSourceLink} [bornSourceLink]  the part of bornSource that opens its page
 * @property {import('@civgraph/core/life-dates.mjs').LifeSourceLink} [diedSourceLink]
 * @property {string} [gender]  M, F, or a source's own value, only where a source gives it
 * @property {{ label: string, url?: string, licence?: string }[]} [genderCitations]  the sources of the gender
 * @property {unknown} [portrait]  Civgraph's copy of a Wikimedia Commons portrait, with its credit (packages/core/src/portrait.mjs)
 * @property {import('@civgraph/core/life-dates.mjs').LifeDateCitation} [bornCitation]  the reference Wikidata gives for a Wikidata date
 * @property {import('@civgraph/core/life-dates.mjs').LifeDateCitation} [diedCitation]
 * @property {NamedCount[]} [parties]
 * @property {NamedCount[]} [constituencies]
 * @property {string[]} [bodies]
 * @property {number | null} [firstYear]
 * @property {number | null} [lastYear]
 * @property {{ name?: string, source?: string, url?: string }[]} [formalNames]
 * @property {string[]} [knownAliases]
 * @property {string[]} [alsoStoodAs]
 * @property {string | null} [interactiveUrl]
 * @property {PersonOffice[]} [offices]           offices from the facts model, each cited
 * @property {PersonHonour[]} [honours]
 * @property {PersonAffiliation[]} [affiliationTimeline]
 * @property {{ office?: string, constituency?: string, start?: string, end?: string, source?: string }[]} [officesHeld]
 *   offices from a reference work (Boylan's Dictionary of Irish Biography)
 * @property {{ constituency?: string, dates?: string, source?: string }[]} [seatsHeld]  the History of Parliament's
 * @property {{ relation?: string, slug?: string, name?: string, source?: string }[]} [relatives]
 * @property {{ occupation?: string, source?: string }[]} [occupations]  occupations from a reference work (How Ireland Voted 2020), each cited
 * @property {{ label?: string, source?: string, url?: string, licence?: string }[]} [officialProfiles]
 * @property {{ title?: string, heading?: string, url?: string, edition?: string }[]} [historyOfParliament]
 * @property {Array<{ electionKey: string, constituency?: string, citations: Array<{ title?: string | null, publisher?: string | null, url?: string | null, host?: string | null }> }>} [contestSources]
 * @property {Array<{ electionKey: string, seq: number, constituency: string, literature: import('@civgraph/core/election-literature.mjs').LiteratureItem[] }>} [contestLiterature]
 *   the election literature of the person's candidacies (w40-leaflets; the page loader adds it)
 *   the citations of each contest the person stood in (QA H5; the page loader adds them)
 * @property {import('@civgraph/api/pages/person.js').PersonVotes | null} [votes]
 *   their votes in divisions (vote_persons; the page loader adds them): by term, and the latest
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 * @typedef {import('../components/index.js').Citation} Citation
 * @typedef {ReturnType<typeof createRefs>} Refs
 */

/**
 * The election page and the contest page a candidacy belongs to.
 * @param {Pick<PersonCandidacy, 'key' | 'constituency'> | null | undefined} row
 * @returns {{ election: string, contest: string }}
 */
export function candidacyLinks(row) {
  if (!row?.key) return { election: '', contest: '' };
  const election = `/browse/elections/${slugify(row.key)}`;
  let place = row.constituency ? slugify(row.constituency) : '';
  if (place === 'northern-ireland' && /^northern-ireland-forum/.test(row.key)) place = 'regional-list';
  return { election, contest: place ? `${election}-${place}` : '' };
}

/**
 * A person's election results, page by page (person-results.js): page 1 without a query.
 * @param {string} slug
 * @param {number} [pageNumber]
 */
export function personResultsPath(slug, pageNumber = 1) {
  return `${recordPagePath('persons', slug)}/results${pageNumber > 1 ? `?page=${pageNumber}` : ''}`;
}

/**
 * A person's votes in the chamber, page by page (person-votes.js): page 1 of every chamber and year
 * without a query; the filters and the page after it, in that order.
 * @param {string} slug
 * @param {{ chamber?: string, year?: number | null, page?: number }} [options]
 */
export function personVotesPath(slug, { chamber = '', year = null, page = 1 } = {}) {
  const query = new URLSearchParams();
  if (chamber) query.set('chamber', chamber);
  if (year) query.set('year', String(year));
  if (page > 1) query.set('page', String(page));
  const search = query.toString();
  return `${recordPagePath('persons', slug)}/votes${search ? `?${search}` : ''}`;
}

/**
 * A candidacy's name as printed, where it differs from the name the person's page shows; '' else.
 * @param {Pick<PersonCandidacy, 'nameAsPrinted'> | null | undefined} row
 * @param {string | undefined} shown  the person's name on the page
 * @returns {string}
 */
export function candidacyPrintedName(row, shown) {
  const printed = String(row?.nameAsPrinted || '').trim();
  return printed && printed !== shown ? printed : '';
}

/**
 * The heading of each kind of person note (keyed for translation in data/i18n/strings/browse.txt,
 * as the Browse person page uses the same words).
 * @type {Readonly<Record<string, string>>}
 */
export const PERSON_NOTE_TITLES = Object.freeze({ identity: 'About this record', dates: 'About the dates' });

/**
 * A contest's result as the client's Contests table words it (record-model contestOutcome): a row
 * the record marks not elected is not elected, whatever its status says.
 * @param {Pick<PersonCandidacy, 'status' | 'elected'>} row
 */
export function candidacyOutcome(row) {
  const status = String(row.status || '').trim();
  const lower = status.toLowerCase();
  if (row.elected === false && /elected at constituency/.test(lower)) return 'Not elected (elected in a constituency)';
  const won = row.elected !== false && (/^elected|made quota|deemed elected/.test(lower) || (row.elected === true && !/^(not|excluded|eliminated)/.test(lower)));
  if (won) {
    if (lower === 'made quota') return 'Elected (reached the quota)';
    if (/auto returned/.test(lower)) return 'Elected (returned unopposed)';
    if (/unopposed/.test(lower)) return 'Elected unopposed';
    if (/regional list/.test(lower)) return 'Elected (regional list)';
    return 'Elected';
  }
  if (/^(excluded|eliminated)/.test(lower)) return 'Not elected (excluded)';
  return status || row.elected === false ? 'Not elected' : '';
}

/** The words of a tenure's start and end, where the source says. */
const TENURE_BEGAN = Object.freeze(/** @type {Record<string, string>} */ ({ elected: 'elected', appointed: 'appointed', 'co-opted': 'co-opted', acting: 'acting', 'by-succession': 'by succession' }));
const TENURE_ENDED = Object.freeze(/** @type {Record<string, string>} */ ({ resigned: 'resigned', dismissed: 'dismissed', died: 'died in office', 'term-ended': 'term ended', defeated: 'defeated', 'office-abolished': 'office abolished' }));
const AFFILIATION_KINDS = Object.freeze(/** @type {Record<string, string>} */ ({ party: 'party', independent: 'independent', group: 'group', whip: 'party whip' }));
const HONOUR_KINDS = Object.freeze(/** @type {Record<string, string>} */ ({ peerage: 'Peerage', knighthood: 'Knighthood', 'privy-council': 'Privy Council', lieutenancy: 'Lieutenancy', 'other-honour': 'Honour', membership: 'Membership', appointment: 'Appointment' }));

/**
 * A fact's citations numbered on the page.
 * @param {Refs} refs
 * @param {readonly FactCitation[] | null | undefined} list
 */
const citeAll = (refs, list) => (list || []).map((c) => refs.cite({ label: c.title, url: c.url, note: c.note }));

/** "1978 – 1983", else the start and end years. @param {{ held?: string, start?: string, end?: string }} row */
const heldText = (row) => row.held || yearSpan(leadingYear(row.start), leadingYear(row.end)) || '';

/**
 * Where a life date comes from, as numbered references: the works Wikidata cites, else the
 * Wikidata statement (or the work it was imported from), else the record's source text.
 * @param {Refs} refs
 * @param {PersonRecord} record
 * @param {'born' | 'died'} field
 */
function lifeDateRefs(refs, record, field) {
  if (!record[field]) return [];
  const citation = record[field === 'born' ? 'bornCitation' : 'diedCitation'];
  if (citation?.works?.length) return citation.works.map((w) => refs.cite({ label: `${w.title} (via Wikidata)`, url: w.url }));
  if (citation) return [refs.cite({ label: lifeCitationText(citation), url: citation.importUrl || citation.wikidata })];
  const text = String(record[field === 'born' ? 'bornSource' : 'diedSource'] || '').trim();
  const opens = record[field === 'born' ? 'bornSourceLink' : 'diedSourceLink'];
  return text ? [refs.cite(opens ? { label: text, linked: opens.text, url: opens.url } : { label: text })] : [];
}

/**
 * Each contest's sources, numbered in the order of the contests table (oldest first): a map from
 * "electionKey|constituency" to its reference numbers.
 * @param {Refs} refs
 * @param {PersonRecord} record
 * @param {readonly PersonCandidacy[]} elections  the contests, in the table's order
 */
function contestRefs(refs, record, elections) {
  /** @type {Map<string, Array<{ title?: string | null, publisher?: string | null, url?: string | null, host?: string | null }>>} */
  const byId = new Map();
  for (const row of record.contestSources || []) {
    const id = `${row.electionKey}|${slugify(row.constituency || '')}`;
    byId.set(id, [...(byId.get(id) || []), ...row.citations]);
  }
  /** @type {Map<string, (number | null)[]>} */
  const out = new Map();
  const ids = [...new Set([...elections.map(contestId), ...byId.keys()])];
  for (const id of ids) {
    const list = byId.get(id);
    if (list) out.set(id, list.map((c) => refs.cite(citationItem(c))));
  }
  return out;
}

/**
 * A vote as the latest-votes table words it: the chamber's word (Tá, Aye), with the English beside an Irish one.
 * @param {string} body
 * @param {string} vote
 */
function latestVoteText(body, vote) {
  const v = divisionVoteText(body, vote);
  return v.english ? html`<span><span lang="${v.lang}">${v.word}</span> (${v.english})</span>` : v.word;
}

/**
 * The person's votes in divisions, folded: by term (votes cast, aye, no, abstained, against their
 * party, the divisions held while they sat), then the latest votes, each linked to its division in
 * the Browse app, and a link to all of them, page by page (/browse/persons/<slug>/votes).
 * @param {PersonRecord['votes']} votes
 * @param {string} [slug]  the person's slug, for the link to the votes page
 */
export function votesSection(votes, slug = '') {
  if (!votes?.total) return '';
  const span = (/** @type {{ first?: string, last?: string }} */ t) => [t.first ? dateText(t.first) : '', t.last ? dateText(t.last) : ''].filter(Boolean).join(' – ');
  const terms = dataTable({
    label: 'Votes by term',
    caption: 'Votes by term',
    cards: true,
    columns: [
      { label: 'Body', rowHeader: true }, { label: 'Term' }, { label: 'Voted', num: true }, { label: 'Aye', num: true }, { label: 'No', num: true },
      { label: 'Abstained', num: true }, { label: 'Against party', num: true }, { label: 'Divisions held in period', num: true },
    ],
    rows: votes.terms.map((t) => [t.bodyLabel || t.body || '', span(t), numberText(t.voted), numberText(t.aye), numberText(t.no), numberText(t.abstain), numberText(t.againstParty), numberText(t.heldInPeriod)]),
  });
  const latest = dataTable({
    label: 'Latest votes',
    caption: 'Latest votes',
    cards: true,
    columns: [{ label: 'Date' }, { label: 'Division', rowHeader: true }, { label: 'Vote' }, { label: 'Result' }],
    rows: votes.recent.map((v) => [
      v.date ? dateText(v.date) : '',
      v.divisionId ? link(`/browse/#/divisions/${encodeURIComponent(v.divisionId)}`, v.title || v.divisionId) : v.title,
      latestVoteText(v.body, v.vote),
      v.result,
    ]),
  });
  return recordSection({
    id: 'votes',
    title: 'Votes in divisions',
    count: votes.total,
    open: false,
    // Every vote, readable and paged (w33-division-votes), where the old link opened the votes answer's JSON.
    note: slug ? link(personVotesPath(slug), 'Votes in the chamber') : '',
    body: html`${terms}${latest}`,
  });
}

/** @param {PersonCandidacy} row */
const contestId = (row) => `${row.key}|${slugify(row.constituency || '')}`;

/**
 * @param {PersonRecord} record  a browse_persons record (with contestSources from the loader)
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 * @returns {{ body: import('@civgraph/core/html.js').SafeHtml, jsonLd: object }}
 */
export function personBody(record, { canonical, links } = {}) {
  const name = record.name || record.title || record.slug || '';
  const refs = createRefs();
  const elections = oldestFirst(record.elections);
  const constituencies = linkedSlugs(links, 'constituencies');
  const wikidataUrl = record.wikidata ? `https://www.wikidata.org/wiki/${encodeURIComponent(record.wikidata)}` : '';

  // References are numbered in reading order: the infobox, then the sections, then the statements.
  const bornRefs = lifeDateRefs(refs, record, 'born');
  const diedRefs = lifeDateRefs(refs, record, 'died');
  const byContest = contestRefs(refs, record, elections);
  const officeRefs = (record.offices || []).map((o) => citeAll(refs, o.citations));
  const officeHeldRefs = (record.officesHeld || []).map((o) => (o.source ? [refs.cite({ label: o.source })] : []));
  const occupations = (record.occupations || []).filter((o) => o.occupation);
  const occupationRefs = occupations.flatMap((o) => (o.source ? [refs.cite({ label: o.source })] : []));

  const stood = elections.length || Number(record.totals?.stood) || 0;
  const won = elections.length ? elections.filter((row) => row.elected === true).length : Number(record.totals?.elected) || 0;
  const parties = partySpans(elections);
  const seats = seatRuns(elections, record.bodies);
  const officeLabel = (/** @type {PersonOffice} */ o) => (o.officeSlug ? link(recordPagePath('offices', o.officeSlug), o.office || o.officeSlug) : o.office || '');

  const header = recordHeader({
    kicker: 'Person',
    title: name,
    aliases: [
      ...(record.knownAliases || []),
      ...(record.formalNames || []).map((f) => (f.name ? `${f.name} (formal name)` : '')),
      ...(record.alsoStoodAs || []).map((n) => (n ? `${n} (on ballot papers)` : '')),
    ].filter((n, i, all) => n && n !== name && all.indexOf(n) === i),
    ids: [
      ...(wikidataUrl ? [{ label: 'Wikidata', value: /** @type {string} */ (record.wikidata), href: wikidataUrl }] : []),
      ...profileIds(record.officialProfiles, { wikidata: record.wikidata || null }),
    ],
    actions: record.interactiveUrl ? [{ href: record.interactiveUrl, label: 'Open on the map', primary: true }] : [],
  });

  // A portrait only where the build gave the record one (Commons file, licence, author), with its credit.
  const picture = portraitView(record.portrait, String(name || ''), { dataOrigin: SITE.dataOrigin, prefix: PORTRAITS.prefix, width: PORTRAITS.widths.page });
  const genderRefs = (record.genderCitations || []).map((g) => refs.cite({ label: g.label, url: g.url, licence: g.licence }));
  const box = infobox({
    label: 'Person',
    media: picture ? portrait(picture) : undefined,
    rows: [
      { label: 'Born', value: record.born ? circaText(dateText(record.born), record.bornApprox, record.bornApproxTo) : '', refs: bornRefs, key: true },
      { label: 'Died', value: record.died ? circaText(dateText(record.died), record.diedApprox, record.diedApproxTo) : '', refs: diedRefs, key: true },
      { label: 'Gender', value: genderLabel(record.gender), refs: genderRefs },
      { label: 'Occupation', value: join(occupations.map((o) => o.occupation || ''), html`<br>`), refs: occupationRefs },
      { label: 'Parties', value: join(parties.map((p) => html`${p.party} <span class="cg-muted">(${yearSpan(p.from, p.to)})</span>`), html`<br>`) },
      { label: 'Seats won', value: foldedList(seats.map((s) => html`${s.constituency} <span class="cg-muted">(${[s.body, runsText(s.runs)].filter(Boolean).join(', ')})</span>`)) },
      {
        label: 'Offices',
        value: foldedList([
          ...(record.offices || []).map((o) => html`${officeLabel(o)}${heldText(o) ? html` <span class="cg-muted">(${heldText(o)})</span>` : ''}`),
          ...(record.officesHeld || []).filter((o) => o.office).map((o) => html`${o.office}${heldText(o) ? html` <span class="cg-muted">(${heldText(o)})</span>` : ''}`),
        ]),
      },
      { label: 'Years active', value: yearSpan(record.firstYear, record.lastYear) },
      { label: 'Contests', value: stood ? `${numberText(stood)} stood · ${numberText(won)} elected` : '' },
    ],
  });

  /**
   * A body's short name with its full name on hover and for screen readers (UK House of Commons:
   * House of Commons of the United Kingdom); the registry's shortLabel (election-bodies.json).
   * @param {string} key
   */
  const bodyCell = (key) => {
    const full = bodyNameOfKey(key, record.bodies);
    const short = /** @type {Record<string, string>} */ (bodyShortLabels)[bodySlugOfKey(key)];
    if (!full || !short || short === full) return full;
    return html`<abbr class="cg-abbr" title="${full}"><span aria-hidden="true">${short}</span><span class="visually-hidden">${full}</span></abbr>`;
  };

  const contestRows = elections.map((row) => {
    const to = candidacyLinks(row);
    const seat = constituencyPath(row, constituencies);
    const noPoll = candidateReturnWithoutPoll(row);
    const outcome = candidacyOutcome(row);
    // The party's abbreviation, its full name on hover and for screen readers (partyAbbrHtml).
    const partyName = row.party ? raw(partyAbbrHtml(row.party, escapeHtml, row.date)) : '';
    const printedParty = printedPartyWording(row.partyAsPrinted, row.party);
    const party = printedParty
      ? html`${partyName} <span class="cg-muted">(printed: ${printedParty})</span>`
      : partyName;
    // The name as printed, where it differs from the name the page shows (the pre-1973 NI
    // councils' returns: "Wm. Jas. M'Clenahan", "Mrs. J. Glasgow").
    const printed = candidacyPrintedName(row, name);
    const place = seat && row.constituency ? link(seat, row.constituency) : row.constituency || '';
    return {
      className: row.elected ? 'cg-elected' : null,
      cells: [
        row.date ? dateText(row.date) : row.year || '',
        to.election ? link(to.election, row.title || row.key) : row.title || '',
        bodyCell(row.key || ''),
        printed ? html`${place} <span class="cg-muted">(as printed: ${printed})</span>` : place,
        party,
        // Returned without a poll: "Unopposed", never 0 votes and 0% (QA H4).
        noPoll ? (noPoll === 'unopposed' ? 'Unopposed' : 'Returned automatically') : numberText(row.firstPrefs),
        noPoll ? '' : percentText(row.share),
        html`${to.contest ? link(to.contest, outcome || 'Result') : outcome}${row.elected ? html` <span class="cg-elected-mark" aria-hidden="true">&#10003;</span>` : ''}${refMarks(byContest.get(contestId(row)))}`,
      ],
    };
  });

  const career = recordSection({
    id: 'career',
    title: 'Electoral career',
    count: elections.length || null,
    // Every result on a page of its own, with the stage and the party as printed (w33-app-followups).
    note: elections.length && record.slug ? link(personResultsPath(record.slug), 'All election results, page by page') : '',
    body: html`${timeline({
      label: 'Contests',
      points: elections.map((row) => ({
        year: leadingYear(row.date) ?? row.year ?? '',
        label: row.constituency || row.title || '',
        href: candidacyLinks(row).contest || null,
        state: /** @type {'won' | 'lost'} */ (row.elected ? 'won' : 'lost'),
      })),
    })}${dataTable({
      label: 'Contests',
      cards: true,
      className: 'cg-table--compact',
      columns: [
        // Every column fits beside the infobox at 1280 px: the long cells wrap, the date and the
        // figures keep to a line. On a phone the election leads its row.
        { label: 'Date', rowHeader: true, className: 'cg-table__nowrap' }, { label: 'Election', className: 'cg-cell--lead' },
        { label: 'Body' }, { label: 'Constituency' }, { label: 'Party' },
        { label: 'Votes', num: true }, { label: '%', num: true }, { label: 'Result' },
      ],
      rows: contestRows,
    })}`,
  });

  const offices = recordSection({
    id: 'offices',
    title: 'Offices held',
    count: (record.offices?.length || 0) + (record.officesHeld?.length || 0) || null,
    body: dataTable({
      label: 'Offices held',
      cards: true,
      columns: [{ label: 'Office', rowHeader: true }, { label: 'Institution' }, { label: 'Held' }, { label: 'Began / ended' }, { label: 'Source' }],
      rows: [
        ...(record.offices || []).map((o, i) => [
          officeLabel(o),
          o.institution || '',
          html`${heldText(o)}${o.sharedWith?.length ? html`<br><span class="cg-muted">Shared with: ${join(o.sharedWith.map((p) => (p.personSlug ? link(recordPagePath('persons', p.personSlug), p.name || p.personSlug) : p.name || '')), ', ')}</span>` : ''}${o.note ? html`<br><span class="cg-muted">${o.note}</span>` : ''}`,
          [TENURE_BEGAN[o.began || ''] || o.began, TENURE_ENDED[o.ended || ''] || o.ended].filter(Boolean).join('; '),
          refMarks(officeRefs[i], { max: 8 }),
        ]),
        ...(record.officesHeld || []).map((o, i) => [[o.office, o.constituency].filter(Boolean).join(', '), '', heldText(o), '', refMarks(officeHeldRefs[i])]),
      ],
    }),
  });

  const honours = recordSection({
    id: 'honours',
    title: 'Honours and memberships',
    count: record.honours?.length || null,
    body: dataTable({
      label: 'Honours and memberships',
      cards: true,
      columns: [{ label: 'Honour or seat', rowHeader: true }, { label: 'Body' }, { label: 'Held' }, { label: 'Kind' }, { label: 'Source' }],
      rows: (record.honours || []).map((h) => [
        h.title || '', h.body || '',
        html`${heldText(h)}${h.note ? html`<br><span class="cg-muted">${h.note}</span>` : ''}`,
        HONOUR_KINDS[h.kind || ''] || h.kind || '',
        refMarks(citeAll(refs, h.citations)),
      ]),
    }),
  });

  const affiliationRefs = (record.affiliationTimeline || []).map((a) => citeAll(refs, a.citations));
  const partyLink = (/** @type {PersonAffiliation} */ a) => (a.partySlug ? link(recordPagePath('parties', a.partySlug), a.party || a.partySlug) : a.party || '');
  const membership = recordSection({
    id: 'party-membership',
    title: 'Party membership',
    count: record.affiliationTimeline?.length || null,
    body: dataTable({
      label: 'Party membership',
      cards: true,
      columns: [{ label: 'Party', rowHeader: true }, { label: 'Kind' }, { label: 'From', className: 'cg-table__nowrap' }, { label: 'To' }, { label: 'Source' }],
      rows: (record.affiliationTimeline || []).map((a, i) => [
        partyLink(a), AFFILIATION_KINDS[a.kind || ''] || a.kind || '', a.start ? dateText(a.start) : '', a.end ? dateText(a.end) : '', refMarks(affiliationRefs[i]),
      ]),
    }),
  });

  const seatsHeld = recordSection({
    id: 'seats',
    title: 'Seats in the Commons',
    count: record.seatsHeld?.length || null,
    body: dataTable({
      label: 'Seats in the Commons',
      cards: true,
      columns: [{ label: 'Constituency', rowHeader: true }, { label: 'Held' }, { label: 'Source' }],
      rows: (record.seatsHeld || []).map((s) => [s.constituency || '', s.dates || '', refMarks([refs.cite({ label: 'History of Parliament', url: s.source })])]),
    }),
  });

  const relatives = recordSection({
    id: 'relatives',
    title: 'Relatives',
    count: record.relatives?.length || null,
    body: record.relatives?.length ? dataTable({
      label: 'Relatives',
      cards: true,
      columns: [{ label: 'Relation', rowHeader: true }, { label: 'Person' }, { label: 'Source' }],
      rows: record.relatives.map((r) => [
        r.relation ? r.relation.charAt(0).toUpperCase() + r.relation.slice(1) : '',
        r.slug ? link(recordPagePath('persons', r.slug), r.name || r.slug) : r.name || '',
        refMarks(r.source ? [refs.cite({ label: r.source })] : []),
      ]),
    }) : '',
  });

  // The register entries that name this person (browse_links 'register-entry'), newest first.
  const registerGroup = (links?.incoming || []).find((g) => g.relation === 'register-entry');
  const register = recordSection({
    id: 'register',
    title: 'Register of interests',
    count: registerGroup?.n || null,
    note: registerGroup && registerGroup.n > registerGroup.items.length ? `${numberText(registerGroup.items.length)} of ${numberText(registerGroup.n)}` : '',
    body: registerGroup?.items.length ? dataTable({
      label: 'Register of interests',
      cards: true,
      columns: [{ label: 'Year' }, { label: 'Entry', rowHeader: true }],
      rows: registerGroup.items.map((item) => [item.year ? String(item.year) : '', link(recordPagePath(item.fromType, item.fromSlug), item.fromLabel)]),
    }) : '',
  });

  const votes = votesSection(record.votes, record.slug || '');

  // The sources of the results, one row a publisher (phase 0.7), with how many contests cite it.
  const groups = providerGroups((record.contestSources || []).flatMap((row) => {
    const hosts = new Set();
    return row.citations.filter((c) => {
      const id = String(c.publisher || c.host || c.title || '').toLowerCase();
      if (hosts.has(id)) return false;
      hosts.add(id);
      return true;
    });
  }), { total: elections.length || Infinity });
  const cited = new Set((record.contestSources || []).filter((row) => row.citations.some((c) => !ownIndexSource(c))).map((row) => `${row.electionKey}|${slugify(row.constituency || '')}`)).size;
  const profiles = (record.officialProfiles || []).filter((p) => /^https?:\/\//i.test(String(p.url || '')));
  const sources = recordSection({
    id: 'sources',
    title: 'Sources',
    count: groups.length + profiles.length + (record.historyOfParliament?.length || 0) || null,
    body: html`${groups.length ? html`${dataTable({
      label: 'Sources of the results',
      caption: 'Sources of the results',
      cards: true,
      columns: [{ label: 'Publisher', rowHeader: true }, { label: 'Contests', num: true }],
      rows: groups.map((g) => [g.provider, elections.length ? `${numberText(g.contests)} of ${numberText(elections.length)}` : numberText(g.contests)]),
    })}${elections.length ? html`<p class="cg-muted">Contests citing a source: ${numberText(cited)} of ${numberText(elections.length)}</p>` : ''}` : ''}${dataTable({
      label: 'Official records',
      caption: 'Official records',
      cards: true,
      columns: [{ label: 'Source', rowHeader: true }, { label: 'Record' }, { label: 'Licence' }],
      rows: profiles.map((p) => [p.source || '', link(p.url, p.label || p.url), p.licence || '']),
    })}${dataTable({
      label: 'History of Parliament',
      caption: 'History of Parliament',
      cards: true,
      columns: [{ label: 'Volume', rowHeader: true }, { label: 'Biography' }],
      rows: (record.historyOfParliament || []).map((h) => [[h.title, h.edition].filter(Boolean).join(', '), link(h.url, h.heading || h.url)]),
    })}`,
  });

  // Links to the election literature of the person's candidacies (w40-leaflets), oldest first.
  const literature = personLiteratureSection((record.contestLiterature || []).map((c) => ({
    constituency: c.constituency, year: String(leadingYear(String(c.electionKey).split('__')[1]) ?? ''),
    contestHref: candidacyLinks({ key: c.electionKey, constituency: c.constituency }).contest, literature: c.literature,
  })));

  const notes = (record.notes || []).filter((n) => n.text && PERSON_NOTE_TITLES[n.kind || ''])
    .map((n) => notice({ title: PERSON_NOTE_TITLES[n.kind || ''], body: n.text || '' }));
  const review = record.spanImplausible || record.reviewNote
    ? notice({ title: 'This record may combine more than one person', body: record.reviewNote || 'Its candidacies span longer than a career.', tone: 'warning' })
    : '';

  const facts = statements({
    groups: [
      { property: 'date of birth', id: 'p-born', values: record.born ? [{ value: circaText(dateText(record.born), record.bornApprox, record.bornApproxTo), refs: bornRefs }] : [] },
      { property: 'date of death', id: 'p-died', values: record.died ? [{ value: dateText(record.died), refs: diedRefs }] : [] },
      {
        property: 'member of political party or label',
        id: 'p-party',
        values: [
          ...(record.affiliationTimeline || []).map((a, i) => ({
            value: partyLink(a),
            rank: /** @type {const} */ ('preferred'),
            qualifiers: [{ label: 'start time', value: a.start ? dateText(a.start) : '' }, { label: 'end time', value: a.end ? dateText(a.end) : '' }],
            refs: affiliationRefs[i],
          })),
          ...parties.map((p) => ({
            value: p.party,
            qualifiers: [
              { label: 'start time', value: p.from ? String(p.from) : '' },
              { label: 'end time', value: p.to ? String(p.to) : '' },
              { label: 'candidacies', value: numberText(p.contests) },
            ],
            refs: [...(byContest.get(contestId(p.first)) || []), ...(byContest.get(contestId(p.last)) || [])],
          })),
        ],
      },
      {
        property: 'position held',
        id: 'p-office',
        values: [
          ...(record.offices || []).map((o, i) => ({
            value: officeLabel(o),
            qualifiers: [{ label: 'start time', value: o.start ? dateText(o.start) : '' }, { label: 'end time', value: o.end ? dateText(o.end) : '' }],
            refs: officeRefs[i],
          })),
          ...(record.officesHeld || []).map((o, i) => ({
            value: o.office || '',
            qualifiers: [{ label: 'start time', value: o.start ? dateText(o.start) : '' }, { label: 'end time', value: o.end ? dateText(o.end) : '' }],
            refs: officeHeldRefs[i],
          })),
        ],
      },
      {
        property: 'candidacy in election',
        id: 'p-candidacy',
        values: elections.map((row) => ({
          value: candidacyLinks(row).contest ? link(candidacyLinks(row).contest, [row.constituency, row.title].filter(Boolean).join(', ')) : row.title || '',
          // Returned without a poll: no votes to give (never "0", QA H4).
          qualifiers: [{ label: 'result', value: candidacyOutcome(row) }, { label: 'votes', value: candidateReturnWithoutPoll(row) ? '' : numberText(row.firstPrefs) }],
          refs: byContest.get(contestId(row)),
        })),
      },
    ],
  });

  // What links here, less what the sections above already list.
  const elsewhere = links ? { ...links, incoming: links.incoming.filter((g) => !['register-entry', 'office-holder'].includes(g.relation)) } : null;

  const body = html`${recordLayout({
    header: html`${header}${review}${notes}`,
    infobox: box,
    // In one column: the photo and the life dates, the elections, then the other facts.
    narrowLead: career ? 'career' : null,
    main: [career, offices, honours, membership, seatsHeld, relatives, register, votes, sources, literature],
    after: [facts, backlinks({ groups: backlinkGroups(elsewhere) }), refList(refs)],
  })}`;

  const sameAs = [wikidataUrl, ...profiles.filter((p) => profileIdentifier(p.url)).map((p) => String(p.url))].filter((u, i, all) => u && all.indexOf(u) === i);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name,
    ...(canonical ? { url: canonical } : {}),
    ...(record.born && !record.bornApprox ? { birthDate: record.born } : {}),
    ...(record.died ? { deathDate: record.died } : {}),
    ...(sameAs.length ? { sameAs } : {}),
    ...(parties.length ? { affiliation: parties.map((p) => ({ '@type': 'PoliticalParty', name: p.party })) } : {}),
  };
  return { body, jsonLd };
}
