/**
 * Election night (owner decision O-D, 29 Nov 2026: built, not public). The server answers 404 for
 * these pages and their data unless CIVGRAPH_ELECTIONS_LIVE is on; no tab links here.
 *
 *   /elections/live/                          the elections being counted, and the dry run
 *   /elections/live/?e=<key>                  one election: seats filled, seats by party, the
 *                                             seat-change bar, key counts, the map, every contest
 *   /elections/live/<contest>/?e=<key>        one contest's count sheet as it stands
 *   /elections/live/operator/?e=<key>         the operators' entry form
 *   /elections/live/?replay=<archived key>    the dry run: an archived count replayed in the page
 *
 * Live pages read the live store again every LIVE.refreshSeconds; the dry run builds the same
 * document in the page from the archive (core live-count.mjs), so both draw through one path.
 */
import { electionBundle, liveElection, liveElections, must, postLiveEvents } from '../lib/api.js';
import { parliamentArc, seatBar, seatChangeBar } from '../lib/charts.js';
import { appUrl, esc, fmtDate, fmtInt } from '../lib/format.js';
import { partyChip, partyColour } from '../lib/party.js';
import { LIVE } from '../config.js';
import { LIVE_REPLAY } from '../state-machines.js';
import { LIVE_WORDS as W, countSheetHtml, fillLive, mapColours, partyColours, statusWord } from '../lib/live.js';
import {
  applyLiveEvent, electedIn, keyCounts, replayEvents, seatChange, seatTotals, setupFromBundle,
} from '../../../pkg/core/src/live-count.mjs';

/** @typedef {import('../../../pkg/core/src/live-count.mjs').LiveElection} LiveElection */
/** @typedef {import('../app.js').ViewContext} ViewContext */

/**
 * A records bundle (format=bundle) as the live module reads it: its contests' candidates and counts.
 * @param {unknown} bundle
 */
const asBundle = (bundle) => /** @type {Parameters<typeof setupFromBundle>[0]} */ (bundle);

const NOT_PUBLIC = `<p class="cg-notice cg-notice--warning" data-preview>${esc(W.notPublic)}</p>`;

/**
 * @param {HTMLElement} root
 * @param {import('../lib/route.js').Route} route
 * @param {ViewContext} ctx
 */
export async function render(root, route, ctx) {
  const q = route.query;
  const replay = q.get('replay');
  const key = q.get('e') || '';
  if (route.contest === 'operator') return operator(root, key, ctx);
  if (replay) {
    // The switch first, as for the operator's form: the dry run reads only public extracts, so
    // without this it would play with election night switched off.
    await liveElections().catch((err) => { if (/** @type {{ status?: number }} */ (err)?.status === 404) throw err; });
    return dryRun(root, replay, Number(q.get('speed')) || 1, ctx);
  }
  if (!key) return index(root);
  return live(root, key, route.contest || null, ctx);
}

/** The elections in the store, and the dry run. @param {HTMLElement} root */
async function index(root) {
  const list = await liveElections().catch((err) => {
    if (/** @type {{ status?: number }} */ (err)?.status === 404) throw err;
    return { ok: false, elections: [] };
  });
  root.innerHTML = `<header class="el-head"><h1>${esc(W.title)}</h1><p class="el-lead">${esc(W.lead)}</p></header>${NOT_PUBLIC}
    ${list.elections.length ? `<ul>${list.elections.map((e) => `<li><a href="/elections/live/?e=${encodeURIComponent(e.key)}">${esc(e.title)}</a> <span class="el-muted">${esc(e.state)}, ${esc(fmtDate(e.updated.slice(0, 10)))}</span></li>`).join('')}</ul>` : `<p>${esc(W.none)}</p>`}
    <p><a href="/elections/live/?replay=${encodeURIComponent(LIVE.replayDefault)}">${esc(W.dryRun)}</a></p>`;
  return W.title;
}

/**
 * One election from the live store, read again every LIVE.refreshSeconds while the page is open.
 * @param {HTMLElement} root @param {string} key @param {string | null} contest @param {ViewContext} ctx
 */
async function live(root, key, contest, ctx) {
  const first = must((await liveElection(key)).election, 'election');
  if (ctx.stale()) return W.title;
  const board = dashboard(root, first, ctx, { contestHref: (slug) => `/elections/live/${encodeURIComponent(slug)}/?e=${encodeURIComponent(key)}`, only: contest });
  const timer = setInterval(() => {
    liveElection(key).then((j) => { if (!ctx.stale() && j.election.version !== board.version()) board.update(j.election); }).catch((err) => console.warn('live: refresh failed', err));
  }, LIVE.refreshSeconds * 1000);
  ctx.onDispose(() => clearInterval(timer));
  return contest ? `${first.contests[contest]?.name || contest} – ${first.title}` : first.title;
}

/**
 * The dry run: an archived election's count replayed in the page, nothing stored.
 * @param {HTMLElement} root @param {string} archived @param {number} speed @param {ViewContext} ctx
 */
async function dryRun(root, archived, speed, ctx) {
  const bundle = await electionBundle(archived);
  const previous = bundle['previousKey'] ? await electionBundle(String(bundle['previousKey'])).catch(() => null) : null;
  if (ctx.stale()) return W.title;
  const setup = setupFromBundle(asBundle(bundle), previous ? asBundle(previous) : null, `dry-run-${archived.replace(/[^a-z0-9_-]/g, '-')}`.slice(0, 120));
  const events = replayEvents(asBundle(bundle).results || []);
  const start = () => applyLiveEvent(null, setup, new Date().toISOString());
  let doc = start();
  let at = 0;
  const run = LIVE_REPLAY.start();
  root.innerHTML = `<div id="lv-controls"></div><div id="lv-board"></div>`;
  const controls = /** @type {HTMLElement} */ (root.querySelector('#lv-controls'));
  const board = dashboard(/** @type {HTMLElement} */ (root.querySelector('#lv-board')), doc, ctx, { contestHref: null, only: null, archived });
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;
  const stop = () => { if (timer) clearInterval(timer); timer = null; };
  ctx.onDispose(stop);
  const step = () => {
    const ev = events[at];
    if (!ev) {
      stop();
      if (run.state() !== 'finished') run.to('finished');
      if (doc.state === 'open') { doc = applyLiveEvent(doc, { op: 'freeze' }, new Date().toISOString()); board.update(doc); }
      drawControls();
      return;
    }
    doc = applyLiveEvent(doc, ev, new Date().toISOString());
    at += 1;
    board.update(doc);
    drawControls();
  };
  const drawControls = () => {
    controls.innerHTML = `<p class="cg-notice">${esc(W.dryRunNote)} <a href="${esc(appUrl.election(archived))}">${esc(String(bundle.displayTitle || archived))}</a></p>
      <form class="el-controls" onsubmit="return false">
        ${run.state() === 'playing' ? `<button type="button" class="cg-button" data-do="pause">${esc(W.pause)}</button>` : `<button type="button" class="cg-button" data-do="play">${esc(run.state() === 'finished' ? W.restart : W.play)}</button>`}
        <button type="button" class="cg-button" data-do="step"${run.state() === 'finished' ? ' disabled' : ''}>${esc(W.step)}</button>
        <label>${esc(W.speed)} <select data-do="speed">${[1, 4, 16].map((s) => `<option value="${s}"${s === speed ? ' selected' : ''}>×${s}</option>`).join('')}</select></label>
        <span class="el-muted">${at} / ${events.length}</span>
      </form>`;
  };
  controls.addEventListener('click', (e) => {
    const what = /** @type {HTMLElement} */ (e.target).closest('[data-do]')?.getAttribute('data-do');
    if (what === 'play') {
      if (run.state() === 'finished') { doc = start(); at = 0; board.update(doc); }
      run.to('playing');
      stop();
      timer = setInterval(step, Math.max(50, LIVE.replayMs / speed));
      drawControls();
    } else if (what === 'pause') {
      run.to('paused');
      stop();
      drawControls();
    } else if (what === 'step' && run.state() !== 'finished') {
      if (run.state() === 'playing') { run.to('paused'); stop(); }
      step();
    }
  }, { signal: ctx.signal });
  controls.addEventListener('change', (e) => {
    const t = /** @type {HTMLSelectElement} */ (e.target);
    if (t.getAttribute('data-do') === 'speed') ctx.navigate(`/elections/live/?replay=${encodeURIComponent(archived)}&speed=${encodeURIComponent(t.value)}`, { replace: true, keepScroll: true });
  }, { signal: ctx.signal });
  drawControls();
  return `${W.title}: ${String(bundle.displayTitle || archived)}`;
}

/**
 * The election's board, drawn now and again on each update: the summary, seats by party, the seat
 * change, the key counts, the map and the contests (or one contest's sheet).
 * @param {HTMLElement} root @param {LiveElection} start @param {ViewContext} ctx
 * @param {{ contestHref: ((slug: string) => string) | null, only: string | null, archived?: string }} opts
 */
function dashboard(root, start, ctx, opts) {
  let doc = start;
  root.innerHTML = `<header class="el-head"><h1>${esc(opts.archived ? `${W.title}: ${doc.title}` : doc.title)}</h1>${opts.archived ? '' : `<p class="el-lead">${esc(W.lead)}</p>`}</header>${opts.archived ? '' : NOT_PUBLIC}
    <div id="lv-summary" aria-live="polite"></div>
    ${opts.only ? '<div id="lv-sheet"></div>' : `<section aria-labelledby="lv-seats-h"><h2 id="lv-seats-h">${esc(W.seats)}</h2><div id="lv-seats"></div></section>
      <section aria-labelledby="lv-change-h"><h2 id="lv-change-h">${esc(W.changeShort)}</h2><div id="lv-change"></div></section>
      <section aria-labelledby="lv-key-h"><h2 id="lv-key-h">${esc(W.keyCounts)}</h2><div id="lv-key"></div></section>
      ${doc.layerId ? `<figure class="cg-chart"><div id="lv-map" class="el-map"></div><figcaption>${esc(W.map)}</figcaption></figure>` : ''}
      <section aria-labelledby="lv-contests-h"><h2 id="lv-contests-h">${esc(W.contests)}</h2><div id="lv-contests"></div></section>`}`;
  const at = (/** @type {string} */ id) => /** @type {HTMLElement | null} */ (root.querySelector(`#${id}`));
  /** @type {{ map: import('maplibre-gl').Map, rec: import('../lib/maplibre.js').LayerRecord } | null} */
  let mapState = null;
  /** The contests whose sheets the reader has open, kept open across updates (read before each redraw). @type {Set<string>} */
  const open = new Set();
  const draw = () => {
    const t = seatTotals(doc);
    const colours = partyColours(doc);
    const summary = at('lv-summary');
    if (summary) {
      summary.innerHTML = `${doc.state === 'frozen' ? `<p class="cg-notice">${esc(W.frozen)}${opts.archived ? ` <a href="${esc(appUrl.election(opts.archived))}">${esc(doc.title)}</a>` : ''}</p>` : ''}
        <p><strong>${esc(fillLive(W.filled, { filled: t.filled, total: t.total }))}</strong>. ${esc(fillLive(W.declared, { declared: t.declared, contests: t.contests }))}.${opts.archived ? '' : ` <span class="el-muted">${esc(fillLive(W.updated, { time: doc.updated.replace('T', ' ').slice(0, 16) }))}</span>`}</p>`;
    }
    if (opts.only) {
      const c = doc.contests[opts.only];
      const sheet = at('lv-sheet');
      if (sheet) sheet.innerHTML = c ? countSheetHtml(c) : `<p class="cg-notice">${esc(opts.only)}</p>`;
      return;
    }
    const parties = [...t.seats].sort((a, b) => b[1] - a[1]).map(([party, seats]) => ({ party, seats, colour: colours.get(party) }));
    const seats = at('lv-seats');
    if (seats) {
      seats.innerHTML = `${parties.length ? `<figure class="cg-chart">${t.total >= 30 ? parliamentArc(parties, { title: fillLive(W.filled, { filled: t.filled, total: t.total }), majority: false }) : seatBar(parties)}</figure>` : ''}
        <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">${esc(W.party)}</th><th scope="col" class="num">${esc(W.seatsNow)}</th></tr></thead>
        <tbody>${parties.map((p) => `<tr><th scope="row">${partyChip(p.party, p.colour)}</th><td class="num">${p.seats}</td></tr>`).join('')}</tbody></table></div>`;
    }
    const change = seatChange(doc);
    const changeEl = at('lv-change');
    if (changeEl) {
      changeEl.innerHTML = t.declared ? `<figure class="cg-chart">${seatChangeBar(change.map((r) => ({ party: r.party, change: r.change, colour: colours.get(r.party) })), { title: fillLive(W.change, { previous: doc.previousTitle || '' }) })}
        <figcaption>${esc(fillLive(W.change, { previous: doc.previousTitle || '' }))}</figcaption></figure>
        <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">${esc(W.party)}</th><th scope="col" class="num">${esc(W.seatsNow)}</th><th scope="col" class="num">${esc(W.changeShort)}</th></tr></thead>
        <tbody>${change.map((r) => `<tr><th scope="row">${partyChip(r.party, colours.get(r.party))}</th><td class="num">${r.now}</td><td class="num">${r.change > 0 ? '+' : r.change < 0 ? '−' : ''}${Math.abs(r.change)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="el-muted">${esc(W.noChange)}</p>`;
    }
    const keys = keyCounts(doc);
    const keyEl = at('lv-key');
    if (keyEl) keyEl.innerHTML = keys.length ? `<ul>${keys.map((k) => `<li>${esc(fillLive(W.keyCount, { name: k.name, count: k.count, inName: k.inName, outName: k.outName, gap: fmtInt(Math.round(k.gap * 100) / 100), seatsLeft: k.seatsLeft }))}</li>`).join('')}</ul>` : `<p class="el-muted">${esc(W.keyCountsNone)}</p>`;
    const list = at('lv-contests');
    if (list) {
      open.clear();
      for (const d of list.querySelectorAll('details[open][data-contest]')) open.add(d.getAttribute('data-contest') || '');
      list.innerHTML = doc.order.map((slug) => {
        const c = /** @type {import('../../../pkg/core/src/live-count.mjs').LiveContest} */ (doc.contests[slug]);
        const won = electedIn(c).map((i) => /** @type {{ name: string, party: string }} */ (c.candidates[i]));
        const name = opts.contestHref ? `<a href="${esc(opts.contestHref(slug))}">${esc(c.name)}</a>` : esc(c.name);
        return `<details data-contest="${esc(slug)}"${open.has(slug) ? ' open' : ''}><summary>${name}: ${esc(statusWord(c))}${c.counts.length ? `, ${esc(fillLive(W.count, { n: /** @type {{ n: number }} */ (c.counts.at(-1)).n }))}` : ''}${won.length ? ` – ${won.map((k) => partyChip(k.name, colours.get(k.party))).join(' ')}` : ''}</summary>${countSheetHtml(c)}</details>`;
      }).join('');
    }
    if (mapState) recolourMap();
  };
  const recolourMap = () => {
    if (!mapState) return;
    import('../lib/maplibre.js').then((m) => { if (mapState && !ctx.stale()) m.recolour(mapState.map, mapState.rec, mapColours(doc).fill); }).catch(() => {});
  };
  draw();
  const mapEl = at('lv-map');
  if (mapEl && doc.layerId) {
    import('../lib/maplibre.js').then(async (m) => {
      const rec = await m.layerRecord(/** @type {string} */ (doc.layerId));
      const { fill, labels } = mapColours(doc);
      const map = await m.areaMap(mapEl, rec, { colours: fill, labels, signal: ctx.signal });
      if (map && !ctx.stale()) { mapState = { map, rec }; recolourMap(); }
    }).catch((err) => { if (mapEl) mapEl.textContent = String(/** @type {Error} */ (err)?.message || err); });
  }
  return {
    version: () => doc.version,
    /** @param {LiveElection} next */
    update(next) { doc = next; draw(); },
  };
}

/**
 * The operators' entry form. Every entry goes to the server, which checks it (core live-count.mjs),
 * logs it with the operator's address and refuses a stale version; the page then reads it back.
 * @param {HTMLElement} root @param {string} key @param {ViewContext} ctx
 */
async function operator(root, key, ctx) {
  // The switch first: off, the route answers 404 and the page says "Not found" (a missing
  // election is a 404 too, so it cannot tell them apart); a store not bound (503) still shows the form.
  await liveElections().catch((err) => { if (/** @type {{ status?: number }} */ (err)?.status === 404) throw err; });
  /** @type {LiveElection | null} */
  let doc = null;
  if (key) {
    doc = await liveElection(key).then((j) => j.election).catch((err) => {
      if (/** @type {{ status?: number }} */ (err)?.status === 404 && key) return null;
      throw err;
    });
  }
  if (ctx.stale()) return W.operator;
  const contestSlug = new URLSearchParams(location.search).get('c') || doc?.order[0] || '';
  const c = doc?.contests[contestSlug] || null;
  const last = c?.counts.at(-1) || null;
  const setUp = !doc || !Object.values(doc.contests).some((x) => x.counts.length);
  root.innerHTML = `<header class="el-head"><h1>${esc(W.operator)}</h1><p class="el-lead">${esc(W.operatorLead)}</p></header>${NOT_PUBLIC}
    <p id="lv-msg" role="status" class="el-muted"></p>
    ${doc ? `<p><a href="/elections/live/?e=${encodeURIComponent(doc.key)}">${esc(doc.title)}</a>: ${esc(doc.state)}, version ${doc.version}</p>` : ''}
    ${setUp || doc ? `<details${doc ? '' : ' open'}><summary>${esc(W.setUp)}</summary><p class="el-muted">${esc(W.setUpLead)}</p>
      <form id="lv-setup" onsubmit="return false"><label>Election key <input id="lv-key" value="${esc(key)}" pattern="[a-z0-9][a-z0-9_-]{2,120}" required></label>
      <textarea id="lv-json" rows="8" class="el-wide" aria-label="${esc(W.setUp)}"></textarea>
      <button type="button" class="cg-button" data-do="setup">${esc(W.setUp)}</button>
      <button type="button" class="cg-button" data-do="rehearse">${esc(W.rehearse)}</button> <input id="lv-archived" value="${esc(LIVE.replayDefault)}" aria-label="${esc(W.rehearse)}"></form></details>` : ''}
    ${doc && c ? `<form id="lv-count" class="el-controls" onsubmit="return false">
      <label>${esc(W.contest)} <select id="lv-contest">${doc.order.map((s) => `<option value="${esc(s)}"${s === contestSlug ? ' selected' : ''}>${esc(doc?.contests[s]?.name || s)}: ${esc(doc?.contests[s] ? statusWord(/** @type {import('../../../pkg/core/src/live-count.mjs').LiveContest} */ (doc.contests[s])) : '')}</option>`).join('')}</select></label>
      <label>${esc(W.countN)} <input id="lv-n" type="number" inputmode="numeric" min="1" value="${(last?.n || 0) + 1}"></label>
      <div class="cg-table-wrap"><table class="cg-table cg-table--compact"><thead><tr><th scope="col">${esc(W.candidate)}</th><th scope="col">${esc(W.total)}</th><th scope="col">${esc(W.electedMark)}</th><th scope="col">${esc(W.excludedMark)}</th></tr></thead>
      <tbody>${c.candidates.map((k, i) => `<tr><th scope="row">${esc(k.name)} ${partyChip(k.party, k.colour ? partyColour(k.colour) : undefined)}</th>
        <td><input type="number" inputmode="decimal" step="0.01" min="0" data-total="${i}" value="${typeof last?.totals[i] === 'number' ? last.totals[i] : ''}" aria-label="${esc(W.total)}: ${esc(k.name)}"></td>
        <td><input type="checkbox" data-elected="${i}" aria-label="${esc(W.electedMark)}: ${esc(k.name)}"></td><td><input type="checkbox" data-excluded="${i}" aria-label="${esc(W.excludedMark)}: ${esc(k.name)}"></td></tr>`).join('')}
      <tr><th scope="row">${esc(W.nonTransferable)}</th><td><input type="number" inputmode="decimal" step="0.01" min="0" id="lv-nt"></td><td></td><td></td></tr></tbody></table></div>
      <label>${esc(W.source)} <input id="lv-source" type="url" class="el-wide"></label>
      <button type="button" class="cg-button" data-do="count">${esc(W.submit)}</button>
      <button type="button" class="cg-button" data-do="declare">${esc(W.declare)}</button>
      <button type="button" class="cg-button" data-do="reopen">${esc(W.reopen)}</button>
      <button type="button" class="cg-button" data-do="freeze">${esc(W.freeze)}</button></form>
      ${countSheetHtml(c)}` : ''}`;
  const msg = /** @type {HTMLElement} */ (root.querySelector('#lv-msg'));
  const saved = new URLSearchParams(location.search).get('saved');
  if (saved) msg.textContent = fillLive(W.saved, { version: saved });
  const reload = (/** @type {string} */ k, /** @type {string} */ slug, /** @type {number | null} */ saved = null) => ctx.navigate(`/elections/live/operator/?e=${encodeURIComponent(k)}${slug ? `&c=${encodeURIComponent(slug)}` : ''}${saved ? `&saved=${saved}` : ''}`, { replace: true, keepScroll: true });
  const send = async (/** @type {string} */ k, /** @type {import('../../../pkg/core/src/live-count.mjs').LiveEvent[]} */ events) => {
    const res = await postLiveEvents(k, doc && doc.key === k ? doc.version : 0, events);
    if (ctx.stale()) return;
    msg.textContent = res.ok ? fillLive(W.saved, { version: res.version ?? '' }) : fillLive(W.refused, { error: res.error || String(res.status) });
    if (res.ok) await reload(k, /** @type {HTMLSelectElement | null} */ (root.querySelector('#lv-contest'))?.value || contestSlug, res.version ?? null);
  };
  root.addEventListener('change', (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    if (t.id === 'lv-contest' && doc) reload(doc.key, /** @type {HTMLSelectElement} */ (t).value);
  }, { signal: ctx.signal });
  root.addEventListener('click', async (e) => {
    const what = /** @type {HTMLElement} */ (e.target).closest('[data-do]')?.getAttribute('data-do');
    if (!what) return;
    const val = (/** @type {string} */ sel) => /** @type {HTMLInputElement | null} */ (root.querySelector(sel))?.value.trim() || '';
    try {
      if (what === 'setup' || what === 'rehearse') {
        const k = val('#lv-key') || `rehearsal-${val('#lv-archived')}`.replace(/[^a-z0-9_-]/g, '-');
        let setup;
        if (what === 'rehearse') {
          const bundle = await electionBundle(val('#lv-archived'));
          const previous = bundle['previousKey'] ? await electionBundle(String(bundle['previousKey'])).catch(() => null) : null;
          setup = setupFromBundle(asBundle(bundle), previous ? asBundle(previous) : null, k);
        } else {
          const pasted = JSON.parse(val('#lv-json'));
          // The importer's output (eoni-sheet.mjs: { events }) is entered as it is; anything else is a set-up.
          if (Array.isArray(pasted?.events)) { await send(k, pasted.events); return; }
          setup = { op: /** @type {const} */ ('setup'), election: { ...(pasted.election || pasted), key: k } };
        }
        await send(k, [setup]);
      } else if (doc && c && what === 'count') {
        const totals = c.candidates.map((_, i) => { const v = val(`[data-total="${i}"]`); return v === '' ? null : Number(v); });
        const ticked = (/** @type {string} */ attr) => [...root.querySelectorAll(`[${attr}]`)].filter((x) => /** @type {HTMLInputElement} */ (x).checked).map((x) => Number(x.getAttribute(attr)));
        const nt = val('#lv-nt');
        // arch-ok R6: elected and excluded are a count's own field names (core live-count.mjs LiveCount), not status values
        await send(doc.key, [{ op: 'count', contest: c.slug, n: Number(val('#lv-n')), totals, elected: ticked('data-elected'), excluded: ticked('data-excluded'), nonTransferable: nt === '' ? null : Number(nt), source: val('#lv-source') || null }]);
      } else if (doc && c && (what === 'declare' || what === 'reopen')) {
        await send(doc.key, [{ op: what, contest: c.slug }]);
      } else if (doc && what === 'freeze' && confirm(W.freezeConfirm)) {
        await send(doc.key, [{ op: 'freeze' }]);
      }
    } catch (err) {
      msg.textContent = fillLive(W.refused, { error: String(/** @type {Error} */ (err)?.message || err) });
    }
  }, { signal: ctx.signal });
  return W.operator;
}
