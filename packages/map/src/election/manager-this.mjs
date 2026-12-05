/**
 * The manager as the type check sees it inside its own methods.
 *
 * Moved verbatim out of packages/map/app/election-manager.js (R8b).
 */

/** @typedef {import('./election-manager').ElectionManager} ElectionManager */
/** @typedef {import('../../app/election-manager.js').Test2ElectionManager} Test2ElectionManager */

/**
 * The manager with the methods installMethods puts on its prototype, as the type check sees it.
 * @param {Test2ElectionManager} manager
 * @returns {ElectionManager}
 */
export const withMethods = (manager) => /** @type {ElectionManager} */ (/** @type {unknown} */ (manager));
