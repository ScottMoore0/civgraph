/**
 * Matching results to areas and entries by name and key, shared by the election manager's
 * method modules.
 *
 * Moved verbatim out of packages/map/app/election-manager.js (R8b).
 */

/** @typedef {import('../../app/election-manager.js').ElectionStyleLayer} ElectionStyleLayer */
/** @typedef {import('../../app/election-manager.js').BundleResult} BundleResult */

/**
 * @param {BundleResult} result
 * @returns {string[]}
 */
export function resultKeys(result) {
  return [
    result.matchName,
    result.featureName,
    result.constituency,
    ...(result.featureAliases || []),
    ...(result.featureNames || []),
    ...((result.featureMatches || []).flatMap((match) => [
      match?.name,
      ...(match?.aliases || [])
    ]))
  ].map(normalizeName).filter(Boolean);
}

/** @param {unknown} [name] */
export function councilFeatureAliases(name = '') {
  const aliases = new Set([name]);
  const normalized = normalizeName(name);
  if (normalized === 'armagh banbridge and craigavon' || normalized === 'armagh city banbridge and craigavon') {
    aliases.add('Armagh, Banbridge and Craigavon');
    aliases.add('Armagh Banbridge Craigavon');
    aliases.add('Armagh City, Banbridge and Craigavon');
    aliases.add('Armagh City Banbridge Craigavon');
  }
  // lgd-1984's tiles print this council with two spaces ("NEWRY and  MOURNE").
  if (normalized === 'newry and mourne') aliases.add('Newry and  Mourne');
  // The council of Londonderry (1973-84) is Derry City Council from 1984 (the results name it Derry
  // throughout); lgd-1972 prints LONDONDERRY, lgd-1984 and lgd-1993 DERRY.
  if (normalized === 'derry' || normalized === 'londonderry' || normalized === 'derry city') {
    aliases.add('Derry');
    aliases.add('Londonderry');
  }
  return [...new Set([...aliases].map((value) => String(value || '').trim()))].filter(Boolean);
}

/**
 * The property a map's tiles carry their feature id in (its promoteId).
 * @param {ElectionStyleLayer | null | undefined} layer
 * @returns {string | null}
 */
export function electionIdProperty(layer) {
  return layer?.promoteId || layer?.idProperty || null;
}

/** @param {unknown} value */
export function normalizeName(value) {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/&/g, ' and ')
    .replace(/['\u2018\u2019`]/g, '')
    .replace(/[-_/.,()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
