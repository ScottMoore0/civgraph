/**
 * The returns of about 1659 (Séamus Pender's edition): which entry a map's feature is, and what is shown for it.
 * The places, parishes and baronies are as the book prints them; only one matched to today's map for certain is here.
 *
 * index.json says which county file, and which entry in it, a barony, parish or county is, and which counties a
 * townland's id is in. A county's file has its returns (scripts/ingest/census-1659/build_census_1659.py). Both are
 * fetched when a reader opens the box (packages/map/src/ui/returns-1659.js, site/assets/pages/js/townland-1659.js).
 * A figure the book leaves out is null, never zero. Pure: no DOM, no fetch.
 */
import { RETURNS_TEXT, returnsTarget } from './census-returns.mjs';

/** @typedef {number | null} Count */
/** @typedef {[place: string, parish: string, unit: number, parishAt: number, people: Count, settlers: Count, irish: Count, names: string, page: number, townlands: string[] | 0]} Place1659 */
/** @typedef {{ name: string, heading: string, figures: [number, number, number], pages: string, surnames: [string, [string, number][]][], irish?: string, today?: string[], incomplete?: boolean }} Unit1659 a barony or town, as returned */
/** @typedef {{ name: string, today: string, figures: [number, number, number], pages: string }} Parish1659 */
/** @typedef {{ county: string, returns: 'whole' | 'part' | 'none', total?: [number, number, number], units: Unit1659[], parishes: Parish1659[], places: Place1659[], townlands: Record<string, (string | number)[]>, commissioners: [string, [string, string, string[]][]][] }} County1659 */
/** @typedef {{ files: string[], counties: Record<string, number>, baronies: Record<string, number[]>, parishes: Record<string, Record<string, [number, number][]>>, townlands: Record<'ni' | 'roi', Record<string, number | number[]>> }} Index1659 */
/** @typedef {{ kind: 'townland', id: string, name: string, side?: 'ni' | 'roi', county?: string } | { kind: 'barony', id: string } | { kind: 'parish', id: string, province: string } | { kind: 'county', name: string }} Target1659 */
/** @typedef {{ title: string, settlers: string, irish: string, figures: [Count, Count, Count], where: string, names: string, page: string, notes: string[] }} Entry1659 one return: its figures under the book's own headings */
/** @typedef {{ title: string, rows: { name: string, text: string }[], count: number }} List1659 */
/** @typedef {{ kind: Target1659['kind'], entries: Entry1659[], people: List1659 | null, surnames: { title: string, names: [string, number][] }[], units: Unit1659[], commissioners: County1659['commissioners'], county: string, returns: County1659['returns'] }} Found1659 */

/** Dated: a file on R2 is never overwritten, so corrected tables take a new folder. */
export const FOLDER_1659 = 'data/census/derived/1659-2026-12-26';

/** The box's words (keys map.returns_1659.* of data/i18n/strings/app.txt): drafts for the owner (data/owner-wording.json). */
export const TEXT_1659 = Object.freeze({
  title: 'People returned about 1659',
  people: 'People',
  settlers: 'English',
  either: 'English or Scots',
  irish: 'Irish',
  none: 'Return: not matched',
  none_for: 'Return: none for {county}',
  part: 'Return: part lost',
  one_figure: 'Combined figure: {places}',
  principal: 'Principal people',
  surnames: 'Common surnames',
  returns: 'Baronies and towns',
  commissioners: 'Poll-tax commissioners',
  all_places: 'All places (CSV)',
});
/** A missing figure's words, the 1901 and 1911 box's. */
export const NO_FIGURE_1659 = RETURNS_TEXT.noFigure;
/**
 * What the book's introduction says of the figures, word for word, with who says it and the page. Simington took the
 * returns for the poll tax's, whose payers were over 15; Pender did not. The statistics' notes have the same three
 * (scripts/ingest/census-1659/build_census_1659.py).
 */
export const QUOTATIONS_1659 = Object.freeze([
  '“the Tax referred to specifically as ‘Pole-money’—on those above 15 years of age … It is from these Ordinances … that a definite conclusion may be drawn as to the true source of origin of the hitherto called Census Returns.” (R. C. Simington, p. iii)',
  '“My own point of view is that the Returns here printed are not Poll Tax Returns” (S. Pender, p. v)',
  '“in any use that may be made of these returns for the purpose of estimating the constituent elements of the population as regards countries of origin, the greatest caution, as Dr. Eoin MacNeill has intimated to me … is necessary.” (S. Pender, p. xviii)',
]);
export const noReturn = (/** @type {string} */ county) => TEXT_1659.none_for.replace('{county}', county);
const oneFigure = (/** @type {string[]} */ names) => TEXT_1659.one_figure.replace('{places}', names.join(', '));

const BARONY_MAPS = new Set(['baronies-all-ireland', 'baronies-all-ireland-ungeneralised']);
/** The parish maps, each with the property its parishes are told apart by. @type {Record<string, [province: string, property: string]>} */
const PARISH_MAPS = {
  'civil-parishes-connacht': ['connacht', 'area_id'],
  'civil-parishes-leinster': ['leinster', 'id'],
  'civil-parishes-munster': ['munster', 'id'],
  'civil-parishes-ulster': ['ulster', 'area_id'],
};
const COUNTY_MAP = /^counties-ireland(-\d{4})?$/;

/** The place a feature is, or null for a map these returns are not about. @param {string | undefined} mapId @param {Record<string, unknown>} properties @returns {Target1659 | null} */
export function target1659(mapId, properties) {
  if (!mapId) return null;
  const text = (/** @type {string} */ key) => String(properties[key] ?? '');
  if (BARONY_MAPS.has(mapId)) return text('civ_fid') ? { kind: 'barony', id: text('civ_fid') } : null;
  const parish = PARISH_MAPS[mapId];
  if (parish) return text(parish[1]) ? { kind: 'parish', id: text(parish[1]), province: parish[0] } : null;
  if (COUNTY_MAP.test(mapId)) return text('COUNTY') ? { kind: 'county', name: text('COUNTY').toUpperCase() } : null;
  const townland = returnsTarget(mapId, properties);
  return townland?.kind === 'townland' ? townland : null;
}

/** The county files a place is in, by their number in the index. @param {Target1659} target @param {Index1659} index @returns {number[]} */
export function filesOf(target, index) {
  switch (target.kind) {
    case 'barony': return (index.baronies[target.id] || []).slice(0, 1);
    case 'parish': return (index.parishes[target.province]?.[target.id] || []).map(([file]) => file);
    case 'county': return [index.counties[target.name]].flatMap((file) => file ?? []);
    default: {
      if (target.county) return [index.files.indexOf(target.county)].filter((file) => file >= 0);
      return [target.side ? index.townlands[target.side][target.id] ?? [] : []].flat();
    }
  }
}

const letters = (/** @type {string} */ name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

/** A place's own return. @param {Place1659} place @param {County1659} county @returns {Entry1659} */
function placeEntry([name, parish, unit, , people, settlers, irish, names, page, townlands], county) {
  const barony = county.units[unit];
  const where = [...new Set([name, parish, barony?.name || ''])].filter(Boolean);
  return { title: where[0] || '', where: where.slice(1).join(', '), ...headings(barony), figures: [people, settlers, irish], names, page: String(page), notes: townlands ? [oneFigure(townlands)] : [] };
}

/** The book's own headings for the two peoples of a return. @param {Unit1659 | undefined} unit */
const headings = (unit) => ({ settlers: unit?.heading || TEXT_1659.settlers, irish: unit?.irish || TEXT_1659.irish });

/** The principal people of the places a test keeps, each place as printed. @param {County1659} county @param {(place: Place1659) => boolean} keep @returns {List1659 | null} */
function principalPeople(county, keep) {
  const rows = county.places.filter((place) => place[7] && keep(place)).map(([name, parish, , , , , , names]) => ({ name: name || parish, text: names }));
  return rows.length ? { title: TEXT_1659.principal, rows, count: rows.length } : null;
}

/**
 * What the returns say of a place, or null where it has none matched for certain.
 * @param {Target1659} target @param {Index1659} index @param {County1659[]} counties the files of filesOf, in its order
 * @returns {Found1659 | null}
 */
export function find1659(target, index, counties) {
  const [county] = counties;
  if (!county) return null;
  /** @type {Found1659} */
  const found = { kind: target.kind, entries: [], people: null, surnames: [], units: [], commissioners: [], county: county.county, returns: county.returns };
  if (target.kind === 'county') {
    if (county.total) found.entries.push({ title: county.county, where: '', ...headings(undefined), settlers: county.units.some((unit) => unit.heading !== TEXT_1659.settlers) ? TEXT_1659.either : TEXT_1659.settlers, figures: county.total, names: '', page: '', notes: county.returns === 'part' ? [TEXT_1659.part] : [] });
    return { ...found, units: county.units, commissioners: county.commissioners };
  }
  if (target.kind === 'barony') {
    const at = (index.baronies[target.id] || []).slice(1);
    const units = at.flatMap((n) => county.units[n] || []);
    if (!units.length) return null;
    const today = units[0]?.today || [];
    found.entries = units.map((unit, n) => ({ title: unit.name, where: '', ...headings(unit), figures: unit.figures, names: '', page: unit.pages, notes: [...(unit.incomplete ? [TEXT_1659.part] : []), ...(n === units.length - 1 && today.length > 1 ? [oneFigure(today)] : [])] }));
    found.people = principalPeople(county, (place) => at.includes(place[2]));
    found.surnames = units.flatMap((unit) => unit.surnames.map(([title, names]) => ({ title: units.length > 1 ? `${unit.name}: ${title}` : title, names })));
    return found;
  }
  if (target.kind === 'parish') {
    const places = index.parishes[target.province]?.[target.id] || [];
    const parish = places[0] && county.parishes[places[0][1]];
    if (!parish) return null;
    const scots = counties.some((c, n) => c.places.some((place) => place[3] === places[n]?.[1] && c.units[place[2]]?.heading !== TEXT_1659.settlers));
    found.entries = [{ title: parish.name, where: '', ...headings(undefined), settlers: scots ? TEXT_1659.either : TEXT_1659.settlers, figures: parish.figures, names: '', page: parish.pages, notes: / and /.test(parish.today) ? [oneFigure([parish.today])] : [] }];
    const lists = counties.map((c, n) => principalPeople(c, (place) => place[3] === places[n]?.[1]));
    const rows = lists.flatMap((list) => list?.rows || []);
    found.people = rows.length ? { title: TEXT_1659.principal, rows, count: rows.length } : null;
    return found;
  }
  // An id is a townland of one county, or of two on a countrywide map: its name must be the map's.
  for (const c of counties) {
    const [name, ...at] = c.townlands[target.id] || [];
    if (typeof name === 'string' && (!target.name || letters(name) === letters(target.name))) {
      found.entries = at.flatMap((n) => { const place = c.places[Number(n)]; return place ? [placeEntry(place, c)] : []; });
      return { ...found, county: c.county, returns: c.returns };
    }
  }
  return null;
}
