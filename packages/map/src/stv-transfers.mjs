/**
 * The SVG transfers view, the browser half: `mountStvTransfers` draws a contest's count into a
 * container and plays it, stage by stage (or count by count), with play and pause, step, a
 * stage slider, the keys, a flow view of the whole count and an image export.
 *
 * The drawing is the pure renderers' (views/stv-transfers-*.mjs); this module only measures,
 * animates and wires. Each stage is animated from the frame before it to its own: the donors'
 * bars shrink while their votes travel to the candidates who gain them, those bars grow, then the
 * rows move to their new order (the final frame is drawn, and each row slides from where it was).
 * Only transforms are animated (the Web Animations API, on the same transform the renderer writes
 * as an attribute), never layout, so a mid-range phone keeps up.
 *
 * The layout comes from the container's real width and the height left in `fitTo` (the results
 * pane) below it, and is redone, debounced, when either changes; a stage being animated is
 * finished first. With prefers-reduced-motion nothing moves: each stage is drawn as it ends, and
 * Play steps through them.
 *
 * Cleans up after itself (R8): `destroy()`, or the `signal` aborting, cancels the animations, the
 * timers and the observers and removes the listeners; a stale run (a newer step, a destroyed view)
 * changes nothing.
 */
import { slugify } from '../../core/src/format.js';
import { TRANSFERS_PLAYBACK } from './election/transfers-playback-state.mjs';
import { createState } from './state-helpers.mjs';
import { TRANSFERS_COLOURS } from './views/colours.mjs';
import { strokeIconSvg, TRANSFERS_ICON_PATHS } from './views/icons.mjs';
import { layoutTransfersBars, layoutTransfersFlow, NT_ROW_ID, transfersFrame } from './views/stv-transfers-layout.mjs';
import {
  buildTransfersModel, fillTransfersText, transferStageHeading, transferStageNotes, transferStagePosition, transfersModelNotes, TRANSFERS_TEXT,
} from './views/stv-transfers-model.mjs';
import { renderTransfersBarsSvg, renderTransfersFlowSvg, transfersExportSvg, transfersShellHtml } from './views/stv-transfers-svg.mjs';

/** @typedef {import('./views/stv-transfers-model.mjs').TransfersModel} TransfersModel */
/** @typedef {import('./views/stv-transfers-model.mjs').TransfersInput} TransfersInput */
/** @typedef {import('./views/stv-transfers-layout.mjs').TransfersBarsLayout} TransfersBarsLayout */
/** @typedef {import('./views/stv-transfers-layout.mjs').TransfersFrame} TransfersFrame */
/** @typedef {import('./views/stv-transfers-layout.mjs').TransfersFlowLayout} TransfersFlowLayout */
/** @typedef {import('./views/stv-transfers-layout.mjs').TransfersMeasure} TransfersMeasure */
/** @typedef {import('./election/transfers-playback-state.mjs').TransfersPlayback} TransfersPlayback */
/** @typedef {'stages' | 'flow'} TransfersView */

/**
 * @typedef {{
 *   signal?: AbortSignal | undefined,
 *   fitTo?: Element | null | undefined,
 *   autoplay?: boolean | undefined,
 *   reducedMotion?: boolean | undefined,
 *   title?: string | undefined,
 *   download?: ((url: string, filename: string) => void) | undefined,
 *   speed?: number | undefined
 * }} TransfersOptions
 * @typedef {{
 *   model: TransfersModel,
 *   play: () => void, pause: () => void, next: () => void, previous: () => void,
 *   seek: (index: number) => void, setView: (view: TransfersView) => void,
 *   state: () => TransfersPlayback, index: () => number, view: () => TransfersView,
 *   exportSvg: () => { svg: string, width: number, height: number, filename: string },
 *   relayout: () => void, destroy: () => void
 * }} TransfersController
 */

/** Phase lengths, ms, at speed 1. */
const TIMING = Object.freeze({ highlight: 220, travel: 720, stagger: 28, grow: 320, reorder: 420, hold: 900, first: 900, reducedHold: 1600 });
const EASE = 'cubic-bezier(.4,0,.2,1)';

/**
 * A text measurer on a canvas in the container's font; the estimate when there is no canvas.
 * @param {Element} root
 * @returns {TransfersMeasure | undefined}
 */
function transfersTextMeasurer(root) {
  try {
    const context = root.ownerDocument.createElement('canvas').getContext('2d');
    if (!context) return undefined;
    const family = getComputedStyle(root).fontFamily || 'sans-serif';
    return (text, size, bold = false) => {
      context.font = `${bold ? '700' : '400'} ${size}px ${family}`;
      return context.measureText(String(text)).width;
    };
  } catch {
    return undefined;
  }
}

/** A CSS transform for an SVG element: the attribute's translate and scale, in px. */
function cssTransform(/** @type {number} */ x, /** @type {number} */ y, sx = 1) {
  return `translate(${x}px, ${y}px) scale(${sx}, 1)`;
}

/**
 * Draw a contest's transfers into `container` and play them.
 * @param {HTMLElement & { __stvTransfers?: TransfersController }} container
 * @param {TransfersInput} input
 * @param {TransfersOptions} [options]
 * @returns {TransfersController}
 */
export function mountStvTransfers(container, input, options = {}) {
  container.__stvTransfers?.destroy();
  const doc = container.ownerDocument;
  const win = doc.defaultView || window;
  const model = buildTransfersModel(input);
  const speed = options.speed && options.speed > 0 ? options.speed : 1;
  const reduced = options.reducedMotion ?? Boolean(win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const aborter = new AbortController();
  const signal = aborter.signal;
  options.signal?.addEventListener('abort', () => destroy(), { once: true, signal });
  const last = Math.max(0, model.stages.length - 1);
  const name = options.title || model.constituency;
  const icon = (/** @type {keyof typeof TRANSFERS_ICON_PATHS} */ key) => strokeIconSvg(TRANSFERS_ICON_PATHS[key], 'stv-transfers__icon');
  const hasFlow = model.kind === 'stv' && model.stages.length > 1;

  const root = doc.createElement('section');
  root.className = 'stv-transfers';
  root.setAttribute('aria-label', fillTransfersText(TRANSFERS_TEXT.region, { name }));
  root.innerHTML = transfersShellHtml(model, { name });
  container.replaceChildren(root);

  const q = (/** @type {string} */ sel) => /** @type {HTMLElement | null} */ (root.querySelector(sel));
  const stageEl = q('.stv-transfers__stage');
  const slider = /** @type {HTMLInputElement | null} */ (q('.stv-transfers__slider'));
  const playButton = q('[data-act="play"]');
  const numberEl = q('.stv-transfers__number');
  const actionEl = q('.stv-transfers__action');
  const notesEl = q('.stv-transfers__notes');
  const positionEl = q('.stv-transfers__position');
  const measure = transfersTextMeasurer(root);
  const playback = createState(TRANSFERS_PLAYBACK);
  /** @type {TransfersView} */
  let view = 'stages';
  let index = 0;
  let runToken = 0;
  /** @type {Animation[]} */
  let running = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let holdTimer = null;
  /** @type {((held: boolean) => void) | null} */
  let holdResolve = null;
  let driveId = 0;
  let liveDrive = 0;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let resizeTimer = null;
  /** @type {TransfersBarsLayout | null} */
  let layout = null;
  /** @type {TransfersFlowLayout | null} */
  let flow = null;
  let box = { width: 0, height: 0 };
  let destroyed = false;
  const ntColour = TRANSFERS_COLOURS['nonTransferable'] || '';
  const pooledColour = TRANSFERS_COLOURS['pooled'] || ntColour;

  /** The box the drawing has: the stage's width, and the height left below it in `fitTo`. */
  function measureBox() {
    if (!stageEl) return { width: 0, height: 0 };
    const width = Math.floor(stageEl.clientWidth || container.clientWidth || 0);
    const fit = options.fitTo instanceof win.Element ? options.fitTo : null;
    let height = 0;
    if (fit) {
      const fitRect = fit.getBoundingClientRect();
      const top = stageEl.getBoundingClientRect().top - fitRect.top + fit.scrollTop;
      height = Math.max(fit.clientHeight * 0.45, fit.clientHeight - (top - fit.scrollTop) - 12);
    } else {
      height = stageEl.clientHeight || win.innerHeight * 0.6;
    }
    return { width, height: Math.max(180, Math.floor(height)) };
  }

  function ensureLayout() {
    box = measureBox();
    layout = layoutTransfersBars(model, { ...box, measure });
    flow = hasFlow ? layoutTransfersFlow(model, { ...box, measure }, {
      ntColour, pooledColour,
      stageLabel: (i) => String(model.stages[i]?.number ?? i + 1),
      stageTitle: (i) => transferStageHeading(model, i).full,
    }) : null;
  }

  /** @param {number} i */
  const frameAt = (i) => transfersFrame(model, /** @type {TransfersBarsLayout} */ (layout), i, { ntColour });

  /** The heading, notes, slider and button for stage `i`. @param {number} i */
  function paintChrome(i) {
    const heading = transferStageHeading(model, i);
    if (numberEl) numberEl.textContent = heading.number;
    if (actionEl) actionEl.textContent = heading.action;
    if (notesEl) notesEl.textContent = transferStageNotes(model, i).join(' · ');
    if (slider) {
      slider.value = String(i);
      slider.setAttribute('aria-valuetext', `${transferStagePosition(model, i)}: ${heading.action}`);
    }
    if (positionEl) positionEl.textContent = `${model.stages[i]?.number ?? i + 1} / ${model.stages[last]?.number ?? last + 1}`;
    const playing = playback.is('playing');
    if (playButton) {
      playButton.setAttribute('aria-pressed', String(playing));
      playButton.setAttribute('aria-label', playing ? TRANSFERS_TEXT.pause : TRANSFERS_TEXT.play);
      playButton.title = playing ? TRANSFERS_TEXT.pause : TRANSFERS_TEXT.play;
      playButton.innerHTML = icon(playing ? 'pause' : 'play');
    }
    root.dataset['stage'] = String(i);
    root.dataset['playback'] = playback.state();
  }

  /** Stage `i` at rest, in the current view. @param {number} i */
  function drawStatic(i) {
    if (!stageEl || !layout) return;
    if (view === 'flow' && flow) {
      stageEl.innerHTML = renderTransfersFlowSvg(model, flow, { label: fillTransfersText(TRANSFERS_TEXT.flowLabel, { name }) });
      markFlowStage(i);
    } else {
      stageEl.innerHTML = renderTransfersBarsSvg(model, layout, frameAt(i));
    }
    stageEl.dataset['view'] = view;
    paintChrome(i);
  }

  /** The flow view's current stage: a band behind the columns it joins. @param {number} i */
  function markFlowStage(i) {
    const svg = stageEl?.querySelector('svg');
    if (!svg || !flow) return;
    svg.querySelector('.stv-flow__current')?.remove();
    const a = flow.columns[Math.max(0, i - 1)];
    const b = flow.columns[i];
    if (!a || !b) return;
    const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('class', 'stv-flow__current');
    const x0 = i ? a.x : b.x - 8;
    rect.setAttribute('x', String(x0 - 4));
    rect.setAttribute('y', '0');
    rect.setAttribute('width', String(Math.max(16, b.x - x0 + 8)));
    rect.setAttribute('height', String(flow.height));
    svg.insertBefore(rect, svg.firstChild);
    svg.querySelectorAll('.stv-flow__column').forEach((el, k) => el.classList.toggle('is-current', k === i));
  }

  function cancelRunning() {
    for (const a of running) { try { a.cancel(); } catch { /* finished */ } }
    running = [];
  }

  function clearHold() {
    if (holdTimer !== null) { clearTimeout(holdTimer); holdTimer = null; }
    const resolve = holdResolve;
    holdResolve = null;
    resolve?.(false);
  }

  /**
   * Animate one element's transform; kept so Pause can hold it and a seek can drop it.
   * @param {Element} el @param {string} from @param {string} to @param {number} duration @param {number} [delay]
   */
  function tween(el, from, to, duration, delay = 0) {
    if (typeof /** @type {{ animate?: unknown }} */ (el).animate !== 'function') return null;
    const a = el.animate([{ transform: from }, { transform: to }], { duration: duration / speed, delay: delay / speed, easing: EASE, fill: 'both' });
    running.push(a);
    if (playback.is('paused')) a.pause();
    return a;
  }

  /** @param {Array<Animation | null>} list */
  const allFinished = (list) => Promise.all(list.filter(Boolean).map((a) => /** @type {Animation} */ (a).finished.catch(() => null)));

  /**
   * Animate the move from stage i - 1 to stage i in the stage view; resolves false when a newer
   * run or a destroy made it stale.
   * @param {number} i
   */
  async function animateStage(i) {
    const token = ++runToken;
    if (!stageEl || !layout) return false;
    const L = layout;
    const from = i > 0 ? frameAt(i - 1) : { ...frameAt(0), rows: frameAt(0).rows.map((r) => ({ ...r, length: 0, value: '', status: '' })) };
    const to = frameAt(i);
    stageEl.innerHTML = renderTransfersBarsSvg(model, L, from);
    stageEl.dataset['view'] = 'stages';
    paintChrome(i);
    const svg = stageEl.querySelector('svg');
    if (!svg) return true;
    const rowEl = (/** @type {string} */ id) => svg.querySelector(`[data-row="${CSS.escape(id)}"]`);
    const toById = new Map(to.rows.map((r) => [r.id, r]));
    const fromById = new Map(from.rows.map((r) => [r.id, r]));
    /** @type {Array<Animation | null>} */
    const phase = [];
    if (i === 0) {
      for (const r of to.rows) {
        const el = rowEl(r.id);
        const bar = el?.querySelector('.stv-transfers__bar');
        if (bar) phase.push(tween(bar, cssTransform(L.plotX, 0, 0), cssTransform(L.plotX, 0, L.plotWidth ? r.length / L.plotWidth : 0), TIMING.first));
      }
    } else {
      const stage = model.stages[i];
      const donors = stage ? [...stage.surpluses, ...stage.exclusions, ...stage.unknown] : [];
      donors.forEach((d) => rowEl(d.id)?.classList.add('is-donor'));
      const packets = svg.querySelector('.stv-transfers__packets');
      // Where the votes leave from: the donor's bar end (several donors: their middle row).
      const donorRows = donors.map((d) => fromById.get(d.id)).filter(Boolean);
      const srcY = donorRows.length ? donorRows.reduce((s, r) => s + /** @type {{ y: number }} */ (r).y, 0) / donorRows.length : L.top;
      const main = donors.length ? donors.reduce((a, b) => (b.amount > a.amount ? b : a)) : null;
      const mainTo = main ? toById.get(main.id) : null;
      let srcX = L.plotX + (mainTo ? mainTo.length : 0);
      const colour = donors.length === 1 && main ? (model.candidates.find((c) => c.id === main.id)?.colour || pooledColour) : pooledColour;
      /** @type {Array<{ id: string, amount: number }>} */
      const targets = [...(stage?.gains || [])];
      if (stage && stage.nonTransferable > 0.005 && L.ntRow) targets.push({ id: NT_ROW_ID, amount: stage.nonTransferable });
      targets.forEach((t, k) => {
        const a = fromById.get(t.id);
        const b = toById.get(t.id);
        if (!a || !b || !packets) return;
        const w = Math.max(2, t.amount * L.scale);
        const rect = doc.createElementNS('http://www.w3.org/2000/svg', 'rect');
        rect.setAttribute('class', 'stv-transfers__packet');
        rect.setAttribute('x', '0');
        rect.setAttribute('y', String(L.barOffset));
        rect.setAttribute('width', String(Math.round(w * 10) / 10));
        rect.setAttribute('height', String(L.barHeight));
        rect.setAttribute('fill', t.id === NT_ROW_ID ? ntColour : colour);
        rect.setAttribute('transform', `translate(${srcX},${srcY})`);
        packets.appendChild(rect);
        phase.push(tween(rect, cssTransform(srcX, srcY), cssTransform(L.plotX + a.length, a.y), TIMING.travel, TIMING.highlight + k * TIMING.stagger));
        srcX += main && donors.length === 1 ? w : 0;
      });
      // Every bar whose length changes: donors shrink with the travel, the rest grow as it lands.
      for (const r of from.rows) {
        const b = toById.get(r.id);
        const el = rowEl(r.id);
        if (!b || !el || Math.abs(b.length - r.length) < 0.1) continue;
        const shrinking = b.length < r.length;
        const delay = shrinking ? TIMING.highlight : TIMING.highlight + TIMING.travel * 0.85;
        const duration = shrinking ? TIMING.travel : TIMING.grow;
        const bar = el.querySelector('.stv-transfers__bar');
        if (bar) phase.push(tween(bar, cssTransform(L.plotX, 0, L.plotWidth ? r.length / L.plotWidth : 0), cssTransform(L.plotX, 0, L.plotWidth ? b.length / L.plotWidth : 0), duration, delay));
        const value = el.querySelector('.stv-transfers__value');
        if (value && !L.compact) phase.push(tween(value, cssTransform(r.valueX, 0), cssTransform(b.valueX, 0), duration, delay));
      }
      if (from.thresholdX !== null && to.thresholdX !== null && Math.abs(from.thresholdX - to.thresholdX) > 0.1) {
        const line = svg.querySelector('.stv-transfers__threshold');
        if (line) phase.push(tween(line, cssTransform(from.thresholdX, 0), cssTransform(to.thresholdX, 0), TIMING.travel, TIMING.highlight));
      }
    }
    await allFinished(phase);
    if (token !== runToken || destroyed) return false;
    // The stage's own frame, each row sliding from where it stood.
    running = [];
    stageEl.innerHTML = renderTransfersBarsSvg(model, L, to);
    const svg2 = stageEl.querySelector('svg');
    /** @type {Array<Animation | null>} */
    const moves = [];
    for (const r of to.rows) {
      const before = fromById.get(r.id);
      const el = svg2?.querySelector(`[data-row="${CSS.escape(r.id)}"]`);
      if (!before || !el || Math.abs(before.y - r.y) < 0.5) continue;
      moves.push(tween(el, cssTransform(0, before.y), cssTransform(0, r.y), TIMING.reorder));
    }
    await allFinished(moves);
    if (token !== runToken || destroyed) return false;
    running = [];
    return true;
  }

  /** Show stage `i`: animated in the stage view unless motion is reduced. @param {number} i */
  async function showStage(i) {
    index = Math.max(0, Math.min(last, i));
    if (reduced || view === 'flow' || !layout) {
      ++runToken;
      drawStatic(index);
      return true;
    }
    const ok = await animateStage(index);
    if (ok) drawStatic(index);
    return ok;
  }

  /** Wait out the pause between two stages; false when Pause, a seek or a destroy ended it. */
  function hold() {
    clearHold();
    return new Promise((resolve) => {
      holdResolve = resolve;
      holdTimer = setTimeout(() => { holdTimer = null; holdResolve = null; resolve(true); }, (reduced ? TIMING.reducedHold : TIMING.hold) / speed);
    });
  }

  /**
   * The one loop that moves the count on: while playing, stage after stage with a hold between;
   * while stepping, one stage, then paused. A newer drive (or a seek) ends an older one.
   * @param {number} id
   */
  async function drive(id) {
    const alive = () => id === driveId && !destroyed;
    while (alive() && (playback.is('playing') || playback.is('stepping'))) {
      if (index >= last) { playback.to('finished'); paintChrome(index); return; }
      const ok = await showStage(index + 1);
      if (!ok || !alive()) return;
      if (playback.is('stepping')) { playback.to(index >= last ? 'finished' : 'paused'); paintChrome(index); return; }
      if (!playback.is('playing')) return;
      if (index >= last) { playback.to('finished'); paintChrome(index); return; }
      const held = await hold();
      if (!held || !alive()) return;
    }
  }

  function kick() {
    const id = ++driveId;
    liveDrive = id;
    void drive(id).finally(() => { if (liveDrive === id) liveDrive = 0; });
  }

  function play() {
    if (destroyed || model.kind === 'none' || playback.is('playing')) return;
    if (playback.is('finished') || index >= last) {
      // From the end, Play starts again from the first stage.
      seek(0);
      index = -1;
      playback.to('playing');
      paintChrome(0);
      kick();
      return;
    }
    playback.to('playing');
    paintChrome(index);
    if (running.length && liveDrive) {
      // A stage paused part-way: play it out; its drive goes on from there.
      for (const a of running) a.play();
      return;
    }
    kick();
  }

  function pause() {
    if (!playback.is('playing') && !playback.is('stepping')) return;
    playback.to('paused');
    clearHold();
    for (const a of running) a.pause();
    paintChrome(index);
  }

  /** @param {number} i */
  function seek(i) {
    clearHold();
    cancelRunning();
    ++runToken;
    ++driveId;
    const target = Math.max(0, Math.min(last, Math.round(i)));
    /** @type {TransfersPlayback} */
    const rest = target >= last ? 'finished' : 'paused';
    if (!playback.is(rest)) playback.to(rest);
    index = target;
    drawStatic(index);
  }

  function next() {
    if (running.length) { seek(index); return; } // finish the stage in flight at once
    if (index >= last) return;
    clearHold();
    if (!playback.is('stepping')) playback.to('stepping');
    kick();
  }

  function previous() {
    seek(index - 1);
  }

  /** @param {TransfersView} v */
  function setView(v) {
    if (!hasFlow && v === 'flow') return;
    view = v;
    root.querySelectorAll('.stv-transfers__view').forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset['view'] === v)));
    cancelRunning();
    ++runToken;
    drawStatic(index);
    if (playback.is('playing')) kick();
  }

  function relayout() {
    if (destroyed) return;
    const nextBox = measureBox();
    if (layout && Math.abs(nextBox.width - box.width) < 2 && Math.abs(nextBox.height - box.height) < 2) return;
    const wasPlaying = playback.is('playing');
    cancelRunning();
    ++runToken;
    ensureLayout();
    drawStatic(index);
    if (wasPlaying) kick();
  }

  /** The current view as a standalone image. */
  function exportSvg() {
    if (!layout) ensureLayout();
    const L = /** @type {TransfersBarsLayout} */ (layout);
    const heading = transferStageHeading(model, index);
    const drawing = view === 'flow' && flow
      ? { svg: renderTransfersFlowSvg(model, flow), width: flow.width, height: flow.height, font: flow.font }
      : { svg: renderTransfersBarsSvg(model, L, frameAt(index)), width: L.width, height: L.height, font: L.font };
    const out = transfersExportSvg(drawing.svg, {
      width: drawing.width, height: drawing.height, font: drawing.font, title: name,
      subtitle: view === 'flow' ? fillTransfersText(TRANSFERS_TEXT.flowLabel, { name }) : heading.full,
      notes: [...(view === 'flow' ? [] : transferStageNotes(model, index)), ...transfersModelNotes(model)],
    });
    const stem = slugify(`transfers ${name} ${view === 'flow' ? 'flow' : heading.number}`);
    return { ...out, filename: `${stem}.svg` };
  }

  /** @param {string} url @param {string} filename */
  function deliver(url, filename) {
    if (options.download) options.download(url, filename);
    else {
      const a = doc.createElement('a');
      a.href = url;
      a.download = filename;
      doc.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function downloadPng() {
    const out = exportSvg();
    const { svgToPng } = await import('../app/map-image-export.js');
    const blob = await svgToPng(out.svg, out.width, out.height, 2);
    if (destroyed) return;
    deliver(URL.createObjectURL(blob), out.filename.replace(/\.svg$/, '.png'));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    ++runToken;
    clearHold();
    if (resizeTimer !== null) clearTimeout(resizeTimer);
    cancelRunning();
    observer?.disconnect();
    aborter.abort();
    if (container.__stvTransfers === controller) delete container.__stvTransfers;
  }

  // Wiring.
  root.addEventListener('click', (event) => {
    const target = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (event.target).closest?.('button'));
    if (!target || !root.contains(target)) return;
    const act = target.dataset['act'];
    if (target.dataset['view']) setView(target.dataset['view'] === 'flow' ? 'flow' : 'stages');
    else if (act === 'play') { if (playback.is('playing')) pause(); else play(); }
    else if (act === 'next') next();
    else if (act === 'previous') previous();
    else if (act === 'restart') { seek(0); }
    else if (act === 'svg') { const out = exportSvg(); deliver(URL.createObjectURL(new Blob([out.svg], { type: 'image/svg+xml;charset=utf-8' })), out.filename); }
    else if (act === 'png') void downloadPng().catch((error) => { if (notesEl) notesEl.textContent = String(/** @type {Error} */ (error)?.message || error); });
  }, { signal });
  slider?.addEventListener('input', () => seek(Number(slider.value)), { signal });
  root.addEventListener('keydown', (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (target === slider) return;
    const onButton = target.tagName === 'BUTTON';
    const key = event.key;
    if ((key === ' ' && !onButton) || key === 'k' || key === 'K') { event.preventDefault(); if (playback.is('playing')) pause(); else play(); }
    else if (key === 'ArrowRight' || key === 'l' || key === 'L') { event.preventDefault(); pause(); next(); }
    else if (key === 'ArrowLeft' || key === 'j' || key === 'J') { event.preventDefault(); pause(); previous(); }
    else if (key === 'Home') { event.preventDefault(); seek(0); }
    else if (key === 'End') { event.preventDefault(); seek(last); }
  }, { signal });
  /** @type {ResizeObserver | null} */
  const observer = typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(() => {
    if (resizeTimer !== null) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { resizeTimer = null; if (!root.isConnected) { destroy(); return; } relayout(); }, 120);
  }) : null;
  if (observer && stageEl) {
    observer.observe(stageEl);
    if (options.fitTo instanceof win.Element) observer.observe(options.fitTo);
  }

  /** @type {TransfersController} */
  const controller = {
    model,
    play, pause, next, previous, seek, setView,
    state: () => playback.state(),
    index: () => index,
    view: () => view,
    exportSvg,
    relayout,
    destroy,
  };
  container.__stvTransfers = controller;
  if (model.kind !== 'none') {
    ensureLayout();
    if (options.autoplay !== false && !reduced && last > 0) {
      index = -1;
      playback.to('playing');
      paintChrome(0);
      kick();
    } else {
      drawStatic(0);
    }
  }
  return controller;
}
