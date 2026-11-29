/**
 * Which engine draws a contest's Transfers tab: the classic ElectionsNI viewer (stages2.js, the
 * default) or the SVG transfers view (packages/map/src/stv-transfers.mjs). The default is the map
 * app's config (renderer/config.js TRANSFERS_ENGINE_DEFAULT); a session can choose either with
 * ?transfers=svg or ?transfers=legacy, and a browser keeps a choice in localStorage
 * 'civgraph.transfersEngine' ('svg' or 'legacy'). Kept apart from the view so checking the switch
 * never loads the view's code.
 */
import { TRANSFERS_ENGINE_DEFAULT } from '../renderer/config.js';

/** @typedef {'svg' | 'legacy'} TransfersEngine */
/** @typedef {{ location?: { search?: string } | undefined, localStorage?: { getItem(key: string): string | null } | undefined }} TransfersEngineEnv */

/** @param {unknown} value @returns {TransfersEngine | null} */
function engineOf(value) {
  const text = String(value || '').toLowerCase();
  if (text === 'svg' || text === 'new') return 'svg';
  if (text === 'legacy' || text === 'classic') return 'legacy';
  return null;
}

/**
 * The engine for this page: the address, then the browser's choice, then the config.
 * @param {TransfersEngineEnv} [env] the page's global object (window); a test passes its own
 * @returns {TransfersEngine}
 */
export function transfersEngine(env = /** @type {TransfersEngineEnv} */ (globalThis)) {
  try {
    const asked = engineOf(new URLSearchParams(env.location?.search || '').get('transfers'));
    if (asked) return asked;
  } catch { /* no address */ }
  try {
    const kept = engineOf(env.localStorage?.getItem('civgraph.transfersEngine'));
    if (kept) return kept;
  } catch { /* storage blocked */ }
  return engineOf(TRANSFERS_ENGINE_DEFAULT) || 'legacy';
}
