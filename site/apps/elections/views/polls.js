/**
 * Polls and projections (/elections/polls/?j=ie-dail|ni-assembly&swing=proportional|uniform), owner
 * decision O-C, 29 Nov 2026: built, not public. The server answers 404 for the page and its data
 * unless CIVGRAPH_ELECTIONS_POLLS is on, and the app then shows "Not found"; no tab links here.
 *
 * Every published poll since the last election with its citations (figures only where the
 * pollster's terms allow), the polling average with its 90% interval and its method, the average
 * over time, and the seats the average would give: each contest of the last election counted
 * again by the tested transfer model (lib/polls.js, core poll-average and seat-projection), with
 * the range of many simulations and the model's back-test beside it.
 */
import { electionBundle, electionDetail, electionIndex, must, previewPolls } from '../lib/api.js';
import { candidacyRows } from '../lib/candidacies.js';
import { parliamentArc, seatBar, trendLines } from '../lib/charts.js';
import { chartData } from '../lib/chart-data.js';
import { chartTakeawayHtml, shareTakeaway } from '../lib/chart-takeaway.js';
import { esc, fmtDate, fmtDelta, fmtInt, fmtPct } from '../lib/format.js';
import { partyChip, partyColour } from '../lib/party.js';
import { POLLS } from '../config.js';
import { PROJECTION_RUN, POLL_SWING } from '../state-machines.js';
import {
  FIGURES_FROM_WORDS, POLL_WORDS, TERMS_WORDS, averageInput, byGroup, fillWords, latestDay, methodSentences, projectionContests,
  seatsWon, trendSeries,
} from '../lib/polls.js';
import { OTHERS, POLL_AVERAGE_DEFAULTS, averageSeries, pollAverage } from '../../../pkg/core/src/poll-average.mjs';
import { SIMULATION_DEFAULTS, seatRuns, simulationSetup, summariseRuns } from '../../../pkg/core/src/seat-projection.mjs';
import { weightLookup } from '../../../pkg/core/src/stv-model.mjs';

const W = POLL_WORDS;

/**
 * @param {HTMLElement} root
 * @param {import('../lib/route.js').Route} route
 * @param {import('../app.js').ViewContext} ctx
 */
export async function render(root, route, ctx) {
  const q = route.query;
  const j = q.get('j') || POLLS.defaultJurisdiction;
  const swing = POLL_SWING.start((q.get('swing') || String(POLLS.defaultSwing)) === 'uniform' ? 'uniform' : 'proportional');
  const data = await previewPolls(j);
  const jur = must(data.jurisdictions[j], 'jurisdiction');
  if (ctx.stale()) return W.title;
  const polls = [...data.polls].sort((a, b) => b.fieldworkEnd.localeCompare(a.fieldworkEnd) || a.pollster.localeCompare(b.pollster));
  const sourceOf = new Map(data.sources.map((s) => [s.id, s]));
  const asOf = latestDay(polls);
  const input = averageInput(polls);
  const avg = asOf ? pollAverage(input, jur.parties, { asOf }) : null;
  const series = averageSeries(input, jur.parties);

  // The base election: its title, its parties' names and colours, and its contests (the extracts).
  const index = await electionIndex();
  const base = index.find((e) => e.key === jur.baseElection) || null;
  const detail = base ? await electionDetail(base.key).catch(() => null) : null;
  /** @type {Array<{ area: string, party: string, party_id: string | null, votes: number | null, seats: number | null }>} */
  let rows = [];
  /** @type {import('../lib/tables.js').TransfersTable | null} */
  let table = null;
  try {
    rows = candidacyRows(await electionBundle(jur.baseElection));
    table = await (await import('../lib/tables.js')).transfersTable().catch(() => null);
  } catch (err) {
    console.warn('polls: the base election is not available here', err);
  }
  if (ctx.stale()) return W.title;
  /** @type {Map<string, string>} */
  const nameOf = new Map([[OTHERS, W.others]]);
  for (const r of rows) if (r.party_id && !nameOf.has(r.party_id)) nameOf.set(r.party_id, r.party);
  /** @type {Map<string, string | undefined>} */
  const colourOf = new Map((detail?.partySummary || []).map((p) => [p.partyId || '', partyColour(p.colour)]));
  const name = (/** @type {string} */ k) => nameOf.get(k) || k;
  const chip = (/** @type {string} */ k) => partyChip(name(k), colourOf.get(k), k);
  const contests = projectionContests(rows);
  const weights = table?.elections?.[jur.baseElection];
  const modelShown = !!(weights && table?.bodies?.[jur.body]?.shown);

  const pollRow = (/** @type {import('../lib/polls.js').PollRecord} */ p) => {
    const src = sourceOf.get(p.pollster);
    const figures = jur.parties.map((k) => {
      const v = p.figures?.[k];
      return `<td class="num">${typeof v === 'number' ? esc(fmtPct(v, Number.isInteger(v) ? 0 : 1).replace('%', '')) : ''}</td>`;
    }).join('');
    const cite = p.citations.map((c, i) => `<a href="${esc(c.url)}" rel="noopener nofollow">${esc(c.host || `[${i + 1}]`)}</a>`).join(', ');
    return `<tr><th scope="row">${esc(src?.name || p.pollster)}</th><td>${esc(p.client || '')}</td>
      <td>${esc(p.fieldworkStart && p.fieldworkStart !== p.fieldworkEnd ? `${fmtDate(p.fieldworkStart)} – ${fmtDate(p.fieldworkEnd)}` : fmtDate(p.fieldworkEnd))}</td>
      <td class="num">${p.sample ? esc(fmtInt(p.sample)) : ''}</td>
      ${p.figures ? figures : `<td colspan="${jur.parties.length}" class="el-muted">${esc(W.citationOnly)}</td>`}
      <td>${p.figuresFrom ? esc(FIGURES_FROM_WORDS[/** @type {keyof typeof FIGURES_FROM_WORDS} */ (p.figuresFrom)] || p.figuresFrom) : ''}</td>
      <td>${cite}</td></tr>`;
  };
  const averageTable = avg ? `<div class="cg-table-wrap"><table class="cg-table cg-table--compact"><caption>${esc(fillWords(W.averageOn, { date: fmtDate(avg.asOf), polls: avg.polls, pollsters: avg.pollsters }))}</caption>
    <thead><tr><th scope="col">${esc(W.party)}</th><th scope="col" class="num">${esc(W.share)}</th><th scope="col" class="num">${esc(W.interval)}</th><th scope="col" class="num">${esc(W.polls)}</th></tr></thead>
    <tbody>${jur.parties.filter((k) => avg.parties[k]).map((k) => {
      const a = /** @type {import('../../../pkg/core/src/poll-average.mjs').PartyAverage} */ (avg.parties[k]);
      return `<tr><th scope="row">${chip(k)}</th><td class="num">${esc(fmtPct(a.share))}</td><td class="num">${esc(`${fmtPct(a.low)} – ${fmtPct(a.high)}`)}</td><td class="num">${a.polls}</td></tr>`;
    }).join('')}</tbody></table></div>` : `<p class="cg-notice">${esc(W.noAverage)}</p>`;
  const pollTrendTakeaway = avg
    ? chartTakeawayHtml(shareTakeaway(jur.parties.filter((k) => avg.parties[k]).map((k) => ({ label: name(k), value: avg.parties[k]?.share ?? null }))))
    : '';
  const pollTrendTable = series.length ? chartData({
    id: `poll-trend-${j}`,
    caption: W.trend,
    file: `civgraph-polls-${j}`,
    columns: [{ label: 'Date', format: (v) => fmtDate(String(v || '')) }, ...jur.parties.map((k) => ({ label: name(k), num: true, format: (/** @type {import('../lib/chart-data.js').Cell} */ v) => (typeof v === 'number' ? fmtPct(v) : '—') }))],
    rows: series.map((pt) => [pt.asOf, ...jur.parties.map((k) => pt.parties[k]?.share ?? null)]),
  }) : '';
  const trend = series.length ? `<figure class="cg-chart">${pollTrendTakeaway}${trendLines(trendSeries(series, polls, jur.parties).map((s) => ({ label: name(s.key), colour: colourOf.get(s.key), line: s.line, dots: s.dots })), { title: W.trend, dateLabel: (d) => fmtDate(d) })}
    <figcaption>${esc(W.trendCaption)}</figcaption>
    <p class="cg-chart__legend el-legend">${jur.parties.map((k) => chip(k)).join(' ')}</p>
    ${pollTrendTable}</figure>` : '';
  const tested = (table?.backtest || []).filter((b) => b.body === jur.body);
  const bodyTest = table?.bodies?.[jur.body]?.backtest;
  const backtest = tested.length ? `<details><summary>${esc(W.backtest)}</summary><p class="el-muted">${esc(W.backtestLead)}</p>
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">${esc(W.election)}</th><th scope="col" class="num">${esc(W.contests)}</th><th scope="col" class="num">${esc(W.seats)}</th><th scope="col" class="num">${esc(W.model)}</th><th scope="col" class="num">${esc(W.quotas)}</th></tr></thead>
    <tbody>${tested.slice().reverse().map((b) => `<tr><th scope="row">${esc(index.find((e) => e.key === b.key)?.displayTitle || b.key)}</th><td class="num">${b.contests}</td><td class="num">${b.seats}</td><td class="num">${b.model}</td><td class="num">${b.firstPreferences}</td></tr>`).join('')}</tbody>
    ${bodyTest ? `<tfoot><tr><th scope="row">${esc(String(bodyTest.elections))}</th><td class="num">${bodyTest.contests}</td><td class="num">${bodyTest.seats}</td><td class="num">${bodyTest.model}</td><td class="num">${bodyTest.firstPreferences}</td></tr></tfoot>` : ''}</table></div></details>` : '';
  const pollsters = [...new Set(polls.map((p) => p.pollster))];
  const terms = `<details><summary>${esc(W.terms)}</summary><p class="el-muted">${esc(W.termsLead)}</p><div class="cg-table-wrap"><table class="cg-table cg-table--compact">
    <thead><tr><th scope="col">${esc(W.pollster)}</th><th scope="col">${esc(W.termsClass)}</th><th scope="col">${esc(W.sources)}</th></tr></thead>
    <tbody>${data.sources.filter((s) => pollsters.includes(s.id)).map((s) => `<tr><th scope="row"><a href="${esc(s.url)}" rel="noopener nofollow">${esc(s.name)}</a></th><td>${esc(TERMS_WORDS[/** @type {keyof typeof TERMS_WORDS} */ (s.termsClass)] || s.termsClass)}</td><td>${s.termsUrl ? `<a href="${esc(s.termsUrl)}" rel="noopener nofollow">${esc(new URL(s.termsUrl).hostname)}</a>` : ''}</td></tr>`).join('')}
    ${Object.values(data.datasets).map((d) => `<tr><th scope="row"><a href="${esc(d.url)}" rel="noopener nofollow">${esc(d.name)}</a></th><td>${esc(TERMS_WORDS.open)}</td><td></td></tr>`).join('')}</tbody></table></div></details>`;
  const method = `<details><summary>${esc(W.method)}</summary><ol class="el-method">${methodSentences(POLL_AVERAGE_DEFAULTS, { runs: POLLS.runs, localSd: SIMULATION_DEFAULTS.localSd }).map((s) => `<li>${esc(s)}</li>`).join('')}</ol></details>`;

  root.innerHTML = `
    <header class="el-head"><h1>${esc(W.title)}</h1><p class="el-lead">${esc(W.lead)}</p></header>
    <p class="cg-notice cg-notice--warning" data-preview>${esc(W.notPublic)}</p>
    <form class="el-controls" id="po-form" onsubmit="return false">
      <label>${esc(W.jurisdiction)} <select id="po-j">${(/** @type {const} */ (['ie-dail', 'ni-assembly'])).map((k) => `<option value="${k}"${k === j ? ' selected' : ''}>${esc(W[k])}</option>`).join('')}</select></label>
      <label>${esc(W.swing)} <select id="po-swing">${POLL_SWING.states.map((s) => `<option value="${s}"${s === swing.state() ? ' selected' : ''}>${esc(W[s])}</option>`).join('')}</select></label>
    </form>
    <section aria-labelledby="po-avg"><h2 id="po-avg">${esc(W.average)}</h2>${averageTable}${trend}</section>
    <section aria-labelledby="po-proj"><h2 id="po-proj">${esc(W.projection)}</h2>
      <p class="cg-notice el-estimate">${esc(fillWords(W.projectionLead, { election: base?.displayTitle || jur.baseElection }))}</p>
      <div id="po-seats" aria-live="polite"></div>${backtest}</section>
    <section aria-labelledby="po-polls"><h2 id="po-polls">${esc(W.polls)}</h2>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-polls"><caption>${esc(W.pollsCaption)}</caption>
        <thead><tr><th scope="col">${esc(W.pollster)}</th><th scope="col">${esc(W.client)}</th><th scope="col">${esc(W.fieldwork)}</th><th scope="col" class="num">${esc(W.sample)}</th>
        ${jur.parties.map((k) => `<th scope="col" class="num">${esc(name(k))}</th>`).join('')}<th scope="col">${esc(W.figuresFrom)}</th><th scope="col">${esc(W.sources)}</th></tr></thead>
        <tbody>${polls.map(pollRow).join('')}</tbody></table></div>
      ${terms}${method}</section>`;

  const listen = { signal: ctx.signal };
  root.querySelector('#po-form')?.addEventListener('change', (e) => {
    const t = /** @type {HTMLSelectElement} */ (e.target);
    const u = new URLSearchParams({ j: t.id === 'po-j' ? t.value : j, swing: t.id === 'po-swing' ? t.value : swing.state() });
    ctx.navigate(`/elections/polls/?${u}`, { replace: true, keepScroll: true });
  }, listen);

  // The projection: after the page has drawn, in batches, so the page stays responsive.
  const out = /** @type {HTMLElement} */ (root.querySelector('#po-seats'));
  const run = PROJECTION_RUN.start();
  if (!avg || !contests.length || !modelShown || !weights) {
    run.to('not-applicable');
    out.innerHTML = `<p class="cg-notice">${esc(!contests.length ? W.noExtracts : W.noModel)}</p>`;
    return W.title;
  }
  run.to('running');
  const average = Object.fromEntries(jur.parties.flatMap((k) => (avg.parties[k] ? [[k, { share: /** @type {{ share: number }} */ (avg.parties[k]).share, margin: /** @type {{ margin: number }} */ (avg.parties[k]).margin }]] : [])));
  const opt = { mode: swing.state(), weightsOf: weightLookup([weights]), anchor: true };
  const won = byGroup(seatsWon(contests), jur.parties);
  const total = contests.reduce((s, c) => s + c.seats, 0);
  void (async () => {
    try {
      const { common, central } = simulationSetup(contests, average, opt);
      /** @type {Map<string, number>[]} */
      const runs = [];
      const it = seatRuns(contests, average, common, { runs: POLLS.runs, seed: SIMULATION_DEFAULTS.seed, localSd: SIMULATION_DEFAULTS.localSd });
      for (let done = false; !done;) {
        for (let i = 0; i < POLLS.batch; i += 1) {
          const next = it.next();
          if (next.done) { done = true; break; }
          runs.push(next.value);
        }
        if (ctx.stale()) return;
        out.textContent = fillWords(W.running, { done: runs.length, runs: POLLS.runs });
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        if (ctx.stale()) return;
      }
      const ranges = summariseRuns(runs.map((r) => byGroup(r, jur.parties)));
      const mid = byGroup(central.seats, jur.parties);
      const order = jur.parties.filter((k) => ranges[k] || won.get(k)).sort((a, b) => (ranges[b]?.median || 0) - (ranges[a]?.median || 0));
      const arc = order.map((k) => ({ party: name(k), seats: mid.get(k) || 0, colour: colourOf.get(k) })).filter((p) => p.seats > 0);
      out.innerHTML = `<figure class="cg-chart">${total >= 30 ? parliamentArc(arc, { title: `${W.central}: ${arc.map((p) => `${p.party} ${p.seats}`).join(', ')}` }) : seatBar(arc, { title: W.central })}<figcaption>${esc(W.central)}. ${esc(fillWords(W.majority, { n: Math.floor(total / 2) + 1 }))}</figcaption></figure>
        <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">${esc(W.party)}</th><th scope="col" class="num">${esc(W.won)}</th><th scope="col" class="num">${esc(W.central)}</th><th scope="col" class="num">${esc(W.median)}</th><th scope="col" class="num">${esc(W.range)}</th><th scope="col" class="num">${esc(W.mostSeats)}</th></tr></thead>
        <tbody>${order.map((k) => {
          const r = ranges[k];
          return `<tr><th scope="row">${chip(k)}</th><td class="num">${won.get(k) || 0}</td><td class="num">${mid.get(k) || 0} <span class="el-muted">(${esc(fmtDelta((mid.get(k) || 0) - (won.get(k) || 0)))})</span></td><td class="num">${r ? Math.round(r.median) : 0}</td><td class="num">${r ? `${Math.round(r.low)} – ${Math.round(r.high)}` : ''}</td><td class="num">${r ? esc(fmtPct(100 * r.most, 0)) : ''}</td></tr>`;
        }).join('')}</tbody></table></div>`;
      run.to('done');
    } catch (err) {
      if (ctx.stale()) return;
      run.to('failed');
      out.innerHTML = `<p class="cg-notice cg-notice--danger">${esc(/** @type {Error} */ (err)?.message || err)}</p>`;
    }
  })();
  return W.title;
}
