// Thumbnails for Browse records: the thumbnail manifest and the choice among candidate ids.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { CDN_BASE } from '@civgraph/map/cdn-url.js';
import { ROOT } from './context.mjs';
import { cleanText, normalizeArray, compactObject } from './records.mjs';
import { readJson } from './json-io.mjs';
/** @typedef {import('./types.mjs').ExternalThumbnail} ExternalThumbnail */

/**
 * @returns {Set<string>}
 */
export function readThumbnailManifest() {
  const relPath = path.join('site', 'assets', 'thumbnails', 'manifest.json');
  const fullPath = path.join(ROOT, relPath);
  const excluded = readJson('site/assets/thumbnails/excluded-transparent.json', []);
  const excludedIds = new Set(Array.isArray(excluded) ? excluded.map(String) : []);
  if (!existsSync(fullPath)) return new Set();
  try {
    const ids = JSON.parse(readFileSync(fullPath, 'utf8'));
    return new Set(Array.isArray(ids) ? ids.map(String).filter((id) => !excludedIds.has(id.replace(/-60$/, ''))) : []);
  } catch (error) {
    console.warn(`Could not read ${relPath}: ${/** @type {Error} */ (error).message}`);   // JSON.parse throws Errors
    return new Set();
  }
}

/**
 * @param {Set<string>} thumbnailIds
 * @param {unknown} candidates
 * @param {unknown} label
 * @param {string} [fallbackType]
 */
export function thumbnailForCandidates(thumbnailIds, candidates, label, fallbackType = 'entry') {
  const ids = normalizeArray(candidates).map((id) => String(id || '').trim()).filter(Boolean);
  for (const id of ids) {
    if (!thumbnailIds.has(id)) continue;
    return compactObject({
      kind: 'asset',
      id,
      // Absolute CDN URLs, not site-relative: assets/thumbnails/ is served from R2 and
      // excluded from the Pages deploy, so a /assets/... path here would 404.
      url: `${CDN_BASE}/assets/thumbnails/${id}.webp`,
      smallUrl: thumbnailIds.has(`${id}-60`) ? `${CDN_BASE}/assets/thumbnails/${id}-60.webp` : null,
      alt: cleanText(label || id)
    });
  }
  return compactObject({
    kind: 'placeholder',
    label: thumbnailInitials(label || ids[0] || fallbackType),
    type: fallbackType
  });
}

/**
 * @param {string | ExternalThumbnail | null | undefined} thumbnail
 * @param {unknown} label
 */
export function normalizeExternalThumbnail(thumbnail, label) {
  if (!thumbnail) return null;
  if (typeof thumbnail === 'string') {
    return compactObject({
      kind: 'external',
      url: thumbnail,
      alt: cleanText(label || 'External source thumbnail')
    });
  }
  if (typeof thumbnail !== 'object') return null;
  return compactObject({
    kind: thumbnail.kind || 'external',
    url: thumbnail.url || thumbnail.href || null,
    smallUrl: thumbnail.smallUrl || thumbnail.thumbnailUrl || null,
    alt: cleanText(thumbnail.alt || label || 'External source thumbnail')
  });
}

/**
 * @param {unknown} value
 */
function thumbnailInitials(value) {
  const words = cleanText(value).split(/\s+/).filter(Boolean);
  const initials = words.slice(0, 2).map((word) => word[0]).join('').toUpperCase();
  return initials || 'C';
}
