/**
 * The STV count viewer's specimen in the component gallery (route.js APP_SPECIMENS
 * 'map-stv-viewer'; gallery.js drawIslands calls drawSpecimen and waits for it).
 *
 * The viewer is classic scripts (packages/map/stv-viewer/, served at
 * /app/election-viewer-package/js/) that draw with DOM calls from their page's globals, so they are
 * loaded by URL into the specimen's own frame as the map app loads them
 * (packages/map/app/election-manager.js ensureElectionAnimationRuntime: the jQuery shim, then
 * stages2.js), with the viewer colours the app hands them. They draw route.js's sample count (the
 * one the Transfers specimen draws, views/specimens.mjs TRANSFERS_SAMPLE) as the app starts a count:
 * the payload preloaded, then animateStages, which plays the whole count and stops at its last
 * stage (the play button turns to replay). That takes the viewer about 13 s, so the frame's clock
 * runs SPEED times fast: its timers, its frame callbacks' timestamps and performance.now, alike, so
 * every wait and every movement keeps its place in the sequence. The frame is ready when the count
 * has finished and nothing in the animation has moved for STILL_MS, a still for the visual gate.
 */

/**
 * What route.js passes (the island's data-sample).
 * @typedef {{ payload: unknown, colours: unknown, selection: { date: string, electedBody: string, constituency: string } }} StvViewerSample
 */
/**
 * The frame's window, with what the scripts read and set there.
 * @typedef {Window & {
 *   $?: { preloadElectionData: (payload: unknown) => void, clearPreloadedData: () => void },
 *   animateStages?: (selection: object) => void,
 *   civgraphViewerColours?: unknown,
 * }} ViewerWindow
 */

const SCRIPTS = ['/app/js/jquery-shim.js', '/app/election-viewer-package/js/stages2.js'];
/** How many times fast the frame's clock runs while the count plays. */
const SPEED = 8;
/** How long (real time) nothing in the animation may move, once the count has finished, before the frame counts as still. */
const STILL_MS = 400;
const POLL_MS = 50;
/** The most it waits for that (real time; the sample's count takes under 2 s at SPEED, the same last frame as at its own pace). */
const LIMIT_MS = 15000;

/**
 * Run the frame's clock `speed` times fast: what its scripts wait for (setTimeout, setInterval),
 * the timestamps its frame callbacks get, and performance.now. The page's own clock is untouched.
 * @param {Window & typeof globalThis} win @param {number} speed
 */
function fastClock(win, speed) {
  const origin = win.performance.now();
  const fast = (/** @type {number} */ t) => origin + (t - origin) * speed;
  const realNow = win.performance.now.bind(win.performance);
  const realRaf = win.requestAnimationFrame.bind(win);
  const realTimeout = win.setTimeout.bind(win);
  const realInterval = win.setInterval.bind(win);
  Object.defineProperty(win.performance, 'now', { configurable: true, value: () => fast(realNow()) });
  win.requestAnimationFrame = (callback) => realRaf((t) => callback(fast(t)));
  win.setTimeout = /** @type {typeof setTimeout} */ ((/** @type {TimerHandler} */ handler, /** @type {number} */ ms = 0, /** @type {unknown[]} */ ...args) => realTimeout(handler, ms / speed, ...args));
  win.setInterval = /** @type {typeof setInterval} */ ((/** @type {TimerHandler} */ handler, /** @type {number} */ ms = 0, /** @type {unknown[]} */ ...args) => realInterval(handler, ms / speed, ...args));
}

/** @param {Document} doc @param {string} src @returns {Promise<void>} */
function loadScript(doc, src) {
  return new Promise((resolve, reject) => {
    const script = doc.createElement('script');
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`gallery: could not load ${src}`));
    doc.head.append(script);
  });
}

/** Wait on the gallery page's clock (this module's own setTimeout, not the frame's). @param {number} ms @returns {Promise<void>} */
const realWait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * @param {string} _id
 * @param {HTMLElement} root  the frame's #specimen, holding the app's animation markup (route.js)
 * @param {StvViewerSample} sample
 */
export async function drawSpecimen(_id, root, sample) {
  const doc = root.ownerDocument;
  const win = /** @type {ViewerWindow} */ (doc.defaultView);
  win.civgraphViewerColours = sample.colours;
  fastClock(/** @type {Window & typeof globalThis} */ (/** @type {unknown} */ (win)), SPEED);
  for (const src of SCRIPTS) await loadScript(doc, src);
  const { $, animateStages } = win;
  if (!$ || !animateStages) throw new Error('gallery: the STV viewer did not load');
  const container = /** @type {HTMLElement} */ (root.querySelector('#electionAnimationContainer'));
  container.style.display = 'block';
  try {
    $.preloadElectionData(sample.payload);
    animateStages({ ...sample.selection, maxWidth: Math.max(160, container.clientWidth) });
  } finally {
    $.clearPreloadedData();
  }
  const animation = /** @type {HTMLElement} */ (doc.getElementById('animation'));
  const button = /** @type {HTMLElement} */ (doc.getElementById('pause-replay'));
  let last = '';
  let stillFor = 0;
  for (let waited = 0; waited < LIMIT_MS && stillFor < STILL_MS; waited += POLL_MS) {
    await realWait(POLL_MS);
    const now = animation.innerHTML;
    stillFor = now === last && button.classList.contains('fa-repeat') ? stillFor + POLL_MS : 0;
    last = now;
  }
}
