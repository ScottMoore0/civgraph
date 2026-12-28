// The election manifest build's settings: the repository root, input and output paths, the registries it reads.
import path from 'node:path';
import { ELECTION_MANIFEST } from '@civgraph/loader/paths.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { manifestCouncilSets } from '@civgraph/registries/councils.mjs';

export const ROOT = process.cwd();
export const ELECTION_ROOT = path.join(ROOT, 'data/elections-source', 'data', 'elections');
export const FEATURE_INDEX_DIR = path.join(ROOT, 'render', 'metadata', 'feature-indexes');
export const FEATURE_INDEX_BASELINE = path.join(ROOT, 'data', 'database', 'election-feature-index-baseline.json');
// Elections drawn on a map whose areas are not named, or not divided, as the contests are: each
// contest's areas by the map's own names, with the law or map that says so.
export const ELECTION_AREAS = path.join(ROOT, 'data', 'elections', 'election-areas.json');
export const OUT_ANCHOR_DIR = path.join(ROOT, 'render', 'metadata', 'election-anchors-test2');
export const OUT_MANIFEST = ELECTION_MANIFEST;
// What the site knows of a body as data (data/registries/election-bodies.json): the map its
// elections are drawn on, its voting system, and the area results that break a national contest
// down. A body not listed there keeps the rules written below.
export const ELECTION_BODIES = loadRegistry('election-bodies');
// The kinds of election, and the contest types listed under one (data/registries/election-types.json).
export const ELECTION_TYPES = loadRegistry('election-types');
// Northern Ireland borough and urban district councils before the 1973 reorganisation, from the
// owner's newspaper scans and research notes. Each is its own body: their wards are the DEDs of
// the period, not the post-1973 DEAs the 'local-government' group is drawn on. Belfast's aldermen
// are a separate body because an aldermanship and the ward's councillorships were separate
// contests on the same day in the same ward: kept in one election, two results would claim one
// polygon and the map could colour only one of them.
//
// The council sets are the councils registry's (data/registries/councils.json, REG-1), each a flag
// on the councils it names, with the reasons above kept there as notes:
//   pre1973             every pre-1973 council body filed on its own (Belfast and its aldermen,
//                       Strabane, Londonderry's 1920 PR round, the County Armagh pilot of
//                       2026-10-31 and the NI councils 1923-67 intake)
//   resultsOnly1923to67 the 1923-67 councils and Londonderry's later rounds: the 1923 warding
//                       orders and their revisions have no confirmed layer, so results only
//   pr1920Only          bodies whose only results are the January 1920 PR electoral areas
//   armaghPilot         the County Armagh pilot (British Newspaper Archive transcriptions): results only
//   localGovernmentBodies the 1973 and 2014 district councils, by elections-index name
const COUNCIL_SETS = manifestCouncilSets(loadRegistry('councils'));
export const PRE1973_COUNCIL_BODY_SLUGS = COUNCIL_SETS.pre1973;
export const NI_COUNCILS_1923_67_RESULTS_ONLY_BODY_SLUGS = COUNCIL_SETS.resultsOnly1923to67;
export const PR1920_ONLY_COUNCIL_BODY_SLUGS = COUNCIL_SETS.pr1920Only;
export const ARMAGH_PILOT_RESULTS_ONLY_BODY_SLUGS = COUNCIL_SETS.armaghPilot;
export const LOCAL_GOVERNMENT_BODIES = COUNCIL_SETS.localGovernmentBodies;
