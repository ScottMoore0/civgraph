// Name keys: how a result's area name is matched to a boundary feature's name.
import { fixText } from '../../lib/manifest-name-key.mjs';
import { escapeRegExp, normalizeName, unique } from './records.mjs';
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */

const NAME_ALIASES = new Map([
  ['laoighis offaly', 'laois offaly'],
  ['dun laoghaire', 'dun laoghaire'],
  ['dunlaoghaire', 'dun laoghaire'],
  ['connaught ulster', 'connacht ulster'],
  ['midlands north west', 'midlands north-west'],
  ['cavan monaghan', 'cavan-monaghan'],
  ['carlow kilkenny', 'carlow-kilkenny'],
  ['roscommon south leitrim', 'roscommon leitrim south'],
  ['wicklow wexford3', 'wicklow wexford'],
  ['ireland', 'republic of ireland'],
  ['derry area a', 'londonderry area a'],
  ['derry area b', 'londonderry area b'],
  ['derry area c', 'londonderry area c'],
  ['derry area d', 'londonderry area d']
]);

const LOCAL_GOVERNMENT_CODE_PREFIXES = new Map([
  ['Antrim', 'AnT'],
  ['Ards', 'ArD'],
  ['Armagh', 'ArM'],
  ['Ballymena', 'Bal'],
  ['Ballymoney', 'Bly'],
  ['Banbridge', 'Ban'],
  ['Belfast', 'Bel'],
  ['Carrickfergus', 'Car'],
  ['Castlereagh', 'Cas'],
  ['Coleraine', 'Col'],
  ['Cookstown', 'Ckt'],
  ['Craigavon', 'Crg'],
  ['Derry', 'Der'],
  ['Down', 'Dow'],
  ['Dungannon', 'Dun'],
  ['Fermanagh', 'Fer'],
  ['Larne', 'Lar'],
  ['Limavady', 'Lim'],
  ['Lisburn', 'Lis'],
  ['Magherafelt', 'Mag'],
  ['Moyle', 'Moy'],
  ['Newry and Mourne', 'NaM'],
  ['Newtownabbey', 'New'],
  ['North Down', 'NoD'],
  ['Omagh', 'Oma'],
  ['Strabane', 'Str']
]);

/**
 * @param {unknown} value
 * @returns {string[]}
 */
export function nameKeys(value) {
  const normalized = normalizeName(value);
  const alias = NAME_ALIASES.get(normalized);
  return unique([
    normalized,
    alias ? normalizeName(alias) : null,
    normalized.replace(/\bthe\b/g, ''),
    normalized.replace(/\band\b/g, ''),
    normalized.replace(/\bcouncil\b/g, ''),
    normalized.replace(/\bdistrict council\b/g, ''),
    normalized.replace(/\bborough council\b/g, ''),
    normalized.replace(/\bcity council\b/g, ''),
    normalized.replace(/\bcity and district council\b/g, ''),
    normalized.replace(/\bcity and county council\b/g, ''),
    normalized.replace(/\bcounty council\b/g, ''),
    normalized.replace(/\bcounty\b/g, ''),
    normalized.replace(/\bcity\b/g, ''),
    normalized.replace(/\bnorth west\b/g, 'northwest'),
    normalized.replace(/\bsouth west\b/g, 'southwest'),
    normalized.replace(/\bnorth east\b/g, 'northeast'),
    normalized.replace(/\bsouth east\b/g, 'southeast'),
    expandCompassTokens(normalized),
    // Word order is not stable between results and boundary files: the 1961 election
    // reports "Cork Mid" and "Donegal North East" where dail-1961 has "Mid Cork" and
    // "North East Donegal". Every other variant above preserves order, so 57
    // constituencies across dail-1947/1961/1969 failed to match names that were in
    // the layer all along. The key is prefixed so it can only match another
    // sorted-token key, never a positional one.
    sortedTokenKey(normalized)
  ].map(compactNameKey).filter(Boolean));
}

/** @param {string} normalized */
function sortedTokenKey(normalized) {
  const tokens = String(normalized || '')
    .split(/\s+/)
    .filter((token) => token && !['the', 'and', 'county', 'city', 'borough', 'constituency'].includes(token))
    .sort();
  if (tokens.length < 2) return null;
  return `sorted:${tokens.join(' ')}`;
}

/** @param {unknown} value */
function compactNameKey(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {unknown} value
 * @param {ElectionEntry | null} [entry]
 */
export function matchNameKeys(value, entry = null) {
  const candidates = candidateMatchNames(value, entry);
  return unique(candidates.flatMap((candidate) => nameKeys(candidate)));
}

/**
 * @param {unknown} value
 * @param {ElectionEntry | null} [entry]
 * @returns {string[]}
 */
function candidateMatchNames(value, entry = null) {
  const raw = fixText(value || '').trim();
  // An RoI local area name two councils share carries its council ("Athlone (Westmeath)"),
  // and normalizeName() deletes parentheses. Tried first, the council-qualified form reaches
  // the feature qualified by the same county before the bare name reaches either.
  const councilQualified = entry?.bodySlug === 'ireland-local' && /\([^)]+\)\s*$/.test(raw)
    ? raw.replace(/\s*\(([^)]+)\)\s*$/, ' $1')
    : null;
  const candidates = new Set(councilQualified ? [councilQualified, raw] : [raw]);
  const normalized = normalizeName(raw);
  if (!raw) return [];

  const strippedLocalCode = raw.replace(/^lg\d{2}-[A-Za-z]{3}-/i, '').trim();
  if (strippedLocalCode && strippedLocalCode !== raw) candidates.add(strippedLocalCode);
  if (strippedLocalCode) {
    candidates.add(strippedLocalCode.replace(/\bcorrected\b/ig, '').trim());
    candidates.add(`The ${strippedLocalCode}`);
  }

  const body = entry?.body || '';
  if (entry?.bodyGroup === 'local-government' && body) {
    candidates.add(`${body} ${strippedLocalCode || raw}`);
    const bodyPrefix = new RegExp(`^${escapeRegExp(body)}\\s+`, 'i');
    if (bodyPrefix.test(strippedLocalCode || raw)) candidates.add((strippedLocalCode || raw).replace(bodyPrefix, '').trim());
  }
  const bodyCode = LOCAL_GOVERNMENT_CODE_PREFIXES.get(body);
  const codedArea = raw.match(/^lg\d{2}-([A-Za-z]{3})-Area-([A-Z])$/i);
  if (codedArea && bodyCode && /** @type {string} */ (codedArea[1]).toLowerCase() === bodyCode.toLowerCase()) {
    candidates.add(`${body} Area ${/** @type {string} */ (codedArea[2]).toUpperCase()}`);
  }

  const councilArea = raw.match(/^(.+?)\s+Area\s+([A-Z])$/i);
  if (councilArea) {
    candidates.add(`${councilArea[1]} Area ${/** @type {string} */ (councilArea[2]).toUpperCase()}`);
    if (/^Derry$/i.test(/** @type {string} */ (councilArea[1]))) candidates.add(`Londonderry Area ${/** @type {string} */ (councilArea[2]).toUpperCase()}`);
  }

  if (/^derry\b/i.test(raw)) candidates.add(raw.replace(/^Derry\b/i, 'Londonderry'));
  if (/^londonderry\b/i.test(raw)) candidates.add(raw.replace(/^Londonderry\b/i, 'Derry'));
  if (/\bcorrected\b/i.test(raw)) {
    const corrected = raw.replace(/[-\s]*corrected\b/ig, '').trim();
    candidates.add(corrected);
    if (entry?.bodyGroup === 'local-government' && body) candidates.add(`${body} ${corrected}`);
  }
  if (/\bcounty borough\b/.test(normalized)) candidates.add(raw.replace(/\bCounty Borough\b/ig, 'City'));

  return [...candidates].filter(Boolean);
}

/** @param {unknown} value */
function expandCompassTokens(value) {
  /** @type {Record<string, string>} */
  const compassMap = {
    n: 'north',
    s: 'south',
    e: 'east',
    w: 'west',
    ne: 'north east',
    nw: 'north west',
    se: 'south east',
    sw: 'south west'
  };
  return normalizeName(value).replace(/\b(ne|nw|se|sw|n|s|e|w)\b/g, (match) => compassMap[match] || match);
}
