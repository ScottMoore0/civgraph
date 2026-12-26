/**
 * Swingometer (/elections/swing/?e=<election>&d.<party>=<points>): uniform swing from a base
 * election's first preferences, with the seats it would give (lib/project.js). Reads the
 * election's bundle, not the pivot extracts, so it needs no DuckDB (lib/candidacies.js). Every projected figure is an estimate and says so; no polling data is used.
 * For an STV election the seats are estimated by the transfer model (lib/project.js stvModel, the
 * extracts' transfer table) where its body's back-test beats quotas of first preferences; else they
 * are not estimated (owner, 28 Nov 2026, O2: lib/limits.js seatEstimatesShown): the shares move,
 * and a note stands where the seats would be.
 */
import { electionBundle, electionDetail, electionIndex, must } from '../lib/api.js';
import { candidacyRows } from '../lib/candidacies.js';
import { parliamentArc, seatBar } from '../lib/charts.js';
import { appUrl, electionSlug, esc, fmtDelta, fmtPct, isStv } from '../lib/format.js';
import { limitHtml, seatEstimatesShown, seatsHiddenLimit, swingLimit } from '../lib/limits.js';
import { idLike, partyAbbrHtml, partyChipShort, partyColour, partyFullName, partyParam } from '../lib/party.js';
import { SWING_WORDS, baseContests, nationalShares, projectFromResult, stvModel } from '../lib/project.js';
import { SWING_EDITS, SWING_LIMIT, clampSwing } from '../state-machines.js';
import { CHART_TEXT, chartData } from '../lib/chart-data.js';
import { pickerBodies, toolBodySlugs } from '../lib/body-list.js';
import { METHOD_NOTE, methodLink, methodNote } from '../lib/methods.js';

/**
 * @param {HTMLElement} root
 * @param {import('../lib/route.js').Route} route
 * @param {import('../app.js').ViewContext} ctx
 */
export async function render(root, route, ctx) {
  const q = route.query;
  const index = (await electionIndex()).filter((e) => e.contestType === 'election' && e.kind !== 'by-election');
  const want = q.get('e') || 'northern-ireland-assembly-2022-05-05';
  const el = must(index.find((e) => electionSlug(e.key) === want || e.key === want) || index.at(-1), 'election');
  const stv = isStv(el.votingSystem);
  const [detail, bundle, table, extracts] = await Promise.all([
    electionDetail(el.key), electionBundle(el.key),
    stv ? import('../lib/tables.js').then((m) => m.transfersTable()).catch(() => null) : null,
    import('../lib/duck.js').then((m) => m.extractsIndex()),
  ]);
  // One row per candidacy, by merged party (owner O3: one party's labels swing together); the
  // transfer model counts candidates (baseContests sums them by party).
  const rows = candidacyRows(bundle);
  if (ctx.stale()) return 'Swingometer';
  const model = stv ? stvModel(table, el) : null;
  const contests = baseContests(rows);
  const base = nationalShares(contests);
  const colours = new Map((detail.partySummary || []).map((p) => [p.party, partyColour(p.colour)]));
  const parties = [...base].sort((a, b) => b[1] - a[1]).filter(([, s]) => s >= 0.5).map(([p]) => p);
  // Each party's stable key, its id (the records' party resolver): the sliders' data-* attributes
  // and the address use it, the tables its name.
  const idOf = new Map(rows.map((r) => [r.party, r.party_id || idLike(r.party)]));
  const keyOf = (/** @type {string} */ p) => idOf.get(p) || idLike(p);
  const nameOf = new Map(parties.map((p) => [keyOf(p), p]));
  /** @type {Map<string, number>} */
  const deltas = new Map();
  // The URL and the sliders share one limit (SWING_LIMIT): a URL cannot ask for a value the slider cannot show.
  for (const p of parties) { const v = clampSwing(partyParam(q, 'd.', p, keyOf(p))); if (v !== null) deltas.set(p, v); }
  /** EL-10: the base election, or edited. */
  const edits = SWING_EDITS.start(deltas.size ? 'edited' : 'base');
  // The seats actually won: the projection starts from the real result (lib/project.js projectFromResult).
  const baseSeats = projectFromResult(contests, new Map(), model).seats;
  // EL2: the seat estimate's own caveat, beside it, for a system whose count transfers votes
  // (the election-types registry's `transfers`; lib/limits.js).
  const transfers = swingLimit(el.votingSystem, !!model);
  const seatsShown = seatEstimatesShown(el.votingSystem, !!model);
  const seatsHidden = seatsHiddenLimit(el.votingSystem, !!model, !!table);
  // Only the bodies a swing means something for (review D1: lib/body-list.js toolBodySlugs).
  const bodies = pickerBodies(index, toolBodySlugs('swing', extracts?.bodies), el.bodySlug);

  root.innerHTML = `
    <header class="el-head"><h1>Swingometer</h1>
      <p class="el-lead">Move each party's share from the <a href="${appUrl.election(el.key)}">${esc(el.displayTitle)}</a>${seatsShown ? ' and see the seats under uniform swing' : ' under uniform swing'}.</p></header>
    <p class="cg-notice el-estimate">These are estimates, not forecasts: every contest moves by the same points. No polling data is used. ${methodLink('swingometer')}</p>
    <form class="el-controls" id="sw-form" onsubmit="return false">
      <label>Body <select id="sw-body">${bodies.map(([s, n]) => `<option value="${esc(s)}"${s === el.bodySlug ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Base election <select id="sw-e">${index.filter((e) => e.bodySlug === el.bodySlug).map((e) => `<option value="${esc(electionSlug(e.key))}"${e.key === el.key ? ' selected' : ''}>${esc(e.displayTitle)}</option>`).join('')}</select></label>
      <button type="button" class="cg-button" id="sw-reset">Reset</button>
    </form>
    ${contests.some((c) => [...c.votes.values()].some((v) => v > 0)) ? '' : '<p class="cg-notice cg-notice--warning">This election has no recorded votes to swing.</p>'}
    <div class="el-grid">
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-swing-parties"><thead><tr><th scope="col">Party</th><th scope="col" class="num">Base share</th><th scope="col">Change (points)</th><th scope="col" class="num">New share</th></tr></thead>
        <tbody>${parties.map((p) => `<tr><th scope="row" title="${esc(partyFullName(p, el.date))}">${partyChipShort(p, colours.get(p), idOf.get(p), el.date)}</th><td class="num" data-label="Base">${fmtPct(base.get(p))}</td>
          <td class="el-swing-slider"><div class="el-swing-control"><input type="range" min="${-SWING_LIMIT}" max="${SWING_LIMIT}" step="0.5" value="${deltas.get(p) || 0}" data-party="${esc(keyOf(p))}" aria-label="Change in ${esc(partyFullName(p, el.date))} share, points"><output data-out="${esc(keyOf(p))}">${fmtDelta(deltas.get(p) || 0, 1)}</output></div></td>
          <td class="num" data-label="New" data-new="${esc(keyOf(p))}"></td></tr>`).join('')}</tbody></table></div>
      <div>${seatsShown ? '<figure class="cg-chart" id="sw-chart"></figure><div id="sw-seats"></div>' : (seatsHidden ? limitHtml(seatsHidden, esc, 'cg-notice el-seats-hidden', methodLink('seat-estimates')) : '')}</div>
    </div>
    ${seatsShown ? `<details><summary>Projected result in each contest</summary>${methodNote('swingometer', [METHOD_NOTE.uniformSwing])}<div id="sw-contests"></div></details>` : ''}`;

  /** The new shares column (every system). */
  const drawShares = () => {
    const sum = parties.reduce((s, p) => s + Math.max(0, (base.get(p) || 0) + (deltas.get(p) || 0)), 0) + [...base].filter(([p]) => !parties.includes(p)).reduce((s, [, v]) => s + v, 0);
    for (const p of parties) {
      const cell = root.querySelector(`[data-new="${CSS.escape(keyOf(p))}"]`);
      if (cell) cell.textContent = fmtPct((100 * Math.max(0, (base.get(p) || 0) + (deltas.get(p) || 0))) / (sum || 1));
    }
  };
  const draw = () => {
    drawShares();
    if (!seatsShown) return;
    const res = projectFromResult(contests, deltas, model);
    const total = [...res.seats.values()].reduce((s, n) => s + n, 0);
    const order = [...new Set([...parties, ...res.seats.keys()])].filter((p) => (res.seats.get(p) || 0) + (baseSeats.get(p) || 0) > 0);
    const chartParties = order.map((p) => ({ party: p, seats: res.seats.get(p) || 0, colour: colours.get(p) })).filter((p) => p.seats > 0).sort((a, b) => b.seats - a.seats);
    /** @type {HTMLElement} */ (root.querySelector('#sw-chart')).innerHTML = `${total >= 30 ? parliamentArc(chartParties, { title: `Projected seats (estimate): ${chartParties.map((p) => `${p.party} ${p.seats}`).join(', ')}` }) : seatBar(chartParties, { title: 'Projected seats (estimate)' })}<figcaption>Projected seats (estimate).${transfers ? ` <span data-limit="${transfers.id}">${esc(transfers.sentences.join(' '))}</span>` : ''} ${methodLink('seat-estimates')}</figcaption>${chartData({
      id: 'projected-seats', caption: CHART_TEXT.projectedSeats, file: `${electionSlug(el.key)}-projected-seats`,
      columns: [{ label: CHART_TEXT.party }, { label: CHART_TEXT.projected, num: true }],
      rows: chartParties.map((p) => [p.party, p.seats]),
    })}`;
    /** @type {HTMLElement} */ (root.querySelector('#sw-seats')).innerHTML = `<div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">Party</th><th scope="col" class="num">${esc(SWING_WORDS.won)}</th><th scope="col" class="num">Projected</th><th scope="col" class="num">±</th></tr></thead><tbody>${order.sort((a, b) => (res.seats.get(b) || 0) - (res.seats.get(a) || 0)).map((p) => `<tr><th scope="row" title="${esc(partyFullName(p, el.date))}">${partyChipShort(p, colours.get(p), idOf.get(p), el.date)}</th><td class="num">${baseSeats.get(p) || 0}</td><td class="num">${res.seats.get(p) || 0}</td><td class="num">${fmtDelta((res.seats.get(p) || 0) - (baseSeats.get(p) || 0))}</td></tr>`).join('')}</tbody></table></div>
      <p class="el-muted">${esc(SWING_WORDS.base)}${stv ? ` ${esc(SWING_WORDS.baseStv)}` : ''} <a href="${appUrl.election(el.key)}">${esc(SWING_WORDS.resultLink)}</a></p>`;
    /** @type {HTMLElement} */ (root.querySelector('#sw-contests')).innerHTML = `<div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">Contest</th><th scope="col">Projected seats</th></tr></thead><tbody>${res.contests.map((c) => `<tr><th scope="row">${esc(c.area)}</th><td>${[...c.seats].map(([p, n]) => `${partyAbbrHtml(p, esc, el.date)}${n > 1 ? ` ×${n}` : ''}`).join(', ')}</td></tr>`).join('')}</tbody></table></div>`;
  };
  const sync = () => {
    const u = new URLSearchParams({ e: electionSlug(el.key) });
    for (const [p, v] of deltas) if (v) u.set(`d.${keyOf(p)}`, String(v));
    history.replaceState(null, '', `/elections/swing/?${u}`);
  };
  const listen = { signal: ctx.signal };
  root.querySelector('#sw-form')?.addEventListener('change', (e) => {
    const t = /** @type {HTMLSelectElement} */ (e.target);
    if (t.id === 'sw-e') ctx.navigate(`/elections/swing/?e=${encodeURIComponent(t.value)}`, { keepScroll: true });
    if (t.id === 'sw-body') { const last = index.filter((x) => x.bodySlug === t.value).at(-1); if (last) ctx.navigate(`/elections/swing/?e=${encodeURIComponent(electionSlug(last.key))}`, { keepScroll: true }); }
  }, listen);
  root.querySelector('#sw-reset')?.addEventListener('click', () => {
    if (edits.state() === 'edited') edits.to('base');
    deltas.clear();
    for (const input of root.querySelectorAll('input[type=range]')) /** @type {HTMLInputElement} */ (input).value = '0';
    for (const o of root.querySelectorAll('output')) o.textContent = '0.0';
    sync();
    draw();
  }, listen);
  // On the shared root, so it must go with the view (listen.signal): left behind, a later visit
  // would run two of these.
  root.addEventListener('input', (e) => {
    const t = /** @type {HTMLInputElement} */ (e.target);
    const p = nameOf.get(t.getAttribute('data-party') || '');
    if (!p) return;
    edits.to('edited');
    deltas.set(p, /** @type {number} */ (clampSwing(t.value) ?? 0));
    const out = root.querySelector(`[data-out="${CSS.escape(keyOf(p))}"]`);
    if (out) out.textContent = fmtDelta(Number(t.value), 1);
    sync();
    draw();
  }, listen);
  draw();
  return 'Swingometer';
}
