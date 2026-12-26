/**
 * The Trends tab (seam E7): the elections of the same family and jurisdiction, their party
 * summaries, and the chart.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager. Moved there verbatim (R8b).
 */
import { ELECTION_CACHE_LIMITS, mapWithConcurrency, rememberLimitedCache, sharedLoad } from './cache.mjs';
import { fetchTrendBundle } from './transport.mjs';
import { buildPartySummary } from '../../../core/src/election-domain.mjs';
import { numberOrZero } from './results-model.mjs';
import { resultAreaKeys, sharedAreaKeys } from './area-join.mjs';
import { normalizeName } from './result-match.mjs';
import { escapeHtml, formatElectionDate, shortElectionBody } from './pane-format.mjs';
import { buildTrendChartModel, mountTrendChart } from '../election-trend-chart.mjs';
import { partyAbbreviation } from '../../../core/src/party-names.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').ElectionEntry} ElectionEntry */
/** @typedef {import('../../app/election-manager.js').ElectionResult} ElectionResult */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */
/** @typedef {import('../../app/election-manager.js').TrendPoint} TrendPoint */
/** @typedef {import('../../app/election-manager.js').TrendRow} TrendRow */
/** @typedef {import('../../app/election-manager.js').TrendSummary} TrendSummary */

/** @param {Partial<ElectionEntry>} [entry] */
function electionTrendFamily(entry = {}) {
  const body = normalizeName(entry.body || entry.displayTitle || '');
  const group = normalizeName(entry.bodyGroup || '');
  const provider = normalizeName(entry.displayProvider || '');
  if (group === 'local-government' || /local government|local election/.test(body) || /local government/.test(provider)) return 'local elections';
  if (/house of commons|westminster|uk parliament/.test(body)) return 'UK general elections in Northern Ireland';
  if (/dail|dail eireann|dáil|irish general/.test(body)) return 'Irish general elections';
  if (/assembly|forum|constitutional convention|parliament of northern ireland/.test(body)) return 'devolved elections';
  if (/european/.test(body) && (/ireland|republic/.test(body) || /republic/.test(provider))) return 'European elections in the Republic of Ireland';
  if (/european/.test(body)) return 'European elections in Northern Ireland';
  if (/president/.test(body)) return 'Irish presidential elections';
  return group || body || 'elections';
}

/** @param {Partial<ElectionEntry>} [entry] */
function electionTrendJurisdiction(entry = {}) {
  const body = normalizeName(entry.body || entry.displayTitle || '');
  const group = normalizeName(entry.bodyGroup || '');
  const provider = normalizeName(`${entry.displayProvider || ''} ${entry['provider'] || ''} ${entry.region || ''} ${entry.jurisdiction || ''}`);
  const haystack = `${body} ${group} ${provider}`;
  const constituencyNames = (Array.isArray(entry.constituencies) ? entry.constituencies : [])
    .map((value) => normalizeName(value))
    .filter(Boolean);

  if (/northern ireland/.test(haystack)) return 'Northern Ireland';
  if (/house of commons|westminster|uk parliament|assembly|forum|constitutional convention|parliament of northern ireland/.test(haystack)) {
    return 'Northern Ireland';
  }
  if (constituencyNames.length && constituencyNames.every((value) => value === 'northern ireland')) return 'Northern Ireland';

  if (/republic of ireland|irish general|dail|dail eireann|dÃ¡il|president of ireland|irish presidential/.test(haystack)) {
    return 'Republic of Ireland';
  }
  if (/european/.test(body)) {
    if (/northern ireland/.test(haystack)) return 'Northern Ireland';
    if (/\bireland\b/.test(body) || /republic/.test(haystack) || /ireland national/.test(haystack)) return 'Republic of Ireland';
    return 'Northern Ireland';
  }
  if (group === 'local-government' || /local election|local government/.test(haystack)) {
    if (/local government districts|districts|northern/.test(haystack)) return 'Northern Ireland';
    if (/local authorities|republic/.test(haystack)) return 'Republic of Ireland';
  }
  if (/referendum/.test(body) && /ireland/.test(haystack)) return 'Republic of Ireland';
  return null;
}

export class TrendsMethods {
  /**
   * @param {ElectionEntry | null | undefined} entry
   * @returns {Promise<TrendSummary | null | undefined>}
   * @this {ElectionManager}
   */
  async loadTrendSummary(entry) {
    if (!entry?.key || !entry.resultUrl) return null;
    if (this.trendSummaryCache.has(entry.key)) return this.trendSummaryCache.get(entry.key);
    return sharedLoad(this.trendSummaryPromiseCache, entry.key, async () => {
      let bundle = null;
      if (this.activeEntry?.key === entry.key && this.activeBundle) {
        bundle = this.activeBundle;
      } else if (this.bundleCache.has(entry.key)) {
        bundle = this.bundleCache.get(entry.key);
      } else {
        bundle = await fetchTrendBundle(entry);
      }
      const summary = this.buildTrendSummary(entry, bundle);
      rememberLimitedCache(this.trendSummaryCache, entry.key, summary, ELECTION_CACHE_LIMITS.trendSummaries);
      return summary;
    });
  }

  /**
   * @param {ElectionEntry} entry
   * @param {ElectionEntry | null | undefined} bundle
   * @returns {TrendSummary}
   * @this {ElectionManager}
   */
  buildTrendSummary(entry, bundle) {
    const results = Array.isArray(bundle?.results) ? bundle.results : [];
    /** @param {ElectionResult[] | null | undefined} resultSet */
    const rowsForResults = (resultSet) => buildPartySummary(resultSet || [])
      .filter((row) => numberOrZero(row.votes) > 0 || numberOrZero(row.seats) > 0)
      .map((row) => ({
        party: row.party,
        share: Number.isFinite(Number(row.share)) ? Number(row.share) : 0,
        votes: numberOrZero(row.votes),
        seats: numberOrZero(row.seats),
        colour: this.mainPanePartyColour(row.party, row.colour),
        entry
      }));
    /** @type {Map<string, TrendRow[]>} */
    const resultRowsByKey = new Map();
    /** @type {Map<string, Array<BundleResult | TrendRow>>} */
    const localRowsByKey = new Map();
    const shared = sharedAreaKeys(results, normalizeName);
    for (const result of results) {
      const rows = rowsForResults([result]);
      // An area is followed by its own name within its council (area-join.mjs): Victoria in
      // Belfast is not Victoria in Newtownards, nor the first area of County Down.
      for (const key of resultAreaKeys(result, normalizeName, shared)) {
        if (!resultRowsByKey.has(key)) resultRowsByKey.set(key, rows);
      }
      const localBody = normalizeName(result.localBody || result['council'] || '');
      if (localBody) {
        const existing = localRowsByKey.get(localBody) || [];
        existing.push(result);
        localRowsByKey.set(localBody, existing);
      }
    }
    for (const [key, resultSet] of localRowsByKey.entries()) {
      // Still results here: the loop above put only results in.
      localRowsByKey.set(key, rowsForResults(/** @type {BundleResult[]} */ (resultSet)));
    }
    return {
      entry,
      overallRows: rowsForResults(results),
      resultRowsByKey,
      // Every value is a row list now (the loop above replaced each body's results).
      localRowsByKey: /** @type {Map<string, TrendRow[]>} */ (localRowsByKey)
    };
  }

  /**
   * @param {BundleResult | null} [selectedResult]
   * @this {ElectionManager}
   */
  renderTrendsPanel(selectedResult = null) {
    const area = selectedResult?.constituency || selectedResult?.localBody || '';
    const title = area ? `Party vote share in ${area}` : 'Party vote share';
    const family = electionTrendFamily(this.activeEntry || this.activeBundle || {});
    const jurisdiction = electionTrendJurisdiction(this.activeEntry || this.activeBundle || {});
    const familyText = family || 'comparable elections';
    const place = jurisdiction === 'Republic of Ireland' ? 'the Republic of Ireland' : jurisdiction;
    const scopeText = place && !familyText.toLowerCase().includes(String(jurisdiction).toLowerCase())
      ? `Share of the vote at ${familyText} in ${place}.`
      : `Share of the vote at ${familyText}.`;
    return `
      <section class="test2-election-trends" aria-label="${escapeHtml(title)}">
        <div class="test2-election-trends__header">
          <div>
            <h3>${escapeHtml(title)}</h3>
            <p>${escapeHtml(scopeText)}</p>
          </div>
          <label class="test2-election-trends__scope">
            <input id="test2ElectionTrendsScope" type="checkbox">
            <span>Include all election types</span>
          </label>
        </div>
        <div id="test2ElectionTrendsChart" class="test2-election-trends__chart" aria-busy="true">
          <p class="test2-election-trends__loading">Loading trend data...</p>
        </div>
      </section>
    `;
  }

  /**
   * @param {BundleResult | null} [selectedResult]
   * @param {boolean} [includeAllTypes]
   * @this {ElectionManager}
   */
  async hydrateTrendsPanel(selectedResult = null, includeAllTypes = false) {
    const chart = document.getElementById('test2ElectionTrendsChart');
    if (!chart || !this.activeEntry) return;
    const selectedKeys = new Set(selectedResult ? resultAreaKeys(selectedResult, normalizeName, sharedAreaKeys(this.activeBundle?.results || [], normalizeName)) : []);
    const selectedLocalBody = normalizeName(selectedResult?.localBody || selectedResult?.['council'] || '');
    const activeFamily = electionTrendFamily(this.activeEntry);
    const activeJurisdiction = electionTrendJurisdiction(this.activeEntry);
    const selectedKeyLabel = selectedKeys.size ? [...selectedKeys].sort().join('|') : selectedLocalBody || 'overall';
    const renderCacheKey = [
      this.activeEntry.key || `${this.activeEntry.body}|${this.activeEntry.date}`,
      includeAllTypes ? 'all' : activeFamily,
      activeJurisdiction || 'anywhere',
      selectedKeyLabel
    ].join('::');
    if (this.trendRenderCache.has(renderCacheKey)) {
      const cached = /** @type {{ points: TrendRow[], comparableCount: number }} */ (this.trendRenderCache.get(renderCacheKey));
      this.renderTrendChart(chart, cached.points, selectedResult, includeAllTypes, cached.comparableCount);
      return;
    }
    chart.dataset['trendRequestKey'] = renderCacheKey;
    chart.setAttribute('aria-busy', 'true');
    chart.innerHTML = '<p class="test2-election-trends__loading">Loading trend data...</p>';
    const entries = (this.catalogue?.elections || [])
      .filter((entry) => (entry?.loadable || entry?.resultsOnly) && entry.resultUrl && normalizeName(entry.contestType || 'election') === 'election')
      .filter((entry) => {
        const entryJurisdiction = electionTrendJurisdiction(entry);
        if (activeJurisdiction && entryJurisdiction && entryJurisdiction !== activeJurisdiction) return false;
        if (includeAllTypes && activeJurisdiction && !entryJurisdiction) return false;
        // A by-election is not a comparable contest.
        //
        // electionTrendFamily reads the BODY, so a Dáil by-election is classified as an
        // "Irish general elections" contest and was plotted alongside them. The chart
        // said "Showing comparable Irish general elections contests" while charting
        // Labour at 30.66% in the 2021 Dáil, which is a single-seat by-election in one
        // constituency, against a national share. One seat and a whole country are not
        // the same measurement and the line joining them means nothing.
        //
        // The toggle already offers everything for this geography; this is what "by
        // default" in the caption was always supposed to mean.
        if (!includeAllTypes && entry.isByElection) return false;
        return includeAllTypes || electionTrendFamily(entry) === activeFamily;
      })
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    /** @type {TrendRow[]} */
    const points = [];
    const summaries = await mapWithConcurrency(entries.slice(-80), 6, async (entry) => {
      try {
        return await this.loadTrendSummary(entry);
      } catch {
        return null;
      }
    });
    for (const summary of summaries) {
      if (!summary) continue;
      let rows = summary.overallRows || [];
      if (selectedKeys.size) {
        rows = [];
        for (const key of selectedKeys) {
          // has() said so, here and below.
          if (summary.resultRowsByKey.has(key)) {
            rows = /** @type {TrendRow[]} */ (summary.resultRowsByKey.get(key));
            break;
          }
        }
        if (!rows.length && selectedLocalBody && summary.localRowsByKey.has(selectedLocalBody)) {
          rows = /** @type {TrendRow[]} */ (summary.localRowsByKey.get(selectedLocalBody));
        }
      } else if (selectedLocalBody && summary.localRowsByKey.has(selectedLocalBody)) {
        rows = /** @type {TrendRow[]} */ (summary.localRowsByKey.get(selectedLocalBody));
      }
      for (const row of rows) points.push(row);
    }
    rememberLimitedCache(this.trendRenderCache, renderCacheKey, { points, comparableCount: entries.length }, ELECTION_CACHE_LIMITS.trendRenders);
    if (chart.dataset['trendRequestKey'] === renderCacheKey) {
      this.renderTrendChart(chart, points, selectedResult, includeAllTypes, entries.length);
    }
  }

  /**
   * Mount the trends chart into its container. The drawing itself lives in
   * packages/map/src/election-trend-chart.mjs; this method only decides the caption text and the notes
   * that explain the data, then hands over the points.
   * @param {HTMLElement} chart
   * @param {TrendPoint[]} [points]
   * @param {BundleResult | null} [selectedResult]
   * @param {boolean} [includeAllTypes]
   * @param {number} [comparableCount]
   * @this {ElectionManager}
   */
  renderTrendChart(chart, points = [], selectedResult = null, includeAllTypes = false, comparableCount = 0) {
    this.trendChart?.destroy();
    this.trendChart = null;
    chart.removeAttribute('aria-busy');
    if (!points.length) {
      chart.innerHTML = '<p class="election-no-data">No trend data is available for this selection.</p>';
      return;
    }
    const model = buildTrendChartModel(points, {
      abbreviate: (party) => partyAbbreviation(party),
      bodyLabel: (entry) => shortElectionBody(entry.body || entry['displayProvider'] || entry['displayTitle'] || '')
    });
    // Why a constituency series can be short, said out loud.
    //
    // A point is matched to a constituency by NAME, and constituencies are renamed and
    // redrawn. Donegal returns three points -- 2016, 2020, 2024 -- because before that it
    // was Donegal North-East and Donegal South-West, which share no name with it and
    // nothing links them. The line is correct for the name and looks like a bug.
    //
    // Joining them needs a constituency-successor registry, the way people needed a person
    // registry, and that does not exist yet. Until it does, a chart that explains its own
    // gap is far better than one that appears broken.
    const selectionName = selectedResult ? (selectedResult.constituency || selectedResult.featureName || '') : '';
    const notes = [];
    notes.push(includeAllTypes
      ? 'All election types available for this geography. A line is dotted across elections where the party has no comparable result.'
      : 'Current election family only; bye-elections are excluded. A line is dotted across elections where the party has no comparable result.');
    if (model.totalSeries > model.series.length) {
      notes.push(`The ${model.series.length} largest parties at the most recent election are shown; ${model.totalSeries - model.series.length} others are not drawn.`);
    }
    if (selectionName && comparableCount > model.elections.length + 1) {
      // One literal, so the note is one pattern (data/i18n/strings/patterns.txt).
      notes.push(`Showing ${model.elections.length} of ${comparableCount} comparable elections. ${selectionName} appears under this name in those elections only; constituencies are renamed and redrawn, and a predecessor under a different name is not yet linked to it.`);
    }
    const footnotes = `<div class="test2-election-trends__notes">${notes.map((note) => `<p class="test2-election-trends__note">${escapeHtml(note)}</p>`).join('')}</div>`;
    const geography = selectedResult?.constituency || selectedResult?.localBody || 'overall results';
    // Fit the drawing to the pane. The lower pane is short by default and the reader can drag
    // it taller; the chart follows, between a floor that keeps the grid legible and a ceiling
    // that stops it sprawling.
    const paneContent = chart.closest('.election-pane__content');
    /** @param {number} width */
    const chartHeight = (width) => {
      const chrome = 150; // Title, caption, key and footnotes above and below the drawing.
      const available = paneContent ? paneContent.clientHeight - chrome : 0;
      const ceiling = width < 560 ? 216 : width >= 900 ? 320 : 256;
      return Math.max(200, Math.min(ceiling, available || ceiling));
    };
    this.trendChart = mountTrendChart(chart, model, {
      ariaLabel: `Party vote share over time for ${geography}`,
      formatDate: formatElectionDate,
      footnotes,
      height: chartHeight,
      // Outside the pane (null) the chart fits nothing, as for no element at all.
      fitTo: /** @type {Element | undefined} */ (paneContent)
    });
  }
}
