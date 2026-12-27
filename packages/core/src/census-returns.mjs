/**
 * The 1901 and 1911 census returns, counted by townland, street and electoral division: which place a
 * map's feature is, and its figures in the order they are shown. Totals only.
 *
 * The figures are two CSVs a county, one a census (scripts/ingest/census/history_returns.py --townlands), fetched
 * when a reader opens a place of that county (packages/map/src/ui/census-returns.js, site/assets/pages/js/townland-returns.js).
 * returns-index.json says which county a feature is in: a townland's id on the two countrywide maps, or an
 * electoral division's row in its province's map file. A townland's id is OSNI's TOWNLAND_ID in the north and the
 * map's OBJECTID in the south; a few ids name two townlands, so its name must be the map's too. Pure: no DOM, no fetch.
 */

/** @typedef {(number | null)[]} Figures the figures of one census, in the order of a county's `fields`; null: none */
/** @typedef {{ name: string, divisions: string[], shownWith: Partial<Record<'1901' | '1911', string>>, '1901'?: Figures, '1911'?: Figures }} ReturnsPlace */
/** @typedef {{ fields: string[], townlands: Map<string, ReturnsPlace>, places: Map<string, ReturnsPlace>, divisions: Map<string, ReturnsPlace> }} CountyReturns */
/** @typedef {{ counties: string[], ni: Record<string, number | number[]>, roi: Record<string, number | number[]>, divisions: Record<string, string[]> }} ReturnsIndex */
/** @typedef {{ kind: 'townland', id: string, county?: string, side?: 'ni' | 'roi', name: string } | { kind: 'division', map: string, row: number }} ReturnsTarget */
/** @typedef {{ place: ReturnsPlace, fields: string[], within: ReturnsPlace[], key: string }} FoundPlace key: a townland's page, else '' */
/** @typedef {{ title: string, rows: { label: string, texts: string[], source?: string }[] }} ReturnsGroup a subject's figures, a text a census, and for a division where each figure is from */
/** @typedef {{ header: string[], rows: Record<string, string>[] }} Table */

/** Dated: a file on R2 is never overwritten, so corrected tables take a new folder (24 Dec 2026: each place joined to its own townland). */
export const RETURNS_FOLDER = 'data/census/derived/townlands/returns-2026-12-25';
export const RETURNS_YEARS = /** @type {const} */ (['1901', '1911']);
/**
 * The box's words (keys map.census_returns.* of data/i18n/strings/app.txt). The owner approved "No figure" in the cell and a
 * "Source" column (24 Dec 2026, the structured-labels table, 38-41) and the two sources on 26 Dec 2026 (data/owner-wording.json).
 */
export const RETURNS_TEXT = Object.freeze({
  noFigure: 'No figure',
  source: 'Source',
  fromReturns: 'Census returns',
  fromPrinted: '1901 returns, 1911 printed census',
});
/** The columns before the figures. */
const NAMING = ['Id', 'Kind', 'Name', 'Divisions', 'Shown_with'];

/** The electoral division maps the figures are drawn on, each with its row order in the index. @type {Record<string, string>} */
const DIVISION_MAPS = { 'eds-connacht-1911': 'connacht', 'eds-1911-leinster': 'leinster', 'eds-munster-1911': 'munster', 'eds-ulster-1911': 'ulster' };
/** @type {Record<string, 'ni' | 'roi'>} */
const COUNTRYWIDE = { 'ni-townlands': 'ni', 'roi-townlands': 'roi' };
/** A county's townland map ("cork-townlands"); the index says which counties there are. */
const COUNTY_TOWNLANDS = /^([a-z]+)-townlands$/;

/**
 * The place a feature is, or null for a map these figures are not about.
 * @param {string | undefined} mapId @param {Record<string, unknown>} properties
 * @returns {ReturnsTarget | null}
 */
export function returnsTarget(mapId, properties) {
  if (!mapId) return null;
  const division = DIVISION_MAPS[mapId];
  if (division) {
    const row = Number(properties['civ_fid'] ?? NaN);
    return Number.isInteger(row) ? { kind: 'division', map: division, row } : null;
  }
  const side = COUNTRYWIDE[mapId];
  const county = COUNTY_TOWNLANDS.exec(mapId)?.[1];
  const id = String(properties['TOWNLAND_ID'] ?? properties['TOWNLAND_I'] ?? properties['OBJECTID'] ?? '');
  const name = String(properties['ENG_NAME_VALUE'] || properties['TownlandNa'] || properties['TownlandName'] || '');
  if (!id) return null;
  if (side) return { kind: 'townland', id, name, side };
  return county ? { kind: 'townland', id, name, county } : null;
}

/** A division's code and the numbers of its counties. @param {Extract<ReturnsTarget, { kind: 'division' }>} target @param {ReturnsIndex} index */
function divisionOf(target, index) {
  const [code = '', counties = ''] = index.divisions[target.map]?.[target.row]?.split(':') || [];
  return { code, counties: counties ? counties.split(',').map(Number) : [] };
}

/** The counties a place can be in, most often one. @param {ReturnsTarget} target @param {ReturnsIndex} index @returns {string[]} */
export function countiesOf(target, index) {
  if (target.kind === 'townland' && target.county) return index.counties.filter((name) => name === target.county);
  const at = target.kind === 'division' ? divisionOf(target, index).counties : target.side ? index[target.side][target.id] ?? [] : [];
  return [at].flat().flatMap((i) => index.counties[i] || []);
}

/** A county's places from its two tables, 1901's and 1911's. @param {Table[]} tables @returns {CountyReturns} */
export function countyReturns(tables) {
  const fields = [...new Set(tables.flatMap((table) => table.header.filter((column) => !NAMING.includes(column))))];
  /** @type {CountyReturns} */
  const county = { fields, townlands: new Map(), places: new Map(), divisions: new Map() };
  tables.forEach(({ rows }, at) => {
    const year = RETURNS_YEARS[at];
    if (!year) return;
    for (const row of rows) {
      const { Id: id = '', Kind: kind, Name: name = '', Divisions: divisions = '', Shown_with: shownWith } = row;
      const group = kind === 'townland' ? county.townlands : kind === 'division' ? county.divisions : county.places;
      const key = kind === 'townland' ? id : kind === 'division' ? divisions : `${divisions}|${name}`;
      let place = group.get(key);
      if (!place) group.set(key, place = { name, divisions: divisions.split(/[ +]/).filter(Boolean), shownWith: {} });
      place[year] = fields.map((field) => (row[field] ? Number(row[field]) : null));
      if (shownWith) place.shownWith[year] = shownWith;
    }
  });
  return county;
}

const letters = (/** @type {string} */ name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * A place's figures and, for a division, its townlands and streets.
 * @param {ReturnsTarget} target @param {ReturnsIndex} index @param {{ name: string, returns: CountyReturns }[]} counties those of countiesOf
 * @returns {FoundPlace | null}
 */
export function findPlace(target, index, counties) {
  if (target.kind === 'division') {
    const { code } = divisionOf(target, index);
    const found = counties.map(({ returns }) => ({ place: returns.divisions.get(code), fields: returns.fields })).find(({ place }) => place);
    if (!found?.place) return null;
    // A place the archive files under several divisions is in each of them.
    const within = counties.flatMap(({ returns }) => [...returns.townlands.values(), ...returns.places.values()].filter((place) => place.divisions.includes(code)));
    return { place: found.place, fields: found.fields, within: within.sort((a, b) => a.name.localeCompare(b.name)), key: '' };
  }
  for (const { name, returns } of counties) {
    const place = returns.townlands.get(target.id);
    if (place && letters(place.name) === letters(target.name)) return { place, fields: returns.fields, within: [], key: `tl-${name}-${target.id}` };
  }
  return null;
}

/** The subjects, each with its figures: a county file's field and its label. @type {[string, [string, string][]][]} */
const GROUPS = [
  ['People', [['people', 'People'], ['males', 'Males'], ['females', 'Females'], ['homes', 'Homes'], ['per_home', 'People per home']]],
  ['Age', [['age_0_4', 'Under 5'], ['age_5_8', '5 to 8'], ['age_9_14', '9 to 14'], ['age_15_24', '15 to 24'], ['age_25_44', '25 to 44'], ['age_45_64', '45 to 64'], ['age_65', '65 and over']]],
  ['Religion', [['roman_catholic', 'Roman Catholic'], ['church_of_ireland', 'Church of Ireland'], ['presbyterian', 'Presbyterian'], ['methodist', 'Methodist'], ['other_religion', 'Other religions'], ['religion_not_given', 'Not given']]],
  ['Reading, aged 9 and over', [['read_and_write', 'Can read and write'], ['read_only', 'Can only read'], ['cannot_read', 'Cannot read']]],
  ['Irish language', [['irish_and_english', 'Irish and English'], ['irish_only', 'Irish only']]],
  ['Birthplace', [['born_in_county', 'In this county'], ['born_elsewhere_in_ireland', 'Elsewhere in Ireland'], ['born_in_england_or_wales', 'England or Wales'], ['born_in_scotland', 'Scotland'], ['born_abroad', 'Abroad'], ['birthplace_not_given', 'Not given']]],
  ['Work', [['farming', 'Farming'], ['industry', 'Industry, shops and labouring'], ['commerce', 'Commerce and transport'], ['domestic', 'Domestic service'], ['professional', 'Professions and public service'], ['no_occupation', 'No occupation given']]],
  ['Marriage, aged 15 and over', [['single_15', 'Single'], ['married_15', 'Married'], ['widowed_15', 'Widowed']]],
  ['Children of married women', [['married_women', 'Married women'], ['children_born', 'Children born'], ['children_living', 'Children still living']]],
];

/** One census's figure for a field, or null. @param {Figures | undefined} figures @param {string[]} fields @param {string} field */
function figure(figures, fields, field) {
  const at = (/** @type {string} */ name) => figures?.[fields.indexOf(name)] ?? null;
  if (field !== 'per_home') return at(field);
  const homes = at('homes');
  return homes ? (at('people_in_homes') || 0) / homes : null;
}

/** The subjects a division's 1911 figures are from the printed census for, not the returns. */
const PRINTED_1911 = new Set(['Religion', 'Reading, aged 9 and over']);

/**
 * A place's figures by subject, a text a census; "No figure" where a census has none. A row no census has a
 * person in, and a subject no census has figures for, are left out; a place with no figures at all has its
 * people's row, with no figure in either census. A division's rows say where their figures are from.
 * @param {ReturnsPlace} place @param {string[]} fields @param {(value: number, decimals?: number) => string} number the site's number format
 * @param {ReturnsTarget['kind']} [kind]
 * @returns {ReturnsGroup[]}
 */
export function returnsGroups(place, fields, number, kind = 'townland') {
  const groups = GROUPS.map(([title, rows]) => ({
    title,
    rows: rows.map(([field, label]) => ({ label, values: RETURNS_YEARS.map((year) => figure(place[year], fields, field)), decimals: field === 'per_home' ? 1 : 0 }))
      .filter(({ values }) => values.some((value) => value))
      .map(({ label, values, decimals }) => ({
        label,
        texts: values.map((value) => (value === null ? RETURNS_TEXT.noFigure : number(value, decimals))),
        ...(kind === 'division' ? { source: PRINTED_1911.has(title) ? RETURNS_TEXT.fromPrinted : RETURNS_TEXT.fromReturns } : {}),
      })),
  })).filter((group) => group.rows.length);
  return groups.length ? groups : noFigures();
}

/** The table of a place the returns have no figures for: its people, with no figure in either census. @returns {ReturnsGroup[]} */
export const noFigures = () => [{ title: /** @type {string} */ (GROUPS[0]?.[0]), rows: [{ label: 'People', texts: RETURNS_YEARS.map(() => RETURNS_TEXT.noFigure) }] }];

/** A place's people in each census, for a list. @param {ReturnsPlace} place @param {string[]} fields @returns {(number | null)[]} */
export const peopleOf = (place, fields) => RETURNS_YEARS.map((year) => figure(place[year], fields, 'people'));

/**
 * What a reader needs beside a place's figures: where a census gives it one figure with other places. Where the
 * figures are from is the table's Source column, a small place's homes are its Homes row, and a missing figure
 * says so in its cell (owner, 24 Dec 2026, the structured-labels table, 38-41).
 * @param {ReturnsPlace} place @returns {string[]}
 */
export const returnsNotes = (place) => RETURNS_YEARS.flatMap((year) => (place.shownWith[year] ? [`${year}: one figure for ${place.shownWith[year]}.`] : []));
