// @ts-check
/**
 * Non-blocking contextual tip strip for `/maps/` first-time visitors (HIG Wave 4).
 *
 * Renders a compact, single-line, dismissible bar inside `.pane--map` (never a modal or blocking
 * tour), showing OS-aware `⌘K` / `Ctrl+K` search, `F` full-screen, `?` shortcuts, and clicking any
 * boundary to inspect. Persists dismissal under `civgraph.maps.tipDismissed` and cleans up via
 * `{ signal }` (R7, R8, R10, R11).
 */
import {
  createContextualTipState,
  getContextualTipSpec,
  isApplePlatformHint,
} from './contextual-tip-model.mjs';
import { isSearchPreviewEnabled } from '../../../ui/assets/search-preview-flag.js';

const TIP_ID = 'mapsContextualTip';

/**
 * Optional runtime translation helper when the language preview is active (R10).
 * @param {string} key
 * @param {string} fallback
 * @returns {string}
 */
function translate(key, fallback) {
  const g = /** @type {{ civgraphI18n?: { t?: (k: string, fb?: string) => string } }} */ (window);
  if (g.civgraphI18n && typeof g.civgraphI18n.t === 'function') {
    const out = g.civgraphI18n.t(key, fallback);
    if (out) return out;
  }
  return fallback;
}

/**
 * @typedef {{
 *   signal: AbortSignal,
 *   onResize?: (() => void) | undefined,
 *   announce?: ((msg: string) => void) | undefined,
 * }} ContextualTipOptions
 */

/**
 * Mount the dismissible `/maps/` contextual tip strip if the visitor has not dismissed it.
 * @param {ContextualTipOptions} options
 */
export function mountContextualTip({ signal, onResize, announce }) {
  const mapPane = /** @type {HTMLElement | null} */ (document.querySelector('.pane--map'));
  const mapEl = document.getElementById('map');
  if (!mapPane || !mapEl) return null;

  /** @type {import('./contextual-tip-model.mjs').StorageLike | null} */
  let storage = null;
  try {
    storage = window.localStorage;
  } catch {
    storage = null;
  }

  const tipState = createContextualTipState({ storage });
  const existing = document.getElementById(TIP_ID);
  if (!tipState.isVisible()) {
    existing?.remove();
    return {
      isVisible: () => false,
      dismiss: () => {},
    };
  }

  const nav = /** @type {Navigator & { userAgentData?: { platform?: string } }} */ (navigator);
  const isApple = isApplePlatformHint(nav.userAgentData?.platform || nav.platform || '', nav.userAgent || '');
  const includeGlobalSearch = isSearchPreviewEnabled();
  const spec = getContextualTipSpec({ isApple, includeGlobalSearch });

  const strip = existing || document.createElement('div');
  strip.id = TIP_ID;
  strip.className = 'cg-map-tip';
  strip.setAttribute('role', 'region');
  strip.setAttribute('aria-label', translate('maps.tip.region', spec.regionLabel));
  strip.textContent = '';

  const textWrap = document.createElement('p');
  textWrap.className = 'cg-map-tip__text';

  spec.items.forEach((item) => {
    const group = document.createElement('span');
    group.className = 'cg-map-tip__item';

    const seq = document.createElement('span');
    seq.className = 'cg-map-tip__keys';
    item.keys.forEach((k, kIdx) => {
      if (kIdx > 0) {
        const plus = document.createElement('span');
        plus.className = 'cg-map-tip__plus';
        plus.setAttribute('aria-hidden', 'true');
        plus.textContent = '+';
        seq.appendChild(plus);
      }
      const kbd = document.createElement('kbd');
      kbd.className = 'cg-map-tip__kbd';
      kbd.textContent = k;
      seq.appendChild(kbd);
    });

    const label = document.createElement('span');
    label.textContent = ` ${translate(item.i18nKey, item.label)}`;
    group.append(seq, label);
    textWrap.appendChild(group);

    const sep = document.createElement('span');
    sep.className = 'cg-map-tip__sep';
    sep.setAttribute('aria-hidden', 'true');
    sep.textContent = '·';
    textWrap.appendChild(sep);
  });

  const actionSpan = document.createElement('span');
  actionSpan.className = 'cg-map-tip__action';
  actionSpan.textContent = translate('maps.tip.inspect', spec.actionHint);
  textWrap.appendChild(actionSpan);

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.id = 'mapsContextualTipDismiss';
  dismissBtn.className = 'cg-map-tip__dismiss';
  const dismissLabel = translate('maps.tip.dismiss', spec.dismissLabel);
  dismissBtn.setAttribute('aria-label', dismissLabel);
  dismissBtn.title = dismissLabel;
  dismissBtn.textContent = '×';

  strip.append(textWrap, dismissBtn);
  if (!strip.parentElement) {
    mapEl.insertAdjacentElement('afterend', strip);
  }

  const dismiss = () => {
    if (!tipState.isVisible()) return;
    tipState.dismiss();
    strip.hidden = true;
    strip.remove();
    announce?.(translate('maps.tip.dismissed_status', 'Map tip dismissed'));
    requestAnimationFrame(() => onResize?.());
  };

  dismissBtn.addEventListener('click', dismiss, { signal });

  signal.addEventListener('abort', () => {
    strip.remove();
  }, { once: true });

  requestAnimationFrame(() => onResize?.());

  return {
    isVisible: () => tipState.isVisible(),
    dismiss,
  };
}
