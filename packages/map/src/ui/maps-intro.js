// @ts-check
/**
 * The Maps page's introduction (Phelim Birch's closeable header; owner, 23 Dec 2026, item 1h): the
 * close button hides it, and a reader who has closed it does not see it again on this browser.
 * Unit test maps-intro.test.mjs.
 */
import { setHidden } from '../state-helpers.mjs';

/** The browser's record that the reader closed it. */
export const MAPS_INTRO_KEY = 'civgraph.mapsIntro.hidden';

/** @typedef {{ getItem(key: string): string | null, setItem(key: string, value: string): void }} IntroStorage */

/**
 * Hides the introduction if the reader closed it before, and wires its close button.
 * @param {{ getElementById(id: string): HTMLElement | null }} doc
 * @param {IntroStorage | null} storage  localStorage, or null where it cannot be used
 * @param {AbortSignal} [signal]  removes the listener when the page's controller goes
 * @returns {boolean} whether the introduction shows
 */
export function setupMapsIntro(doc, storage, signal) {
  const intro = doc.getElementById('mapsIntro');
  if (!intro) return false;
  const read = () => { try { return storage?.getItem(MAPS_INTRO_KEY) === '1'; } catch { return false; } };
  if (read()) { setHidden(intro, true); return false; }
  doc.getElementById('mapsIntroClose')?.addEventListener('click', () => {
    setHidden(intro, true);
    try { storage?.setItem(MAPS_INTRO_KEY, '1'); } catch { /* a private window: closed for this visit only */ }
    doc.getElementById('searchInput')?.focus();
  }, signal ? { signal } : undefined);
  return true;
}
