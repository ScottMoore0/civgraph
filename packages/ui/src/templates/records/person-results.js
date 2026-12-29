/**
 * A person's election results, page by page: /browse/persons/<slug>/results (?page=N), rendered on
 * the server (w33-app-followups, 29 Nov 2026; the owner's "readable votes page per person").
 *
 * Every candidacy, oldest first, 50 a page: the date, the election, the body, the area (with the
 * name as printed where it differs from the person's), the party as printed, the votes, the share,
 * the stage the candidate was elected or excluded at (in the body's word, "Stage" or "Count",
 * where the count had more than one) and the result. Facts only; everything is in the HTML and
 * nothing needs JavaScript. The person's page links here, as does their page in the Elections app.
 */
import { html, toHtmlString } from '@civgraph/core/html.js';
import { dateText, numberText, percentText, slugify } from '@civgraph/core/format.js';
import { candidateReturnWithoutPoll } from '@civgraph/core/unopposed.mjs';
import { contestCountWord, electedAtText, excludedAtText, stagesShown } from '@civgraph/core/contest-outcomes.mjs';
import { notAPartyLabels } from '@civgraph/core/party-names.mjs';
import { SITE } from '@civgraph/config';
import { breadcrumbJsonLd, dataTable, link, recordHeader } from '../components/index.js';
import { page, sectionNav } from '../shell.js';
import { recordPagePath } from '../../page-types.mjs';
import { counted, factLine, listPager, pagerState } from './entity-list.js';
import { candidacyLinks, candidacyOutcome, candidacyPrintedName, personResultsPath } from './person.js';

/**
 * One candidacy as the results page reads it (PERSONS.results).
 * @typedef {object} PersonResultRow
 * @property {string} electionKey
 * @property {string | null} [electionSlug]
 * @property {string | null} [electionTitle]
 * @property {string | null} [date]
 * @property {string | null} [body]
 * @property {string | null} [bodySlug]
 * @property {string | null} [contest]
 * @property {string | null} [nameAsPrinted]
 * @property {string | null} [party]
 * @property {string | null} [partyAsPrinted]
 * @property {string | null} [ballotDescription]
 * @property {number | null} [firstPrefs]
 * @property {number | boolean | null} [elected]
 * @property {number | null} [electedAt]
 * @property {number | boolean | null} [excluded]
 * @property {number | null} [excludedAt]
 * @property {string | null} [status]
 * @property {number | boolean | null} [unopposed]
 * @property {string | null} [countNumbers]  the numbers of the contest's counts, a JSON list in any order
 * @property {number | null} [lastRecorded]  the last count anyone in the contest was elected or excluded at
 *
 * @typedef {{ key?: string, constituency?: string, share?: number | null }} ResultsShare  one of the person record's elections
 * @typedef {{ name: string, slug: string, elections?: ResultsShare[] }} ResultsPerson
 *   the person's record: name, slug, and the shares it gives each contest
 * @typedef {{ person: ResultsPerson, rows: PersonResultRow[], total: number, page: number, perPage: number, preview?: boolean }} PersonResultsPage
 */

export { personResultsPath };

/** @param {unknown} v */
const isTrue = (v) => v === true || v === 1;
/** @param {unknown} v @returns {number | null} */
const stageNumber = (v) => (Number(v) > 0 ? Number(v) : null);

/**
 * The stage a candidate was elected or excluded at, in the body's word ("Elected Stage 3",
 * "Excluded Count 3 of 6": the count that passes their votes on, decision O4, Elections benchmark of
 * 29 Nov 2026, fix 7), numbered as the contest page numbers it (core stagesShown, over the contest's own
 * count numbers): '' where the count had one stage, or the records give none.
 * @param {PersonResultRow} row
 */
export function resultStage(row) {
  const countNumbers = /** @type {number[]} */ (JSON.parse(row.countNumbers || '[]'));
  // The stages in the row are the records' own (contestStages has read them): only their numbering is left.
  // arch-ok R6: the field names of the stage rules' input (core stv-stages contestStages), not status values
  const candidate = { elected: isTrue(row.elected), excluded: isTrue(row.excluded), electedAt: row.electedAt, excludedAt: row.excludedAt };
  const { last, shown: [stage] } = stagesShown([candidate, { excludedAt: row.lastRecorded }], { countNumbers });
  if (last < 2 || !stage) return '';
  const word = contestCountWord({ bodySlug: row.bodySlug || '', contest: row.contest || '' });
  const electedAt = stageNumber(stage.electedAt);
  const excludedAt = stageNumber(stage.excludedAt);
  if (isTrue(row.elected)) return electedAt ? electedAtText(word, electedAt) : '';
  if (isTrue(row.excluded) && excludedAt) return excludedAtText(word, excludedAt, last);
  return '';
}

/** The labels that stand for no party in candidacies (No party recorded, No label): nothing was printed. */
const NOT_A_PARTY = notAPartyLabels('candidacies');

/**
 * The party as printed: the ballot paper's description, else the label as the source printed it,
 * else the label on file; '' where none was printed.
 * @param {PersonResultRow} row
 */
export function resultPartyAsPrinted(row) {
  const text = String(row.ballotDescription || row.partyAsPrinted || row.party || '').trim();
  return NOT_A_PARTY.has(text) ? '' : text;
}

/**
 * The table's cells for one candidacy.
 * @param {PersonResultRow} row
 * @param {string} personName
 * @param {Map<string, number | null>} shares  "electionKey|contest slug" -> the share the person's record gives
 */
export function resultCells(row, personName, shares) {
  const to = candidacyLinks({ key: row.electionKey, constituency: row.contest || '' });
  const elected = isTrue(row.elected);
  const noPoll = candidateReturnWithoutPoll({ status: row.status || '', elected, unopposed: isTrue(row.unopposed), firstPrefs: row.firstPrefs ?? null });
  const printed = candidacyPrintedName({ nameAsPrinted: row.nameAsPrinted || '' }, personName);
  const place = to.contest && row.contest ? link(to.contest, row.contest) : row.contest || '';
  const share = shares.get(`${row.electionKey}|${slugify(row.contest || '')}`);
  return [
    row.date ? dateText(row.date) : '',
    to.election ? link(to.election, row.electionTitle || row.electionKey) : row.electionTitle || '',
    row.body || '',
    printed ? html`${place} <span class="cg-muted">(as printed: ${printed})</span>` : place,
    resultPartyAsPrinted(row),
    noPoll ? (noPoll === 'unopposed' ? 'Unopposed' : 'Returned automatically') : numberText(row.firstPrefs),
    noPoll || share === null || share === undefined ? '' : percentText(share),
    // A seat filled without a poll has no stage.
    noPoll ? '' : resultStage(row),
    candidacyOutcome(row.elected === null || row.elected === undefined ? { status: row.status || '' } : { status: row.status || '', elected }),
  ];
}

/**
 * The whole page as a string.
 * @param {PersonResultsPage} p
 * @returns {string}
 */
export function renderPersonResultsPage({ person, rows, total, page: pageNumber, perPage, preview = false }) {
  const state = pagerState(total, pageNumber, perPage);
  const personPath = recordPagePath('persons', person.slug);
  const canonical = new URL(personResultsPath(person.slug, state.page), SITE.origin).href;
  /** @type {Map<string, number | null>} */
  const shares = new Map();
  for (const e of person.elections || []) {
    if (e.key) shares.set(`${e.key}|${slugify(e.constituency || '')}`, typeof e.share === 'number' ? e.share : null);
  }
  const title = `${person.name}: election results`;
  const crumbItems = [{ href: '/browse/', label: 'Browse' }, { href: '/browse/#/persons', label: 'People' }, { href: personPath, label: person.name }, { label: 'Election results' }];
  const table = dataTable({
    label: 'Election results',
    cards: true,
    className: 'cg-table--sticky-first',
    columns: [
      { label: 'Date', rowHeader: true, className: 'cg-table__nowrap' }, { label: 'Election', className: 'cg-cell--lead' }, { label: 'Body' }, { label: 'Area' }, { label: 'Party as printed' },
      { label: 'Votes', num: true }, { label: '%', num: true }, { label: 'Stage' }, { label: 'Result' },
    ],
    rows: rows.map((row) => ({ className: isTrue(row.elected) ? 'cg-elected' : null, cells: resultCells(row, person.name, shares) })),
  });
  const body = html`${sectionNav({ items: crumbItems })}<article class="cg-record">${recordHeader({
    kicker: 'Person',
    title,
    note: counted(state.total, 'contest', 'contests'),
    actions: [{ href: personPath, label: person.name }],
  })}${state.total ? table : html`<p>No contests on record.</p>`}${listPager('persons', state, (n) => personResultsPath(person.slug, n))}</article>`;
  return toHtmlString(page({
    title: `${title}${state.page > 1 ? ` – ${numberText(state.page)}` : ''} – Civgraph`,
    description: factLine([person.name, 'Election results', counted(state.total, 'contest', 'contests')]),
    canonical,
    section: 'browse',
    ...(preview ? { robots: 'noindex' } : {}),
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, url: canonical },
      breadcrumbJsonLd(crumbItems, SITE.origin),
    ],
    body,
  }));
}
