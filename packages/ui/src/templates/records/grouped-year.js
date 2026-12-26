/**
 * The Browse page of a grouped local-election year: /browse/elections/ni-local-1946 (Northern
 * Ireland's council elections of a year, from 1921) and /browse/elections/ireland-local-1911 (the
 * island's, before 1921). A year is not an election in r_elections: it is a list of council
 * rounds (src/ni-local-groups.mjs), so the page is made from the year's own data:
 *
 *   the Browse card       D1 election_cards (title, description, map link), by slug
 *   the year file         /render/metadata/ni-local/<year>.json (its rounds, their completeness,
 *                         the rounds missing or held back), a committed static file
 *   the coverage file     /render/metadata/ni-local-coverage.json (the hatched areas per level)
 *
 * The year is a round (owner, 13 Dec 2026: the council polls of one calendar year are one
 * election). The hero carries the whole summary, server-rendered: the round's figures (polls,
 * contests, those returned unopposed, candidacies, seats), the pre-partition scope note, a table
 * of the polls (council, date, seats, contests, each linking to the poll's own page), the
 * completeness and hatching lines, and the map link. The description is the owner's
 * (descriptions.json `elections`, keyed ni-local__1949); where he has written none, a year from 1921
 * shows which councils voted and when, written by rule and credited to the records (owner,
 * 20 December 2026), and its Context section where one is written. The polls and
 * figures come from the card (D1); a card built before they were added falls back to the year
 * file's rounds. The Browse client replaces the hero with its own rendering when it runs, so
 * nothing is shown twice.
 */
import { html } from '@civgraph/core/html.js';
import { dateText, numberText, slugify } from '@civgraph/core/format.js';
import { quotations } from '../components/index.js';

/** ni-local-1946, ni-local__1946, ireland-local-1911, ireland-local__1911. */
export const GROUPED_YEAR = /^(ni-local|ireland-local)(?:-|__)(\d{4})$/;

/**
 * The files this page reads (fields used here; every one may be absent).
 * @typedef {{ key: string, body?: string, date?: string, status?: string, note?: string, contests?: unknown[] }} YearRound
 *   one council round of the year file
 * @typedef {{ reason?: string }} YearMissing  a round not yet available
 * @typedef {{ rounds?: YearRound[], missing?: YearMissing[] }} YearFile  /render/metadata/ni-local/<year>.json
 * @typedef {{ available?: boolean, areas?: number, hatched?: number }} CoverageLevel
 * @typedef {{ levels?: Record<string, CoverageLevel> }} YearCoverage  the year's entry in ni-local-coverage.json
 * @typedef {{ key?: string, body?: string, date?: string, browseUrl?: string, seats?: number, contests?: number, unopposed?: number, candidacies?: number }} YearPoll
 *   one council poll of the round (the card's `councils`)
 * @typedef {{ polls?: number, contests?: number, unopposed?: number, candidacies?: number, seats?: number }} RoundFigures
 * @typedef {{
 *   title?: string, description?: string, descriptionBy?: string, descriptionCredit?: string, context?: { text?: string[], by?: string, quotations?: import('../components/index.js').Quotation[] }, interactiveUrl?: string,
 *   scopeNote?: string, councils?: YearPoll[], roundFigures?: RoundFigures
 * }} YearCard  election_cards.card
 */

/**
 * The grouped year a slug names, or null.
 * @param {string | null | undefined} slug
 * @returns {{ key: string, slug: string, year: number } | null}
 */
export function groupedYearKey(slug) {
  const m = GROUPED_YEAR.exec(String(slug || '').toLowerCase());
  return m ? { key: `${m[1]}__${m[2]}`, slug: `${m[1]}-${m[2]}`, year: Number(m[2]) } : null;
}

/** @type {[string, string][]} */
const LEVELS = [
  ['ded', 'wards and DEDs'],
  ['ced', 'county electoral divisions'],
  ['towns', 'towns'],
  ['districts', 'districts'],
  ['counties', 'counties'],
];

const plural = (/** @type {number} */ n, /** @type {string} */ one, /** @type {string} */ many) => `${numberText(n)} ${n === 1 ? one : many}`;

/** The round's own page: its key with "__" made "-", as every election slug. */
export const roundHref = (/** @type {string} */ key) => `/browse/elections/${encodeURIComponent(slugify(key))}`;

/** A count in a table cell; empty when the card has none. */
const cell = (/** @type {number | undefined} */ n) => (Number.isFinite(Number(n)) && n !== undefined ? numberText(Number(n)) : '');

/** A date as the page writes it: a full date in words, a year or month as it is. */
const whenText = (/** @type {string | undefined} */ date) => (date ? (/^\d{4}-\d{2}-\d{2}$/.test(date) ? dateText(date) : date) : '');

/**
 * The round's figures in one line: "81 polls, 1,234 contests (987 returned unopposed), 2,345
 * candidacies, 1,500 seats". Pure.
 * @param {RoundFigures | null | undefined} figures
 */
export function roundFiguresText(figures) {
  if (!figures || !Number(figures.polls)) return '';
  const contests = Number(figures.contests) || 0;
  const unopposed = Number(figures.unopposed) || 0;
  return [
    plural(Number(figures.polls), 'poll', 'polls'),
    contests ? `${plural(contests, 'contest', 'contests')}${unopposed ? ` (${numberText(unopposed)} returned unopposed)` : ''}` : '',
    Number(figures.candidacies) ? plural(Number(figures.candidacies), 'candidacy', 'candidacies') : '',
    Number(figures.seats) ? plural(Number(figures.seats), 'seat', 'seats') : '',
  ].filter(Boolean).join(', ');
}

/**
 * The hero's markup.
 * @param {object} p
 * @param {YearCard} p.card                 the year's Browse card (election_cards.card)
 * @param {YearFile | null} [p.yearFile]    /render/metadata/ni-local/<year>.json
 * @param {YearCoverage | null} [p.coverage] the year's entry in ni-local-coverage.json
 */
export function groupedYearHero({ card, yearFile = null, coverage = null }) {
  const rounds = Array.isArray(yearFile?.rounds) ? yearFile.rounds : [];
  const missing = Array.isArray(yearFile?.missing) ? yearFile.missing : [];
  const partial = rounds.filter((r) => r.status && r.status !== 'complete');
  const contests = rounds.reduce((n, r) => n + (Array.isArray(r.contests) ? r.contests.length : 0), 0);
  const heldBack = missing.filter((m) => /held back/i.test(m.reason || '')).length;
  const statusOf = new Map(rounds.map((r) => [r.key, r]));

  const summary = rounds.length ? [
    `${plural(rounds.length, 'council round', 'council rounds')}${contests ? `, ${plural(contests, 'contest', 'contests')}` : ''}`,
    `${numberText(rounds.length - partial.length)} complete, ${numberText(partial.length)} partial`,
    missing.length ? `${plural(missing.length, 'round', 'rounds')} not yet available${heldBack ? ` (${numberText(heldBack)} held back in review)` : ''}` : '',
  ].filter(Boolean).join('; ') : '';

  const levels = coverage?.levels || {};
  const hatched = LEVELS
    .filter(([id]) => levels[id]?.available && Number(levels[id]?.hatched) > 0)
    .map(([id, label]) => {
      const level = levels[id] || {}; // the filter kept only levels that are there
      return Number(level.areas) > 0
        ? `${numberText(level.hatched)} of ${numberText(level.areas)} ${label}`
        : `${numberText(level.hatched)} ${label}`;
    });

  const mapUrl = card.interactiveUrl || '';
  const statusNote = (/** @type {string | undefined} */ key) => {
    const r = key ? statusOf.get(key) : undefined;
    return r?.status && r.status !== 'complete'
      ? html` <span class="browse-note">(${r.status}${r.note ? `: ${r.note}` : ''})</span>`
      : '';
  };
  // The polls, from the card (D1): council, date, seats, contests, each linking to its own page.
  const polls = Array.isArray(card.councils) ? card.councils.filter((p) => p && p.key) : [];
  const pollRows = polls.map((p) => html`<tr><th scope="row"><a href="${roundHref(String(p.key))}">${p.body || p.key}</a>${statusNote(p.key)}</th><td>${whenText(p.date)}</td><td class="browse-num">${cell(p.seats)}</td><td class="browse-num">${cell(p.contests)}</td><td class="browse-num">${Number(p.unopposed) ? numberText(Number(p.unopposed)) : ''}</td></tr>`);
  // A card without the polls (built before 13 Dec 2026): the year file's rounds, as before.
  const roundItems = polls.length ? [] : rounds.map((r) => html`<li><a href="${roundHref(r.key)}">${r.body || r.key}</a>${r.date ? ` ${whenText(r.date)}` : ''}${statusNote(r.key)}</li>`);
  const figures = roundFiguresText(card.roundFigures);

  return html`<p class="browse-kicker">Election</p>
<h1 class="browse-title">${card.title}</h1>
${card.description ? html`<p class="browse-description">${card.description}</p>` : ''}
${card.description && (card.descriptionBy || card.descriptionCredit) ? html`<p class="browse-description-by">${card.descriptionBy ? `Description: ${card.descriptionBy}` : card.descriptionCredit}</p>` : ''}
${card.context ? html`<div class="browse-context"><h2>Context</h2>${(card.context.text || []).map((p) => html`<p class="browse-description">${p}</p>`)}${card.context.by ? html`<p class="browse-description-by">Context: ${card.context.by}</p>` : ''}${quotations(card.context.quotations)}</div>` : ''}
${card.scopeNote ? html`<p class="browse-note browse-scope-note" role="note">${card.scopeNote}</p>` : ''}
${figures ? html`<p class="browse-round-figures">${figures}.</p>` : ''}
${summary ? html`<p class="browse-note browse-completeness-note" role="note">${summary}.</p>` : ''}
${hatched.length ? html`<p class="browse-note">Hatched on the map, where results are not available or incomplete: ${hatched.join(', ')}.</p>` : ''}
${mapUrl ? html`<p><a href="${mapUrl}">Open the year on the map</a></p>` : ''}
${pollRows.length ? html`<h2>Polls</h2><div class="browse-table-wrap" tabindex="0" role="region" aria-label="Polls"><table class="browse-table browse-year-polls"><thead><tr><th scope="col">Council</th><th scope="col">Date</th><th scope="col" class="browse-num">Seats</th><th scope="col" class="browse-num">Contests</th><th scope="col" class="browse-num">Unopposed</th></tr></thead><tbody>${pollRows}</tbody></table></div>` : ''}
${roundItems.length ? html`<h2>Council rounds</h2><ul class="browse-year-rounds">${roundItems}</ul>` : ''}`;
}
