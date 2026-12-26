/**
 * What a Browse source page may show as the source's description: the publisher's own words, or
 * Phelim Birch's, and nothing the pipeline wrote (owner, 29 Nov 2026). No text is written here:
 * a description is the words a record already holds, or none.
 *
 * How pipeline text is told from publisher text: by where the record came from (its id prefix,
 * which names the script that wrote it), never by guessing from the words. Each ingest script
 * composes its records' descriptions from a fixed template ("Open data dataset published on ...",
 * "CSO PxStat statistical cube (matrix ...)", "Generated election bundle for ...", "... is
 * published as a medium-priority Civgraph source/provenance record ...", "Best conversion source
 * if approved: ...", and so on), so every description of these origins is pipeline text, except
 * for the spans the template copies verbatim from the publisher:
 *
 *   approved-publication:opendata-ni-*        the dataset's own notes on OpenDataNI, which
 *     (scripts/ingest/census/emit-opendatani-   the template appends after "Catalogue reference
 *      catalogue-records.mjs)                   record; the data is served from Open Data NI."
 *   external:internet-archive-raster-map:*    the Internet Archive item's own description, which
 *     (scripts/build/build-external-source-     the template puts after its two fixed sentences
 *      indexes.mjs)                             (and before "Deduplicated duplicate image records")
 *   map-source:*                              the description of the map the files belong to, when
 *     (build-browse-indexes.mjs buildSources)   the map is Phelim Birch's (data/database/maps.json
 *                                              `provider`), verbatim
 *
 *   medium-priority:*                         Civgraph's one sentence, approved by the owner on 26
 *     (scripts/lib/listed-sources.mjs)         Dec 2026, on the sources it has no map of; nothing else
 *
 * Every other origin (the data.gov.ie, CSO, NISRA, census, raw-source, Peatland Geoportal,
 * election-source, DoBIH, Wikipedia and register records, and the other map-source records) shows
 * no description. Book and table records (books.json, data-entries.json) keep the description
 * their curated file gives.
 *
 * Publisher notes are HTML on OpenDataNI: they are read as text (tags dropped, entities decoded)
 * and, where the catalogue record cut them off mid-sentence, cut back to their last full sentence.
 */

import { NO_MAP_SENTENCE } from './listed-sources.mjs';

/** Origins whose description is the curated file's own text, kept as it is. */
const CURATED = /^(book|table):/;

/** The fixed sentence the Open Data NI template ends with, before the publisher's notes. */
const OPENDATANI_TEMPLATE = /^[\s\S]*?Catalogue reference record; the data is served from Open Data NI\.\s*/;

/** The Internet Archive raster template's fixed sentences, before and after the item's own words. */
const IA_RASTER_LEAD = /^Large raster map image item uploaded to the Internet Archive\. The Browse entry hotlinks the item and download URL; Civgraph does not store the raster image\.\s*(?:\/\s*)?/;
const IA_RASTER_TAIL = /\s*(?:\/\s*)?Deduplicated duplicate image records:[\s\S]*$/;

/** HTML entities the publishers' notes use, by name. */
const ENTITIES = /** @type {Record<string, string>} */ ({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘',
  rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', eacute: 'é',
  aacute: 'á', iacute: 'í', oacute: 'ó', uacute: 'ú', pound: '£', euro: '€',
});

/**
 * HTML as plain text: tags dropped (a block's end is a space), entities decoded, spaces folded.
 * @param {string} html
 */
export function htmlText(html) {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (whole, name) => ENTITIES[name.toLowerCase()] ?? whole)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Text the catalogue record cut off mid-sentence, cut back to its last full sentence; text that
 * ends a sentence, or has no full sentence to fall back to, as it is.
 * @param {string} text
 */
export function wholeSentences(text) {
  if (/[.!?…)"'’”]$/.test(text)) return text;
  const end = Math.max(...[...text.matchAll(/[.!?](?=\s)/g)].map((m) => /** @type {number} */ (m.index)));
  return end > 0 ? text.slice(0, end + 1) : text;
}

/**
 * @typedef {{ id?: unknown, type?: unknown, description?: unknown, sourceMapId?: unknown }} SourceLike
 * @typedef {{ description?: unknown, provider?: unknown }} MapLike
 */

/** @param {unknown} value */
const text = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/**
 * The description a Browse source page shows: the publisher's (or Phelim Birch's) own words the
 * record holds, or ''.
 * @param {SourceLike} source
 * @param {(id: string) => MapLike | undefined} [mapOf]  a catalogue map by id, for map-source records
 * @returns {string}
 */
export function publisherDescription(source, mapOf = () => undefined) {
  const id = text(source.id);
  const description = typeof source.description === 'string' ? source.description : '';
  if (CURATED.test(id)) return text(description);
  if (id.startsWith('approved-publication:opendata-ni-')) {
    if (!OPENDATANI_TEMPLATE.test(description)) return '';
    return wholeSentences(htmlText(description.replace(OPENDATANI_TEMPLATE, '')));
  }
  if (id.startsWith('external:internet-archive-raster-map:')) {
    if (!IA_RASTER_LEAD.test(description)) return '';
    return text(description.replace(IA_RASTER_LEAD, '').replace(IA_RASTER_TAIL, ''));
  }
  if (id.startsWith('medium-priority:')) return description === NO_MAP_SENTENCE ? description : '';
  if (id.startsWith('map-source:')) {
    const map = mapOf(text(source.sourceMapId) || id.slice('map-source:'.length));
    const providers = Array.isArray(map?.provider) ? map.provider : [map?.provider];
    return providers.some((p) => text(p) === 'Phelim Birch') ? text(map?.description) : '';
  }
  return '';
}
