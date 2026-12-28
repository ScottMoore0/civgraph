// Matching result areas to boundary features: feature lookups, overrides, unions and referendum splits.
import { fixText } from '../../lib/manifest-name-key.mjs';
import { normalizeName, unique } from './records.mjs';
import { nameKeys, matchNameKeys } from './name-keys.mjs';
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').FeatureItem} FeatureItem */
/** @typedef {import('./types.mjs').FeatureIndex} FeatureIndex */
/** @typedef {import('./types.mjs').FeatureLookup} FeatureLookup */
/** @typedef {import('./types.mjs').Geography} Geography */
/** @typedef {import('./types.mjs').FeatureMatch} FeatureMatch */
/** @typedef {import('./types.mjs').SyntheticRegion} SyntheticRegion */
/** @typedef {import('./types.mjs').Anchor} Anchor */

// Decorations on the Republic's local electoral area names; see buildFeatureLookup.
const LEA_SEAT_SUFFIX = /\s*\(\d+\)\s*$/;
// Usually " LEA-6", but some 2019 names join it with a hyphen ("BALLINAMORE-LEA-6").
const LEA_CODE_SUFFIX = /[\s-]+LEA-\d+\s*$/i;

/** @type {Map<string, Map<string, string | string[]>>} */
const SOURCE_NAME_ALIASES = new Map([
  // The 1929-72 Stormont seat for Antrim town is "Antrim Borough" in every result, but the 1929
  // constituency map labels it plain ANTRIM, so it was the one seat left uncoloured. Not for the
  // 1969 map: it has no Antrim seat (redrawn in 1968, not in its file), and every Co. Antrim seat
  // there carries ANTRIM as its county, so the alias drew Antrim Borough on Mid Antrim.
  ['stormont-1929', new Map([['ANTRIM', 'Antrim Borough']])],
  // Strabane Urban District's wards as its council results name them (strabane-urban-district-council).
  ['eds-ulster-1911', new Map([
    ['STRABANE NORTH URBAN', 'North Ward'],
    ['STRABANE SOUTH URBAN', 'South Ward'],
    ['STRABANE EAST URBAN', 'East Ward'],
    ['STRABANE WEST URBAN', 'West Ward']
  ])],
  ['ded-1921-05-03', new Map([
    ['STRABANE NORTH URBAN', 'North Ward'],
    ['STRABANE SOUTH URBAN', 'South Ward'],
    ['STRABANE EAST URBAN', 'East Ward'],
    ['STRABANE WEST URBAN', 'West Ward']
  ])],
  ['ded-1930-04-01', new Map([
    ['STRABANE NORTH URBAN', 'North Ward'],
    ['STRABANE SOUTH URBAN', 'South Ward'],
    ['STRABANE EAST URBAN', 'East Ward'],
    ['STRABANE WEST URBAN', 'West Ward']
  ])],
  // normalizeName() deletes parenthetical content, so both
  // "TIPPERARY (NORTH RIDING) COUNTY COUNCIL" and its South counterpart normalise to
  // the same "tipperary county council" and neither can match the North/South
  // Tipperary the 1979 and 1984 referendums report. LEIX is the period spelling of
  // Laois; these two layers use LAOIGHIS, others use LEIX, so both are aliased.
  // Aliasing the raw names restores the distinction before normalisation.
  ['local-authorities-1977', new Map([
    ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'North Tipperary'],
    ['TIPPERARY (SOUTH RIDING) COUNTY COUNCIL', 'South Tipperary'],
    ['LAOIGHIS COUNTY COUNCIL', 'Laois'],
    ['LEIX COUNTY COUNCIL', 'Laois']
  ])],
  ['local-authorities-1980', new Map([
    ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'North Tipperary'],
    ['TIPPERARY (SOUTH RIDING) COUNTY COUNCIL', 'South Tipperary'],
    ['LAOIGHIS COUNTY COUNCIL', 'Laois'],
    ['LEIX COUNTY COUNCIL', 'Laois']
  ])],
  // ElectionsIreland's spellings of Republic local electoral areas, where the boundary file
  // spells them otherwise.
  ['roi-lea-2008', new Map([
    ['Muinebeag', 'Muinebheag'],
    ['Ennistimon', 'Ennistymon'],
    ['Connamara', 'Conamara'],
    ['Castleblayney', 'Castleblaney']
  ])],
  ['roi-lea-2014', new Map([
    ['MUINEBEAG (8)', 'Muinebheag'],
    ['CAPPAMORE — KILMALLOCK (7)', 'Cappaghmore Kilmallock'],
    ['CARRICKMACROSS — CASTLEBLAYNEY (6)', 'Carrickmacross Castleblaney']
  ])],
  ['roi-lea-2019', new Map([
    ['MUINEBEAG LEA-5', 'Muinebheag']
  ])],
  // Dail layers whose city constituencies never matched. Each is settled by elimination:
  // every other Cork and Dublin feature in the layer already matches a result, and what is
  // left pairs one-to-one with the results left over.
  //   dail-1947: normalizeName() deletes brackets, so all six "Dublin North (Central)"-style
  //     names collapsed to "dublin north"/"dublin south" and could match nothing. "Cork"
  //     is the only unclaimed Cork feature beside Cork East/North/South/West: Cork Borough.
  //   dail-1961: "Cork" beside Mid-, North-East and South-West Cork is again Cork Borough.
  //   dail-1969: the 1969 Act's two city seats, filed here by compass point ("Cork
  //     North-West", "Cork South-East") and in the results as Cork City North and South.
  ['dail-1947', new Map([
    ['Cork', 'Cork Borough'],
    // Filed by its period name; the 1959 referendum's results call it Laois–Offaly.
    ['Leix-Offaly', /** @type {string | string[]} */ (['Leix Offaly', 'Laois Offaly'])],
    ['Dublin North (Central)', 'Dublin North Central'],
    ['Dublin North (East)', 'Dublin North East'],
    ['Dublin North (West)', 'Dublin North West'],
    ['Dublin South (Central)', 'Dublin South Central'],
    ['Dublin South (East)', 'Dublin South East'],
    ['Dublin South (West)', 'Dublin South West']
  ])],
  ['dail-1961', new Map([
    ['Cork', 'Cork Borough']
  ])],
  //   dail-1974: the 1974 Act's Dublin seats (fought in 1977) are filed "Dublin (Artane)", which
  //     normalizeName() reduces to "dublin"; the results name them "Dublin Artane". The layer's
  //     "Dublin (Rathmines West)" is the results' "Dublin Rathmines".
  ['dail-1974', new Map([
    ['Dublin (Artane)', 'Dublin Artane'],
    ['Dublin (Ballyfermot)', 'Dublin Ballyfermot'],
    ['Dublin (Cabra)', 'Dublin Cabra'],
    ['Dublin (Clontarf)', 'Dublin Clontarf'],
    ['Dublin (Finglas)', 'Dublin Finglas'],
    ['Dublin (Rathmines West)', 'Dublin Rathmines']
  ])],
  ['dail-1969', new Map([
    ['Cork North-West', 'Cork City North'],
    ['Cork South-East', 'Cork City South']
  ])],
  ['dail-2023', new Map([
    ['Limerick County (3)', 'Limerick']
  ])],
  ['dail-2017', new Map([
    ['Limerick County (3)', 'Limerick']
  ])],
  ['dail-2009', new Map([
    ['Kerry North-West Limerick', 'Kerry North Limerick West'],
    ['Laois-Offaly', 'Laoighis Offaly'],
    ['Roscommon-South Leitrim', 'Roscommon Leitrim South'],
    ['Sligo-North Leitrim', 'Sligo Leitrim North']
  ])],
  ['dail-2005', new Map([
    ['Cork North-Centrla', 'Cork North Central'],
    ['Laois-Offaly', 'Laoighis Offaly'],
    ['Roscommon-South Leitrim', 'Roscommon Leitrim South'],
    ['Sligo-North Leitrim', 'Sligo Leitrim North']
  ])],
  ['pc-1918-ireland', new Map([
    ['Connemara', 'Galway Connemara'],
    ['Pembroke', 'Dublin Pembroke'],
    ['Rathmines', 'Dublin Rathmines'],
    ['Dublin County N', 'Dublin North'],
    ['Dublin County S', 'Dublin South'],
    ["Dublin St Stephen's Green", "Dublin St Stephen's"],
    ['Cork City', 'Cork'],
    ['LimerickCity', 'Limerick'],
    ['Londonderry City', 'Londonderry'],
    ['Waterford City', 'Waterford'],
    ['Waterford', 'Waterford County'],
    ['Waterford E', 'Waterford County'],
    ['Leitrim S', 'Leitrim'],
    ['Longford S', 'Longford'],
    ['Louth S', 'Louth'],
    ['Westmeath S', 'Westmeath'],
    ['Birr', "King's County"],
    ['Leix', "Queen's County"]
  ])],
  ['mep-1979', new Map([
    ['CONNACHT-ULSTER', 'Connaught Ulster']
  ])],
  ['local-authorities-1994', new Map([
    ['DUBLIN CORPORATION', 'Dublin City'],
    ['LAOIGHIS COUNTY COUNCIL', 'County Laois'],
    ['TIPPERARY (NORTH RIDING) COUNTY COUNCIL', 'Tipperary North'],
    ['TIPPERARY (SOUTH RIDING) COUNTY COUNCIL', 'Tipperary South']
  ])],
  ['local-authorities-2002', new Map([
    ['NORTH TIPPERARY COUNTY COUNCIL', 'Tipperary North'],
    ['SOUTH TIPPERARY COUNTY COUNCIL', 'Tipperary South']
  ])],
  ['deas-1993', new Map([
    ['KNOCKIVEAGH', 'Knockveagh'],
    ['DUNMURRY CROSS', 'Dunmurray Cross']
  ])],
  ['deas-1984', new Map([
    ['BRAID VALLEY', 'Braid'],
    ['LAGANSIDE', 'Laganbank']
  ])],
  // The 1885-1918 Westminster files abbreviate the county divisions ('Antrim E', 'Cork NE') and
  // prefix the Dublin city divisions; the boundary layer spells them out ('EAST ANTRIM',
  // 'North-East Cork', 'College Green'). Every imported seat resolves to one feature.
  ['pc-1885-ireland', new Map([
    ['EAST ANTRIM', 'Antrim E'],
    ['NORTH ANTRIM', 'Antrim N'],
    ['SOUTH ANTRIM', 'Antrim S'],
    ['NORTH ARMAGH', 'Armagh N'],
    ['SOUTH ARMAGH', 'Armagh S'],
    ['East Cavan', 'Cavan E'],
    ['West Cavan', 'Cavan W'],
    ['East Clare', 'Clare E'],
    ['West Clare', 'Clare W'],
    ['East Cork', 'Cork E'],
    ['Mid Cork', 'Cork Mid'],
    ['North Cork', 'Cork N'],
    ['North-East Cork', 'Cork NE'],
    ['South Cork', 'Cork S'],
    ['South-East Cork', 'Cork SE'],
    ['West Cork', 'Cork W'],
    ['East Donegal', 'Donegal E'],
    ['North Donegal', 'Donegal N'],
    ['South Donegal', 'Donegal S'],
    ['West Donegal', 'Donegal W'],
    ['EAST DOWN', 'Down E'],
    ['NORTH DOWN', 'Down N'],
    ['SOUTH DOWN', 'Down S'],
    ['WEST DOWN', 'Down W'],
    ['College Green', 'Dublin College Green'],
    ['North Dublin', 'Dublin County N'],
    ['South Dublin', 'Dublin County S'],
    ['St Patricks', "Dublin St Patrick's"],
    ['St Stephens Green', "Dublin St Stephen's Green"],
    ['NORTH FERMANAGH', 'Fermanagh N'],
    ['SOUTH FERMANAGH', 'Fermanagh S'],
    ['East Galway', 'Galway E'],
    ['North Galway', 'Galway N'],
    ['South Galway', 'Galway S'],
    ['East Kerry', 'Kerry E'],
    ['North Kerry', 'Kerry N'],
    ['South Kerry', 'Kerry S'],
    ['West Kerry', 'Kerry W'],
    ['North Kildare', 'Kildare N'],
    ['South Kildare', 'Kildare S'],
    ['North Kilkenny', 'Kilkenny N'],
    ['South Kilkenny', 'Kilkenny S'],
    ['North Leitrim', 'Leitrim N'],
    ['South Leitrim', 'Leitrim S'],
    ['East Limerick', 'Limerick E'],
    ['West Limerick', 'Limerick W'],
    ['NORTH LONDONDERRY', 'Londonderry N'],
    ['SOUTH LONDONDERRY', 'Londonderry S'],
    ['North Longford', 'Longford N'],
    ['South Longford', 'Longford S'],
    ['North Louth', 'Louth N'],
    ['South Louth', 'Louth S'],
    ['East Mayo', 'Mayo E'],
    ['North Mayo', 'Mayo N'],
    ['South Mayo', 'Mayo S'],
    ['West Mayo', 'Mayo W'],
    ['North Meath', 'Meath N'],
    ['South Meath', 'Meath S'],
    ['North Monaghan', 'Monaghan N'],
    ['South Monaghan', 'Monaghan S'],
    ['North Roscommon', 'Roscommon N'],
    ['South Roscommon', 'Roscommon S'],
    ['North Sligo', 'Sligo N'],
    ['South Sligo', 'Sligo S'],
    ['East Tipperary', 'Tipperary E'],
    ['North Tipperary', 'Tipperary N'],
    ['South Tipperary', 'Tipperary S'],
    ['EAST TYRONE', 'Tyrone E'],
    ['NORTH TYRONE', 'Tyrone N'],
    ['SOUTH TYRONE', 'Tyrone S'],
    ['East Waterford', 'Waterford E'],
    ['West Waterford', 'Waterford W'],
    ['North Westmeath', 'Westmeath N'],
    ['South Westmeath', 'Westmeath S'],
    ['North Wexford', 'Wexford N'],
    ['South Wexford', 'Wexford S'],
    ['East Wicklow', 'Wicklow E'],
    ['West Wicklow', 'Wicklow W']
  ])]
]);

/**
 * @param {ElectionEntry} entry
 * @param {string | undefined} constituency
 * @param {string | null} [indexName]
 * @returns {ElectionEntry}
 */
export function matchEntryForConstituency(entry, constituency, indexName = null) {
  if (entry?.bodyGroup !== 'local-government') return entry;
  // A contest with no name looks up 'undefined', which no contest is.
  const localBody = entry.localBodyByConstituency?.[/** @type {string} */ (constituency)]
    || entry.localBodyByConstituency?.[fixText(constituency || '').trim()]
    || (indexName ? entry.localBodyByConstituency?.[indexName] : null);
  if (!localBody || localBody === entry.body) return entry;
  return {
    ...entry,
    body: localBody
  };
}

/** @type {Readonly<Record<string, Record<string, string[]>>>} */
const REFERENDUM_RESULT_FEATURE_SPLITS = Object.freeze({
  'dail-2023': {
    'dublin fingal': ['Dublin Fingal East', 'Dublin Fingal West'],
    'laois offaly': ['Laois', 'Offaly'],
    'tipperary': ['Tipperary North', 'Tipperary South']
  },
  'dail-2013': {
    'laois offaly': ['Laois', 'Offaly']
  },
  'dail-2005': {
    'meath': ['Meath East', 'Meath West']
  },
  'dail-1998': {
    'kildare': ['Kildare North', 'Kildare South']
  }
});

// Results whose name loose matching sends to the wrong shape, pinned to the feature they
// belong to (by the feature's own name). The loose keys drop "City" and "County", and the
// first feature to claim a key keeps it: on dail-2009 "Limerick City" took "limerick", so
// the county constituency's result coloured the city; on the council layers "Cork City"
// fell to the county council (and, in 2002, "County Cork" to the city council).
const COUNCIL_RESULT_FEATURES = (/** @type {Record<string, string>} */ cities) => Object.fromEntries([
  ...['Carlow', 'Cavan', 'Clare', 'Cork', 'Donegal', 'Dublin', 'Galway', 'Kerry', 'Kildare', 'Kilkenny', 'Leitrim',
    'Limerick', 'Longford', 'Louth', 'Mayo', 'Meath', 'Monaghan', 'Offaly', 'Roscommon', 'Sligo', 'Waterford',
    'Westmeath', 'Wexford', 'Wicklow']
    .map((county) => [`county ${county.toLowerCase()}`, `${county.toUpperCase()} COUNTY COUNCIL`]),
  ...Object.entries(cities).map(([city, feature]) => [`${city.toLowerCase()} city`, feature])
]);
/** @type {Record<string, Record<string, string>>} */
const RESULT_FEATURE_OVERRIDES = {
  'dail-2009': { limerick: 'Limerick', 'limerick city': 'Limerick City' },
  // Its features carry seat counts, "Limerick City (4)" and "Limerick (3)".
  'dail-2013': { limerick: 'Limerick', 'limerick county': 'Limerick', 'limerick city': 'Limerick City' },
  'local-authorities-1977': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CORPORATION', Dublin: 'DUBLIN CORPORATION', Limerick: 'LIMERICK CORPORATION', Waterford: 'WATERFORD CORPORATION' }),
  'local-authorities-1980': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CORPORATION', Dublin: 'DUBLIN CORPORATION', Limerick: 'LIMERICK CORPORATION', Waterford: 'WATERFORD CORPORATION' }),
  'local-authorities-1994': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CORPORATION', Dublin: 'DUBLIN CORPORATION', Galway: 'GALWAY CORPORATION', Limerick: 'LIMERICK CORPORATION', Waterford: 'WATERFORD CORPORATION' }),
  'local-authorities-2002': COUNCIL_RESULT_FEATURES({ Cork: 'CORK CITY COUNCIL', Dublin: 'DUBLIN CITY COUNCIL', Galway: 'GALWAY CITY COUNCIL', Limerick: 'LIMERICK CITY COUNCIL', Waterford: 'WATERFORD CITY COUNCIL' })
};

/**
 * @param {FeatureLookup} featureLookup
 * @param {Geography | null} geography
 * @param {unknown} resultName
 * @returns {FeatureItem | null}
 */
function overriddenFeature(featureLookup, geography, resultName) {
  const registered = Object.entries(geography?.featureOverrides || {})
    .find(([name]) => normalizeName(name) === normalizeName(resultName))?.[1];
  const target = registered || RESULT_FEATURE_OVERRIDES[geography?.sourceMapId || '']?.[normalizeName(resultName)];
  if (!target) return null;
  const want = normalizeName(target);
  return (featureLookup.items || []).find((item) => normalizeName(item.name) === want) || null;
}

// The 1918 layer draws seven of the one-seat 1918 counties as two polygons each: one under
// the 1918 name and one under its old 1885 division name ("Longford" and "Longford S",
// "King's County" and "Birr"). The result names one of them, so the other half stayed blank
// on the map (seven white patches in 1918). These results colour both halves.
/** @type {Readonly<Record<string, Record<string, string[]>>>} */
const RESULT_FEATURE_UNIONS = Object.freeze({
  'pc-1918-ireland': {
    longford: ['Longford', 'Longford S'],
    'kings county': ["King's County", 'Birr'],
    'queens county': ["Queen's County", 'Leix'],
    westmeath: ['Westmeath', 'Westmeath S'],
    leitrim: ['Leitrim', 'Leitrim S'],
    louth: ['Louth', 'Louth S'],
    'waterford county': ['Waterford', 'Waterford E']
  }
});

/**
 * @param {FeatureLookup} featureLookup
 * @param {Geography | null} geography
 * @param {unknown} resultName
 * @returns {FeatureItem[] | null}
 */
function unionFeatures(featureLookup, geography, resultName) {
  const targets = RESULT_FEATURE_UNIONS[geography?.sourceMapId || '']?.[normalizeName(resultName)];
  if (!targets) return null;
  const matches = targets.map((target) => (featureLookup.items || []).find((item) => normalizeName(item.name) === normalizeName(target)));
  // every(Boolean) found each of them.
  return matches.every(Boolean) ? /** @type {FeatureItem[]} */ (matches) : null;
}

/**
 * The areas election-areas.json lists for a contest, or null when the election is not in it. A
 * contest it does not name, or an area the map has not exactly once, gets nothing: these elections
 * are never matched by a likeness of names.
 * @param {FeatureLookup} featureLookup
 * @param {Geography | null} geography
 * @param {unknown} resultName
 * @returns {FeatureItem[] | null}
 */
export function listedFeatures(featureLookup, geography, resultName) {
  if (!geography?.areas) return null;
  const wanted = listedAreas(geography, resultName);
  const found = wanted.map((area) => (featureLookup.items || []).filter((item) => (typeof area === 'string'
    ? item.name === area
    : item.name === area.name && (item.aliases || []).includes(area.county))));
  return found.every((items) => items.length === 1) ? found.flat() : [];
}

/**
 * @param {Geography | null | undefined} geography
 * @param {unknown} resultName
 */
function listedAreas(geography, resultName) {
  return Object.entries(geography?.areas || {}).find(([name]) => normalizeName(name) === normalizeName(resultName))?.[1] || [];
}

/**
 * Where the label of a listed area goes when the map has its name twice (Clifton in Belfast and in
 * Bangor): the area's own centre, as the label positions are looked up by name.
 * @param {Geography | null | undefined} geography
 * @param {unknown} resultName
 * @param {FeatureItem | null} match
 * @returns {Anchor | null}
 */
export function listedAreaAnchor(geography, resultName, match) {
  const shared = listedAreas(geography, resultName).some((area) => typeof area !== 'string');
  return shared && Array.isArray(match?.center) ? { center: match.center, method: 'feature-index-center', area: null } : null;
}

/**
 * @param {FeatureLookup} featureLookup
 * @param {ElectionEntry} entry
 * @param {Geography} geography
 * @param {ContestResult} result
 * @param {ElectionEntry} matchEntry
 * @param {FeatureItem | null} [singleFeature]
 * @returns {FeatureItem[]}
 */
export function matchFeaturesForResult(featureLookup, entry, geography, result, matchEntry, singleFeature = null) {
  if (singleFeature) return [singleFeature];
  const listed = listedFeatures(featureLookup, geography, result.constituency);
  if (listed) return listed;
  const pinned = overriddenFeature(featureLookup, geography, result.constituency);
  if (pinned) return [pinned];
  const union = unionFeatures(featureLookup, geography, result.constituency);
  if (union) return union;
  const direct = matchFeature(featureLookup, result.constituency, matchEntry);
  if (direct) return [direct];
  const splitTargets = referendumSplitTargets(entry, geography, result);
  if (!splitTargets.length) return [];
  /** @type {FeatureItem[]} */
  const matches = [];
  for (const target of splitTargets) {
    const match = matchFeature(featureLookup, target, matchEntry);
    if (!match) return [];
    matches.push(match);
  }
  return matches;
}

/**
 * @param {ElectionEntry} entry
 * @param {Geography} geography
 * @param {ContestResult} result
 */
function referendumSplitTargets(entry, geography, result) {
  if (entry?.body !== 'Referendum (Ireland)') return [];
  const sourceMapId = geography?.sourceMapId || '';
  const targets = REFERENDUM_RESULT_FEATURE_SPLITS[sourceMapId]?.[normalizeName(result?.constituency)];
  return Array.isArray(targets) ? targets : [];
}

/**
 * @param {{ id?: string | number | null, name?: string, aliases?: string[] } | null | undefined} match
 * @returns {FeatureMatch | null}
 */
export function normalizeFeatureMatch(match) {
  if (!match) return null;
  return {
    id: match.id ?? null,
    name: match.name || '',
    aliases: unique([match.name, ...(match.aliases || [])].filter(Boolean))
  };
}

/**
 * @param {FeatureMatch[]} featureMatches
 * @param {FeatureItem | null} match
 * @param {SyntheticRegion | null} syntheticRegion
 */
export function buildFeatureMatchFields(featureMatches, match, syntheticRegion) {
  if (featureMatches.length <= 1) {
    return {
      featureAliases: match?.aliases || syntheticRegion?.aliases || [],
      extra: {}
    };
  }
  return {
    featureAliases: unique(featureMatches.flatMap((item) => [item.name, ...(item.aliases || [])]).filter(Boolean)),
    extra: {
      featureIds: unique(featureMatches.map((item) => item.id).filter((value) => value !== null && value !== undefined)),
      featureNames: unique(featureMatches.map((item) => item.name).filter(Boolean)),
      featureMatches
    }
  };
}

// A geography with featureNamePrefix uses only the features whose name carries the prefix and
// also matches them without it: Belfast's 1920 council areas are the "BELFAST ..." divisions
// of the 1918 parliamentary map, and no other division of that map may take a council result.
/**
 * @param {FeatureItem[]} items
 * @param {Geography | null} geography
 * @returns {FeatureItem[]}
 */
function scopeFeatureItems(items, geography) {
  const prefix = String(geography?.featureNamePrefix || '');
  if (!prefix) return items;
  const lower = prefix.toLowerCase();
  return items
    .filter((item) => String(item?.name || '').toLowerCase().startsWith(lower))
    .map((item) => {
      const stripped = String(item.name).slice(prefix.length).trim();
      return { ...item, aliases: unique([...(item.aliases || []), stripped].filter(Boolean)) };
    });
}

/**
 * @param {FeatureIndex | null} index
 * @param {string | null | undefined} sourceMapId
 * @param {Geography | null} [geography]
 * @returns {FeatureLookup}
 */
export function buildFeatureLookup(index, sourceMapId, geography = null) {
  /** @type {FeatureLookup} */
  const byName = new Map();
  // A layer with no sourceMapId looks up undefined, which has no aliases.
  const sourceAliases = SOURCE_NAME_ALIASES.get(/** @type {string} */ (sourceMapId)) || new Map();
  const scopedItems = scopeFeatureItems(index?.items || [], geography);
  for (const item of scopedItems) {
    /** @type {string[]} */
    const explicitAliases = [];
    for (const name of [item.name, ...(item.aliases || [])]) {
      const alias = sourceAliases.get(name);
      if (Array.isArray(alias)) explicitAliases.push(...alias);
      else if (alias) explicitAliases.push(alias);
      // The pre-1922 layers abbreviate ("Down N", "Tyrone NE") where Wikipedia's by-election
      // records write the name out ("North Down") and call a borough a borough ("Galway
      // Borough" for the layer's "Galway City").
      if (sourceMapId === 'pc-1885-ireland' || sourceMapId === 'pc-1918-ireland') {
        /** @type {Record<string, string>} */
        const COMPASS = { N: 'North', S: 'South', E: 'East', W: 'West', NE: 'North East', NW: 'North West', SE: 'South East', Mid: 'Mid' };
        const m = String(name || '').match(/^(.+?) (N|S|E|W|NE|NW|SE|Mid)$/);
        if (m) explicitAliases.push(`${COMPASS[/** @type {string} */ (m[2])]} ${m[1]}`);
        const city = String(name || '').match(/^(.+) City$/i);
        if (city) explicitAliases.push(`${city[1]} Borough`);
      }
    }
    // The Republic's local electoral area files decorate their names: the 2014 set carries
    // each area's seat count ("WEXFORD (10)") and the 2019 set an LEA code ("WEXFORD LEA-7").
    // For those layers only, the name is also matched without the decoration.
    const roiLea = String(sourceMapId || '').startsWith('roi-lea');
    // Their aliases are not other names for the area: they are its county (and, in 2008, its
    // number). Taken as names, the first Cavan area in the file matched a result for the
    // Cavan LEA and the first Roscommon one, Athlone, a result for Roscommon. The county
    // only qualifies the name, so the two Athlones can be told apart: "Athlone Westmeath".
    const counties = roiLea
      ? (item.aliases || []).filter((alias) => alias && alias !== item.name && !/^\d+$/.test(alias))
      : [];
    const ownNames = roiLea ? [item.name] : [item.name, ...(item.aliases || [])];
    const undecorated = roiLea
      ? ownNames.map((name) => String(name || '').replace(LEA_SEAT_SUFFIX, '').replace(LEA_CODE_SUFFIX, '').trim())
        .filter((name) => name && !ownNames.includes(name))
      : [];
    const names = unique([...ownNames, ...explicitAliases, ...undecorated]);
    for (const name of names) {
      for (const key of nameKeys(name)) {
        if (!byName.has(key)) byName.set(key, item);
      }
    }
    for (const county of counties) {
      for (const name of unique([...undecorated, ...explicitAliases, item.name])) {
        for (const key of nameKeys(`${name} ${county}`)) {
          if (!byName.has(key)) byName.set(key, item);
        }
      }
    }
    for (const alias of explicitAliases) {
      for (const key of nameKeys(alias)) {
        byName.set(key, item);
      }
    }
  }
  // Every feature, including any that lost all its keys to an earlier one, for pinned matches.
  byName.items = scopedItems;
  return byName;
}

/**
 * @param {FeatureLookup} lookup
 * @param {unknown} name
 * @param {ElectionEntry | null} [entry]
 */
export function matchFeature(lookup, name, entry = null) {
  for (const key of matchNameKeys(name, entry)) {
    if (lookup.has(key)) return lookup.get(key);
  }
  return null;
}

/**
 * @param {FeatureIndex | null} index
 * @returns {FeatureItem | null}
 */
export function firstFeature(index) {
  return index?.items?.[0] || null;
}
