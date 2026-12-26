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

/**
 * The viewer's scripts at paths served from the source tree (packages/served.json). The map app asks
 * for the shim at /app/js/jquery-shim.js, a copy npm run build makes: the gallery must draw without
 * that build (CI's visual job makes none, and failed on it from 6 to 26 Dec 2026).
 */
export const SCRIPTS = ['/src/jquery-shim.js', '/app/election-viewer-package/js/stages2.js'];
/** How many times fast the frame's clock runs while the count plays. */
const SPEED = 8;
/** How long (real time) nothing in the animation may move, once the count has finished, before the frame counts as still. */
const STILL_MS = 400;
const POLL_MS = 50;
/** The most it waits for that (real time; the sample's count takes under 2 s at SPEED, the same last frame as at its own pace). */
const LIMIT_MS = 15000;
/**
 * The specimen draws the count as the map app lays it out to fit its pane
 * (packages/map/src/election/animation-fit.mjs, ElectionManager.layoutAnimation): fitted to the room
 * it has, its text kept inside it; narrower than PHONE_WIDTH of room (a phone), compact (no
 * percentage column, no "+ transfer" figures) and at the smallest readable scale, the scale a
 * phone's room comes to (0.55 on a 375px phone). The engine's own layout, which the app shows only
 * until it fits it, leaves 420px beside the bars for text and ran past the frame (w42-cleanup, owner
 * 5 Dec 2026, item 24).
 */
const PHONE_WIDTH = 480;
const PHONE_SCALE = 0.55;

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
 * Scale a count still wider than its room to fit it, from the top left, as the map app scales a
 * drawing wider than its pane (ElectionManager.scaleAnimation): the container takes its drawn width
 * and a transform, and gives back the space the transform saves with negative margins. The
 * gallery's frames are narrower than the app's pane (its phone-width frame narrower than a phone's
 * pane), so without this the frame cut the count off on the right.
 * @param {HTMLElement} container @param {HTMLElement} stage the count's #animation @param {number} room
 */
function fitToRoom(container, stage, room) {
  // The drawn width as the app measures it (ElectionManager.animationNaturalSize): the stage's box
  // and the right-hand edge of every row's text, which runs past its bar.
  const left = stage.getBoundingClientRect().left;
  let natural = stage.offsetWidth;
  for (const el of /** @type {NodeListOf<HTMLElement>} */ (stage.querySelectorAll(':scope > .candidateLabel, :scope > .pctLabel, :scope > [id^="candidate"], :scope > .static-text-label, :scope > .static-info-bar, :scope > #quota-header-label'))) {
    natural = Math.max(natural, el.getBoundingClientRect().left - left + Math.max(el.scrollWidth, el.offsetWidth));
  }
  if (natural <= room + 1) return;
  const chrome = container.offsetWidth - room;
  const width = Math.ceil(natural + chrome);
  const scale = container.offsetWidth / width;
  container.style.width = `${width}px`;
  container.style.maxWidth = 'none';
  const height = container.offsetHeight;
  container.style.transformOrigin = '0 0';
  container.style.transform = `scale(${scale})`;
  container.style.marginRight = `${-width * (1 - scale)}px`;
  container.style.marginBottom = `${-height * (1 - scale)}px`;
}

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
  // The room the count has: the container's content width, as the map app measures it
  // (ElectionManager.animationRoom takes the container's padding and border off), so the drawing
  // stays inside the container's edge.
  const style = win.getComputedStyle(container);
  const room = Math.floor(container.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
  const phone = room < PHONE_WIDTH;
  const scale = phone ? PHONE_SCALE : 1;
  container.style.setProperty('--ev-k', String(scale));
  container.classList.add('ev-fit');
  container.classList.toggle('ev-compact', phone);
  try {
    $.preloadElectionData(sample.payload);
    animateStages({ ...sample.selection, maxWidth: Math.max(160, room), scale, fit: true, compact: phone });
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
  fitToRoom(container, animation, room);
}
