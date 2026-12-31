/**
 * The server-rendered place page: /browse/places/<slug>, from browse_entities.detail
 * (packages/loader/src/ingest-browse-entities.mjs): one feature of a place series' map (a county,
 * settlement, civil parish or townland), with the names its feature index gives it and the
 * places elsewhere of the same name. Facts only: label: value rows and lists, no sentences.
 */
import { html } from '@civgraph/core/html.js';
import { siteNumber } from '@civgraph/core/format.js';
import { backlinks, infobox, link, recordHeader, recordLayout, recordSection } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';
import { naiLinksSection } from './nai-links.js';

/**
 * The browse_entities.detail fields this page reads (every one may be absent).
 * @typedef {object} PlaceRecord
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [kind]            the catalogue subject's name (Counties, Townlands, ...)
 * @property {string[]} [aliases]       the feature's other names (Irish names, other spellings)
 * @property {string} [barony]          the barony, county and province it lies in, where its map's
 * @property {string} [county]          own data gives them (packages/core/src/place-fields.mjs)
 * @property {string} [province]
 * @property {string | null} [mapSlug]
 * @property {string | null} [mapTitle]
 * @property {string | null} [layerId]
 * @property {string | null} [featureId]
 * @property {unknown} [center]         [longitude, latitude] from the feature index
 * @property {{ slug?: string, title?: string, kind?: string }[]} [sameName]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/**
 * The feature's centre as { lat, lon }, or null when the index gives none (or not two numbers).
 * @param {unknown} center  [longitude, latitude]
 * @returns {{ lat: number, lon: number } | null}
 */
export function placeCentre(center) {
  if (!Array.isArray(center) || center.length < 2) return null;
  const lon = Number(center[0]);
  const lat = Number(center[1]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}

/**
 * "54.5973, −5.9301" (latitude, longitude, four decimal places, through the site's formatter).
 * @param {{ lat: number, lon: number } | null} centre
 * @returns {string}
 */
export function centreText(centre) {
  if (!centre) return '';
  const fixed = { minimumFractionDigits: 4, maximumFractionDigits: 4, useGrouping: false };
  return `${siteNumber(centre.lat, fixed)}, ${siteNumber(centre.lon, fixed)}`;
}

/**
 * The map app's link to this feature on its layer (the feature-search share link's form:
 * layers, featureMap, featureId and featureName), or '' without a layer and feature id.
 * @param {{ layerId?: string | null | undefined, featureId?: string | null | undefined, title?: string | null | undefined }} place
 * @returns {string}
 */
export function placeMapUrl({ layerId, featureId, title }) {
  if (!layerId || featureId === null || featureId === undefined || featureId === '') return '';
  const params = new URLSearchParams();
  params.set('layers', layerId);
  params.set('featureMap', layerId);
  params.set('featureId', String(featureId));
  if (title) params.set('featureName', title);
  return `/maps/#${params.toString()}`;
}

/**
 * @param {PlaceRecord} record  a browse_entities detail of type places
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function placeBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const centre = placeCentre(record.center);
  const mapUrl = placeMapUrl({ layerId: record.layerId, featureId: record.featureId, title });
  const sameName = (record.sameName || []).filter((o) => o.slug);

  const header = recordHeader({
    kicker: 'Place',
    title,
    aliases: [...new Set((record.aliases || []).filter((a) => a && a !== title))],
    actions: mapUrl ? [{ href: mapUrl, label: 'Open on map', primary: true }] : [],
  });

  const box = infobox({
    label: 'Place',
    rows: [
      { label: 'Kind', value: record.kind || '' },
      { label: 'Barony', value: record.barony || '' },
      { label: 'County', value: record.county || '' },
      { label: 'Province', value: record.province || '' },
      { label: 'Map', value: record.mapSlug ? link(recordPagePath('maps', record.mapSlug), record.mapTitle || record.mapSlug) : '' },
      { label: 'Feature id', value: record.featureId ?? '' },
      { label: 'Centre', value: centreText(centre) },
    ],
  });

  const sameNameList = sameName.length
    ? html`<ul class="cg-columns-list">${sameName.map((o) => html`<li>${link(recordPagePath('places', /** @type {string} */ (o.slug)), o.title || o.slug || '')}${o.kind ? html` <span class="cg-muted">${o.kind}</span>` : ''}</li>`)}</ul>`
    : '';
  const main = [
    naiLinksSection('places', record.slug),
    recordSection({ id: 'same-name', title: 'Same name elsewhere', count: sameName.length || null, note: sameName.length ? 'Separate places: not merged' : '', body: sameNameList }),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Place',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...((record.aliases || []).length ? { alternateName: record.aliases } : {}),
    ...(centre ? { geo: { '@type': 'GeoCoordinates', latitude: centre.lat, longitude: centre.lon } } : {}),
  };
  return {
    body: recordLayout({ header, infobox: box, main, after: [backlinks({ groups: backlinkGroups(links) })] }),
    jsonLd,
  };
}
