// Opening an election that has no map: the reader is told so, with no Retry, since nothing failed (29 Dec 2026).
// In the browser: tests/browser/map-ux-review.spec.cjs.
import assert from 'node:assert/strict';
import test from 'node:test';

/** An element that keeps what is put in it: enough of a page for a notice, and for the catalogue pane's
 * controller, which the app's modules import, to wire itself to as it loads. */
const element = () => {
  const el = { children: [], attributes: {}, dataset: {}, style: {}, className: '', textContent: '', classList: { toggle() {}, add() {}, remove() {} }, querySelector: element, addEventListener() {}, setAttribute(name, value) { el.attributes[name] = value; }, appendChild(child) { el.children.push(child); return child; } };
  return el;
};
const status = element();
globalThis.document = /** @type {Document} */ (/** @type {unknown} */ ({ body: element(), createElement: element, addEventListener() {}, getElementById: () => status, querySelector: () => null, querySelectorAll: () => [] }));
globalThis.window ??= /** @type {Window & typeof globalThis} */ (/** @type {unknown} */ ({ URL, location: { hash: '', search: '', pathname: '/maps/' }, addEventListener() {} }));
const { Test2ElectionManager } = await import('@civgraph/map/app/election-manager.js');
const { MessageMethods } = await import('@civgraph/map/src/app/messages.js');

test('an election without a map says so as a message, not as a failure to try again', async (t) => {
  const entry = { body: 'Belfast Corporation', date: '1849-01-01', loadable: false, resultsOnly: false };
  const manager = Object.assign(Object.create(Test2ElectionManager.prototype), { loadSerial: 0, findEntry: () => entry });
  const error = await manager.loadElection(entry.body, entry.date).then(() => null, (/** @type {Error} */ e) => e);
  assert.equal(error.message, 'There is no map of this election.');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {});
  const app = Object.assign(Object.create(MessageMethods.prototype), { announce() {} });
  const shown = (/** @type {Error} */ e) => {
    status.children = [];
    app.showMapError(e, { retry: () => {} });
    return [status.attributes['aria-label'], ...status.children.map((/** @type {{ className: string }} */ c) => c.className)];
  };
  assert.deepEqual(shown(error), ['Message', 'map-error__text', 'map-error__close']);
  assert.deepEqual(shown(new Error('its results did not arrive')), ['Error', 'map-error__text', 'map-error__retry', 'map-error__close']);
});
