/**
 * A small panel over the map, above a strip under it: a statistic's key and notes, what is
 * approximate on a map, an election's hatching (test2.css .test2-statistic-key).
 * @param {string} stripId @param {string} html @param {string} label
 * @param {HTMLElement} [anchor] what opened it: it has the focus again after
 * @returns {boolean} false where the browser has no popovers
 */
export function stripPopUp(stripId, html, label, anchor) {
  const strip = document.getElementById(stripId);
  const panel = document.createElement('div');
  if (!strip || !panel.showPopover) return false;
  panel.className = 'test2-statistic-key';
  panel.popover = 'auto';
  // In the tab order: a long key scrolls, and the keyboard scrolls it once it has the focus (axe
  // scrollable-region-focusable, w52-stats).
  panel.tabIndex = 0;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', label);
  panel.innerHTML = html;
  const at = strip.getBoundingClientRect();
  const from = anchor?.getBoundingClientRect().left ?? at.left;
  panel.style.left = `${Math.max(at.left + 8, Math.min(from, at.right - Math.min(300, window.innerWidth - 16) - 8))}px`;
  panel.style.bottom = `${window.innerHeight - at.top + 6}px`;
  panel.addEventListener('toggle', (event) => {
    if (/** @type {ToggleEvent} */ (event).newState !== 'closed') return;
    if (panel.contains(document.activeElement) || document.activeElement === document.body) (anchor?.isConnected ? anchor : /** @type {HTMLElement | null} */ (strip.querySelector('button')))?.focus({ preventScroll: true });
    panel.remove();
  });
  document.body.appendChild(panel);
  panel.showPopover();
  panel.focus({ preventScroll: true });
  return true;
}
