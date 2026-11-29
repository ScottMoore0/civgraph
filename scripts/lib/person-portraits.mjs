/**
 * Portraits of persons: which persons may have one, which Wikimedia Commons files may be copied,
 * and what the Browse person record carries (owner-approved 28 Nov 2026; PORTRAITS in
 * packages/config/src/config.js).
 *
 * Pure: no file system and no network. scripts/ingest/wikipedia/fetch-person-portraits.mjs reads
 * Wikidata and Commons with these rules and writes data/portraits/person-portraits.json;
 * scripts/build/build-browse-indexes.mjs adds `portrait` to a person record from that index.
 *
 * The rules, most cautious first (a wrong match is worse with a photo than with text):
 *   - the person's Wikidata item is CONFIRMED: an official id Civgraph holds names it, or the
 *     Wikidata crosswalk links it with confidence "official" or "high". A record the registry
 *     flags for review takes an official link only; a record whose candidacies are too far apart
 *     to be one career (spanImplausible) takes none.
 *   - the file is freely licensed in a way the credit line honours: public domain, CC0, CC BY,
 *     CC BY-SA, the Open Government Licence or a plain attribution licence (the European
 *     Parliament's among them). GFDL-only files are
 *     left out (that licence wants its full text with every copy), and so is any file Commons
 *     marks non-free, any restriction this list does not know, and any attribution licence
 *     without an author to credit.
 *   - a person with no death date (in the record or on Wikidata) counts as living, and is shown
 *     with a portrait only while PORTRAITS.showLiving is on.
 */

const QID = /^Q[1-9]\d*$/;

/**
 * Restrictions Commons tags a file with ({{Personality rights}}, {{Trademarked}}, {{Insignia}})
 * that the site honours as it shows portraits: beside the person's public record, credited, never
 * in an advertisement or as an endorsement. Any other restriction leaves the file out.
 */
export const HONOURED_RESTRICTIONS = Object.freeze(['personality', 'trademarked', 'insignia']);

/** Licence families, as the index records them. */
export const LICENCE_FAMILIES = Object.freeze(['public-domain', 'cc0', 'cc-by', 'cc-by-sa', 'ogl', 'attribution']);
/** The families that need no credit to the author (one is still given where Commons names one). */
const NO_ATTRIBUTION = new Set(['public-domain', 'cc0']);

/** Thumbnail formats a browser shows without help. */
const IMAGE_EXTENSIONS = Object.freeze({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' });
/** The longest credit shown; a longer Artist field is a description, not a name. */
export const MAX_CREDIT_LENGTH = 300;

/**
 * The Wikidata items a person's official ids name: `wikidata:` ids directly, and the item the
 * official-person crosswalk gives each other id (as the Browse build's official profiles do).
 * @param {Iterable<string>} officialIds  e.g. ['niassembly:292', 'wikidata:Q6203978']
 * @param {Readonly<Record<string, string>>} crosswalkIds  official-person-crosswalk.json `ids`
 * @returns {Set<string>}
 */
export function officialItemQids(officialIds, crosswalkIds) {
  const out = new Set();
  for (const id of officialIds) {
    const value = String(id);
    if (value.startsWith('wikidata:')) out.add(value.slice('wikidata:'.length));
    const linked = crosswalkIds[value];
    if (linked) out.add(linked);
  }
  return out;
}

/**
 * Whether a person's Wikidata item is confirmed enough to show a photograph of them.
 * @param {{ qid?: string | null | undefined, spanImplausible?: boolean | undefined }} record  the Browse person record
 * @param {{ needsReview?: string | boolean | null | undefined } | null | undefined} registryEntity  person_registry.json entity
 * @param {Set<string>} officialQids  officialItemQids() of the person
 * @param {{ qid?: string, confidence?: string } | null | undefined} crosswalkEntry  wikidata-persons.json entry
 * @returns {{ ok: true, basis: 'official-id' | 'crosswalk-official' | 'crosswalk-high' } | { ok: false, reason: string }}
 */
export function portraitBasis(record, registryEntity, officialQids, crosswalkEntry) {
  const qid = String(record.qid || '');
  if (!QID.test(qid)) return { ok: false, reason: 'no Wikidata item' };
  if (record.spanImplausible) return { ok: false, reason: 'record is probably several people' };
  if (officialQids.size === 1 && officialQids.has(qid)) return { ok: true, basis: 'official-id' };
  if (officialQids.size > 1) return { ok: false, reason: 'official ids name several items' };
  if (!crosswalkEntry || crosswalkEntry.qid !== qid) return { ok: false, reason: 'item not confirmed' };
  if (crosswalkEntry.confidence === 'official') return { ok: true, basis: 'crosswalk-official' };
  if (registryEntity?.needsReview) return { ok: false, reason: 'record flagged for review' };
  if (crosswalkEntry.confidence === 'high') return { ok: true, basis: 'crosswalk-high' };
  return { ok: false, reason: 'match only medium confidence' };
}

/**
 * Text from an extmetadata HTML value: tags removed, entities decoded, white space collapsed.
 * @param {unknown} value
 * @returns {string}
 */
export function plainText(value) {
  /** @type {Record<string, string>} */
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' };
  return String(value ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
      const c = String(code);
      if (c[0] === '#') {
        const n = c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : match;
      }
      return named[c.toLowerCase()] ?? match;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * A text Commons' creator templates wrote twice ("Unknown authorUnknown author": a hidden copy
 * and a shown one) once.
 * @param {string} text
 */
export function unrepeated(text) {
  const t = String(text || '').trim();
  for (const sep of ['', ' ']) {
    const half = (t.length - sep.length) / 2;
    if (Number.isInteger(half) && half > 0 && t.slice(0, half) === t.slice(half + sep.length) && t.slice(half, half + sep.length) === sep) return t.slice(0, half);
  }
  return t;
}

/**
 * The licence family of a Commons file, from its extmetadata `License` code and short name, or
 * null when it is not one the site copies.
 * @param {string} code  extmetadata License (cc-by-sa-4.0, pd, cc0, ogl, attribution, gfdl ...)
 * @param {string} shortName  extmetadata LicenseShortName
 * @returns {string | null}
 */
export function licenceFamily(code, shortName) {
  const c = String(code || '').toLowerCase().trim();
  const s = String(shortName || '').toLowerCase().trim();
  if (/(^|-)n[cd](-|$)/.test(c) || /\bnc\b|\bnd\b|non-?commercial|no ?deriv/.test(s)) return null;
  if (/^cc-by-sa-/.test(c) || /^cc[ -]by-sa\b/.test(s)) return 'cc-by-sa';
  if (/^cc-by-/.test(c) || /^cc[ -]by\b/.test(s)) return 'cc-by';
  if (/^cc0/.test(c) || /^cc0\b/.test(s)) return 'cc0';
  if (/^pd\b|^pd-|^public[ -]domain/.test(c) || /^public domain|^pd\b|^no restrictions$/.test(s)) return 'public-domain';
  if (/^ogl/.test(c) || /^ogl\b|open government licen/.test(s)) return 'ogl';
  // The European Parliament's photographs ({{EP}} on Commons): reuse allowed with the source credited.
  if (/^attribution$/.test(c) || /^attribution( only( licen[cs]e)?)?$|^copyrighted free use$|^european parliament$/.test(s)) return 'attribution';
  return null;
}

/**
 * The extension a thumbnail URL ends in, when it is an image format a browser shows.
 * @param {string} url
 * @param {string} [mime]
 * @returns {string | null}
 */
export function thumbnailExtension(url, mime = '') {
  const m = /\.([a-z0-9]+)(?:[?#].*)?$/i.exec(String(url || ''));
  const ext = m ? String(m[1]).toLowerCase().replace('jpeg', 'jpg') : '';
  if (['jpg', 'png', 'webp', 'gif'].includes(ext)) return ext;
  return /** @type {Record<string, string>} */ (IMAGE_EXTENSIONS)[mime] ?? null;
}

/**
 * The file name a portrait is stored under: a hash of the Commons file title, so two persons
 * sharing a file share it, and a person whose item points at a new file gets a new name (the
 * old one is never overwritten with other content).
 * @param {string} titleHash  hex digest of the Commons title (the caller hashes; this stays pure)
 * @param {string} ext
 */
export function portraitFileName(titleHash, ext) {
  return `${String(titleHash).slice(0, 16)}.${ext}`;
}

/**
 * The Commons extmetadata fields the index keeps, read from one imageinfo answer.
 * @typedef {{ value?: unknown }} MetaField
 * @typedef {{ [field: string]: MetaField | undefined }} ExtMetadata
 * @typedef {{ url?: string, descriptionurl?: string, mime?: string, width?: number, height?: number,
 *   thumburl?: string, thumbwidth?: number, thumbheight?: number, extmetadata?: ExtMetadata }} ImageInfo
 */

/**
 * Whether a Commons file may be copied and credited, and the credit it carries.
 * @param {ImageInfo | null | undefined} info  the file's imageinfo (iiprop url|size|mime|extmetadata)
 * @returns {{ ok: false, reason: string } | { ok: true, licence: string, family: string, licenceUrl: string | null,
 *   author: string | null, attributionRequired: boolean, restrictions: string[], personalityRights: boolean, ext: string }}
 */
export function classifyCommonsFile(info) {
  if (!info) return { ok: false, reason: 'file missing on Commons' };
  const meta = info.extmetadata || {};
  const field = (/** @type {string} */ name) => plainText(meta[name]?.value);
  const ext = thumbnailExtension(info.thumburl || info.url || '', info.mime || '');
  if (!ext || !/^image\//.test(String(info.mime || ''))) return { ok: false, reason: 'not an image file' };
  if (/^true$/i.test(field('NonFree'))) return { ok: false, reason: 'not freely licensed' };
  const licence = field('LicenseShortName');
  const family = licenceFamily(field('License'), licence);
  if (!family) {
    if (/gfdl|gnu free documentation/i.test(`${field('License')} ${licence}`)) return { ok: false, reason: 'GFDL only (its full text must go with every copy)' };
    return { ok: false, reason: licence ? `licence not one the site copies (${licence})` : 'no licence given' };
  }
  const restrictions = field('Restrictions').split('|').map((r) => r.trim().toLowerCase()).filter(Boolean);
  const unknown = restrictions.filter((r) => !HONOURED_RESTRICTIONS.includes(r));
  if (unknown.length) return { ok: false, reason: `restriction not honoured (${unknown.join(', ')})` };
  // The creator's own wording when they asked for one ({{Attribution}}), else the Artist field.
  const author = unrepeated(field('Attribution') || field('Artist')) || null;
  const attributionRequired = !/^false$/i.test(field('AttributionRequired')) && !NO_ATTRIBUTION.has(family);
  if (attributionRequired && !author) return { ok: false, reason: 'no author to credit' };
  if (author && author.length > MAX_CREDIT_LENGTH) return { ok: false, reason: 'credit too long to show' };
  const licenceUrl = field('LicenseUrl');
  if (!licenceUrl && (family === 'cc-by' || family === 'cc-by-sa')) return { ok: false, reason: 'no licence link' };
  return {
    ok: true, licence: licence || 'Public domain', family, licenceUrl: /^https?:\/\//.test(licenceUrl) ? licenceUrl : null,
    author, attributionRequired, restrictions, personalityRights: restrictions.includes('personality'), ext,
  };
}

/**
 * One person's entry in data/portraits/person-portraits.json.
 * @typedef {{ qid: string, name: string, basis: string, commonsFile: string, source: string, file?: string,
 *   width?: number, height?: number, listWidth?: number, listHeight?: number, licence: string, family: string,
 *   licenceUrl?: string, author?: string, attributionRequired: boolean, personalityRights?: boolean,
 *   restrictions?: string[], died?: string, living: boolean, stored?: number[], fetched: string }} PortraitEntry
 */

/**
 * True when the person has died: a death date on the record or on their Wikidata item.
 * @param {{ died?: unknown } | null | undefined} record
 * @param {{ died?: string | undefined } | null | undefined} entry
 */
export function hasDied(record, entry) {
  return Boolean(record?.died || entry?.died);
}

/**
 * The portrait a person record carries, or null: the entry's 330 px file is stored, its item is
 * still the record's, and the person has died or living people are shown.
 * @param {PortraitEntry | null | undefined} entry
 * @param {{ wikidata?: unknown, died?: unknown }} record  the Browse person record
 * @param {{ showLiving: boolean, pageWidth: number, listWidth: number }} options
 * @returns {{ file: string, width: number, height: number, listWidth?: number, listHeight?: number,
 *   author?: string, licence: string, licenceUrl?: string, source: string } | null}
 */
export function recordPortrait(entry, record, { showLiving, pageWidth, listWidth }) {
  if (!entry || !entry.file || !entry.width || !entry.height) return null;
  if (entry.qid !== record.wikidata) return null;
  if (!(entry.stored || []).includes(pageWidth)) return null;
  if (!showLiving && !hasDied(record, entry)) return null;
  return {
    file: entry.file,
    width: entry.width,
    height: entry.height,
    ...((entry.stored || []).includes(listWidth) && entry.listWidth && entry.listHeight ? { listWidth: entry.listWidth, listHeight: entry.listHeight } : {}),
    ...(entry.author ? { author: entry.author } : {}),
    licence: entry.licence,
    ...(entry.licenceUrl ? { licenceUrl: entry.licenceUrl } : {}),
    source: entry.source,
  };
}
