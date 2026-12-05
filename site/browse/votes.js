// Browse's parliamentary votes: a person's and a party's votes panels and a division's page; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { slugify } from '../pkg/core/src/format.js';
import { announce, els, state } from './context.js';
import { loadJson } from './data.js';
import { setDocumentHead } from './head.js';
import { renderSeq } from './router.js';
import { renderCollapsiblePanel, renderInlineTable, renderTablePanel } from './tables.js';
import { countText, escapeAttr, formatDate, formatNumber, joinList, normalizeArray } from './util.js';
/**
 * @typedef {import('./browse-types.js').UiElement} UiElement
 * @typedef {import('./browse-types.js').HttpError} HttpError
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 */
/**
 * @template {Event} [E=Event]
 * @typedef {import('./browse-types.js').ElementEvent<E>} ElementEvent
 */

// ---- Parliamentary votes (data/browse/votes/, scripts/build/build_browse_votes.py) ----
// A person's votes in the Dáil, Seanad, House of Commons (Irish and NI members only) and the
// NI Assembly; a party's cohesion per body and term; and a record page per division at
// #/divisions/<division id>. The data is static and read only when a page needs it.

// Votes come from /_api/votes (D1, data design phase 2); the files under /data/browse/votes are
// answered from the same rows for old links.
const VOTES_API = '/_api/votes';
/** @type {Record<string, string>} */
const VOTE_WORDS = { aye: 'Aye', no: 'No', abstain: 'Abstained', both: 'Both lobbies' };
/** @type {Record<string, Record<string, string>>} */
const VOTE_WORDS_BODY = { dail: { aye: 'Tá', no: 'Níl', abstain: 'Staon' }, seanad: { aye: 'Tá', no: 'Níl', abstain: 'Staon' } };
const VOTES_PAGE = 50;
/** @type {Record<string, string>} */
const VOTE_BODY_SHORT = { dail: 'Dáil', seanad: 'Seanad', commons: 'Commons', niassembly: 'Assembly', stormont: 'Stormont' };
/** @type {{ personId: string | null, rows: Json[], titles: Json[], filters: Record<string, string | boolean | undefined>, shown: number }} */
const votesView = { personId: null, rows: [], titles: [], filters: { body: '', vote: '', against: false }, shown: VOTES_PAGE };

/** @param {string} url */
async function loadVotesJson(url) {
  if (state.details.has(url)) return state.details.get(url);
  let data = null;
  try {
    data = await loadJson(url);
  } catch (error) {
    // No votes for this person or party is the ordinary case, not an error.
    if (/** @type {HttpError} */ (error).status !== 404) console.warn('Votes data could not be loaded.', error);
  }
  state.details.set(url, data);
  return data;
}

/** @param {string} body @param {string} vote */
function voteWord(body, vote) {
  return VOTE_WORDS_BODY[body]?.[vote] ? `${VOTE_WORDS[vote]} (${VOTE_WORDS_BODY[body][vote]})` : (VOTE_WORDS[vote] || vote || '');
}

/** @param {string} id @param {string} [title] */
function divisionLink(id, title) {
  return `<a href="#/divisions/${encodeURIComponent(id)}" data-browse-link>${escapeHtml(title || id)}</a>`;
}

/** @param {BrowseItem} row */
function termLabel(row) {
  return /^\d{4}-\d{2}-\d{2}$/.test(row['term']) ? `elected ${formatDate(row['term'])}` : row['term'];
}

/** @param {BrowseItem} item */
export async function renderPersonVotesPanel(item) {
  const personId = String(item['id'] || '').replace(/^person:/, '');
  if (!/^\d+$/.test(personId)) return '';
  const data = await loadVotesJson(`${VOTES_API}?person=${encodeURIComponent(personId)}`);
  if (!data?.divisions?.length) return '';
  votesView.personId = personId;
  votesView.rows = data.divisions;
  votesView.titles = normalizeArray(data.titles);
  votesView.filters = { body: '', vote: '', against: false };
  votesView.shown = VOTES_PAGE;
  const terms = normalizeArray(data.terms);
  const summary = renderInlineTable('By term', ['Body', 'Term', 'Votes cast', 'Divisions in that period', 'Against own party'], terms.map((row) => [
    escapeHtml(row.bodyLabel),
    escapeHtml(termLabel(row)),
    formatNumber(row.voted),
    row.heldInPeriod ? `${formatNumber(row.heldInPeriod)} <span class="browse-muted">(${Math.round(100 * row.voted / row.heldInPeriod)}% voted)</span>` : '<span class="browse-muted">–</span>',
    formatNumber(row.againstParty)
  ]));
  const bodies = [...new Set(data.divisions.map((/** @type {Json[]} */ row) => row[2]))];
  const bodyOptions = bodies.map((body) => `<option value="${escapeAttr(body)}">${escapeHtml(terms.find((row) => row.body === body)?.bodyLabel || body)}</option>`).join('');
  const controls = `
    <div class="browse-votes-controls" data-votes-controls>
      ${bodies.length > 1 ? `<label>Body <select data-votes-filter="body" aria-label="Body"><option value="">All</option>${bodyOptions}</select></label>` : ''}
      <label>Vote <select data-votes-filter="vote" aria-label="Vote"><option value="">All</option><option value="aye">Aye</option><option value="no">No</option><option value="abstain">Abstained</option></select></label>
      <label><input type="checkbox" data-votes-filter="against"> Against own party only</label>
    </div>`;
  const body = `
    <p class="browse-muted">${escapeHtml(countText(data.divisions.length, 'recorded vote'))} in ${escapeHtml(joinList(terms.map((row) => row.bodyLabel).filter((v, i, a) => a.indexOf(v) === i)))}.
      “Against own party” counts votes on the other side from most of the member's party (the party they were elected for).</p>
    ${bodies.includes('stormont') ? '<p class="browse-muted">Stormont votes (1921–45) are extracted from the OCR of the printed debates, and coverage is partial: only divisions whose lists could be split with confidence are held, so they show no attendance figure.</p>' : ''}
    ${summary}
    ${controls}
    <div data-votes-table>${renderPersonVotesRows()}</div>`;
  // Folded, with its summary on the fold, below the career (Browse review C1); the table inside
  // shows 50 rows a page.
  const against = terms.reduce((sum, row) => sum + (Number(row.againstParty) || 0), 0);
  return renderCollapsiblePanel('Votes in divisions', body, `${countText(data.divisions.length, 'vote')}; ${formatNumber(against)} against own party`, { open: false });
}

function filteredVoteRows() {
  const { body, vote, against } = votesView.filters;
  return votesView.rows.filter((row) => (!body || row[2] === body) && (!vote || row[4] === vote)
    && (!against || (['aye', 'no'].includes(row[7]) && ['aye', 'no'].includes(row[4]) && row[4] !== row[7])));
}

function renderPersonVotesRows() {
  const rows = filteredVoteRows();
  if (!rows.length) return '<p class="browse-empty">No votes match.</p>';
  const shown = rows.slice(0, votesView.shown);
  const table = `
    <div class="browse-table-wrap" tabindex="0" role="region" aria-label="Votes">
      <table class="browse-table browse-table--compact">
        <thead><tr><th scope="col">Date</th><th scope="col">Body</th><th scope="col">Division</th><th scope="col">Vote</th><th scope="col">Result</th><th scope="col">Party majority</th></tr></thead>
        <tbody>${shown.map((row) => `<tr>
          <td>${escapeHtml(formatDate(row[1]))}</td>
          <td>${escapeHtml(VOTE_BODY_SHORT[row[2]] || row[2])}</td>
          <td>${divisionLink(row[0], votesView.titles[row[3]])}</td>
          <td>${escapeHtml(voteWord(row[2], row[4]))}${row[5] ? ' <span class="browse-muted">(teller)</span>' : ''}</td>
          <td>${escapeHtml(row[6] || '')}</td>
          <td>${row[7] === 'split' ? 'split' : row[7] ? `${escapeHtml(VOTE_WORDS[row[7]] || row[7])}${['aye', 'no'].includes(row[4]) && row[4] !== row[7] ? ' <strong>(voted against)</strong>' : ''}` : '<span class="browse-muted">–</span>'}</td>
        </tr>`).join('')}</tbody>
      </table>
    </div>`;
  const more = rows.length > shown.length
    ? `<p><button type="button" class="browse-btn" data-votes-more>Show ${formatNumber(Math.min(VOTES_PAGE, rows.length - shown.length))} more</button> <span class="browse-muted">${formatNumber(shown.length)} of ${formatNumber(rows.length)}</span></p>`
    : `<p class="browse-muted">${formatNumber(rows.length)} shown.</p>`;
  return table + more;
}

/** @param {UiElement} control */
function rerenderVotesTable(control) {
  const host = control.closest('.browse-collapsible')?.querySelector('[data-votes-table]');
  if (host) host.innerHTML = renderPersonVotesRows();
}

document.addEventListener('change', (/** @type {Event} */ rawEvent) => { const event = /** @type {ElementEvent} */ (rawEvent);
  const control = event.target.closest?.('[data-votes-filter]');
  if (!control) return;
  const key = String(control.dataset['votesFilter']); // matched by [data-votes-filter], so a string
  votesView.filters[key] = key === 'against' ? control.checked : control.value;
  votesView.shown = VOTES_PAGE;
  rerenderVotesTable(control);
});

document.addEventListener('click', (/** @type {MouseEvent} */ rawEvent) => { const event = /** @type {ElementEvent<MouseEvent>} */ (rawEvent);
  const more = event.target.closest?.('[data-votes-more]');
  if (!more) return;
  event.preventDefault();
  votesView.shown += VOTES_PAGE;
  rerenderVotesTable(more);
});

/** @param {BrowseItem} item */
export async function renderPartyVotesPanel(item) {
  const slug = item['slug'] || slugify(item['id'] || item['title']);
  const data = await loadVotesJson(`${VOTES_API}?party=${encodeURIComponent(slug)}`);
  const terms = normalizeArray(data?.terms).filter((row) => row.divisions > 0);
  if (!terms.length) return '';
  const table = renderInlineTable('Cohesion by term', ['Body', 'Term', 'Divisions', 'Cohesion', 'Split divisions'], terms.map((row) => [
    escapeHtml(row.bodyLabel),
    escapeHtml(termLabel(row)),
    formatNumber(row.divisions),
    `${(100 * row.cohesion).toFixed(1)}%`,
    formatNumber(row.splitCount)
  ]));
  const splits = terms.flatMap((row) => normalizeArray(row.splits).map((split) => ({ ...row, split })))
    .sort((a, b) => String(b.split[1]).localeCompare(String(a.split[1]))).slice(0, 25);
  const splitTable = splits.length ? renderInlineTable('Recent divisions where it split', ['Date', 'Body', 'Division', 'How its members voted'], splits.map((row) => [
    escapeHtml(formatDate(row.split[1])),
    escapeHtml(row.bodyLabel),
    divisionLink(row.split[0], row.split[2]),
    escapeHtml(Object.entries(row.split[3] || {}).map(([vote, n]) => `${VOTE_WORDS[vote] || vote} ${n}`).join(', '))
  ])) : '';
  const body = `
    <p class="browse-muted">Cohesion is the average share of the party's voting members who voted with its majority, in divisions where at least two of them voted; a split is a division where under 80% did. Members are counted under the party they were elected for.</p>
    ${table}${splitTable}`;
  return renderCollapsiblePanel('Votes in divisions', body, countText(terms.reduce((n, row) => n + row.divisions, 0), 'division'), { open: false });
}

/** @param {string | null} divisionId */
export async function renderDivisionRoute(divisionId) {
  const token = renderSeq;
  state.currentDetail = null;
  els.results.innerHTML = '<div class="browse-loading">Loading division...</div>';
  // One division, its votes in order (the server finds it; no shard hashing here).
  const record = divisionId ? await loadVotesJson(`${VOTES_API}?division=${encodeURIComponent(divisionId)}`) : null;
  if (token !== renderSeq) return;
  const index = await loadVotesJson(`${VOTES_API}?view=index`);
  if (token !== renderSeq) return;
  if (!record) {
    els.hero.innerHTML = '<p class="browse-kicker">Division</p><h1 class="browse-title">Division not found</h1>';
    setDocumentHead({ title: 'Division not found – Civgraph' });
    els.results.innerHTML = '<div class="browse-empty">Division not found.</div>';
    return;
  }
  const bodyLabel = index?.bodies?.[record.body]?.label || record.body;
  const title = record.title || record.question || 'Division';
  els.hero.innerHTML = `
    <p class="browse-kicker">Division</p>
    <h1 class="browse-title">${escapeHtml(title)}</h1>
    <p class="browse-description">${escapeHtml(bodyLabel)}, ${escapeHtml(formatDate(record.date))}${record.result ? ` · ${escapeHtml(record.result)}` : ''}</p>`;
  setDocumentHead({ title: `${title} (${formatDate(record.date)}) – Division – Civgraph`, description: `${bodyLabel} division of ${formatDate(record.date)}: ${title}.` });
  const counts = [['Ayes', record.ayes], ['Noes', record.noes], ['Abstained', record.abstain]].filter(([, n]) => n !== '' && n !== null && n !== undefined);
  const source = index?.sources?.find((/** @type {BrowseItem} */ row) => row['body'] === record.body);
  const facts = `
    <section class="browse-detail__panel">
      <h2>Result</h2>
      <dl class="browse-reader-facts">${[
        ['Body', escapeHtml(bodyLabel)],
        ['Date', escapeHtml(formatDate(record.date))],
        ['Question', record.question && record.question !== title ? escapeHtml(record.question) : ''],
        ['Result', record.result ? escapeHtml(record.result) : ''],
        ...counts.map(([label, n]) => [label, formatNumber(Number(n))]),
        ['Source', `${/^https?:/.test(record.sourceUrl || '') ? `<a href="${escapeAttr(record.sourceUrl)}" rel="noopener" target="_blank">${escapeHtml(record.source)}</a>` : escapeHtml(`${record.source || ''} ${record.sourceUrl || ''}`)}${source ? ` <span class="browse-muted">(${escapeHtml(source.licence)})</span>` : ''}`],
        // further citations (data/database/division-citations.json): a book that gives the division's figures
        ['Also cited', normalizeArray(record.citations).map((/** @type {BrowseItem} */ c) => `${escapeHtml(String(c['citation'] || c['title'] || ''))}${c['note'] ? ` <span class="browse-muted">(${escapeHtml(String(c['note']))})</span>` : ''}`).join('<br>')]
      ].filter(([, value]) => value).map(([key, value]) => `<div><dt>${escapeHtml(key)}</dt><dd>${value}</dd></div>`).join('')}</dl>
      ${record.partial ? '<p class="browse-muted">Only the votes of members for Irish (to 1922) and Northern Ireland (from 1922) constituencies are held for House of Commons divisions.</p>' : ''}
      ${record.note ? `<p class="browse-muted">${escapeHtml(record.note)}</p>` : ''}
    </section>`;
  const parties = Object.entries(record.parties || {}).sort((a, b) => Object.values(b[1]).reduce((x, y) => x + y, 0) - Object.values(a[1]).reduce((x, y) => x + y, 0));
  const partyTable = renderTablePanel('By party', ['Party', 'Aye', 'No', 'Abstained'], parties.map(([party, c]) => [
    escapeHtml(party), formatNumber(c.aye || 0), formatNumber(c.no || 0), formatNumber(c.abstain || 0)
  ]));
  const members = [...normalizeArray(record.votes)].sort((a, b) => String(a[2]).localeCompare(String(b[2])) || String(a[0]).localeCompare(String(b[0])));
  const memberTable = renderTablePanel('Members', ['Member', 'Vote', 'Party'], members.map((row) => [
    row[1] ? `<a href="#/persons/${encodeURIComponent(String(row[1]))}" data-browse-link>${escapeHtml(row[0])}</a>` : escapeHtml(row[0]),
    `${escapeHtml(voteWord(record.body, row[2]))}${row[3] ? ' <span class="browse-muted">(teller)</span>' : ''}`,
    escapeHtml(row[4] || '')
  ]));
  els.results.innerHTML = `<div class="browse-detail browse-detail--reader">${facts}${partyTable}${memberTable}</div>`;
  announce(`Loaded division ${title}.`);
}
