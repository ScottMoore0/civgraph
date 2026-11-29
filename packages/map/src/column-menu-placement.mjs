/**
 * Where a table's sort-and-filter column menu goes on screen (review of 28 Nov 2026, E2): in
 * viewport coordinates for position: fixed, inside the visible viewport (the visual viewport on
 * a phone, which the on-screen keyboard shrinks). Pure; the menus measure and then ask.
 */
/**
 * The visible part of the window a position: fixed menu may use: the visual viewport when the
 * browser has one (on a phone the on-screen keyboard and pinch zoom shrink it, and innerHeight
 * does not follow), else the layout viewport.
 * @param {{ innerWidth?: number, innerHeight?: number, visualViewport?: { width: number, height: number, offsetLeft: number, offsetTop: number } | null }} win
 * @param {{ clientWidth?: number, clientHeight?: number }} [docEl]
 * @returns {{ left: number, top: number, width: number, height: number }}
 */
export function menuViewport(win, docEl = {}) {
  const vv = win.visualViewport;
  if (vv && vv.width > 0 && vv.height > 0) return { left: vv.offsetLeft || 0, top: vv.offsetTop || 0, width: vv.width, height: vv.height };
  return {
    left: 0,
    top: 0,
    width: Math.max(docEl.clientWidth || 0, win.innerWidth || 0),
    height: Math.max(docEl.clientHeight || 0, win.innerHeight || 0)
  };
}

/**
 * Where a column menu goes, in viewport coordinates for position: fixed (never with the page's
 * scroll added): right-aligned under its header cell, above it when there is more room there,
 * and always wholly inside the visible viewport below the site header.
 * @param {{ top: number, bottom: number, right: number }} anchor the header cell's client rect
 * @param {{ width: number, height: number }} menu the menu's measured size, its values listed
 * @param {{ left: number, top: number, width: number, height: number }} viewport menuViewport's answer
 * @param {{ margin?: number, gap?: number, topBoundary?: number }} [options]
 * @returns {{ left: number, top: number, maxHeight: number, above: boolean }}
 */
export function placeColumnMenu(anchor, menu, viewport, { margin = 8, gap = 4, topBoundary = 0 } = {}) {
  const clamp = (/** @type {number} */ v, /** @type {number} */ lo, /** @type {number} */ hi) => (hi < lo ? lo : Math.min(Math.max(v, lo), hi));
  const minTop = Math.max(viewport.top + margin, topBoundary);
  const maxBottom = viewport.top + viewport.height - margin;
  const below = Math.max(0, maxBottom - anchor.bottom - gap);
  const aboveSpace = Math.max(0, anchor.top - gap - minTop);
  const above = menu.height > below && aboveSpace > below;
  const maxHeight = Math.max(96, Math.min(maxBottom - minTop, above ? aboveSpace : below));
  const height = Math.min(menu.height, maxHeight);
  const left = clamp(anchor.right - menu.width, viewport.left + margin, viewport.left + viewport.width - menu.width - margin);
  const top = clamp(above ? anchor.top - height - gap : anchor.bottom + gap, minTop, maxBottom - height);
  return { left, top, maxHeight, above };
}
