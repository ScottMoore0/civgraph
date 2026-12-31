// The shared data shapes, for JSDoc. Import by the package name (packages/README.md), e.g.
//   /** @typedef {import('@civgraph/types').Council} Council */
// generated/ is written by src/generate.mjs (npm run build:types) from its sources and checked
// by tests/unit/types-package.test.mjs; hand/core.d.ts is hand-written.

// The hand-written core shapes (Election, Contest, Candidacy, Count, Person, Party, Council,
// Office, MapEntry, LayerEntry, CatalogueSeries, envelopes): flat, the names most code wants.
export * from './hand/core.js';

// The intake batch (batch.json, scripts/intake/batch.schema.json), hand-written.
export * from './hand/intake.js';

// Generated: one namespace per source.
export * as RecordsDb from './generated/records-db.js';
export * as ApiV1 from './generated/api-v1.js';
export * as AffiliationsFacts from './generated/facts/affiliations.js';
export * as CitationFacts from './generated/facts/citation.js';
export * as HonoursFacts from './generated/facts/honours.js';
export * as NonCandidatePersonsFacts from './generated/facts/non-candidate-persons.js';
export * as OfficesFacts from './generated/facts/offices.js';
export * as PartyEventsFacts from './generated/facts/party-events.js';
export * as PartyStrengthFacts from './generated/facts/party-strength.js';
export * as TenuresFacts from './generated/facts/tenures.js';
export * as CouncilsRegistryTypes from './generated/registries/councils.js';
export * as LayerTypesRegistryTypes from './generated/registries/layer-types.js';
export * as OfficesRegistryTypes from './generated/registries/offices-registry.js';
export * as PartiesRegistryTypes from './generated/registries/parties.js';
export * as StatusesRegistryTypes from './generated/registries/statuses.js';
export * as ElectionBodiesRegistryTypes from './generated/registries/election-bodies.js';
export * as ElectionTypesRegistryTypes from './generated/registries/election-types.js';
export * as ColoursRegistryTypes from './generated/registries/colours.js';
export * as LanguagesRegistryTypes from './generated/registries/languages.js';
export * as CatalogueKindsRegistryTypes from './generated/registries/catalogue-kinds.js';
export * as CensusDatesRegistryTypes from './generated/registries/census-dates.js';
export * as JurisdictionsRegistryTypes from './generated/registries/jurisdictions.js';
export * as SourceKindsRegistryTypes from './generated/registries/source-kinds.js';
export * as StatisticGroupingsRegistryTypes from './generated/registries/statistic-groupings.js';
export * as ProvidersRegistryTypes from './generated/registries/providers.js';
export * as LegislatureTermsRegistryTypes from './generated/registries/legislature-terms.js';
export * as ElectionContextRegistryTypes from './generated/registries/election-context.js';
export * as ElectionTextRegistryTypes from './generated/registries/election-text.js';

// The generated root documents and the records table map, flat.
export type { Tables, TableName } from './generated/records-db.js';
export type { V1Routes, V1Route, V1Answer } from './generated/api-v1.js';
export type { CouncilsRegistry } from './generated/registries/councils.js';
export type { PartiesRegistry } from './generated/registries/parties.js';
export type { StatusesRegistry } from './generated/registries/statuses.js';
export type { LayerTypesRegistry } from './generated/registries/layer-types.js';
export type { ElectionBodiesRegistry } from './generated/registries/election-bodies.js';
export type { ElectionTypesRegistry } from './generated/registries/election-types.js';
export type { ColoursRegistry } from './generated/registries/colours.js';
export type { LanguagesRegistry } from './generated/registries/languages.js';
export type { CatalogueKindsRegistry } from './generated/registries/catalogue-kinds.js';
export type { CensusDatesRegistry } from './generated/registries/census-dates.js';
export type { JurisdictionsRegistry } from './generated/registries/jurisdictions.js';
export type { SourceKindsRegistry } from './generated/registries/source-kinds.js';
export type { StatisticGroupingsRegistry } from './generated/registries/statistic-groupings.js';
export type { ProvidersRegistry } from './generated/registries/providers.js';
export type { LegislatureTermsRegistry } from './generated/registries/legislature-terms.js';
export type { ElectionContextRegistry } from './generated/registries/election-context.js';
export type { ElectionTextRegistry } from './generated/registries/election-text.js';
export type { OfficesRegistryRegistry } from './generated/registries/offices-registry.js';
export type { OfficesDocument } from './generated/facts/offices.js';
export type { TenuresDocument } from './generated/facts/tenures.js';
export type { AffiliationsDocument } from './generated/facts/affiliations.js';
export type { HonoursDocument } from './generated/facts/honours.js';
export type { PartyEventsDocument } from './generated/facts/party-events.js';
export type { PartyStrengthDocument } from './generated/facts/party-strength.js';
export type { BodyFactsDocument } from './generated/facts/body-facts.js';
export type { NonCandidatePersonsDocument } from './generated/facts/non-candidate-persons.js';
export type { CitationDocument } from './generated/facts/citation.js';
