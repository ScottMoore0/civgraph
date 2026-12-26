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

/**
 * Where a contest stands among the rows of an election: its own object, else the row of its own name
 * (and council), else the only row that shares a name with it. -1 when none does, or when several do:
 * an electoral area's names include its county, so the first row that shared one was the first area of
 * the county, and Tralee 2024 showed Castleisland's votes (26 Dec 2026).
 * @param {BundleResult[]} rows
 * @param {BundleResult} result
 * @param {BundleResult[]} [peers] the rows of the contest's own election, where `rows` is another one: a name that several of them have says nothing
 * @returns {number}
 */
export function contestIndex(rows, result, peers = rows) {
  const own = rows.indexOf(result);
  if (own >= 0) return own;
  const only = (/** @type {(row: BundleResult) => boolean} */ test) => {
    const at = rows.flatMap((row, index) => (test(row) ? [index] : []));
    return at.length === 1 ? /** @type {number} */ (at[0]) : -1;
  };
  const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => normalizeName(a) === normalizeName(b);
  const name = normalizeName(result.constituency);
  const named = (/** @type {BundleResult} */ row) => Boolean(name) && same(row.constituency, name);
  const body = (/** @type {BundleResult} */ row) => same(row.localBody || '', result.localBody || '');
  for (const test of [
    // normalizeName drops what is in brackets, which is all that tells Athlone (Roscommon) from Athlone (Westmeath).
    (/** @type {BundleResult} */ row) => named(row) && body(row) && row.constituency === result.constituency,
    (/** @type {BundleResult} */ row) => named(row) && body(row) && same(row.matchName, result.matchName),
    (/** @type {BundleResult} */ row) => named(row) && body(row),
    named
  ]) {
    const at = only(test);
    if (at >= 0) return at;
  }
  if (rows.some(named)) return -1;
  const times = new Map();
  for (const peer of peers) for (const key of new Set(resultKeys(peer))) times.set(key, (times.get(key) || 0) + 1);
  const keys = new Set(resultKeys(result).filter((key) => (times.get(key) || 0) < 2));
  return only((row) => resultKeys(row).some((key) => keys.has(key)));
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
