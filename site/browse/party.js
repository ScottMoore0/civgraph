// Browse's party pages: profile, history, leaders, bodies, charts, members, officers and sources; moved
// verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { byeElectionWord } from '../pkg/core/src/bye-election.mjs';
import { slugify } from '../pkg/core/src/format.js';
import { partyDateQualifier, partyDateValue, partyPeriodText, partyTimelineFacts } from '../pkg/core/src/party-events.mjs';
import { partyProfileUrl } from './browse-api.js';
import { state } from './context.js';
import { loadJson } from './data.js';
import { electionSlug } from './elections.js';
import { factCitations, heldHtml, officeRecordLink, personRecordLink, tenureHowHtml } from './person.js';
import { renderCollapsiblePanel, renderSimpleTable, renderTablePanel } from './tables.js';
import {
  countText, escapeAttr, formatDate, formatNumber, joinList, knownCount, normalizeArray, yearRange,
} from './util.js';
/**
 * @typedef {import('./browse-types.js').HttpError} HttpError
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 */

// ---- Party profiles (data/browse/party-profiles/<slug>.json, scripts/build/build-party-profiles.mjs) ----

/** @param {BrowseItem} item */
export async function loadPartyProfile(item) {
  const slug = item['slug'] || slugify(item['id'] || item['title']);
  const cacheKey = `party-profile:${slug}`;
  if (state.details.has(cacheKey)) return state.details.get(cacheKey);
  let profile = null;
  try {
    profile = await loadJson(partyProfileUrl(slug));
  } catch (error) {
    // A party with no profile (a one-off ballot label) keeps the plain record page.
    if (/** @type {HttpError} */ (error).status !== 404) console.warn('Party profile could not be loaded.', error);
  }
  state.details.set(cacheKey, profile);
  return profile;
}

/** @param {string} [slug] @param {string} [title] */
export function partyRecordLink(slug, title) {
  return slug
    ? `<a href="#/parties/${encodeURIComponent(slug)}" data-browse-link>${escapeHtml(title || slug)}</a>`
    : escapeHtml(title || '');
}

/** @param {string} [key] @param {string} [title] */
export function electionRecordLink(key, title) {
  return key ? `<a href="#/elections/${encodeURIComponent(electionSlug(key))}" data-browse-link>${escapeHtml(title || key)}</a>` : escapeHtml(title || '');
}

// Citations as small numbered links after a fact; the full titles are in each link's title.
/** @param {Json} citations */
export function citationLinks(citations) {
  const list = normalizeArray(citations).filter((citation) => citation?.title);
  if (!list.length) return '';
  return `<span class="browse-party-cites">${list.map((citation, index) => (citation.url
    ? `<a href="${escapeAttr(citation.url)}" title="${escapeAttr(citation.title)}" rel="noopener" target="_blank">[${index + 1}]</a>`
    : `<span title="${escapeAttr(citation.title)}">[${index + 1}]</span>`)).join('')}</span>`;
}

/** @param {Json} citations */
export function citationList(citations) {
  const list = normalizeArray(citations).filter((citation) => citation?.title);
  if (!list.length) return '';
  return `<ol class="browse-party-cite-list">${list.map((citation) => `<li>${citation.url
    ? `<a href="${escapeAttr(citation.url)}" rel="noopener" target="_blank">${escapeHtml(citation.title)}</a>`
    : escapeHtml(citation.title)}</li>`).join('')}</ol>`;
}

/** @type {Record<string, string>} */
const PARTY_SOURCE_LABELS = { registry: 'Civgraph party registry', lineage: 'cited documents', wikidata: 'Wikidata', elections: 'Civgraph election records' };

/** @param {BrowseItem} item @param {BrowseItem} profile */
export function renderPartyProfilePanels(item, profile) {
  return [
    renderPartyHistoryPanel(item, profile),
    renderPartyOfficersPanel(profile),
    renderPartyInternalContestsPanel(profile),
    renderPartyLeadersPanel(profile),
    renderPartyBodiesPanel(item, profile),
    renderPartyMembersPanel(profile),
    renderPartySourcesPanel(profile)
  ].join('');
}

/** @param {BrowseItem} item @param {BrowseItem} profile */
function partySummarySentence(item, profile) {
  const title = escapeHtml(profile['title'] || item['title']);
  const parts = [];
  // A date as far as its precision goes, with what its source records: "founded on 7 December
  // 2007 (launched)"; an end that is no dissolution is named for what it is ("voluntarily
  // deregistered on 4 September 2008").
  const inOrOn = (/** @type {BrowseItem} */ d) => (/^\d{4}(-\d{2})?$/.test(partyDateValue(d)) ? 'in' : 'on');
  const dateWords = (/** @type {BrowseItem} */ d) => escapeHtml(formatDate(partyDateValue(d)));
  const founded = profile['founded'];
  const dissolved = profile['dissolved'];
  const foundedWhat = founded ? partyDateQualifier(founded) : '';
  const endWhat = dissolved ? partyDateQualifier({ kind: dissolved['kind'] }) : '';
  if (founded?.date) parts.push(`${title} was founded ${inOrOn(founded)} ${dateWords(founded)}${foundedWhat ? ` (${escapeHtml(foundedWhat)})` : ''}${citationLinks(founded['citations'])}`);
  if (dissolved?.date && endWhat) parts.push(`${escapeHtml(endWhat)} ${inOrOn(dissolved)} ${dateWords(dissolved)}${citationLinks(dissolved['citations'])}`);
  else if (dissolved?.date) parts.push(`dissolved ${inOrOn(dissolved)} ${dateWords(dissolved)}${citationLinks(dissolved['citations'])}`);
  const bodies = normalizeArray(profile['bodies']);
  const elections = bodies.reduce((total, body) => total + (body.totals?.elections || 0), 0);
  const seats = bodies.reduce((total, body) => total + (body.totals?.seats || 0), 0);
  let lead = parts.length ? `${parts.join(' and ')}.` : '';
  if (elections) {
    lead += ` In Civgraph's records it ${parts.length ? '' : `(${title}) `}contested ${countText(elections, 'election')} for ${countText(bodies.length, 'body', 'bodies')}`
      + `${seats ? ` and won ${countText(seats, 'seat')}` : ''}.`;
  }
  return lead.trim();
}

/**
 * A party's founding, registration or end date: as far as its precision goes, what its source
 * records (partyDateQualifier), where the date comes from and its references.
 * @param {BrowseItem} d
 */
function partyDateFact(d) {
  const what = partyDateQualifier(d);
  return `${escapeHtml(formatDate(partyDateValue(d)))}${what ? ` <small>(${escapeHtml(what)})</small>` : ''}${PARTY_SOURCE_LABELS[d['source']] ? ` <small class="browse-party-source">${escapeHtml(PARTY_SOURCE_LABELS[d['source']])}</small>` : ''}${citationLinks(d['citations'])}`;
}

/**
 * The parties a party is a subsidiary of, or its own subsidiaries: each linked, with its dates and references.
 * @param {Json} list
 */
function partySubsidiaryFact(list) {
  return normalizeArray(list).map((row) => `${partyRecordLink(row.slug, row.title)} <small>${escapeHtml(partyPeriodText(row, formatDate))}</small>${citationLinks(row.citations)}`).join(', ');
}

/** @param {BrowseItem} item @param {BrowseItem} profile */
function renderPartyHistoryPanel(item, profile) {
  const relationGroups = ['predecessor', 'successor', 'related'].map((relation) => {
    const rows = normalizeArray(profile['relations']).filter((row) => row.relation === relation);
    if (!rows.length) return '';
    const label = { predecessor: 'Came from', successor: 'Became', related: 'Related' }[relation];
    return `<div class="browse-party-relations__group"><span class="browse-party-relations__label">${label}</span>${rows.map((row) => `
      <span class="browse-chip">${partyRecordLink(row.slug, row.title)}${row.label ? ` <small>(${escapeHtml(row.label)})</small>` : ''}${!row.slug && row.qid ? ` <a href="https://www.wikidata.org/wiki/${escapeAttr(row.qid)}" rel="noopener" target="_blank" aria-label="${escapeAttr(row.title)} on Wikidata"><small>Wikidata</small></a>` : ''}</span>`).join('')}</div>`;
  }).join('');
  const facts = [
    ['Founded', profile['founded']?.date ? partyDateFact(profile['founded']) : ''],
    ['Registered', profile['registered']?.date ? partyDateFact(profile['registered']) : ''],
    ['Other founding date recorded', normalizeArray(profile['otherFoundingDates']).map((row) => `${escapeHtml(formatDate(row.date))} <small class="browse-party-source">${escapeHtml(PARTY_SOURCE_LABELS[row.source] || '')}</small>${citationLinks(row.citations)}`).join('; ')],
    ['Dissolved', profile['dissolved']?.date ? partyDateFact(profile['dissolved']) : ''],
    ['Status', profile['status'] ? escapeHtml(profile['status'].charAt(0).toUpperCase() + profile['status'].slice(1)) : ''],
    ['Subsidiary of', partySubsidiaryFact(profile['subsidiaryOf'])],
    ['Subsidiaries', partySubsidiaryFact(profile['subsidiaries'])],
    ['Ideology', normalizeArray(profile['ideologies']).length ? `${profile['ideologies'].map((/** @type {BrowseItem} */ row) => escapeHtml(row['label'])).join(', ')} <small class="browse-party-source">Wikidata</small>` : ''],
    ['Political position', normalizeArray(profile['alignment']).length ? `${profile['alignment'].map((/** @type {BrowseItem} */ row) => escapeHtml(row['label'])).join(', ')} <small class="browse-party-source">Wikidata</small>` : ''],
    ['Elsewhere', [
      profile['wikidata']?.enwiki ? `<a href="https://en.wikipedia.org/wiki/${encodeURIComponent(profile['wikidata'].enwiki.replace(/ /g, '_'))}" rel="noopener" target="_blank">Wikipedia</a>` : '',
      profile['wikidata']?.qid ? `<a href="https://www.wikidata.org/wiki/${escapeAttr(profile['wikidata'].qid)}" rel="noopener" target="_blank">Wikidata ${escapeHtml(profile['wikidata'].qid)}</a>` : ''
    ].filter(Boolean).join(' · ')]
  ].filter(([, value]) => value);
  // Dated facts only (owner, 29 Nov 2026): the date, the event's label, the election or parties it
  // links and its references; no event's text, and an event that is only text is left out.
  const timeline = partyTimelineFacts(normalizeArray(profile['timeline']));
  const timelineHtml = timeline.length ? `
    <h3>Timeline</h3>
    <ol class="browse-party-timeline">
      ${timeline.map(({ event, fact }) => `
        <li class="browse-party-timeline__item browse-party-timeline__item--${escapeAttr(event.kind || '')}">
          <time datetime="${escapeAttr(partyDateValue(event))}">${escapeHtml(formatDate(partyDateValue(event)))}</time>
          <div>
            <p>${escapeHtml(fact.label)}${fact.election ? `: ${electionRecordLink(fact.election.key, fact.election.title)}` : ''}${citationLinks(event.citations)}</p>
            ${fact.name ? `<p class="browse-party-timeline__related">${escapeHtml(fact.name.from ? `${fact.name.from} → ${fact.name.to}` : fact.name.to)}</p>` : ''}
            ${fact.related.length ? `<p class="browse-party-timeline__related">${fact.related.map((row) => partyRecordLink(row.slug, row.title)).join(' · ')}</p>` : ''}
          </div>
        </li>`).join('')}
    </ol>` : '';
  const summary = partySummarySentence(item, profile);
  if (!facts.length && !timeline.length && !relationGroups && !summary) return '';
  return `
    <section class="browse-detail__panel browse-party-profile">
      <h2>Party history</h2>
      <div class="browse-detail__body">
      ${summary ? `<p class="browse-party-lead">${summary}</p>` : ''}
      ${facts.length ? `<dl class="browse-party-facts">${facts.map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${value}</dd></div>`).join('')}</dl>` : ''}
      ${relationGroups ? `<div class="browse-party-relations">${relationGroups}</div>` : ''}
      ${timelineHtml}
      </div>
    </section>
  `;
}

/** @param {BrowseItem} profile */
function renderPartyLeadersPanel(profile) {
  const leaders = normalizeArray(profile['leaders']);
  if (!leaders.length) return '';
  const offices = [...new Set(leaders.map((row) => row.office).filter(Boolean))];
  const rows = leaders.map((row) => [
    // The leader's Civgraph person record where one carries their Wikidata id (the party-profiles
    // build matches them), with the Wikidata item beside it (Browse review C10).
    row.personSlug
      ? `${personRecordLink(row.personSlug, row.name)}${row.qid ? ` <small class="browse-muted">(<a href="https://www.wikidata.org/wiki/${escapeAttr(row.qid)}" rel="noopener" target="_blank">Wikidata</a>)</small>` : ''}`
      : row.qid ? `<a href="https://www.wikidata.org/wiki/${escapeAttr(row.qid)}" rel="noopener" target="_blank">${escapeHtml(row.name)}</a>` : escapeHtml(row.name),
    row.start ? escapeHtml(formatDate(row.start)) : '<span class="browse-muted">not recorded</span>',
    row.end ? escapeHtml(formatDate(row.end)) : (row.start ? '' : '<span class="browse-muted">not recorded</span>'),
    ...(offices.length > 1 ? [escapeHtml(row.office || '')] : [])
  ]);
  const office = offices.length === 1 ? offices[0] : 'the party\'s leading office';
  return `
    <section class="browse-detail__panel">
      <h2>${normalizeArray(profile['officers']).length ? 'Leaders recorded on Wikidata' : 'Leaders'}</h2>
      <p class="browse-panel-note browse-detail__body">Holders of ${escapeHtml(office)} as Wikidata records them (CC0, retrieved ${escapeHtml(formatDate(profile['leadersSource']?.retrieved))})${profile['leadersSource']?.offices?.[0]?.qid ? `: <a href="https://www.wikidata.org/wiki/${escapeAttr(profile['leadersSource'].offices[0].qid)}" rel="noopener" target="_blank">${escapeHtml(profile['leadersSource'].offices[0].qid)}</a>` : ''}. The list can be incomplete; a blank end date is a term still running or not recorded.</p>
      <div class="browse-table-wrap" tabindex="0" role="region" aria-label="Leaders">
        <table class="browse-table">
          <thead><tr><th scope="col">Leader</th><th scope="col">From</th><th scope="col">To</th>${offices.length > 1 ? '<th scope="col">Office</th>' : ''}</tr></thead>
          <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
        </table>
      </div>
    </section>
  `;
}

/** @param {BrowseItem} item @param {BrowseItem} profile */
function renderPartyBodiesPanel(item, profile) {
  const bodies = normalizeArray(profile['bodies']);
  if (!bodies.length) return '';
  const colour = /^#[0-9a-f]{3,8}$/i.test(item['colour'] || '') ? item['colour'] : 'var(--color-primary)';
  return `
    <section class="browse-detail__panel browse-party-bodies">
      <h2>Seats and votes by body</h2>
      <div class="browse-detail__body">
      <p class="browse-panel-note">General elections are charted; bye-elections are listed in the tables. Share is of the valid poll (first preferences under PR) in the elections Civgraph holds.</p>
      ${bodies.map((body) => renderPartyBody(body, colour, profile['title'] || item['title'])).join('')}
      </div>
    </section>
  `;
}

/** @param {BrowseItem} body @param {string} colour @param {string} partyTitle */
function renderPartyBody(body, colour, partyTitle) {
  const totals = body['totals'] || {};
  const series = normalizeArray(body['series']);
  const withShare = series.filter((point) => Number.isFinite(Number(point.share)));
  const charts = series.length >= 2 ? `
    <div class="browse-party-charts">
      ${series.some((point) => Number(point.seats) > 0) ? renderPartyBarChart(series, colour, `Seats won by ${partyTitle}, ${body['label']}`) : ''}
      ${withShare.length >= 2 ? renderPartyLineChart(withShare, colour, `Vote share of ${partyTitle}, ${body['label']}`) : ''}
    </div>` : '';
  const elections = normalizeArray(body['elections']);
  const anyContests = elections.some((row) => row.contests);
  const anyShare = elections.some((row) => row.share !== undefined);
  const headers = ['Date', 'Election', ...(anyContests ? ['Contests'] : []), 'Candidates', 'Seats', 'Votes', ...(anyShare ? ['Share'] : [])];
  const rows = [...elections].reverse().map((row) => [
    escapeHtml(formatDate(row.date)),
    `${electionRecordLink(row.key, row.title)}${row.kind === 'by-election' && !/bye?-election/i.test(row.title || '') ? ` <small>(${byeElectionWord(row.key)})</small>` : ''}`,
    ...(anyContests ? [knownCount(row.contests, false)] : []),
    knownCount(row.candidates, Number(row.seats) > 0),
    `${knownCount(row.seats, false)}${row.seatsTotal && row.kind !== 'by-election' ? ` <small class="browse-muted">of ${formatNumber(row.seatsTotal)}</small>` : ''}`,
    knownCount(row.votes, true),
    ...(anyShare ? [row.share !== undefined ? `${Number(row.share).toFixed(1)}%` : '–'] : [])
  ]);
  const totalsText = [
    countText(totals.elections || elections.length, 'election'),
    totals.candidates ? countText(totals.candidates, 'candidacy', 'candidacies') : '',
    `${formatNumber(totals.seats || 0)} ${Number(totals.seats) === 1 ? 'seat' : 'seats'} won`
  ].filter(Boolean).join(' · ');
  return `
    <section class="browse-party-body">
      <h3>${escapeHtml(body['label'])}</h3>
      <p class="browse-party-body__totals">${escapeHtml(totalsText)}</p>
      ${body['note'] ? `<p class="browse-panel-note">${escapeHtml(body['note'])}</p>` : ''}
      ${charts}
      <details class="browse-collapsible browse-party-body__table"${elections.length <= 6 ? ' open' : ''}>
        <summary><span>Elections</span><small>${escapeHtml(countText(elections.length, 'row'))}</small></summary>
        <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(`${body['label']}: elections`)}">
          <table class="browse-table browse-table--compact">
            <thead><tr>${headers.map((header) => `<th scope="col">${escapeHtml(header)}</th>`).join('')}</tr></thead>
            <tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>
      </details>
    </section>
  `;
}

// One measure per chart (seats; share): two small charts on the same time axis, never one
// chart with two y-scales. Marks wear the party's colour; text stays in the text tokens.
const PARTY_CHART = { width: 320, height: 150, left: 34, right: 40, top: 14, bottom: 22 };

/** @param {BrowseItem[]} series */
function partyChartFrame(series) {
  const times = series.map((point) => Date.parse(`${String(point['date']).slice(0, 10)}T00:00:00Z`));
  const min = Math.min(...times);
  const max = Math.max(...times);
  const span = Math.max(max - min, 1);
  const plotWidth = PARTY_CHART.width - PARTY_CHART.left - PARTY_CHART.right;
  const x = (/** @type {number} */ index) => PARTY_CHART.left + ((/** @type {number} */ (times[index]) - min) / span) * plotWidth;
  const firstYear = new Date(min).getUTCFullYear();
  const lastYear = new Date(max).getUTCFullYear();
  return { x, firstYear, lastYear, plotWidth, times };
}

/** @param {number} value */
function niceMax(value) {
  if (value <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const steps = [1, 2, 2.5, 5, 10];
  // 10 * magnitude > value, so a step is always found.
  const unit = Number(steps.find((step) => step * magnitude >= value)) * magnitude;
  return unit;
}

/** @param {number} maxValue @param {(value: number) => string} format @param {ReturnType<typeof partyChartFrame>} frame */
function partyChartAxes(maxValue, format, frame) {
  const plotBottom = PARTY_CHART.height - PARTY_CHART.bottom;
  const plotHeight = plotBottom - PARTY_CHART.top;
  // A midline only where it falls on a value worth printing (no "1, 1, 0" seat axis).
  const ticks = Number.isInteger(maxValue / 2) || maxValue >= 10 ? [0, maxValue / 2, maxValue] : [0, maxValue];
  const grid = ticks.map((tick) => {
    const y = plotBottom - (tick / maxValue) * plotHeight;
    return `<line class="browse-chart__grid" x1="${PARTY_CHART.left}" x2="${PARTY_CHART.width - PARTY_CHART.right}" y1="${y}" y2="${y}"></line>
      <text class="browse-chart__tick" x="${PARTY_CHART.left - 4}" y="${y + 3}" text-anchor="end">${escapeHtml(format(tick))}</text>`;
  }).join('');
  const years = frame.firstYear === frame.lastYear ? [frame.firstYear] : [frame.firstYear, frame.lastYear];
  const xLabels = years.map((year, index) => `<text class="browse-chart__tick" x="${index === 0 ? PARTY_CHART.left : PARTY_CHART.width - PARTY_CHART.right}" y="${PARTY_CHART.height - 6}" text-anchor="${index === 0 ? 'start' : 'end'}">${year}</text>`).join('');
  return { grid, xLabels, plotBottom, plotHeight };
}

/** @param {BrowseItem[]} series @param {string} colour @param {string} label */
function renderPartyBarChart(series, colour, label) {
  const frame = partyChartFrame(series);
  const maxSeats = niceMax(Math.max(...series.map((point) => Number(point['seats']) || 0)));
  const { grid, xLabels, plotBottom, plotHeight } = partyChartAxes(maxSeats, (value) => formatNumber(Math.round(value)), frame);
  // Bars as wide as the closest pair of elections allows, less a 2px gap, within 3-14px.
  const xs = series.map((_point, index) => frame.x(index));
  const closest = xs.slice(1).reduce((gap, value, index) => Math.min(gap, value - /** @type {number} */ (xs[index])), frame.plotWidth);
  const barWidth = Math.max(3, Math.min(14, closest - 2));
  const bars = series.map((point, index) => {
    const seats = Number(point['seats']) || 0;
    const height = (seats / maxSeats) * plotHeight;
    const cx = Math.min(Math.max(/** @type {number} */ (xs[index]), PARTY_CHART.left + barWidth / 2), PARTY_CHART.width - PARTY_CHART.right - barWidth / 2);
    const x0 = cx - barWidth / 2;
    const radius = Math.min(4, barWidth / 2, height);
    const path = height > 0
      ? `M${x0},${plotBottom}V${plotBottom - height + radius}Q${x0},${plotBottom - height} ${x0 + radius},${plotBottom - height}H${x0 + barWidth - radius}Q${x0 + barWidth},${plotBottom - height} ${x0 + barWidth},${plotBottom - height + radius}V${plotBottom}Z`
      : '';
    const tip = `${formatDate(point['date'])}: ${formatNumber(seats)} ${seats === 1 ? 'seat' : 'seats'}${point['candidates'] ? ` from ${formatNumber(point['candidates'])} candidates` : ''}`;
    return `<g class="browse-chart__mark">
      ${path ? `<path d="${path}" fill="${escapeAttr(colour)}"></path>` : `<line x1="${x0}" x2="${x0 + barWidth}" y1="${plotBottom - 0.5}" y2="${plotBottom - 0.5}" stroke="${escapeAttr(colour)}" stroke-width="1"></line>`}
      <rect class="browse-chart__hit" x="${cx - Math.max(barWidth, 10) / 2}" y="${PARTY_CHART.top}" width="${Math.max(barWidth, 10)}" height="${plotHeight}"><title>${escapeHtml(tip)}</title></rect>
    </g>`;
  }).join('');
  const peak = series.reduce((best, point) => ((Number(point['seats']) || 0) > (Number(best['seats']) || 0) ? point : best), /** @type {BrowseItem} */ (series[0]));
  return `
    <figure class="browse-chart">
      <figcaption>Seats won</figcaption>
      <svg viewBox="0 0 ${PARTY_CHART.width} ${PARTY_CHART.height}" role="img" aria-label="${escapeAttr(`${label}: ${series.length} general elections, ${frame.firstYear} to ${frame.lastYear}; most seats ${formatNumber(peak['seats'] || 0)} (${formatDate(peak['date'])}). The table below lists every figure.`)}">
        ${grid}${bars}${xLabels}
      </svg>
    </figure>
  `;
}

/** @param {BrowseItem[]} series @param {string} colour @param {string} label */
function renderPartyLineChart(series, colour, label) {
  const frame = partyChartFrame(series);
  const maxShare = Math.min(100, niceMax(Math.max(...series.map((point) => Number(point['share']) || 0))));
  const { grid, xLabels, plotBottom, plotHeight } = partyChartAxes(maxShare, (value) => `${Number(value.toFixed(1))}%`, frame);
  const points = series.map((point, index) => ({ x: frame.x(index), y: plotBottom - ((Number(point['share']) || 0) / maxShare) * plotHeight, point }));
  const line = points.map((p, index) => `${index ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('');
  const marks = points.map(({ x, y, point }) => `<g class="browse-chart__mark">
      <circle class="browse-chart__dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.5" fill="${escapeAttr(colour)}"></circle>
      <circle class="browse-chart__hit" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="9"><title>${escapeHtml(`${formatDate(point['date'])}: ${Number(point['share']).toFixed(1)}%${point['votes'] ? ` (${formatNumber(point['votes'])} votes)` : ''}`)}</title></circle>
    </g>`).join('');
  const last = /** @type {(typeof points)[number]} */ (points[points.length - 1]);
  return `
    <figure class="browse-chart">
      <figcaption>Share of the vote</figcaption>
      <svg viewBox="0 0 ${PARTY_CHART.width} ${PARTY_CHART.height}" role="img" aria-label="${escapeAttr(`${label}: from ${Number(/** @type {BrowseItem} */ (series[0])['share']).toFixed(1)}% in ${frame.firstYear} to ${Number(last.point['share']).toFixed(1)}% in ${frame.lastYear}. The table below lists every figure.`)}">
        ${grid}
        <path class="browse-chart__line" d="${line}" stroke="${escapeAttr(colour)}"></path>
        ${marks}
        <text class="browse-chart__label" x="${(last.x + 7).toFixed(1)}" y="${(last.y + 3.5).toFixed(1)}" text-anchor="start">${escapeHtml(`${Number(last.point['share']).toFixed(1)}%`)}</text>
        ${xLabels}
      </svg>
    </figure>
  `;
}

/** @param {BrowseItem} profile */
function renderPartyMembersPanel(profile) {
  const members = normalizeArray(profile['notableMembers']);
  if (!members.length) return '';
  return renderTablePanel('Most-elected members', ['Member', 'Times elected', 'Contests', 'Years', 'Elected to'], members.map((row) => [
    `<a href="#/persons/${encodeURIComponent(row.slug)}" data-browse-link>${escapeHtml(row.name || row.slug)}</a>`,
    formatNumber(row.elected),
    formatNumber(row.contests),
    escapeHtml(yearRange(row.firstYear, row.lastYear)),
    escapeHtml(joinList(row.bodies))
  ]));
}

// ---- Types for the second half of this file (renderPartySourcesPanel .. escapeRegExp) ----

/**
 * @param {BrowseItem} profile
 */
function renderPartySourcesPanel(profile) {
  const sources = normalizeArray(profile['sources']);
  // the documents of the events the timeline shows (partyTimelineFacts)
  const eventCitations = partyTimelineFacts(normalizeArray(profile['timeline'])).flatMap(({ event }) => normalizeArray(event.citations).map((citation) => ({ ...citation, date: event.date })));
  const seen = new Set();
  const documents = eventCitations.filter((citation) => {
    const key = citation.url || citation.title;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!sources.length && !documents.length) return '';
  const body = `
    <div class="browse-party-sources">
      ${sources.length ? `<ul>${sources.map((source) => `<li>${source.url ? `<a href="${escapeAttr(source.url)}" rel="noopener" target="_blank">${escapeHtml(source.title)}</a>` : escapeHtml(source.title)}${source.use ? `: <span class="browse-muted">${escapeHtml(source.use)}</span>` : ''}</li>`).join('')}</ul>` : ''}
      ${documents.length ? `<h3>Documents cited</h3>${citationList(documents)}` : ''}
    </div>`;
  return renderCollapsiblePanel('Sources for this profile', body, countText(sources.length + documents.length, 'source'), { className: 'browse-detail__panel--supporting' });
}

/**
 * @param {BrowseItem} profile
 */
function renderPartyOfficersPanel(profile) {
  const rows = normalizeArray(profile['officers']);
  if (!rows.length) return '';
  return renderSimpleTable('Leaders and officers', ['Office', 'Holder', 'Held', 'Began / ended', 'Source'], rows, (row) => [
    officeRecordLink(row['officeSlug'], row['office']),
    personRecordLink(row['personSlug'], row['name']),
    heldHtml(row),
    tenureHowHtml(row),
    factCitations(row['citations'])
  ], { before: '<p class="browse-panel-note browse-detail__body">Who held the party\'s offices, from published sources, each cited. The list can be incomplete.</p>' });
}

/**
 * @param {BrowseItem} profile
 */
function renderPartyInternalContestsPanel(profile) {
  const contests = normalizeArray(profile['internalContests']);
  if (!contests.length) return '';
  const body = contests.map((contest) => `
    <div class="browse-party-body">
      <h3>${electionRecordLink(contest.key, contest.title)}</h3>
      ${normalizeArray(contest.ballots).map((ballot) => `
        <div class="browse-table-wrap" tabindex="0" role="region" aria-label="${escapeAttr(`${contest.title}: ${ballot.name}`)}">
          <table class="browse-table">
            <caption>${escapeHtml(ballot.name)}</caption>
            <thead><tr><th scope="col">Candidate</th><th scope="col">Votes</th><th scope="col">Result</th></tr></thead>
            <tbody>${normalizeArray(ballot.candidates).map((candidate) => `<tr>
              <td>${personRecordLink(candidate.personSlug, candidate.name)}</td>
              <td>${candidate.votes !== undefined && candidate.votes !== null ? formatNumber(candidate.votes) : '<span class="browse-muted">not recorded</span>'}</td>
              <td>${candidate.elected ? 'Elected' : ''}</td>
            </tr>`).join('')}</tbody>
          </table>
        </div>`).join('')}
    </div>`).join('');
  return `
    <section class="browse-detail__panel">
      <h2>Internal contests</h2>
      <div class="browse-detail__body">
        <p class="browse-panel-note">Leadership and nomination contests decided by the party's own members or representatives. Each opens as an election with its results and sources.</p>
        ${body}
      </div>
    </section>`;
}
