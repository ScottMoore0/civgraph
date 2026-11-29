/**
 * The data of a server-rendered person page beyond its card (Browse review phase 2, 29 Nov 2026):
 * the person's votes in divisions, from vote_persons.record, as the page shows them: the summary by
 * term and the most recent votes, each with its division's title. Read once per page; templates
 * never query. A database without the table, or a person with no votes, gives null.
 */
import { parseJson } from '../handlers/_records.js';
import { asStore } from '@civgraph/storage/d1.js';
import { VOTES } from '../queries/votes.js';
import { PERSONS } from '../queries/cards.js';

/** How many of a person's most recent votes the page lists (the rest are in the votes answer). */
export const RECENT_VOTES = 20;

/**
 * @typedef {{ body?: string, bodyLabel?: string, term?: string, voted?: number, aye?: number, no?: number, abstain?: number,
 *   againstParty?: number, first?: string, last?: string, heldInPeriod?: number }} PersonVoteTerm
 * @typedef {{ divisionId: string, date: string, body: string, title: string, vote: string, result: string, partyMajority: string }} PersonVote
 * @typedef {{ personId: string, total: number, terms: PersonVoteTerm[], recent: PersonVote[] }} PersonVotes
 */

/**
 * A person's votes in divisions, or null.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string | number | null | undefined} personId
 * @param {{ recent?: number }} [options]
 * @returns {Promise<PersonVotes | null>}
 */
export async function loadPersonVotes(source, personId, { recent = RECENT_VOTES } = {}) {
  const id = String(personId ?? '').replace(/^person:/, '');
  if (!/^\d+$/.test(id)) return null;
  try {
    const row = await asStore(source).first(VOTES.person, [id]);
    const record = /** @type {{ terms?: PersonVoteTerm[], titles?: string[], columns?: string[], divisions?: unknown[][] } | null} */ (parseJson(row?.['record'] ?? null));
    const divisions = Array.isArray(record?.divisions) ? record.divisions : [];
    if (!record || !divisions.length) return null;
    const columns = Array.isArray(record.columns) ? record.columns : ['divisionId', 'date', 'body', 'titleIndex', 'vote', 'teller', 'result', 'partyMajority'];
    const at = (/** @type {string} */ name) => columns.indexOf(name);
    const titles = Array.isArray(record.titles) ? record.titles : [];
    const text = (/** @type {unknown} */ v) => (v === null || v === undefined ? '' : String(v));
    return {
      personId: id,
      total: divisions.length,
      terms: Array.isArray(record.terms) ? record.terms : [],
      recent: divisions.slice(0, Math.max(0, recent)).map((d) => ({
        divisionId: text(d[at('divisionId')]),
        date: text(d[at('date')]),
        body: text(d[at('body')]),
        title: text(titles[Number(d[at('titleIndex')])]),
        vote: text(d[at('vote')]),
        result: text(d[at('result')]),
        partyMajority: text(d[at('partyMajority')]),
      })),
    };
  } catch {
    return null;
  }
}

/** How many of a person's candidacies a page of their election results lists (/browse/persons/<slug>/results). */
export const RESULTS_PER_PAGE = 50;

/**
 * One page of a person's candidacies, oldest first, for their results page: how many there are in
 * all, and the rows of page `pageNumber` (none past the end). Throws when the database cannot
 * answer; the page handler then sends the reader to the person's page.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string | number | null | undefined} personId
 * @param {number} pageNumber  from 1
 * @param {{ perPage?: number }} [options]
 * @returns {Promise<{ total: number, rows: import('@civgraph/ui/templates/records/person-results.js').PersonResultRow[] }>}
 */
export async function loadPersonResults(source, personId, pageNumber, { perPage = RESULTS_PER_PAGE } = {}) {
  const id = String(personId ?? '').replace(/^person:/, '').trim();
  if (!id) return { total: 0, rows: [] };
  const store = asStore(source);
  const count = await store.first(PERSONS.resultsTotal, [id]);
  const total = Number(count?.['n']) || 0;
  const offset = (Math.max(1, Math.floor(pageNumber)) - 1) * perPage;
  if (!total || offset >= total) return { total, rows: [] };
  const rows = /** @type {import('@civgraph/ui/templates/records/person-results.js').PersonResultRow[]} */ (await store.all(PERSONS.results, [id, perPage, offset]));
  return { total, rows };
}
