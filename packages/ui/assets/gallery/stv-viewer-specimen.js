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
 * the payload preloaded, then animateStages. The specimen then brings it to a still for the visual
 * gate, with the viewer's own controls: the pause button at once, then the last stage's marker,
 * which lays out the stage before it at rest and animates the last one. The frame is ready when
 * nothing in the animation has moved for STILL_MS.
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
/** How long nothing in the animation may move before the frame counts as still (the viewer's longest wait between moves is 300 ms). */
const STILL_MS = 800;
const POLL_MS = 100;
/** The most it waits for that (the sample's last stage takes about 3 s). */
const LIMIT_MS = 20000;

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

/** @param {number} ms @returns {Promise<void>} */
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/**
 * @param {string} _id
 * @param {HTMLElement} root  the frame's #specimen, holding the app's animation markup (route.js)
 * @param {StvViewerSample} sample
 */
export async function drawSpecimen(_id, root, sample) {
  const doc = root.ownerDocument;
  const win = /** @type {ViewerWindow} */ (doc.defaultView);
  win.civgraphViewerColours = sample.colours;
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
  /** @type {HTMLElement} */ (doc.getElementById('pause-replay')).click();
  const markers = doc.querySelectorAll('#stageNumbers .stageNumber');
  /** @type {HTMLElement} */ (markers[markers.length - 1]).click();
  const animation = /** @type {HTMLElement} */ (doc.getElementById('animation'));
  let last = '';
  let stillFor = 0;
  for (let waited = 0; waited < LIMIT_MS && stillFor < STILL_MS; waited += POLL_MS) {
    await wait(POLL_MS);
    const now = animation.innerHTML;
    stillFor = now === last ? stillFor + POLL_MS : 0;
    last = now;
  }
}
