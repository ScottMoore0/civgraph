/**
 * The Transfers tab on the SVG transfers view (packages/map/src/stv-transfers.mjs), when the
 * engine switch chooses it (transfers-engine.mjs: ?transfers=svg, or the config default). The
 * classic engine (runAnimation, stages2.js) is untouched and stays the default until the switch
 * is flipped.
 *
 * Methods of the election manager (Test2ElectionManager, packages/map/app/election-manager.js),
 * installed on its prototype by installMethods: `this` is the manager.
 */

import { loadLazyStylesheet } from '../lazy-stylesheet.mjs';

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('./election-manager').BundleResult} BundleResult */
/** @typedef {HTMLElement & { __stvTransfers?: import('../stv-transfers.mjs').TransfersController }} TransfersMount */

export class TransfersSvgMethods {
  /**
   * Draw the selected contest's count in the Transfers tab with the SVG view. The view's code is
   * loaded on first use; the payload, on the lite API path, is fetched as runAnimation fetches it.
   * @this {ElectionManager}
   * @param {BundleResult} result
   */
  async runSvgTransfers(result) {
    const ready = /** @type {HTMLElement | null} */ (document.querySelector('#electionPaneContent .test2-election-animation-ready'));
    const status = document.getElementById('test2ElectionAnimationStatus');
    if (!ready) return;
    const bundle = this.activeBundle;
    await this.ensureAnimationPayload(result);
    if (!result?.animationPayload) {
      if (status) status.textContent = 'The transfer animation could not be loaded. Reopen the constituency to try again.';
      return;
    }
    // The view's rules are a lazy sheet (packages/map/app/stv-transfers.css), loaded with its code.
    const [{ mountStvTransfers }] = await Promise.all([import('../stv-transfers.mjs'), loadLazyStylesheet('stv-transfers')]);
    // The pane was redrawn while the code loaded: this run is stale.
    if (!ready.isConnected) return;
    /** @type {TransfersMount | null} */
    let mount = ready.querySelector('.stv-transfers-mount');
    if (!mount) {
      mount = /** @type {TransfersMount} */ (document.createElement('div'));
      mount.className = 'stv-transfers-mount';
      ready.prepend(mount);
    }
    const legacy = document.getElementById('electionAnimationContainer');
    if (legacy) legacy.style.display = 'none';
    if (status) status.textContent = '';
    mountStvTransfers(mount, {
      payload: result.animationPayload,
      constituency: String(result.constituency || ''),
      bodySlug: bundle?.bodySlug,
      body: bundle?.body,
    }, {
      fitTo: document.getElementById('electionPaneContent'),
      title: [result.constituency, bundle?.displayTitle].filter(Boolean).join(', '),
    });
  }
}
