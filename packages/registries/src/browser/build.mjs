#!/usr/bin/env node
/**
 * The registry slices the browser code imports (REG-0's browser half).
 *
 * src/, packages/map/app/ and packages/core/src/ read registry facts from the small JSON files beside this
 * script, each through its module (councils.mjs imports councils.json `with { type: 'json' }` and
 * re-exports it), a static import that esbuild bundles into the app and Node runs as it is. Each file holds only the views the code reads, computed here by the registry
 * views (registries/*.mjs) from the full registries in data/registries/, so the app bundle carries
 * those views and nothing else. Neither data/registries/ (scripts/build/site.mjs EXCLUDE) nor
 * registries/ (not in SITE_DIRS) is published: the values reach browsers only inside the bundle
 * (owner, 8 Nov 2026).
 *
 * The slices are generated, never edited: change data/registries/*.json, then run
 *
 *   node packages/registries/src/browser/build.mjs           rewrite the slices
 *   node packages/registries/src/browser/build.mjs --check   exit 1 if a slice differs from a fresh build
 *
 * registries-browser.test.mjs fails when a slice is stale.
 *
 *   councils.json        src/ni-local-groups.mjs (NI_COUNCIL_SLUGS, NI_LOCAL_TIERS)
 *   council-search.json  src/catalogue/search.js (council names by generation, council aliases),
 *                        src/catalogue/view-elections.js (the pre-1973 councils on the NI local shelf)
 *   parties.json         packages/core/src/party-names.mjs (PARTIES, NOT_PARTIES, notAPartyLabels)
 *   party-palettes.json  packages/core/src/election-domain.mjs (the election palette, the parties
 *                        whose colour wins, the neutral and placeholder greys), packages/map/src/election/palette.mjs
 *                        (the map's two), packages/map/app/election-manager.js (the STV viewer's table, handed
 *                        to the classic viewer scripts as globalThis.civgraphViewerColours)
 *   colours.json         the fixed colours code draws with (data/registries/colours.json): the map app
 *                        (packages/map/src/views/colours.mjs), the catalogues, the Elections app, Browse, the
 *                        gallery, the STV viewer and core's area results; served pages reach it at /pkg/
 *                        through colour-palettes.mjs (packages/served.json)
 *   statuses.json        packages/core/src/election-domain.mjs (statusKind, RG-01),
 *                        packages/map/app/ni-local-view.js (round badges, missing rounds, contests: RG-02, RG-03)
 *   layer-types.json     packages/map/src/renderer/map-controller.js (the behaviour flags' source types)
 *   body-short-labels.json  every body's short name by slug: src/catalogue/view-elections.js (BODY_SHORT),
 *                        packages/ui/src/templates/records/person.js (the electoral career table)
 *   election-bodies.json src/catalogue/view-elections.js and search.js (row label, shelf, search words),
 *                        packages/map/src/app/helpers.mjs (an election's kind): by body id
 *   election-types.json  site/apps/elections/lib/format.js (systemName), site/browse/list-render.js (the Type
 *                        filter's labels); both served pages reach it at /pkg/ (packages/served.json)
 *   catalogue-kinds.json packages/map/src/catalogue/index.js (SECTIONS) and util.js (KINDS): the kinds of
 *                        map series, their sections and filter labels
 *   providers.json       packages/map/src/catalogue/util.js (shortProvider) and index.js (the provider
 *                        filter): each provider's id, full and short names and the strings it stands for
 *   source-kinds.json    site/browse/graph.js (citationHtml: the label after a contest source's title), at
 *                        /pkg/ through source-kind-labels.mjs (packages/served.json)
 *   jurisdictions.json   packages/map/src/catalogue (the Where buttons, a row's places), packages/map/src/
 *                        views/statistic-choices.mjs (a statistic's places), site/browse/list-render.js
 *                        (at /pkg/ through jurisdiction-names.mjs): the jurisdictions in order, with their names and small maps
 *   statistic-groupings.json packages/map/src/most-common.mjs: the sets of categories of the "Most common"
 *                        statistics maps, with their names and hues
 *   election-groups.json packages/map/src/catalogue/view-elections.js (the shelves, with the elections
 *                        also listed on them), packages/map/src/entity-detail-data.mjs (election-history
 *                        groups), site/apps/elections/views/home.js (the home page's groups and the
 *                        elections also listed on a body's page, at /pkg/); placed by body-groups.mjs;
 *                        and the grouped entries, packages/map/src/election-groups.mjs
 *   election-context.json site/apps/elections (lib/seat-change.js, lib/body-story.js, the election and
 *                        contest pages): designations, governments, result volumes and leaflet links, at /pkg/
 *   party-strength.json  site/apps/elections (lib/party-strength.js, the body and council pages): the checked
 *                        states of the parties (data/elections/parties/party-strength.json, a facts file, with
 *                        the registry labels of the parties it names), at /pkg/ (w59-seats, 18 Dec 2026)
 *   council-offices.json site/apps/elections (lib/council-offices.js, the council control page): the Browse pages
 *                        of each council's head, deputy, chief executive and committees (data/offices), at /pkg/
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRegistry, REPO_ROOT } from '../index.mjs';
import { electionColoursById, electionNameColours, mapFillColours, paletteColours } from '../party-resolver.mjs';
import { bodySlugsWithFlag, catalogueBodyAliases, catalogueCouncilNames, niLocalGroupSlugs } from '../councils.mjs';
import { typesWithBehaviour } from '../layers.mjs';
import { bodyShortLabels, browserElectionBodies, catalogueShelves } from '../election-bodies.mjs';
import { browserElectionTypes } from '../election-types.mjs';
import { browserColours } from '../colours.mjs';
import { browserCatalogueKinds } from '../catalogue-kinds.mjs';
import { browserSourceKinds } from '../source-kinds.mjs';
import { browserJurisdictions } from '../jurisdictions.mjs';
import { browserStatisticGroupings } from '../statistic-groupings.mjs';
import { browserProviders } from '../providers.mjs';
import { browserElectionContext, browserSittingMembers } from '../election-context.mjs';
import { browserPartyStrength } from '../party-strength.mjs';
import { browserCouncilOffices } from '../council-offices.mjs';
import { createPartyResolver } from '../party-resolver.mjs';

/** @typedef {import('../statuses.mjs').StatusMachineFields} StatusMachineFields */

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The slices that carry colour data (registry palette parts): with the token files, the only code
 * where a colour literal may stand (docs/ARCHITECTURE-RULES.md R9). check:architecture C8 allows
 * their generated .data.mjs modules and nothing else by this list.
 */
export const PALETTE_SLICES = Object.freeze(['party-palettes.json', 'colours.json']);

/** file name -> slice, from the registries under `root`. */
export function browserSlices(root = REPO_ROOT) {
  const councils = loadRegistry('councils', { root });
  const parties = loadRegistry('parties', { root });
  const palettes = /** @type {Parameters<typeof electionNameColours>[0]} */ (/** @type {unknown} */ (parties));
  const nameColours = electionNameColours(palettes);
  const fills = mapFillColours(palettes);
  const statuses = loadRegistry('statuses', { root });
  const layers = loadRegistry('layers', { root });
  const electionBodies = loadRegistry('election-bodies', { root });
  const electionTypes = loadRegistry('election-types', { root });
  const colours = loadRegistry('colours', { root });
  const round = /** @type {StatusMachineFields} */ (statuses.machines['election-round']);
  return {
    'councils.json': {
      niLocalGroupSlugs: [...niLocalGroupSlugs(councils)],
      // The kinds of council that are drawn at levels (NI_LOCAL_TIERS), in registry order.
      tiers: Object.fromEntries(Object.entries(councils.types)
        .filter(([, type]) => type.levels)
        .map(([id, { label, levels }]) => [id, { label, levels }]))
    },
    // Apart from councils.json, so that each lands in the one app chunk that reads it (the map's
    // election code, the catalogue) and neither adds a chunk of its own.
    'council-search.json': {
      catalogueCouncilNames: {
        ni1973: catalogueCouncilNames(councils, { generation: '1973' }),
        ni2014: catalogueCouncilNames(councils, { generation: '2014' }),
        ireland: catalogueCouncilNames(councils, { generation: '2014', jurisdiction: 'ireland' })
      },
      catalogueBodyAliases: catalogueBodyAliases(councils),
      // The pre-1973 councils' bodies, on the catalogue's NI local shelf (src/catalogue/view-elections.js).
      pre1973CouncilBodies: bodySlugsWithFlag(councils, 'pre1973Council')
    },
    'parties.json': {
      // [abbreviation, full name, ...other spellings], as the table was written.
      abbreviations: parties.abbreviations.map(({ abbreviation, fullName, spellings = [] }) => [abbreviation, fullName, ...spellings]),
      // [spelling, date]: from the date the spelling is another record's own label, not this party's.
      spellingsUntil: parties.abbreviations.flatMap(({ spellingsUntil = {} }) => Object.entries(spellingsUntil)),
      // [abbreviation, ...the short ways result sheets write the party's name] (party-names.mjs printedPartyWording).
      printedForms: parties.abbreviations.flatMap(({ abbreviation, printedForms = [] }) => (printedForms.length ? [[abbreviation, ...printedForms]] : [])),
      notParties: [...parties.notParties],
      // [label, ...the records it occurs in]: the labels that stand for no party (packages/core/src/party-names.mjs notAPartyLabels).
      noPartyLabels: parties.noPartyLabels.map(({ label, in: corpora }) => [label, ...corpora])
    },
    // Apart from parties.json: the colours, [name, colour] (a later row wins), each from the party's one
    // row in the palettes' `electionsById` (party-resolver.mjs).
    'party-palettes.json': {
      elections: nameColours.colours,
      // The names whose colour the build's stamp settles, not the name (resolvePartyColour).
      electionsFileWins: nameColours.fileWins,
      // [label as printed, colour]: the labels only their brackets tell from another party's.
      electionsBracketed: nameColours.bracketed,
      // [party id, colour], and the ids whose colour differs by body or date.
      electionsById: electionColoursById(palettes),
      electionsByIdVaries: palettes.palettes.electionsById.filter((row) => row.when).map((row) => row.party),
      mapLocal: paletteColours(palettes, 'mapLocal'),
      mapRoi: paletteColours(palettes, 'mapRoi'),
      // Area fills: [name, fill] and [the party's own colour, fill] (party-resolver.mjs mapFillColours).
      mapFill: fills.names,
      mapFillByColour: fills.byColour,
      viewer: paletteColours(palettes, 'viewer'),
      neutral: parties.palettes.neutral,
      placeholders: [...parties.palettes.placeholders]
    },
    // The fixed colours by palette and role (data/registries/colours.json): one slice, as the map app,
    // the catalogue and the served pages each read several palettes.
    'colours.json': browserColours(colours),
    'statuses.json': {
      candidateKindPatterns: /** @type {NonNullable<StatusMachineFields['kindPatterns']>} */ (/** @type {StatusMachineFields} the registry has a candidate-count machine */ (statuses.machines['candidate-count']).kindPatterns).map(({ kind, pattern }) => [kind, pattern]),
      roundSiteLabels: { ...round.siteLabels },
      missingReasons: structuredClone(round.missingReasons),
      contestLabels: { .../** @type {StatusMachineFields} */ (statuses.machines['contest']).labels },
      // The contribution queue's machine (RG-04): the Functions' decide.js reads it from here
      // (packages/api/src/contribution-status.js) instead of keeping a copy of the table.
      contribution: {
        initial: /** @type {StatusMachineFields} */ (statuses.machines['contribution']).initial,
        transitions: structuredClone(/** @type {StatusMachineFields} */ (statuses.machines['contribution']).transitions),
        // What an administrator may decide (packages/api/src/contribution-status.js DECISIONS).
        decisions: [.../** @type {string[]} */ (/** @type {StatusMachineFields} */ (statuses.machines['contribution']).decisions)],
      }
    },
    'layer-types.json': {
      behaviour: Object.fromEntries(Object.keys(layers.behaviourFlags).map((flag) => [flag, typesWithBehaviour(layers, flag)]))
    },
    'election-bodies.json': browserElectionBodies(electionBodies),
    // Every body's short name by body slug (the described bodies' shortLabel and the registry's
    // shortLabels), apart from election-bodies.json, which is keyed by the bodies it describes.
    'body-short-labels.json': bodyShortLabels(electionBodies),
    // How the bodies are grouped (election-bodies groups), apart from election-bodies.json, which is
    // keyed by body: the catalogue's shelves with every body on each, the Elections home page's groups
    // and the map app's election-history groups, each placed by body-groups.mjs.
    'election-groups.json': {
      shelves: catalogueShelves(electionBodies, (flag) => bodySlugsWithFlag(councils, /** @type {Parameters<typeof bodySlugsWithFlag>[1]} */ (flag))),
      electionsHome: structuredClone(electionBodies.groups.electionsHome),
      entityHistory: structuredClone(electionBodies.groups.entityHistory),
      // The elections also listed under a second body (the catalogue shelf and Elections app page of
      // that body), without the registry's reasons.
      alsoListed: (electionBodies.groups.alsoListed || []).map(({ election, body, title }) => ({ election, body, ...(title ? { title } : {}) })),
      // The catalogue entries that open several elections together (packages/map/src/election-groups.mjs),
      // without the registry's reasons.
      groupedElections: (electionBodies.groups.groupedElections || []).map(({ why: _why, ...group }) => structuredClone(group))
    },
    'election-types.json': browserElectionTypes(electionTypes),
    'catalogue-kinds.json': browserCatalogueKinds(loadRegistry('catalogue-kinds', { root })),
    'providers.json': browserProviders(loadRegistry('providers', { root })),
    'source-kinds.json': browserSourceKinds(loadRegistry('source-kinds', { root })),
    'jurisdictions.json': browserJurisdictions(loadRegistry('jurisdictions', { root })),
    // Loaded only with a "Most common" map: its categories' names and hues.
    'statistic-groupings.json': browserStatisticGroupings(loadRegistry('statistic-groupings', { root })),
    // The Elections app's facts beside the results: designations, governments, result volumes, leaflets.
    'election-context.json': browserElectionContext(loadRegistry('election-context', { root })),
    // Read by the elections API alone (view=outgoing).
    'sitting-members.json': browserSittingMembers(loadRegistry('election-context', { root })),
    // The laws that barred women from being elected, read by the elections API alone (view=elected-gender).
    'gender-statutes.json': /** @type {{ statutes: Array<{ electionKey: string, electionTitle?: string, notTitle?: string, before: string }> }} */ (JSON.parse(readFileSync(path.join(root, 'data', 'facts', 'gender-rules.json'), 'utf8')))
      .statutes.map(({ electionKey, electionTitle, notTitle, before }) => ({ electionKey, ...(electionTitle ? { electionTitle } : {}), ...(notTitle ? { notTitle } : {}), before })),
    // The checked states of the parties, shown on the Elections app's body and council pages (a facts
    // file, read as gender-statutes.json is), with the labels each party's Browse page is found by.
    'party-strength.json': browserPartyStrength(
      JSON.parse(readFileSync(path.join(root, 'data', 'elections', 'parties', 'party-strength.json'), 'utf8')),
      /** @type {{ entities?: import('../party-strength.mjs').RegistryParty[] }} */ (JSON.parse(readFileSync(path.join(root, 'data', 'elections', 'parties', 'party_registry.json'), 'utf8'))).entities || [],
      loadRegistry('jurisdictions', { root }).jurisdictions,
      createPartyResolver(/** @type {import('../party-resolver.mjs').PartyResolverRegistry} */ (/** @type {unknown} */ (parties)))),
    // The heads, deputies, chief executives and committees of the councils that have a page in Browse.
    'council-offices.json': browserCouncilOffices(loadRegistry('offices', { root }), loadRegistry('councils', { root })),
    // Verified links from Browse record pages to the National Archives of Ireland catalogue (owner-approved #17, 31 Dec 2026).
    'nai-links.json': /** @type {{ entryUrlPrefix: string, pages: Record<string, unknown> }} */ (JSON.parse(readFileSync(path.join(root, 'data', 'database', 'nai-links.json'), 'utf8')))
  };
}

/**
 * The text a slice file holds.
 * @type {(slice: unknown) => string}
 */
export const sliceText = (slice) => `${JSON.stringify(slice, null, 1)}\n`;

/**
 * The same slice as a plain ES module (<name>.data.mjs), which each <name>.mjs re-exports. A JSON
 * import needs `with { type: 'json' }` in Node, and Cloudflare's Pages build image bundles
 * Functions with wrangler 3.114.17, whose esbuild rejects that syntax (it broke the build of
 * 4da15fa5c2 on 8 Nov 2026); a .mjs data module works in Node, every esbuild and TypeScript.
 * @type {(file: string, slice: unknown) => string}
 */
export const sliceModuleText = (file, slice) => `// Generated by packages/registries/src/browser/build.mjs from ${file}; do not edit.\nexport default ${JSON.stringify(slice, null, 1)};\n`;
/** @type {(file: string) => string} */
const moduleName = (file) => file.replace(/\.json$/, '.data.mjs');

/** Slice files (JSON and their .data.mjs twins) that differ from a fresh build (names). */
export function staleSlices(root = REPO_ROOT, dir = HERE) {
  /** @type {(file: string) => string} */
  const read = (file) => { try { return readFileSync(path.join(dir, file), 'utf8'); } catch { return ''; } };
  return Object.entries(browserSlices(root)).flatMap(([file, slice]) => [
    ...(read(file) !== sliceText(slice) ? [file] : []),
    ...(read(moduleName(file)) !== sliceModuleText(file, slice) ? [moduleName(file)] : []),
  ]);
}

// Run directly: node packages/registries/src/browser/build.mjs [--check] (the pattern also matches the old registries/browser/ path).
const isMain = Boolean(process.argv[1]) && /registries[\\/](?:src[\\/])?browser[\\/]build\.mjs$/.test(path.resolve(/** @type {string} checked above */ (process.argv[1])));
if (isMain) {
  if (process.argv.includes('--check')) {
    const stale = staleSlices();
    if (stale.length) {
      console.error(`registries/browser: stale ${stale.join(', ')}; run node packages/registries/src/browser/build.mjs`);
      process.exit(1);
    }
    console.log('registries/browser: every slice matches the registries');
  } else {
    for (const [file, slice] of Object.entries(browserSlices())) {
      writeFileSync(path.join(HERE, file), sliceText(slice));
      writeFileSync(path.join(HERE, moduleName(file)), sliceModuleText(file, slice));
    }
    console.log(`registries/browser: wrote ${Object.keys(browserSlices()).join(', ')}`);
  }
}
