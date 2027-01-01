/**
 * The app's URLs of an area page and a person page (el-places, 14 Nov 2026; routes in
 * lib/route.js), and a person's and a party's Browse pages. Pure.
 *
 *   /elections/area/<contest slug>/[?body=<body slug>]   every contest held under that name
 *   /elections/person/<person slug or id>/               a person's candidacies across bodies
 */
import { personRecordKey } from '../../../pkg/core/src/format.js';

/** An area page, optionally narrowed to one body. @param {string} slug @param {string | null} [bodySlug] */
export function areaUrl(slug, bodySlug = null) {
  return `/elections/area/${encodeURIComponent(slug)}/${bodySlug ? `?body=${encodeURIComponent(bodySlug)}` : ''}`;
}

/**
 * A person's page in the app, from a candidacy or a person record (their slug, else their id), or
 * null for a candidacy with no person.
 * @param {{ personSlug?: unknown, personId?: unknown }} person
 */
export function personAppUrl(person) {
  const key = personRecordKey({ personSlug: person.personSlug, personId: person.personId });
  return key ? `/elections/person/${encodeURIComponent(key)}/` : null;
}

/** A party's Browse page. @param {string} slug */
export const partyBrowseUrl = (slug) => `/browse/parties/${encodeURIComponent(slug)}`;

/** A person's Browse page. @param {string} slug */
export const personBrowseUrl = (slug) => `/browse/persons/${encodeURIComponent(slug)}`;

/** A person's election results, page by page, on the server (/browse/persons/<slug>/results). @param {string} slug */
export const personResultsUrl = (slug) => `${personBrowseUrl(slug)}/results`;

/**
 * A boundary map's layer in the map app, optionally framing one named constituency/area via #fit=.
 * @param {string} layerId
 * @param {string | null | undefined} [featureName]
 */
export const layerMapUrl = (layerId, featureName = '') => {
  const base = `/maps/#layers=${encodeURIComponent(layerId)}`;
  const name = String(featureName || '').trim();
  return name ? `${base}&fit=${encodeURIComponent(`${layerId}:${name}`)}` : base;
};

/**
 * Append a #fit=<layerId>:<featureName> target to an existing /maps/#... link when absent.
 * @param {string} mapUrl
 * @param {string | null | undefined} layerId
 * @param {string | null | undefined} featureName
 */
export function withMapFit(mapUrl, layerId, featureName) {
  const base = String(mapUrl || '').trim();
  const layer = String(layerId || '').trim();
  const name = String(featureName || '').trim();
  if (!base || !layer || !name) return base;
  const hashAt = base.indexOf('#');
  if (hashAt < 0) return `${base}#fit=${encodeURIComponent(`${layer}:${name}`)}`;
  const params = new URLSearchParams(base.slice(hashAt + 1));
  if (!params.has('fit')) params.set('fit', `${layer}:${name}`);
  return `${base.slice(0, hashAt)}#${params.toString()}`;
}
