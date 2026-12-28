// Stage: which boundary layer and geography mode each election draws on.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import * as ElectionDomain from '@civgraph/core/election-domain.mjs';
import { isPartyInternalBody } from '../../lib/election-names.mjs';
import { electionBody, geographyRuleFor } from '@civgraph/registries/election-bodies.mjs';
import { areaCandidateColours, areaCountSheet, areaFeatureNames } from '@civgraph/core/area-results.mjs';
import { markSharedFeatureNames } from '@civgraph/map/election/area-join.mjs';
import { ROOT, ELECTION_ROOT, ELECTION_AREAS, ELECTION_BODIES, PRE1973_COUNCIL_BODY_SLUGS, NI_COUNCILS_1923_67_RESULTS_ONLY_BODY_SLUGS, PR1920_ONLY_COUNCIL_BODY_SLUGS, ARMAGH_PILOT_RESULTS_ONLY_BODY_SLUGS } from './context.mjs';
import { normalizeName, readJson, slash } from './records.mjs';
import { normalizeFeatureMatch, buildFeatureLookup, matchFeature } from './feature-matching.mjs';
import { featureIndexForLayer } from './feature-indexes.mjs';
import { loadOrBuildAnchorIndex, findAnchorForMatch } from './anchors.mjs';
import { classifyElection, classifyElectionResult, sourceByYear, modeAvailable, electionKey } from './classify.mjs';
/** @typedef {import('./types.mjs').ContestResult} ContestResult */
/** @typedef {import('./types.mjs').ResultCandidate} ResultCandidate */
/** @typedef {import('./types.mjs').ElectionEntry} ElectionEntry */
/** @typedef {import('./types.mjs').MapLayer} MapLayer */
/** @typedef {import('./types.mjs').FeatureIndex} FeatureIndex */
/** @typedef {import('./types.mjs').Geography} Geography */
/** @typedef {import('./types.mjs').GeographyMode} GeographyMode */
/** @typedef {import('./types.mjs').ElectionBundle} ElectionBundle */

/** The 2019 mayoral plebiscites' councils, as the 2019 council-areas layer names them. */
const MAYOR_PLEBISCITE_FEATURES = Object.freeze({
  'Cork City': 'CORK CITY COUNCIL',
  'Limerick City and County': 'LIMERICK CITY AND COUNTY COUNCIL',
  'Waterford City and County': 'WATERFORD CITY AND COUNTY COUNCIL'
});

/**
 * By the day: the council areas of 1984 were first fought on 15 May 1985, so a by-election before
 * that day was in an area of 1973.
 * @param {{ date?: unknown }} entry
 */
const firstYearOf1984Areas = (entry) => (String(entry.date || '') < '1985-05-15' ? Infinity : 1985);

/**
 * The elections listed one by one with their map and areas, by election key.
 * @type {Map<string, Geography>}
 */
const LISTED_ELECTIONS = new Map((/** @type {{ elections: Array<{ election: string, sourceMapId: string, areas: NonNullable<Geography['areas']> }> }} */ (existsSync(ELECTION_AREAS) ? readJson(ELECTION_AREAS) : { elections: [] }).elections)
  .map(({ election, sourceMapId, areas }) => [election, { sourceMapId, areas }]));

/**
 * @param {ElectionEntry} entry
 * @returns {Geography}
 */
export function resolveElectionGeography(entry) {
  const listed = LISTED_ELECTIONS.get(electionKey(entry));
  if (listed) return listed;
  const year = Number(String(entry.date).slice(0, 4));
  const body = entry.body;
  // A body the election-bodies registry gives a map for (the Mayor of Limerick: the 2024 council
  // areas, its one contest drawn on Limerick City and County).
  const registered = geographyRuleFor(electionBody(ELECTION_BODIES, entry.bodySlug), entry.date);
  if (registered) {
    return registered.featureOverrides
      ? { sourceMapId: registered.sourceMapId, featureOverrides: registered.featureOverrides }
      : { sourceMapId: registered.sourceMapId };
  }
  if (entry.bodySlug === 'ireland-local') {
    // The Republic's local electoral areas. There is no layer before 2008, so 1934-2004
    // publish as results without a map; Dundalk's wards of 1920 are in election-areas.json.
    // 2024 was contested on areas revised in 2023; until a 2024 layer exists it is matched
    // against the 2019 set, and areas that changed stay unmatched rather than drawn on the
    // wrong shape.
    return sourceByYear(year, [
      [2019, 'roi-lea-2019'],
      [2014, 'roi-lea-2014'],
      [2009, 'roi-lea-2008']
    ]);
  }
  if (PRE1973_COUNCIL_BODY_SLUGS.has(entry.bodySlug)) return pre1973CouncilGeography(entry);
  // A party's own ballot (leader, nominee): the electorate is a party body, so no map.
  if (isPartyInternalBody(entry)) return { sourceMapId: null };
  if (entry.bodyGroup === 'local-government') {
    return sourceByYear(year, [
      [2014, 'deas-2012'],
      [1993, 'deas-1993'],
      [firstYearOf1984Areas(entry), 'deas-1984'],
      [-Infinity, 'deas-1972']
    ]);
  }
  if (body === 'House of Commons of the United Kingdom') {
    // Before the redistribution of 1885 Ireland's seats were counties and boroughs no
    // converted layer draws; the 1885 divisions would be the wrong map. Results only.
    if (String(entry.date || '') < '1885-11-01') return { sourceMapId: null };
    // By the day, not the year: the 1918 by-elections before December were fought on the
    // 1885 divisions, and the 1918 map served until the Northern Ireland election of 1922.
    if (String(entry.date || '') < '1918-12-14') return { sourceMapId: 'pc-1885-ireland' };
    if (String(entry.date || '') < '1922-11-15') return { sourceMapId: 'pc-1918-ireland' };
    // The 1995 and 2008 orders took effect at the next general election (1 May 1997, 6 May
    // 2010): the 1995 North Down by-election was fought on the 1982 seats, the 2005 general
    // election on the 1995 ones.
    if (String(entry.date || '') >= '2010-05-06' && year < 2024) return { sourceMapId: 'pc-2008' };
    if (String(entry.date || '') >= '1997-05-01' && year < 2024) return { sourceMapId: 'pc-1995' };
    return sourceByYear(year, [
      [2024, 'pc-2023'],
      [1983, 'pc-1982'],
      [1970, 'pc-1970'],
      [1950, 'pc-1948'],
      [1922, 'pc-1920'],
      [1918, 'pc-1918-ireland'],
      [-Infinity, 'pc-1885-ireland']
    ]);
  }
  if (body === 'Northern Ireland Assembly') {
    // The Assembly is elected in the Westminster constituencies. The 2008 order took effect at the
    // 2010 general election, so the Assembly first used them in 2011; 2007 was on the 1995 seats.
    if (year >= 2011) return { sourceMapId: 'assembly-areas-2008' };
    if (year >= 1998) return { sourceMapId: 'assembly-areas-1995' };
    if (year === 1982) return { sourceMapId: 'assembly-areas-1982' };
    return { sourceMapId: 'assembly-areas-1970' };
  }
  if (body === 'Northern Ireland Constitutional Convention') return { sourceMapId: 'constitutional-convention-1975' };
  if (body === 'Northern Ireland Forum for Political Dialogue') return { sourceMapId: 'forum-1995' };
  // The Electoral Law Act (NI) 1968 replaced the four Queen's University seats with four new
  // territorial ones, first fought at the February 1969 general election.
  if (body === 'Parliament of Northern Ireland') {
    if (year >= 1969) return { sourceMapId: 'stormont-1969' };
    return { sourceMapId: year >= 1929 ? 'stormont-1929' : 'stormont-1920' };
  }
  if (body === 'European Parliament') return { sourceMapId: 'ni-1921', singleConstituency: true };
  if (body === 'D\u00e1il \u00c9ireann') {
    if (String(entry.date).startsWith('1918-12-14')) return { sourceMapId: 'pc-1918-ireland' };
    const date = String(entry.date || '');
    if (date >= '2024-11-29') return { sourceMapId: 'dail-2023' };
    if (date >= '2020-02-08') return { sourceMapId: 'dail-2017' };
    if (date >= '2016-02-26') return { sourceMapId: 'dail-2013' };
    if (date >= '2011-02-25') return { sourceMapId: 'dail-2009' };
    if (date >= '2007-05-24') return { sourceMapId: 'dail-2005' };
    // The Electoral (Amendment) Act 1995's constituencies were fought in 1997, the 1998 Act's in
    // 2002 (as DAIL_SETS_BY_FIRST_USE below has it).
    if (date >= '2002-05-17') return { sourceMapId: 'dail-1998' };
    if (date >= '1997-06-06') return { sourceMapId: 'dail-1995' };
    if (date >= '1992-11-25') return { sourceMapId: 'dail-1990' };
    if (date >= '1987-02-17') return { sourceMapId: 'dail-1983' };
    if (date >= '1981-06-11') return { sourceMapId: 'dail-1980' };
    if (date >= '1977-06-16') return { sourceMapId: 'dail-1974' };
    // Pre-1974 assignments were verified by scoring each election's constituency
    // names against every candidate layer's feature names -- see
    // scripts/diagnose-election-geography.mjs. Rates on a token-set comparison,
    // because word order is not stable (the election says "Cork Mid" where the
    // layer says "Mid Cork"):
    //   1969        dail-1969  40/42  95.2%
    //   1961, 1965  dail-1961  38/38  100%
    //   1948-1957   dail-1947  40/40  100%
    if (date >= '1969-06-18') return { sourceMapId: 'dail-1969' };
    if (date >= '1961-10-04') return { sourceMapId: 'dail-1961' };
    if (date >= '1948-02-04') return { sourceMapId: 'dail-1947' };
    // 1923-1947 stay unassigned: dail-1947 is the wrong boundary set, and the catalogue's
    // dail-1923 and dail-1935 have no source file. 1921, 1922 and the by-elections in
    // constituencies another map draws whole are in election-areas.json.
    return { sourceMapId: null };
  }
  if (body === 'President of Ireland') return { sourceMapId: 'roi-1938', singleConstituency: true };
  if (body === 'Referendum (Northern Ireland)') {
    const d = String(entry.date || '');
    if (d.startsWith('2016')) return { sourceMapId: 'eu-referendum-2016' };
    if (d.startsWith('2011')) return { sourceMapId: 'av-referendum-2011' };
    if (d.startsWith('1998')) return { sourceMapId: 'ni-1921', singleConstituency: true };
    if (d.startsWith('1975')) return { sourceMapId: 'common-market-1975', singleConstituency: true };
    if (d.startsWith('1973')) return { sourceMapId: 'border-poll-1973', singleConstituency: true };
    return { sourceMapId: 'ni-1921', singleConstituency: true };
  }
  if (body === 'Referendum (Ireland)') {
      const date = String(entry.date || '');
    if (isNationalAggregateElection(entry)) return { sourceMapId: 'roi-1938', singleConstituency: true };
    // The directly-elected-mayor plebiscites of 24 May 2019 were polled in each council's area,
    // Cork City's as extended on 31 May 2019 (its 151,149 electors are those of the five 2019
    // Cork City local electoral areas), so all three are drawn on the 2019 council areas.
    if (date.startsWith('2019-05-24-directly-elected-mayor-')) return { sourceMapId: 'local-authorities-2024', featureOverrides: MAYOR_PLEBISCITE_FEATURES };
    // The Cork city boundary moved in law on 31 May 2019, a week after polling day, but the
    // polls of 24 May 2019 were already counted on the extended city: the divorce referendum's
    // Cork City electorate (142,627) is near the 2019 local elections' five Cork City LEAs
    // (150,863), not the 2014 city's six (81,103). So results by council from 24 May 2019 are
    // drawn on the 2019 council areas, as the mayor plebiscites above are.
    const councilSet = date < '2019-05-24' ? 'local-authorities-2014' : 'local-authorities-2024';
    if (looksLikeRoiLocalAuthorityResults(entry)) {
      if (year >= 2014) return { sourceMapId: councilSet };
      if (year >= 2002) return { sourceMapId: 'local-authorities-2002' };
      if (year >= 1992) return { sourceMapId: 'local-authorities-1994' };
    }
    if (year === 2019) return { sourceMapId: councilSet };
    // 1979 and 1984 are reported by local authority, not constituency: 31 units,
    // being 27 county councils plus the Cork, Dublin, Limerick and Waterford
    // corporations. roi-counties-2011 has 26 features and no cities, so it scored
    // 29/31 partly by folding "Cork City" onto Cork County -- worse than a miss --
    // and has a single "Tipperary County" where these report the North and South
    // Ridings separately. The era-correct local-authority layers have exactly 31.
    // (entry.date for a referendum carries the question slug too, e.g.
    // "1984-06-14-extension-of-...", so these are prefix tests.)
    if (date.startsWith('1979-07-05')) return { sourceMapId: 'local-authorities-1977' };
    if (date.startsWith('1984-06-14')) return { sourceMapId: 'local-authorities-1980' };
    // Everything else is reported by Dáil constituency. A revision of the constituencies
    // only applies from the next general election, so each referendum takes the set in
    // force on its day: the set first used at the latest general election on or before
    // it (a referendum held on the day of a general election is fought on the new set).
    for (const [firstUsed, sourceMapId] of DAIL_SETS_BY_FIRST_USE) {
      if (date.slice(0, 10) >= firstUsed) return { sourceMapId };
    }
    // 1937 was fought on the 1935 constituencies, which have no map yet: results only.
    return { sourceMapId: null };
  }
  if (body === 'European Parliament (Ireland)') {
    return sourceByYear(year, [
      [2024, 'mep-2024'],
      [2019, 'mep-2019'],
      [2014, 'mep-2014'],
      [2004, 'mep-2004'],
      [-Infinity, 'mep-1979']
    ]);
  }
  return { sourceMapId: null };
}

// Pre-1973 council wards were District Electoral Divisions, so the DED layers draw them.
// Belfast's nine PR electoral areas of January 1920 (Cromac, Duncairn, Falls, Ormeau, Pottinger,
// St. Anne's, Shankill, Victoria, Woodvale) share names with wards of the fifteen-ward set but not
// their boundaries: each is one or two whole wards (Clifton split), constituted by the Local
// Government Board Order of 26 Nov 1919 adopting the Corporation's scheme of 4 Aug 1919, in the
// same words as the nine Belfast divisions of the Redistribution of Seats (Ireland) Act 1918.
// So the 1918 Northern Ireland parliamentary map draws them, restricted to its nine BELFAST
// features ("BELFAST CROMAC" matched as "Cromac"; no other division can take a 1920 result).
// Belfast's fifteen wards (1896-1973) are drawn from the 1921 set for every other year: in the 1930
// set two Co. Down DEDs share Belfast ward names (CLIFTON, VICTORIA), and the map colours by
// label, so it would paint them too. Strabane's four urban wards take the set in force: the
// 1911 Ulster divisions before partition, 1921 to 1930, then 1930. Its whole-town poll of 1899
// and the two combined PR areas of 1920 have no polygon of their own and are shown as results.
/**
 * @param {ElectionEntry} entry
 * @returns {Geography}
 */
function pre1973CouncilGeography(entry) {
  const date = String(entry.date || '');
  if (PR1920_ONLY_COUNCIL_BODY_SLUGS.has(entry.bodySlug)) return { sourceMapId: null };
  // County Armagh pilot bodies: whole-town polls, 1920 PR areas, county electoral divisions and
  // rural DEDs with no layer confirmed to draw them, so shown as results without a map.
  if (ARMAGH_PILOT_RESULTS_ONLY_BODY_SLUGS.has(entry.bodySlug)) return { sourceMapId: null };
  // Their general rounds are drawn by year (build-ni-local-grouped.mjs); the by-elections whose ward
  // the ward map of the day has are in election-areas.json.
  if (NI_COUNCILS_1923_67_RESULTS_ONLY_BODY_SLUGS.has(entry.bodySlug)) return { sourceMapId: null };
  if (entry.bodySlug !== 'strabane-urban-district-council') {
    if (entry.bodySlug === 'belfast-county-borough-council' && date.startsWith('1920')) {
      return { sourceMapId: 'pc-1918', featureNamePrefix: 'BELFAST ' };
    }
    return { sourceMapId: 'ded-1921-05-03' };
  }
  if (date.startsWith('1899') || date.startsWith('1920')) return { sourceMapId: null };
  if (date < '1921') return { sourceMapId: 'eds-ulster-1911' };
  if (date < '1931') return { sourceMapId: 'ded-1921-05-03' };
  return { sourceMapId: 'ded-1930-04-01' };
}

// Referendums whose result was declared on a coarse geography (a single NI
// count, or eight counting areas) but whose TURNOUT was published per
// Westminster constituency. These carry a second, constituency-level
// "turnout" geography that the viewer exposes via a geography toggle.
/** @type {Readonly<Record<string, { resultsLabel: string, sourceMapId: string, note: string }>>} */
const NI_REFERENDUM_TURNOUT_GEOGRAPHY = Object.freeze({
  '1998-05-22-belfast-agreement': {
    resultsLabel: 'NI',
    sourceMapId: 'belfast-agreement-1998',
    note: 'Ballots were counted at a single central location, so the Yes/No result is not available by constituency. Turnout, however, was published for each Westminster constituency.'
  },
  '2011-05-05-alternative-vote': {
    resultsLabel: 'Counting Area',
    sourceMapId: 'av-turnout-2011',
    note: 'Yes/No results were declared by eight counting areas. Turnout was published separately for each of the 18 Westminster constituencies.'
  }
});

/**
 * @param {ElectionEntry} entry
 * @param {ElectionBundle} bundle
 * @param {Map<string, MapLayer>} layerBySource
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @returns {Promise<GeographyMode[] | null>}
 */
export async function buildReferendumGeographyModes(entry, bundle, layerBySource, featureIndexes) {
  const config = NI_REFERENDUM_TURNOUT_GEOGRAPHY[String(entry.date || '')];
  if (!config) return null;
  const dateDir = path.join(ELECTION_ROOT, entry.bodySlug, entry.date);
  const sidecarPath = path.join(dateDir, '_turnout_by_constituency.json');
  if (!existsSync(sidecarPath)) return null;
  /** @type {{ rows?: Array<{ constituency: string, turnout_pct?: number | null }>, overall_turnout_pct?: number | null, source_url?: string, source_name?: string }} */
  const sidecar = readJson(sidecarPath);
  const layer = layerBySource.get(config.sourceMapId);
  if (!layer) return null;
  const featureIndex = featureIndexForLayer(featureIndexes, layer, config.sourceMapId);
  const featureLookup = buildFeatureLookup(featureIndex, config.sourceMapId);
  const anchorIndex = await loadOrBuildAnchorIndex(layer, featureIndex);
  const labelProperty = layer.labelProperty || bundle.labelProperty || 'name';

  const turnoutResults = [];
  let matched = 0;
  for (const row of sidecar.rows || []) {
    const name = row.constituency;
    const feature = matchFeature(featureLookup, name, entry);
    const match = feature ? normalizeFeatureMatch(feature) : null;
    if (match) matched += 1;
    turnoutResults.push({
      constituency: name,
      turnoutPct: row.turnout_pct,
      matched: Boolean(match),
      featureId: match?.id ?? null,
      featureName: match?.name ?? null,
      matchName: match?.name ?? null,
      featureAliases: match?.aliases || [],
      colour: null,
      anchor: match ? findAnchorForMatch(anchorIndex, match, { constituency: name }) : null
    });
  }
  markSharedFeatureNames(turnoutResults, featureIndex?.items);

  const resultsMode = {
    id: 'results',
    label: config.resultsLabel,
    dataKind: 'results',
    sourceMapId: bundle.sourceMapId,
    layerId: bundle.layerId,
    labelProperty: bundle.labelProperty,
    geometryType: bundle.geometryType || 'polygon',
    stylingModes: bundle.availableStyleModes || ['winner'],
    defaultMode: (bundle.availableStyleModes || ['winner'])[0] || 'winner'
  };
  const turnoutMode = {
    id: 'turnout',
    label: 'Constituency',
    dataKind: 'turnout',
    sourceMapId: config.sourceMapId,
    layerId: layer.id,
    labelProperty,
    geometryType: layer.geometryType || 'polygon',
    stylingModes: ['turnout'],
    defaultMode: 'turnout',
    note: config.note,
    overallTurnoutPct: sidecar.overall_turnout_pct ?? null,
    sourceUrl: sidecar.source_url || null,
    ...(sidecar.source_name ? { sourceName: sidecar.source_name } : {}),
    matchedCount: matched,
    totalConstituencies: turnoutResults.length,
    mainLikeTotals: { turnoutPct: sidecar.overall_turnout_pct ?? null },
    results: turnoutResults
  };
  return [resultsMode, turnoutMode];
}

// The style modes an area-results geography can colour by: who led in each area, by how much, and
// the turnout. No seats are won in an area, so none of the seat modes.
const AREA_RESULT_STYLE_MODES = ['winner', 'voteShare', 'majority', 'turnout'];

/**
 * A national contest broken down by area (the registry's areaResults: the presidential elections
 * by Dail constituency) as a second geography of the one election, on the map its areas were
 * counted on that year (the date's _constituencies.json names it). Each area is summarised as a
 * contest is, but stays inside the geography mode: the bundle's results, the candidacies the
 * records tables and the person scripts read, are the national contest alone. An area's
 * candidates carry the national candidate's id (nationalCandidateId) and no person id.
 * @param {ElectionEntry} entry
 * @param {ElectionBundle} bundle
 * @param {Map<string, MapLayer>} layerBySource
 * @param {Map<string, FeatureIndex>} featureIndexes
 * @returns {Promise<GeographyMode[] | null>}
 */
export async function buildAreaResultsGeographyModes(entry, bundle, layerBySource, featureIndexes) {
  const config = electionBody(ELECTION_BODIES, entry.bodySlug)?.areaResults;
  if (!config) return null;
  const dateDir = path.join(ROOT, config.dir, entry.date);
  const indexPath = path.join(dateDir, '_constituencies.json');
  if (!existsSync(indexPath)) return null;
  /** @type {{ sourceMapId: string, counting_basis?: string, references?: unknown[], numCounts?: number }} */
  const index = readJson(indexPath);
  const layer = layerBySource.get(index.sourceMapId);
  const featureIndex = featureIndexForLayer(featureIndexes, layer);
  if (!layer || !featureIndex) {
    console.warn(`[area results] ${electionKey(entry)}: no layer or feature index for ${index.sourceMapId}; its area results are left out.`);
    return null;
  }
  const national = (bundle.results || [])[0];
  if (!national || bundle.results.length !== 1) return null;
  // The national contest's candidates are summarizeResult's, each with its id, name, party and colour.
  const nationalByName = new Map(/** @type {import('@civgraph/core/area-results.mjs').NationalCandidate[]} */ (national.candidates || []).map((candidate) => [normalizeName(candidate.name), candidate]));
  const colours = areaCandidateColours(/** @type {import('@civgraph/core/area-results.mjs').NationalCandidate[]} */ (national.candidates || []));
  const featureByName = new Map((featureIndex.items || []).map((item) => [normalizeName(item.name), item]));
  const anchorIndex = await loadOrBuildAnchorIndex(layer, featureIndex);
  const electionMetadata = classifyElection(entry);
  // An index with no counting basis looks up 'undefined', which no label has.
  const label = config.labels[/** @type {string} */ (index.counting_basis)] || Object.values(config.labels)[0];
  /** @type {ContestResult[]} */
  const results = [];
  for (const file of readdirSync(dateDir).filter((name) => name.endsWith('.json') && !name.startsWith('_')).sort()) {
    /** @type {import('@civgraph/core/area-results.mjs').AreaFile} */
    const area = readJson(path.join(dateDir, file));
    const sheet = areaCountSheet(area, (name) => nationalByName.get(normalizeName(name)), colours);
    if (sheet.unmatchedCandidates.length) {
      throw new Error(`[area results] ${config.dir}/${entry.date}/${file}: ${sheet.unmatchedCandidates.join(', ')} not among the national candidates`);
    }
    // countGroup is the animation payload's own rows again and nobody is elected in an area: both
    // left out (the map app takes the rows from the payload), as the lite bundle does.
    const { countGroup: _rows, elected: _elected, ...result } = ElectionDomain.summarizeResult(sheet, area.constituency);
    // summarizeResult always lists the candidates.
    const leader = /** @type {ResultCandidate[]} */ (result.candidates).find((candidate) => candidate.name === result.leadingName);
    result.candidates = /** @type {ResultCandidate[]} */ (result.candidates).map((candidate) => ({ ...candidate, nationalCandidateId: candidate.id }));
    const names = areaFeatureNames(area);
    // An area reported for two features together (1945: the second count of County Limerick and
    // Limerick County Borough) is listed, not drawn: each feature has its own first count.
    const features = names.length === 1 ? [featureByName.get(normalizeName(names[0]))].filter(Boolean) : [];
    const match = features[0] ? normalizeFeatureMatch(features[0]) : null;
    if (names.length === 1 && !match) console.warn(`[area results] ${electionKey(entry)}: ${area.constituency} names ${names[0]}, which ${index.sourceMapId} does not have`);
    results.push({
      ...result,
      ...classifyElectionResult(entry, result, electionMetadata),
      colour: leader?.colour || result.colour,
      leadingColour: leader?.colour || result.leadingColour,
      sourceFile: slash(path.relative(ROOT, path.join(dateDir, file))),
      ...(names.length > 1 ? { reportedFor: names } : {}),
      ...(area.note ? { contestNotes: [{ label: 'Note', text: area.note }] } : {}),
      ...(area.erratum ? { erratum: area.erratum } : {}),
      references: area.references || [],
      featureId: match?.id ?? null,
      featureName: match?.name ?? null,
      featureAliases: match?.aliases || [],
      matchName: match?.name ?? null,
      anchor: match && anchorIndex ? findAnchorForMatch(anchorIndex, match, result) : null,
      matched: Boolean(match)
    });
  }
  if (!results.length) return null;
  markSharedFeatureNames(results, featureIndex.items);
  const stylingModes = AREA_RESULT_STYLE_MODES.filter((mode) => modeAvailable(mode, results));
  const nationalMode = {
    id: 'results',
    label: 'Ireland',
    dataKind: 'results',
    sourceMapId: bundle.sourceMapId,
    layerId: bundle.layerId,
    labelProperty: bundle.labelProperty,
    geometryType: bundle.geometryType || 'polygon',
    stylingModes: bundle.availableStyleModes || ['winner'],
    defaultMode: (bundle.availableStyleModes || ['winner'])[0] || 'winner'
  };
  const areaMode = {
    id: config.modeId,
    label,
    dataKind: 'area-results',
    countingBasis: index.counting_basis || null,
    sourceMapId: index.sourceMapId,
    layerId: layer.id,
    labelProperty: layer.labelProperty || 'name',
    geometryType: layer.geometryType || 'polygon',
    stylingModes,
    defaultMode: stylingModes[0] || 'winner',
    note: config.note,
    references: index.references || [],
    numCounts: index.numCounts || null,
    matchedCount: results.filter((result) => result.matched).length,
    totalConstituencies: results.length,
    results
  };
  return [nationalMode, areaMode];
}

/**
 * @param {ElectionEntry} entry
 * @returns {Geography | null}
 */
export function resolveLocalGovernmentCouncilGeography(entry) {
  if (entry?.bodyGroup !== 'local-government') return null;
  const year = Number(String(entry.date).slice(0, 4));
  return sourceByYear(year, [
    [2014, 'lgd-2012'],
    [1993, 'lgd-1993'],
    [firstYearOf1984Areas(entry), 'lgd-1984'],
    [-Infinity, 'lgd-1972']
  ]);
}

/** @param {ElectionEntry} entry */
function isNationalAggregateElection(entry) {
  const constituencies = entry.constituencies || [];
  return constituencies.length === 1 && ['ireland', 'republic of ireland'].includes(normalizeName(constituencies[0]));
}

// Dáil constituency sets, newest first, with the general election each was first used at.
/** @type {Array<[string, string]>} */
const DAIL_SETS_BY_FIRST_USE = [
  ['2024-11-29', 'dail-2023'],
  ['2020-02-08', 'dail-2017'],
  ['2016-02-26', 'dail-2013'],
  ['2011-02-25', 'dail-2009'],
  ['2007-05-24', 'dail-2005'],
  ['2002-05-17', 'dail-1998'],
  ['1997-06-06', 'dail-1995'],
  ['1992-11-25', 'dail-1990'],
  ['1987-02-17', 'dail-1983'],
  ['1981-06-11', 'dail-1980'],
  ['1977-06-16', 'dail-1974'],
  ['1969-06-18', 'dail-1969'],
  ['1961-10-04', 'dail-1961'],
  ['1948-02-04', 'dail-1947']
];

/** @param {ElectionEntry} entry */
function looksLikeRoiLocalAuthorityResults(entry) {
  const constituencies = entry.constituencies || [];
  const localAuthorityLikeCount = constituencies.filter((name) => {
    const normalized = normalizeName(name);
    return /\b(city|county|borough)\b/.test(normalized)
      || /\bfingal\b/.test(normalized)
      || /\bdun laoghaire\b/.test(normalized)
      || /\bsouth dublin\b/.test(normalized);
  }).length;
  return localAuthorityLikeCount >= 10 && localAuthorityLikeCount / Math.max(constituencies.length, 1) >= 0.5;
}
