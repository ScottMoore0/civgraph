// The semantic graph build's settings: folders, the build stamp, shard sizes, the entity types and properties it emits.
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { gunzip, gzip } from 'node:zlib';
import { buildTimestamp } from '../../../lib/build-timestamp.mjs';
import { BROWSE_DIR as RECORD_BROWSE_DIR, GRAPH_DIR } from '@civgraph/loader/paths.mjs';
import { notAPartyLabels } from '@civgraph/core/party-names.mjs';
import { idBase } from '@civgraph/core/graph-iri.js';
import { SITE } from '@civgraph/config/node';

// Summary labels that are the absence of a party, not one: "No party recorded" (before 1832),
// "No label" (nothing printed or inferred) and a person record's "Unknown" (the parties
// registry's noPartyLabels in candidacies and persons).
/** @type {Set<unknown>} asked about raw labels, which may be missing or a record */
export const NOT_A_PARTY = notAPartyLabels('candidacies', 'persons');

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(SCRIPT_DIR, '..', '..', '..', '..');
export const OUTPUT_DIR = GRAPH_DIR;
export const BROWSE_DIR = RECORD_BROWSE_DIR;
export const REGISTRY_DIR = path.join(ROOT_DIR, 'data', 'database');
// Deterministic, NOT wall-clock: the last commit's time. That still changes with every commit,
// so a file whose content is unchanged but for this stamp is left as it was on disk
// (writeIfChanged): on 2026-10-12 every publish re-uploaded ~4,440 graph files to R2 that
// differed only in generatedAt.
export const GENERATED_AT = buildTimestamp();
export const ENTITY_SHARD_SIZE = 5000;
export const STATEMENT_SHARD_SIZE = 2500;
// Every localeCompare below pins the 'en' collation. Node's default follows the
// host (en-IE here, typically en-US or C in CI). Entity IDs are ASCII by
// construction, but label and JSON.stringify sorts are not -- 1,481 of a 50,000
// label sample are non-ASCII (Dail Eireann, Gearoid O hEara). An unpinned
// collation would let two machines emit differently ordered shards from identical
// input. Verified: pinning 'en' reproduces current ordering exactly (0 of 50,000
// positions differ); codepoint ordering was rejected as it moved 48,660.
// Shared with validate-semantic-graph.mjs -- see graph-source-exclusions.mjs for why the
// rule lives in its own module rather than here.
export const COMPACT_REFERENCE_LIMIT = 3;
export const COMPACT_DESCRIPTION_LIMIT = 600;
export const gzipAsync = promisify(gzip);
export const gunzipAsync = promisify(gunzip);

export const TYPE = {
  person: 'cg:entity-type:person',
  party: 'cg:entity-type:political-party',
  body: 'cg:entity-type:elected-body',
  office: 'cg:entity-type:office',
  election: 'cg:entity-type:election',
  contest: 'cg:entity-type:contest',
  candidature: 'cg:entity-type:candidature',
  mapLayer: 'cg:entity-type:map-layer',
  featureGroup: 'cg:entity-type:feature-group',
  geographicFeature: 'cg:entity-type:geographic-feature',
  sourceFile: 'cg:entity-type:source-file',
  provider: 'cg:entity-type:provider',
  source: 'cg:entity-type:source',
  registerRecord: 'cg:entity-type:register-record',
  registerInterest: 'cg:entity-type:register-interest',
  mapCategory: 'cg:entity-type:map-category',
  dateYear: 'cg:entity-type:date-year',
  dateMonth: 'cg:entity-type:date-month'
};

export const PROP = {
  instanceOf: 'cg:property:instance-of',
  name: 'cg:property:name',
  electedBody: 'cg:property:elected-body',
  politicalOffice: 'cg:property:political-office',
  memberOfPoliticalParty: 'cg:property:member-of-political-party',
  stoodInElection: 'cg:property:stood-in-election',
  hasContest: 'cg:property:has-contest',
  contestInElection: 'cg:property:contest-in-election',
  hasCandidature: 'cg:property:has-candidature',
  candidate: 'cg:property:candidate',
  contest: 'cg:property:contest',
  appearedInElection: 'cg:property:appeared-in-election',
  registerRecord: 'cg:property:register-record',
  declaredInterest: 'cg:property:declared-interest',
  interestCategory: 'cg:property:interest-category',
  source: 'cg:property:source',
  sourceFile: 'cg:property:source-file',
  download: 'cg:property:download',
  provider: 'cg:property:provider',
  fileFormat: 'cg:property:file-format',
  url: 'cg:property:url',
  interactiveUrl: 'cg:property:interactive-url',
  mapCategory: 'cg:property:map-category',
  featureInLayer: 'cg:property:feature-in-layer',
  hasFeature: 'cg:property:has-feature',
  relatedElection: 'cg:property:related-election',
  featureCount: 'cg:property:feature-count',
  boundingBox: 'cg:property:bounding-box',
  spatialIndex: 'cg:property:spatial-index',
  sourceKind: 'cg:property:source-kind',
  interestText: 'cg:property:interest-text',
  nilReturn: 'cg:property:nil-return',
  candidatureStatus: 'cg:property:candidature-status',
  elected: 'cg:property:elected',
  firstPreferenceVotes: 'cg:property:first-preference-votes',
  votes: 'cg:property:votes',
  seats: 'cg:property:seats',
  stood: 'cg:property:stood',
  voteShare: 'cg:property:vote-share',
  sourceRowCount: 'cg:property:source-row-count',
  extractionConfidence: 'cg:property:extraction-confidence',
  date: 'cg:property:date',
  year: 'cg:property:year',
  constituency: 'cg:property:constituency',
  jurisdiction: 'cg:property:jurisdiction',
  historyOfParliament: 'cg:property:history-of-parliament-biography',
  dateOfBirth: 'cg:property:date-of-birth',
  dateOfDeath: 'cg:property:date-of-death',
  seatHeld: 'cg:property:seat-held',
  sameAs: 'cg:property:same-as',
  subsidiaryOf: 'cg:property:subsidiary-of',
  hasSubsidiary: 'cg:property:has-subsidiary',
  startTime: 'cg:property:start-time',
  endTime: 'cg:property:end-time'
};

// Parent-card values that correspond to an elected body, mapped (by slug key)
// to the canonical body label so a map used as an election layer gets an
// elected-body statement. Geographic/administrative parent cards are omitted.
/** @type {Record<string, string>} */
export const PARENT_CARD_BODY = {
  'uk-parliament': 'House of Commons',
  'parliamentary-constituencies-before-1921': 'House of Commons',
  'ni-parliament': 'Parliament of Northern Ireland',
  'northern-ireland-1921': 'Parliament of Northern Ireland',
  'northern-ireland-assembly': 'Northern Ireland Assembly',
  'assembly': 'Northern Ireland Assembly',
  'european-parliament-constituencies': 'European Parliament',
  'constitutional-convention': 'Northern Ireland Constitutional Convention',
  'forum': 'Northern Ireland Forum for Political Dialogue',
  'local-government-districts': 'Local Government Districts',
  'dail-eireann': 'Dáil Éireann',
  'referendum-counting-areas': 'Referendum (Ireland)'
};

export const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// cg: the entities' identifiers, https://civgraph.net/id/<kind>:<slug>, each answered by a 303 to
// the record's page (packages/core/src/graph-iri.js; owner decision PG14, 13 Nov 2026: they were
// under civgraph.org, which serves nothing). The ontology and export names below still are.
export const JSONLD_CONTEXT = {
  cg: idBase(SITE.origin),
  civgraph: 'https://civgraph.org/ontology/',
  schema: 'https://schema.org/',
  prov: 'http://www.w3.org/ns/prov#',
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  xsd: 'http://www.w3.org/2001/XMLSchema#',
  id: '@id',
  type: '@type',
  label: 'rdfs:label',
  description: 'schema:description'
};
export const ORIGINAL_SOURCE_LIMIT = 2;

// Lookup files per key kind, each in this many pieces by a hash of the key (lookupBucket).
export const LOOKUP_BUCKETS = { browse: 1024, entity: 1024, slug: 512 };

// Statements are grouped by a hash of their subject, not in runs of 250 sorted subjects: a run
// was 0.9 MB at the median and 8.8 MB at most (pretty-printed), and a record page downloads the
// whole file to read one entity's statements. 2,048 compact files average about 200 KB, and an
// entity whose statements change rewrites only its own file instead of moving every later
// subject into a different one.
export const SUBJECT_STATEMENT_BUCKETS = 2048;
