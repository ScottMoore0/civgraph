// Opening an election that has no map: the reader is told so in the approved words, with no Retry (29 Dec 2026).
// In the browser: tests/browser/map-ux-review.spec.cjs.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Test2ElectionManager } from '../../packages/map/app/election-manager.js';
import { MessageMethods } from '../../packages/map/src/app/messages.js';

/** An element that keeps what is put in it: enough of the page for a notice. @param {string} tag */
const element = (tag) => {
  const el = { tag, children: [], dataset: {}, className: '', textContent: '', attributes: {}, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, setAttribute(name, value) { el.attributes[name] = value; }, appendChild(child) { el.children.push(child); return child; } };
  return el;
};

test('an election without a map says so as a message, not as a failure to try again', async (t) => {
  const entry = { body: 'Belfast Corporation', date: '1849-01-01', loadable: false, resultsOnly: false };
  const manager = Object.assign(Object.create(Test2ElectionManager.prototype), { loadSerial: 0, findEntry: () => entry });
  const error = await manager.loadElection(entry.body, entry.date).then(() => null, (/** @type {Error} */ e) => e);
  assert.equal(error.message, 'There is no map of this election.');

  const status = element('div');
  const before = globalThis.document;
  globalThis.document = /** @type {Document} */ (/** @type {unknown} */ ({ getElementById: () => status, createElement: element }));
  t.after(() => { globalThis.document = before; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(console, 'warn', () => {});
  const app = Object.assign(Object.create(MessageMethods.prototype), { announce() {} });
  const parts = () => status.children.splice(0).map((/** @type {{ className: string }} */ c) => c.className);

  app.showMapError(error, { retry: () => {} });
  assert.deepEqual([parts(), status.attributes['aria-label']], [['map-error__text', 'map-error__close'], 'Message']);
  app.showMapError(new Error('its results did not arrive'), { retry: () => {} });
  assert.deepEqual([parts(), status.attributes['aria-label']], [['map-error__text', 'map-error__retry', 'map-error__close'], 'Error']);
});
