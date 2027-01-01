/**
 * Contextual cross-app deep links from a map feature inspection card or catalogue feature page
 * to Browse, PRONI Search, and (for electoral layers) the Elections app (architecture rule R12).
 *
 * Pure module: no DOM, no network I/O.
 */
import { slugify } from '../../../core/src/format.js';

/**
 * One contextual link out of a geographic feature.
 * @typedef {{ kind: 'elections' | 'browse' | 'proni', label: string, href: string }} FeatureCrossLink
 */

/**
 * Build contextual cross-app links for a geographic feature.
 * @param {string | null | undefined} primaryName
 * @param {'constituency' | 'dea' | 'lgd' | null | undefined} [electionKind]
 * @returns {FeatureCrossLink[]}
 */
export function buildFeatureCrossLinks(primaryName, electionKind = null) {
  const name = String(primaryName || '').trim();
  if (!name || name === 'Unnamed Feature') return [];

  /** @type {FeatureCrossLink[]} */
  const links = [];

  if (electionKind === 'constituency' || electionKind === 'dea' || electionKind === 'lgd') {
    const areaSlug = slugify(name);
    if (areaSlug) {
      links.push({
        kind: 'elections',
        label: `Elections for ${name}`,
        href: `/elections/area/${encodeURIComponent(areaSlug)}/`,
      });
    }
  }

  links.push({
    kind: 'browse',
    label: 'Browse records',
    href: `/browse/?q=${encodeURIComponent(name)}`,
  });

  links.push({
    kind: 'proni',
    label: `Search PRONI for ${name}`,
    href: `/apps/proni-search/?q=${encodeURIComponent(name)}`,
  });

  return links;
}

/**
 * Render contextual cross-app links as compact accessible HTML.
 * @param {string | null | undefined} primaryName
 * @param {'constituency' | 'dea' | 'lgd' | null | undefined} electionKind
 * @param {(value: unknown) => string} escapeFn
 * @returns {string}
 */
export function renderFeatureCrossLinksHtml(primaryName, electionKind, escapeFn) {
  const links = buildFeatureCrossLinks(primaryName, electionKind);
  if (!links.length) return '';
  return `<div class="feature-info__cross-links" role="group" aria-label="Explore related records">${links.map(
    (item) => `<a class="feature-info__cross-link feature-info__cross-link--${escapeFn(item.kind)}" href="${escapeFn(item.href)}">${escapeFn(item.label)}</a>`,
  ).join('')}</div>`;
}
