// Browse's election and contest records: results, the Gazette panels, area results, the party summary;
// moved verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { personRecordKey, slugify } from '../pkg/core/src/format.js';
import { candidateReturnWithoutPoll, missingFirstPrefs, NO_POLL_OUTCOME, partyHadNoPoll, partyVotesNotRecorded } from '../pkg/core/src/unopposed.mjs';
import { lastCountNumber } from '../pkg/core/src/stv-stages.mjs';
import { BALLOT_TEXT, ballotsOf, ballotTable } from '../pkg/core/src/repeated-ballots.mjs';
import {
  countFigures, electedOrders, NT_NOTE_TEXT, ORDER_OUTCOME_TEXT, roundHeading, stageOutcomes,
} from './record-model.js';
import { contestByNameUrl, contestBySeqUrl, electionAreasUrl, electionRecordUrl } from './browse-api.js';
import { state } from './context.js';
import { loadJsonRetry } from './data.js';
import { listAddressOfApiUrl } from './list-view.js';
import {
  NO_LABEL, noLabelHtml, partyInferredHtml, partyLinkHtml, printedLabelsToggleHtml, printedLabelText,
} from './printed-labels.js';
import { RECORD_NOT_FOUND } from './server-list.js';
import { renderDefinitionRows, renderTablePanel } from './tables.js';
import { escapeAttr, formatDate, formatNumber, normalizeArray, normalizeSearchQuery } from './util.js';
/**
 * @typedef {import('./browse-types.js').HttpError} HttpError
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 * @typedef {import('./browse-types.js').ApiV1ElectionsRecord} ApiV1ElectionsRecord
 */

// Election and contest slugs, as scripts/build/build-browse-indexes.mjs writes them: the key with
// "__" made "-", then the constituency. The NI Forum's province-wide list is its
// "Regional List" entry, which person records call "Northern Ireland".
/**
 * @param {unknown} key
 */
export function electionSlug(key) {
  return slugify(key);
}

/**
 * @param {unknown} key
 * @param {unknown} constituency
 */
export function contestSlug(key, constituency) {
  const regionalList = /^northern-ireland-forum/.test(String(key)) && normalizeSearchQuery(constituency) === 'northern ireland';
  return `${slugify(key)}-${regionalList ? 'regional-list' : slugify(constituency)}`;
}

/**
 * @param {string} type
 * @param {BrowseItem} item
 */
export function isContestItem(type, item) {
  return type === 'elections' && item['entryKind'] === 'election-constituency-result' && Boolean(item['parentElectionKey']);
}

/**
 * @param {unknown} value
 */
function foldName(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * @param {string} url
 * @returns {Promise<Json>}
 */
export async function fetchJsonOrNull(url) {
  try {
    const response = await fetch(url, { cache: 'default' });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

/**
 * One contest's constituency row and candidates, from the same sources as the map app.
 *
 * The elections API first (D1, the default transport in production): by name, which needs
 * one request. An API that predates the name lookup answers that request with the whole
 * election instead, so the row number is read from it and the constituency asked for by
 * number, as election-manager.js ensureAnimationPayload does. If the API cannot answer at
 * all, the election's static bundle (resultUrl) still has every result.
 * @param {BrowseItem} item
 */
async function loadContestResult(item) {
  const key = item['parentElectionKey'];
  const name = item['constituency'] || item['sourceResultName'] || item['resultName'];
  if (!key || !name) return null;
  const wanted = foldName(name);
  const sameName = (/** @type {BrowseItem | null | undefined} */ row) => foldName(row?.['name'] || row?.['constituency']) === wanted;

  const byName = await fetchJsonOrNull(contestByNameUrl(key, name));
  if (byName && Array.isArray(byName.candidates) && byName.constituency) {
    return { constituency: byName.constituency, candidates: byName.candidates };
  }
  const row = Array.isArray(byName?.constituencies) ? byName.constituencies.find(sameName) : null;
  if (row && Number.isInteger(Number(row.seq))) {
    const bySeq = await fetchJsonOrNull(contestBySeqUrl(key, Number(row.seq)));
    if (bySeq && Array.isArray(bySeq.candidates)) return { constituency: bySeq.constituency || row, candidates: bySeq.candidates };
  }

  if (item['resultUrl']) {
    const bundle = await fetchJsonOrNull(item['resultUrl']);
    const result = (bundle?.results || []).find(sameName);
    if (result) return { constituency: { ...result, votingSystem: result.votingSystem || bundle.votingSystem }, candidates: result.candidates || [] };
  }
  return null;
}

/**
 * @param {BrowseItem} constituency
 * @param {BrowseItem} item
 */
function contestIsStv(constituency, item) {
  const system = foldName(constituency?.['votingSystem'] || item['votingSystem'] || '');
  if (system.includes('stv')) return true;
  const quota = Number(constituency?.['quota']);
  return Number.isFinite(quota) && quota > 0 && normalizeArray(constituency?.['countNumbers']).some((count) => Number(count) > 1);
}

/**
 * @param {BrowseItem} candidate
 */
function contestPersonLink(candidate) {
  // The cleaned name where the build made one (the pre-1973 NI councils' printed names), with
  // the name as printed beside it where that differs.
  const shown = String(candidate['displayName'] || candidate['name'] || '');
  const name = escapeHtml(shown) + printedNameHtml(candidate['nameAsPrinted'], shown);
  // The person's own slug (the API reads it from person_cards), so the link is the page itself,
  // not the id's 301 to it. Without one (an older answer, a static bundle) the id: the persons
  // endpoint finds a record by id as well as by slug, so it cannot miss when a candidacy's
  // spelling differs from the person's canonical name, as a slug made from that spelling could.
  const key = personRecordKey({ personSlug: candidate['personSlug'], personId: candidate['personId'] ?? candidate['person_id'] });
  if (!key) return name;
  return `<a href="#/persons/${encodeURIComponent(key)}" data-browse-link>${name}</a>`;
}

/**
 * " (as printed: Wm. Scott)", muted, where a name as printed differs from the name shown; '' else.
 * @param {unknown} printed
 * @param {unknown} shown
 * @returns {string}
 */
export function printedNameHtml(printed, shown) {
  const text = String(printed || '').trim();
  return text && text !== String(shown || '').trim() ? ` <span class="browse-muted">(as printed: ${escapeHtml(text)})</span>` : '';
}

/**
 * From the Belfast Gazette (data/elections/gazette-election-extras.json, merged by
 * build-browse-indexes.mjs): an election's "Rules and costs" and a printed polling-district
 * schedule. Each carries its Gazette citation; nothing renders when a record has neither.
 * @param {BrowseItem} item
 */
export function renderGazetteElectionPanels(item) {
  return renderGazetteRulesPanel(item['gazetteRulesAndCosts']) + renderGazettePollingPanel(item['gazettePollingDistricts']);
}

/**
 * @param {Json[]} sources
 */
function gazetteSourceLinks(sources) {
  return (sources || []).filter((source) => source?.citation).map((source) => {
    const label = source.url
      ? `<a href="${escapeAttr(source.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(source.citation)}</a>`
      : escapeHtml(source.citation);
    return source.note ? `${label} (${escapeHtml(source.note)})` : label;
  }).join('; ');
}

/**
 * @param {Json[]} items
 */
function renderGazetteRulesPanel(items) {
  if (!items?.length) return '';
  return `
    <section class="browse-detail__panel browse-gazette-panel">
      <h2>Rules and costs</h2>
      <ul class="browse-gazette-list">
        ${items.map((entry) => `
          <li>
            <strong>${escapeHtml(entry.label || '')}</strong>
            <span>${escapeHtml(entry.text || '')}</span>
            ${entry.sources?.length ? `<span class="browse-gazette-source" data-i18n-phrase>Source: ${gazetteSourceLinks(entry.sources)}.</span>` : ''}
          </li>`).join('')}
      </ul>
      <p class="browse-gazette-source browse-gazette-source--panel">From the Belfast Gazette, Open Government Licence v3.0.</p>
    </section>
  `;
}

/**
 * @param {Json} table
 */
function renderGazettePollingPanel(table) {
  if (!table?.rows?.length) return '';
  const hasPlace = table.rows.some((/** @type {BrowseItem} */ row) => row['place']);
  const areaHeader = table.areaLabel ? `Area (${String(table.areaLabel).toLowerCase()})` : 'Area';
  const headers = ['District', areaHeader, ...(hasPlace ? ['Polling place'] : [])];
  const title = 'Polling districts';
  return `
    <section class="browse-detail__panel browse-gazette-panel">
      <h2>${escapeHtml(title)}</h2>
      ${table.note ? `<p class="browse-note">${escapeHtml(table.note)}</p>` : ''}
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(table.title || title)}">
        <table class="browse-table">
          <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead>
          <tbody>${table.rows.map((/** @type {BrowseItem} */ row) => `<tr><td>${escapeHtml(row['district'] || '')}</td><td>${escapeHtml((row['area'] || []).join(', '))}</td>${hasPlace ? `<td>${escapeHtml(row['place'] || '')}</td>` : ''}</tr>`).join('')}</tbody>
        </table>
      </div>
      ${table.source ? `<p class="browse-gazette-source browse-gazette-source--panel" data-i18n-phrase>Source: ${gazetteSourceLinks([table.source])}. Names corrected from the printed page where the scan misread them; Open Government Licence v3.0.</p>` : ''}
    </section>
  `;
}

/**
 * True when no poll was held in a contest: every candidate returned unopposed, or the contest
 * marked uncontested with no votes recorded. Its valid poll and turnout do not exist (not 0).
 * @param {BrowseItem} constituency
 * @param {BrowseItem[]} candidates
 */
function contestWasUncontested(constituency, candidates) {
  const list = normalizeArray(candidates);
  if (list.length && list.every((candidate) => candidateReturnWithoutPoll(candidate) === 'unopposed')) return true;
  return String(constituency?.['contestStatus'] || '') === 'uncontested'
    && !list.some((candidate) => Number(candidate.firstPrefs ?? candidate.votes ?? 0) > 0);
}

/** What the votes column says for a seat returned without a poll. */
const NO_POLL_LABELS = { unopposed: 'Unopposed', 'auto-returned': 'Returned automatically' };

/**
 * @param {BrowseItem} item
 */
export async function renderContestResultPanel(item) {
  const result = await loadContestResult(item);
  if (!result || !result.candidates?.length) {
    return `
      <section class="browse-detail__panel">
        <h2>Result</h2>
        <p class="browse-note">The candidates for this contest could not be loaded.${item['interactiveUrl'] ? ` They are on the <a href="${escapeAttr(item['interactiveUrl'])}">interactive map</a>.` : ''}</p>
      </section>
    `;
  }
  const { constituency = {}, candidates } = result;
  // "1st pref" under STV; a plurality ballot (Westminster, the old block votes) and anything
  // else counts plain votes, as the map app's tables now say.
  const stv = contestIsStv(constituency, item);
  const votesLabel = stv ? '1st pref' : 'Votes';
  const firstPrefs = (/** @type {BrowseItem} */ candidate) => Number(candidate['firstPrefs'] ?? candidate['votes'] ?? 0) || 0;
  const ballots = ballotsOf(constituency);
  if (ballots) return ballotsPanel(constituency, candidates, ballots);
  const sorted = [...candidates].sort((a, b) => firstPrefs(b) - firstPrefs(a));
  // No poll: the candidates were returned unopposed, and 0 votes, 0.0% and a valid poll of 0
  // would read as nobody voting for them (QA H4, Falls 1946).
  const uncontested = contestWasUncontested(constituency, sorted);
  // Votes no source gives are left blank, never 0.
  const missing = new Set(uncontested ? [] : missingFirstPrefs(sorted, constituency.seatsTotal));
  const valid = uncontested ? 0 : Number(constituency.validPoll || constituency.totalVotes) || (missing.size ? 0 : sorted.reduce((sum, candidate) => sum + firstPrefs(candidate), 0));
  // The stage of each STV outcome by the shared rules, in the body's word (record-model.js stageOutcomes).
  const bodySlug = item['bodySlug'] || String(item['parentElectionKey'] || '').split('__')[0];
  // The contest's own word where the registry names it (the university seats, 1918-45).
  const contestName = item['constituency'] || item['resultName'] || constituency.constituency || '';
  const staged = stv ? stageOutcomes(sorted, { quota: constituency.quota, bodySlug, contest: contestName, countNumbers: constituency.countNumbers }) : [];
  const orderDerived = stv && electedOrders(sorted, { quota: constituency.quota }).some((o) => o.order !== null && o.derived);
  // The Seanad panels value each paper at 1,000: votes by default, the printed values on the switch.
  const { paperValue } = countFigures({ bodySlug, votingSystem: constituency.votingSystem, contest: contestName, validPoll: constituency.validPoll || constituency.totalVotes });
  /** @param {number} n */
  const votesOrValues = (n) => (paperValue > 1
    ? `<span class="browse-as-votes">${formatNumber(Math.round((n / paperValue) * 100) / 100)}</span><span class="browse-as-values">${formatNumber(n)}</span>`
    : formatNumber(n));
  const outcome = (/** @type {BrowseItem} */ candidate) => {
    const noPoll = candidate['elected'] ? candidateReturnWithoutPoll(candidate) : null;
    if (noPoll) return NO_POLL_OUTCOME[noPoll];
    const withStage = staged[sorted.indexOf(candidate)];
    if (withStage) return withStage;
    return candidate['elected'] ? 'Elected' : 'Not elected';
  };
  const rows = sorted.map((candidate) => {
    const noPoll = candidateReturnWithoutPoll(candidate);
    const share = noPoll ? '&ndash;' : valid && !missing.has(candidate) ? `${(firstPrefs(candidate) / valid * 100).toFixed(1)}%` : '';
    const votes = noPoll ? escapeHtml(NO_POLL_LABELS[noPoll]) : missing.has(candidate) ? '' : votesOrValues(firstPrefs(candidate));
    // Nothing printed and nothing inferred reads "No label", in grey, with no party page:
    // never "Independent", which is a label someone stood under.
    const party = !candidate.party || candidate.party === NO_LABEL
      ? noLabelHtml()
      : candidate.colour
        ? partyLinkHtml(candidate.party, `<span class="browse-badge" style="border-color:${escapeAttr(candidate.colour)}">${escapeHtml(candidate.party)}</span>`, candidate)
        : partyLinkHtml(candidate.party, undefined, candidate);
    return `
      <tr${candidate.elected ? ' class="browse-contest__elected"' : ''}>
        <td>${contestPersonLink(candidate)}</td>
        <td>${party}${partyInferredHtml(candidate)}</td>
        <td class="browse-col-printed">${escapeHtml(printedLabelText(candidate))}</td>
        <td class="browse-num">${votes}</td>
        <td class="browse-num">${share}</td>
        <td>${escapeHtml(outcome(candidate))}</td>
      </tr>
    `;
  }).join('');
  const turnout = Number(constituency.turnoutPct);
  const summaryRows = [
    // A ballot to rank or drop candidates (a party's first ballot) fills no seat.
    ['Seats', Number(constituency.seatsTotal ?? constituency.countInfo?.Number_Of_Seats) || ''],
    ['Electorate', constituency.electorate ? formatNumber(constituency.electorate) : ''],
    ['Poll', uncontested ? 'No poll: returned unopposed' : ''],
    ['Total poll', !uncontested && constituency.totalPoll ? formatNumber(constituency.totalPoll) : ''],
    ['Invalid', constituency.spoiled ? formatNumber(constituency.spoiled) : ''],
    ['Valid', valid ? (paperValue > 1 ? `${formatNumber(Math.round((valid / paperValue) * 100) / 100)} (${formatNumber(valid)} as printed)` : formatNumber(valid)) : ''],
    ['Turnout', !uncontested && Number.isFinite(turnout) && turnout > 0 ? `${turnout.toFixed(2)}%` : ''],
    ['Quota', stv && constituency.quota ? (paperValue > 1 ? `${formatNumber(Math.round((Number(constituency.quota) / paperValue) * 100) / 100)} (${formatNumber(constituency.quota)} as printed)` : formatNumber(constituency.quota)) : ''],
    // The last count's own number, as the server page: a sheet can skip counts.
    ['Counts', stv && lastCountNumber(normalizeArray(constituency.countNumbers)) > 1 ? lastCountNumber(normalizeArray(constituency.countNumbers)) : '']
  ];
  const elected = sorted.filter((candidate) => candidate.elected).length;
  return `
    <section class="browse-detail__panel browse-contest">
      <h2>Result</h2>
      ${renderDefinitionRows(summaryRows, 'browse-reader-facts')}
      ${printedLabelsToggleHtml()}
      ${paperValue > 1 ? `<label class="browse-values-switch"><input type="checkbox" data-paper-values> ${escapeHtml(`Show values (${formatNumber(paperValue)} per vote)`)}</label>` : ''}
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr('Candidates')}">
        <table class="browse-table">
          <caption class="visually-hidden">Candidates in ${escapeHtml(item['resultName'] || item['constituency'] || '')}, ${escapeHtml(item['parentTitle'] || '')}: ${formatNumber(sorted.length)} standing, ${formatNumber(elected)} elected</caption>
          <thead><tr>
            <th scope="col">Candidate</th>
            <th scope="col">Party</th>
            <th scope="col" class="browse-col-printed">As printed</th>
            <th scope="col" class="browse-num">${votesLabel}</th>
            <th scope="col" class="browse-num">Share</th>
            <th scope="col">Result</th>
          </tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${orderDerived ? `<p class="browse-note" data-order-note>${escapeHtml(ORDER_OUTCOME_TEXT.derived)}</p>` : ''}
    </section>
  `;
}

/**
 * The result of a contest decided by repeated ballots: one column a ballot, a name not on a ballot
 * a dash, and what the source gives of each ballot under the candidates.
 * @param {Json} constituency @param {BrowseItem[]} candidates
 * @param {import('../pkg/core/src/repeated-ballots.mjs').Ballot[]} ballots
 */
function ballotsPanel(constituency, candidates, ballots) {
  const table = ballotTable(candidates, ballots, (c) => ({ elected: Boolean(c['elected']), counts: normalizeArray(c['counts']) }));
  const cell = (/** @type {number | string | null} */ v) => `<td class="browse-num">${v === null ? `<span role="img" aria-label="${escapeAttr(BALLOT_TEXT.absent)}">&ndash;</span>` : typeof v === 'number' ? formatNumber(v) : escapeHtml(v)}</td>`;
  const fact = (/** @type {string | number | null} */ v) => `<td class="browse-num browse-muted">${v === null ? escapeHtml(BALLOT_TEXT.notRecorded) : typeof v === 'number' ? formatNumber(v) : escapeHtml(v)}</td>`;
  return `
    <section class="browse-detail__panel browse-contest">
      <h2>${escapeHtml(BALLOT_TEXT.heading)}</h2>
      ${renderDefinitionRows([
    ['Seats', Number(constituency.seatsTotal) || ''],
    ['Electorate', constituency.electorate ? formatNumber(constituency.electorate) : ''],
    [BALLOT_TEXT.heading, ballots.length],
  ], 'browse-reader-facts')}
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(BALLOT_TEXT.heading)}">
        <table class="browse-table browse-table--ballots">
          <thead><tr><th scope="col">Candidate</th>${table.columns.map((h) => `<th scope="col" class="browse-num">${escapeHtml(h)}</th>`).join('')}<th scope="col">Result</th></tr></thead>
          <tbody>${table.rows.map(({ row, votes }) => `<tr${row['elected'] ? ' class="browse-contest__elected"' : ''}><td>${contestPersonLink(row)}</td>${votes.map(cell).join('')}<td>${row['elected'] ? 'Elected' : 'Not elected'}</td></tr>`).join('')}
          ${table.facts.map((f) => `<tr class="browse-table__fact"><td class="browse-muted">${escapeHtml(f.label)}</td>${f.cells.map(fact).join('')}<td></td></tr>`).join('')}</tbody>
        </table>
      </div>
      <p class="browse-note">&ndash; ${escapeHtml(BALLOT_TEXT.absent)}</p>
    </section>
  `;
}

/**
 * An election's results by area (item.areaResults, from the manifest's area-results geography; the
 * figures from /_api/elections?view=areas): one row an area with each candidate's first
 * preferences and share, and, folded under it, every count of each area. The areas break the one
 * national result down; nobody stands in an area.
 * @param {BrowseItem} item
 */
export async function renderAreaResultsPanel(item) {
  const meta = item['areaResults'] || {};
  const data = await fetchJsonOrNull(electionAreasUrl(item['key'] || item['id'] || ''));
  const areas = normalizeArray(data?.areas);
  const label = String(data?.areaLabel || meta.label || 'Area');
  const title = `Results by ${label.toLowerCase()}`;
  if (!areas.length) {
    return `
      <section class="browse-detail__panel">
        <h2>${escapeHtml(title)}</h2>
        <p class="browse-note">The results by ${escapeHtml(label.toLowerCase())} could not be loaded.${meta.interactiveUrl ? ` They are on the <a href="${escapeAttr(meta.interactiveUrl)}">interactive map</a>.` : ''}</p>
      </section>
    `;
  }
  const candidates = normalizeArray(data.candidates);
  const byId = new Map(candidates.map((/** @type {BrowseItem} */ c) => [String(c['id']), c]));
  const swatch = (/** @type {BrowseItem} */ c) => (c?.['colour'] ? `<span class="browse-badge" style="border-color:${escapeAttr(c['colour'])}">${escapeHtml(c['name'] || '')}</span>` : escapeHtml(c?.['name'] || ''));
  // Linked by the person's own slug where the answer has it, as contestPersonLink.
  const personCell = (/** @type {BrowseItem} */ c) => (c?.['personId'] ? `<a href="#/persons/${encodeURIComponent(personRecordKey({ personSlug: c['personSlug'], personId: c['personId'] }))}" data-browse-link>${swatch(c)}</a>` : swatch(c));
  const numCounts = Math.max(1, Number(data.numCounts) || 1);
  const areaBody = String(item['key'] || item['id'] || '').split('__')[0];
  const ntKey = countFigures({ bodySlug: areaBody, votingSystem: data.votingSystem || item['votingSystem'] }).ntNote;
  const ntNoteText = ntKey ? NT_NOTE_TEXT[/** @type {keyof typeof NT_NOTE_TEXT} */ (ntKey)] : '';
  const pct = (/** @type {unknown} */ value) => (Number.isFinite(Number(value)) && value !== null ? `${Number(value).toFixed(2)}%` : '');
  const head = candidates.map((/** @type {BrowseItem} */ c) => `<th scope="col" class="browse-num">${personCell(c)}</th>`).join('');
  const rows = areas.map((/** @type {BrowseItem} */ area) => {
    const own = new Map(normalizeArray(area['candidates']).map((/** @type {BrowseItem} */ c) => [String(c['id']), c]));
    const cells = candidates.map((/** @type {BrowseItem} */ c) => {
      const figure = own.get(String(c['id']));
      return `<td class="browse-num">${figure && figure['firstPrefs'] !== null ? `${formatNumber(figure['firstPrefs'])}<br><span class="browse-muted">${pct(figure['share'])}</span>` : ''}</td>`;
    }).join('');
    const where = area['matched'] ? '' : ' <span class="browse-muted">(not drawn on the map)</span>';
    return `<tr${area['leadingName'] ? ` data-leading="${escapeAttr(area['leadingName'])}"` : ''}><th scope="row">${escapeHtml(area['name'] || '')}${where}</th>${cells}<td class="browse-num">${area['validPoll'] !== null && area['validPoll'] !== undefined ? formatNumber(area['validPoll']) : ''}</td><td class="browse-num">${pct(area['turnoutPct'])}</td></tr>`;
  }).join('');
  const countTables = numCounts > 1 ? areas.map((/** @type {BrowseItem} */ area) => {
    const own = normalizeArray(area['candidates']);
    const word = roundHeading({ bodySlug: areaBody, contest: area['name'] });
    const countHead = Array.from({ length: numCounts }, (_, i) => `<th scope="col" class="browse-num">${word} ${i + 1}</th>`).join('');
    const candidateRows = own.map((/** @type {BrowseItem} */ c) => `<tr><th scope="row">${personCell(byId.get(String(c['id'])) || { name: c['id'] })}</th>${normalizeArray(c['counts']).map((/** @type {unknown} */ v) => `<td class="browse-num">${v === null || v === undefined ? '' : formatNumber(v)}</td>`).join('')}</tr>`).join('');
    const nt = normalizeArray(area['nonTransferable']);
    const ntRow = nt.some((/** @type {unknown} */ v) => v !== null && v !== undefined)
      ? `<tr><th scope="row">${ntNoteText ? `<span class="browse-nt-tip" tabindex="0" data-tip="${escapeAttr(ntNoteText)}" aria-label="${escapeAttr(`Non-transferable: ${ntNoteText}`)}">Non-transferable</span>` : 'Non-transferable'}</th>${nt.map((/** @type {unknown} */ v) => `<td class="browse-num">${v === null || v === undefined ? '' : formatNumber(v)}</td>`).join('')}</tr>`
      : '';
    const notes = normalizeArray(area['notes']).map((/** @type {string} */ n) => `<p class="browse-note">${escapeHtml(n)}</p>`).join('');
    return `
      <details class="browse-area-counts">
        <summary>${escapeHtml(area['name'] || '')}: every count</summary>
        ${notes}
        <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(`${area['name']}: every count`)}">
          <table class="browse-table">
            <thead><tr><th scope="col">Candidate</th>${countHead}</tr></thead>
            <tbody>${candidateRows}${ntRow}</tbody>
          </table>
        </div>
      </details>`;
  }).join('') : '';
  const sources = normalizeArray(data.references).filter((/** @type {BrowseItem} */ r) => r?.['url'])
    .map((/** @type {BrowseItem} */ r) => `<a href="${escapeAttr(r['url'])}" target="_blank" rel="noopener noreferrer">${escapeHtml(r['label'] || r['url'])}</a>${r['note'] ? ` (${escapeHtml(r['note'])})` : ''}`).join('; ');
  return `
    <section class="browse-detail__panel browse-area-results">
      <h2>${escapeHtml(title)}</h2>
      ${data.note ? `<p class="browse-note">${escapeHtml(data.note)}</p>` : ''}
      ${meta.interactiveUrl ? `<p><a href="${escapeAttr(meta.interactiveUrl)}">Open the results by ${escapeHtml(label.toLowerCase())} on the map</a></p>` : ''}
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(title)}">
        <table class="browse-table">
          <caption class="visually-hidden">${escapeHtml(item['title'] || '')}: first preferences in each of ${formatNumber(areas.length)} areas</caption>
          <thead><tr><th scope="col">${escapeHtml(label)}</th>${head}<th scope="col" class="browse-num">Valid poll</th><th scope="col" class="browse-num">Turnout</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${countTables ? `<h3>Every count, by ${escapeHtml(label.toLowerCase())}</h3>${countTables}` : ''}
      ${sources ? `<p class="browse-gazette-source browse-gazette-source--panel" data-i18n-phrase>Source: ${sources}.</p>` : ''}
    </section>
  `;
}

/**
 * @param {BrowseItem} item
 */
export function renderElectionRelated(item) {
  if (item['entryKind'] && item['entryKind'] !== 'election') {
    const parentRows = item['parentElectionKey'] ? [[
      item['date'] ? formatDate(item['date']) : '',
      // parentBrowseUrl ends in the election's key (dail-eireann__2024-11-29), which its page
      // answers with a 301 to the slug; the link names the slug (electionSlug, the server's rule).
      item['parentBrowseUrl'] ? `<a href="#/elections/${encodeURIComponent(electionSlug((item['parentBrowseUrl'] || '').split('/').pop() || item['parentElectionKey']))}" data-browse-link>${escapeHtml(item['parentTitle'] || item['parentElectionKey'])}</a>` : escapeHtml(item['parentTitle'] || item['parentElectionKey']),
      item['interactiveUrl'] ? `<a href="${escapeAttr(item['interactiveUrl'])}">Open election layer</a>` : ''
    ]] : [];
    return renderTablePanel('Parent Election', ['Date', 'Election', 'Interactive layer'], parentRows);
  }
  // A round of pre-1973 council elections (a calendar year's polls, one election; owner, 13 Dec
  // 2026): its polls, each with its own page, date, seats, contests and those returned unopposed.
  const count = (/** @type {unknown} */ n) => (n === undefined || n === null ? '' : formatNumber(n));
  const councilRows = (item['councils'] || []).map((/** @type {BrowseItem} */ council) => [
    council['browseUrl']
      ? `<a href="#/elections/${encodeURIComponent(slugify(council['key']))}" data-browse-link>${escapeHtml(council['body'] || council['title'] || council['key'])}</a>`
      : escapeHtml(council['body'] || council['title'] || council['key']),
    council['date'] ? formatDate(council['date']) : '',
    count(council['seats']),
    count(council['contests']),
    Number(council['unopposed']) ? formatNumber(council['unopposed']) : ''
  ]);
  const figures = /** @type {BrowseItem} */ (item['roundFigures'] || {});
  const figuresLine = Number(figures['polls']) ? [
    `${formatNumber(figures['polls'])} ${Number(figures['polls']) === 1 ? 'poll' : 'polls'}`,
    Number(figures['contests']) ? `${formatNumber(figures['contests'])} ${Number(figures['contests']) === 1 ? 'contest' : 'contests'}${Number(figures['unopposed']) ? ` (${formatNumber(figures['unopposed'])} returned unopposed)` : ''}` : '',
    Number(figures['candidacies']) ? `${formatNumber(figures['candidacies'])} ${Number(figures['candidacies']) === 1 ? 'candidacy' : 'candidacies'}` : '',
    Number(figures['seats']) ? `${formatNumber(figures['seats'])} ${Number(figures['seats']) === 1 ? 'seat' : 'seats'}` : ''
  ].filter(Boolean).join(', ') : '';
  const roundBefore = `${item['scopeNote'] ? `<p class="browse-note browse-scope-note" role="note">${escapeHtml(item['scopeNote'])}</p>` : ''}${figuresLine ? `<p class="browse-round-figures">${escapeHtml(figuresLine)}.</p>` : ''}`;
  const partyTable = renderPartySummaryTable(normalizeArray(item['partySummary']));
  // The overall result first, then the constituencies in order: "Overall results" used to sit
  // alphabetically between Offaly and Roscommon. A type column said "Constituency Result" on
  // every row but that one, so it is gone.
  const entries = [...(item['resultEntries'] || [])].sort((a, b) =>
    (a.resultKind === 'overall' ? 0 : 1) - (b.resultKind === 'overall' ? 0 : 1));
  const constituencyRows = entries.length
    ? entries.map((entry) => [
      entry.browseUrl ? `<a href="#/elections/${encodeURIComponent((entry.browseUrl || '').split('/').pop() || entry.key)}" data-browse-link>${escapeHtml(entry.resultName || entry.title || entry.key)}</a>` : escapeHtml(entry.resultName || entry.title || entry.key)
    ])
    : (item['constituencies'] || []).map((/** @type {string} */ name) => [escapeHtml(name)]);
  if (councilRows.length) {
    return `
      ${partyTable}
      ${renderTablePanel('Polls', ['Council', 'Date', { label: 'Seats', className: 'browse-num' }, { label: 'Contests', className: 'browse-num' }, { label: 'Unopposed', className: 'browse-num' }], councilRows, roundBefore ? { before: roundBefore } : {})}
    `;
  }
  return `
    ${partyTable}
    ${renderTablePanel('Results by constituency', ['Result'], constituencyRows)}
  `;
}

/**
 * The seats a party summary row says were returned unopposed (election-domain buildPartySummary
 * writes `unopposedSeats` when there are any).
 * @param {BrowseItem} party
 */
function partyUnopposedSeats(party) {
  const explicit = Number(party?.['unopposedSeats']);
  return Number.isFinite(explicit) && explicit > 0 ? explicit : 0;
}

/**
 * An election's seats and votes by party. Seats returned unopposed count as seats and never
 * as votes (QA H4): a party with only unopposed seats shows no votes and no share rather than
 * "0 votes, 0.00%", and an Unopposed column and a note appear when any seat was unopposed.
 * @param {BrowseItem[]} partySummary
 */
function renderPartySummaryTable(partySummary) {
  const anyUnopposed = partySummary.some((party) => partyUnopposedSeats(party) > 0);
  const headers = ['Party', 'Stood', 'Seats', ...(anyUnopposed ? ['Unopposed'] : []), 'Votes', 'Share'];
  const rows = partySummary.map((party) => {
    const noPoll = partyHadNoPoll(party);
    const unopposed = partyUnopposedSeats(party);
    return [
      partyLinkHtml(party['party'] || '', party['colour'] ? `<span class="browse-badge" style="border-color:${escapeAttr(party['colour'])}">${escapeHtml(party['party'] || '')}</span>` : escapeHtml(party['party'] || ''), party),
      formatNumber(party['stood']),
      formatNumber(party['seats']),
      ...(anyUnopposed ? [unopposed ? formatNumber(unopposed) : ''] : []),
      noPoll ? '&ndash;' : partyVotesNotRecorded(party) ? '' : formatNumber(party['votes']),
      noPoll || party['share'] === undefined || party['share'] === null ? (noPoll ? '&ndash;' : '') : `${Number(party['share']).toFixed(2)}%`
    ];
  });
  return renderTablePanel('Party Summary', headers, rows, anyUnopposed
    ? { before: '<p class="browse-note">Seats returned unopposed are counted under Seats and Unopposed but add no votes: Votes and Share are of the contests that went to a poll.</p>' }
    : {});
}

/**
 * @param {unknown} value
 */
export function resultKindLabel(value) {
  return String(value || '')
    .replace(/^election-/, '')
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

/**
 * One election or constituency result without the elections index. A contest is found through
 * election-contest-parents.json and its election's contest file; an election from its detail
 * file. Returns null when neither has it, and the caller falls back to the index.
 * @param {string} id
 */
export async function loadElectionRecord(id) {
  let slug = String(id || '');
  try { slug = decodeURIComponent(slug); } catch { /* keep as is */ }
  // An election's key ("dail-eireann__2024-11-29", from an older link or the graph) is its slug
  // with "__" made "-".
  if (slug.includes('__')) slug = slugify(slug);
  try {
    // An election's detail item, or a contest's entry: /_api/elections finds the contest's
    // election itself (it replaces election-contest-parents and its 64 bucket files).
    /** @type {{ url?: string }} */
    const answered = {};
    /** @type {ApiV1ElectionsRecord & { item?: BrowseItem, parent?: Json }} */
    const record = await loadJsonRetry(electionRecordUrl(slug), answered);
    // A retired council round of several by-elections: the API answered with their list (13 Dec 2026).
    const list = listAddressOfApiUrl(answered.url);
    if (list) return { movedToList: list };
    if (!record?.item) return RECORD_NOT_FOUND;
    if (!record.parent) state.details.set(`elections:${record.item['slug'] || slug}`, { item: record.item });
    return record.item;
  } catch (error) {
    return /** @type {HttpError} */ (error).status === 404 ? RECORD_NOT_FOUND : null;
  }
}
