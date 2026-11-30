/**
 * The data of a server-rendered person page beyond its card (Browse review phase 2, 29 Nov 2026):
 * the person's votes in divisions, from vote_persons.record, as the page shows them: the summary by
 * term and the most recent votes, each with its division's title. Read once per page; templates
 * never query. A database without the table, or a person with no votes, gives null.
 * Then the pages of their own: a person's election results (loadPersonResults) and their votes in
 * divisions (loadPersonDivisionVotes), 50 a page.
 */
import { parseJson } from '../handlers/_records.js';
import { asStore } from '@civgraph/storage/d1.js';
import { VOTES } from '../queries/votes.js';
import { PERSONS } from '../queries/cards.js';
import { DOCUMENTS } from '../queries/documents.js';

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

/** How many of a person's votes in divisions a page of them lists (/browse/persons/<slug>/votes). */
export const VOTES_PER_PAGE = 50;

/**
 * One page of a person's votes in divisions, newest first, for their votes page, with what the page
 * needs around it, all in one round trip (one batch): how many votes they cast by body and year (the
 * filters, the total, whether a page is past the end), the page's rows, and the votes index document
 * (each body's name, and each body's source and licence). Throws when the database cannot answer; the
 * page handler then sends the reader to the person's page. A person id that is not a number gives
 * no votes.
 * @param {import('@civgraph/storage/store.js').RecordStore | D1Database} source
 * @param {string | number | null | undefined} personId
 * @param {{ page: number, chamber?: string, year?: number | null }} want  the page (from 1), and the filters: a body ('' for every one) and a year
 * @param {{ perPage?: number }} [options]
 * @returns {Promise<{ facets: import('@civgraph/ui/templates/records/person-votes.js').PersonVoteFacet[],
 *   rows: import('@civgraph/ui/templates/records/person-votes.js').PersonDivisionVoteRow[],
 *   index: import('@civgraph/ui/templates/records/person-votes.js').VotesIndex | null }>}
 */
export async function loadPersonDivisionVotes(source, personId, { page, chamber = '', year = null }, { perPage = VOTES_PER_PAGE } = {}) {
  const id = String(personId ?? '').replace(/^person:/, '').trim();
  if (!/^\d+$/.test(id)) return { facets: [], rows: [], index: null };
  const from = year ? `${year}-01-01` : '0000';
  const to = year ? `${year}-12-31` : '9999';
  const offset = (Math.max(1, Math.floor(page)) - 1) * perPage;
  const [facets, rows, docs] = await asStore(source).batch([
    { sql: VOTES.personFacets, params: [id] },
    { sql: VOTES.personPage, params: [id, chamber || '', from, to, perPage, offset] },
    { sql: DOCUMENTS.body, params: ['votes/index.json'] },
  ]);
  const index = /** @type {import('@civgraph/ui/templates/records/person-votes.js').VotesIndex | null} */ (parseJson(docs?.[0]?.['body'] ?? null));
  return {
    facets: (facets || []).map((r) => ({ body: String(r['body'] ?? ''), year: Number(r['year']) || 0, n: Number(r['n']) || 0 })),
    rows: /** @type {import('@civgraph/ui/templates/records/person-votes.js').PersonDivisionVoteRow[]} */ (rows || []),
    index: index && typeof index === 'object' ? index : null,
  };
}
