// Stage: election details -> Browse party records and the list facets.
import { partyColour, partyColourForId, NO_LABEL, NO_PARTY_RECORDED } from '@civgraph/core/election-domain.mjs';
import { canonicalElectionTitle } from '../../lib/election-names.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { abbreviationIndex, partyInfoFrom } from '@civgraph/registries/parties.mjs';
import { PARTY_RELATED_LIMIT, BALLOT_LABEL_MAX_OCCURRENCES } from './context.mjs';
import { cleanText, normalizeArray, formatYearRange, compactJoin, compactObject, slugify, normalizeName, mainElectionLayerId, interactiveLayerUrl } from './records.mjs';
import { readJson } from './json-io.mjs';
import { partyPageSlug, partyRecordKey } from '@civgraph/core/party-browse-slugs.mjs';
/** @typedef {import('./types.mjs').ElectionDetail} ElectionDetail */
/** @typedef {import('./types.mjs').PartyIdRecord} PartyIdRecord */
/** @typedef {import('./types.mjs').PartyIdsFile} PartyIdsFile */
/** @typedef {import('./types.mjs').RegistryParty} RegistryParty */
/** @typedef {import('./types.mjs').PartyItem} PartyItem */
/** @typedef {import('./types.mjs').PersonItem} PersonItem */

/**
 * @param {PartyIdsFile} partyIds
 * @param {Map<string, ElectionDetail>} electionDetails
 * @param {Set<string>} [withoutMap]  the elections the map cannot show: no link to it
 */
export function buildParties(partyIds, electionDetails, withoutMap = new Set()) {
  const aliasToId = new Map();
  const byId = new Map();
  // The curated registry gives the full name ("Ulster Unionist Party") where party-ids.json
  // has only the abbreviation ("UUP"), and more spellings seen on ballot papers. Searching
  // Browse for a party's full name found nothing while the record was titled by its initials.
  const registry = new Map(/** @type {RegistryParty[]} */ (readJson('data/elections/parties/party_registry.json', { entities: [] }).entities || [])
    .map((entry) => [entry.id, entry]));
  const registryAliases = (/** @type {RegistryParty | undefined} */ entry) => normalizeArray(entry?.aliases)
    .map((alias) => (typeof alias === 'string' ? alias : alias?.string))
    .filter(Boolean);
  const partyIdOf = (/** @type {PartyIdRecord} */ party) => party.party_id || `party:${slugify(party.canonical_name)}`;
  // The one party resolver (packages/registries/src/party-resolver.mjs), which the election
  // manifest stamps every candidacy's partyId with: its folds and its names, so a party page
  // counts exactly the candidacies that carry its id.
  const parties = loadRegistry('parties');
  const resolver = createPartyResolver(/** @type {import('@civgraph/registries/party-resolver.mjs').PartyResolverRegistry} */ (/** @type {unknown} */ (parties)));
  const folds = resolver.folds;
  // The short name the results tables and the Maps tab show for a party (the registry's
  // abbreviations): a registry short name that is that abbreviation is the record's short name,
  // so Browse says R2C where the Maps tab does (owner, 18 Dec 2026).
  const abbreviations = abbreviationIndex(/** @type {Parameters<typeof abbreviationIndex>[0]} */ (/** @type {unknown} */ (parties)));
  const tableShortName = (/** @type {RegistryParty | undefined} */ entry) => {
    const short = cleanText(entry?.shortName || '');
    return short && partyInfoFrom(abbreviations, entry?.name)?.abbreviation === short ? short : '';
  };
  for (const party of partyIds.party_ids || []) {
    const id = partyIdOf(party);
    // A misspelling of a party is merged into it below, not listed as a party of its own.
    if (folds.has(id)) continue;
    const entry = registry.get(id.replace(/^party:/, ''));
    const fullName = cleanText(entry?.name || '');
    const canonicalName = cleanText(party.canonical_name || id);
    const shortName = tableShortName(entry) || canonicalName;
    const detail = {
      id,
      slug: id.replace(/^party:/, ''),
      type: 'party',
      title: fullName || canonicalName,
      // The initials stay with the record as its short name, shown under the title.
      shortName: fullName && fullName !== shortName ? shortName : null,
      canonicalName,
      observedNames: normalizeArray(party.observed_names),
      knownAliases: [...new Set([...normalizeArray(party.known_aliases), ...registryAliases(entry),
        ...(fullName ? [fullName] : []), ...(entry?.shortName ? [entry.shortName] : [])])],
      occurrenceCount: Number(party.occurrence_count) || 0,
      fileCount: Number(party.file_count) || 0,
      relatedElections: [],
      totals: { stood: 0, seats: 0, votes: 0 },
      firstYear: null,
      lastYear: null,
      colour: cleanText(partyColourForId(id.replace(/^party:/, '')) || partyColour(party.canonical_name || id)),
      browseUrl: `/browse/parties/${encodeURIComponent(id.replace(/^party:/, ''))}`
    };
    byId.set(id, detail);
  }

  // Each folded label becomes one of its party's spellings: its candidacies are counted there,
  // its names find the party in search and in the election summaries below, and its old
  // address opens the party (previousSlugs, matched by Browse (site/browse/util.js findItem) and by the detail
  // stub main() writes under the old slug).
  for (const party of partyIds.party_ids || []) {
    const fold = folds.get(partyIdOf(party));
    if (!fold) continue;
    // A merge (label-folds.json merges) may name a party that only the results carry, with no
    // party-ids record: it gets its record here, under the name the merge gives it.
    if (!byId.has(fold.target)) {
      const name = resolver.nameOf(fold.target.replace(/^party:/, '')) || cleanText(party.canonical_name);
      byId.set(fold.target, {
        id: fold.target, slug: fold.target.replace(/^party:/, ''), type: 'party', title: name, canonicalName: name,
        observedNames: [name], knownAliases: [], occurrenceCount: 0, fileCount: 0, relatedElections: [],
        totals: { stood: 0, seats: 0, votes: 0 }, firstYear: null, lastYear: null, colour: cleanText(partyColourForId(fold.target.replace(/^party:/, '')) || partyColour(name)),
        browseUrl: `/browse/parties/${encodeURIComponent(fold.target.replace(/^party:/, ''))}`
      });
    }
    const target = byId.get(fold.target);
    const label = cleanText(party.canonical_name);
    const names = [label, ...normalizeArray(party.observed_names).map(cleanText), ...normalizeArray(party.known_aliases).map(cleanText)];
    target.observedNames = [...new Set([...target.observedNames, ...normalizeArray(party.observed_names).map(cleanText), label])];
    target.knownAliases = [...new Set([...target.knownAliases, ...names])];
    target.occurrenceCount += Number(party.occurrence_count) || 0;
    target.fileCount += Number(party.file_count) || 0;
    target.previousSlugs = [...new Set([...(target.previousSlugs || []), partyIdOf(party).replace(/^party:/, '')])];
  }
  for (const [key, id] of resolver.aliasToId) aliasToId.set(key, id);

  for (const [key, detail] of electionDetails) {
    for (const row of normalizeArray(detail.mainLikePartySummary || detail.partySummary)) {
      const partyName = cleanText(row.party || row.name);
      // "No party recorded" (before 1832) and "No label" (nothing printed or inferred) are the
      // absence of a party, not one: no party page.
      if (!partyName || partyName === NO_PARTY_RECORDED || partyName === NO_LABEL) continue;
      // The row's party as the manifest resolved it, else its name through the same resolver.
      const resolved = row.partyId ? { id: row.partyId, name: partyName } : resolver.resolve(partyName);
      const id = `party:${resolved.id}`;
      if (!byId.has(id)) {
        byId.set(id, {
          id,
          slug: id.replace(/^party:/, ''),
          type: 'party',
          title: resolved.name,
          canonicalName: resolved.name,
          observedNames: [...new Set([resolved.name, partyName, ...normalizeArray(row.labels)])],
          knownAliases: [],
          occurrenceCount: 0,
          fileCount: 0,
          relatedElections: [],
          totals: { stood: 0, seats: 0, votes: 0 },
          firstYear: null,
          lastYear: null,
          colour: cleanText(partyColourForId(resolved.id) || row.colour || row.color || partyColour(partyName)),
          browseUrl: `/browse/parties/${encodeURIComponent(id.replace(/^party:/, ''))}`
        });
      }
      const party = byId.get(id);
      const rowColour = cleanText(row.colour || row.color || '');
      if (rowColour && (!party.colour || party.colour === '#6b7280')) party.colour = rowColour;
      const year = Number(detail.year || detail.date?.slice(0, 4));
      party.totals.stood += Number(row.stood || 0);
      party.totals.seats += Number(row.seats ?? row.elected ?? 0);
      party.totals.votes += Number(row.votes ?? row.firstPrefs ?? 0);
      party.firstYear = party.firstYear === null ? year : Math.min(party.firstYear, year || party.firstYear);
      party.lastYear = party.lastYear === null ? year : Math.max(party.lastYear, year || party.lastYear);
      if (party.relatedElections.length < PARTY_RELATED_LIMIT) {
        party.relatedElections.push(compactObject({
          key,
          title: cleanText(detail.displayTitle || canonicalElectionTitle(detail) || detail.body || key),
          date: detail.date,
          seats: row.seats ?? row.elected,
          stood: row.stood,
          votes: row.votes ?? row.firstPrefs,
          share: row.share,
          interactiveUrl: withoutMap.has(key) ? undefined : interactiveLayerUrl(mainElectionLayerId(detail))
        }));
      }
    }
  }

  // Party pages that are no longer built because their candidacies now carry another party's
  // label (data/registries/parties/label-folds.json, retiredSlugs: the Workers' Party merge of
  // 2026-11-02, for one). The old address still opens the party, as a folded label's does.
  const retired = readJson('data/registries/parties/label-folds.json', { retiredSlugs: {} }).retiredSlugs || {};
  const claimed = new Set([...byId.values()].flatMap((party) => party.previousSlugs || []));
  // A merged label that only the results carry (label-folds.json merges) had a page of its own:
  // its address now opens its party.
  for (const party of byId.values()) {
    for (const oldSlug of resolver.mergedSlugsOf(party.slug)) {
      if (byId.has(`party:${oldSlug}`) || claimed.has(oldSlug)) continue;
      party.previousSlugs = [...new Set([...(party.previousSlugs || []), oldSlug])];
      claimed.add(oldSlug);
    }
  }
  for (const [targetSlug, group] of Object.entries(retired)) {
    const target = byId.get(`party:${targetSlug}`);
    if (!target) {
      console.warn(`- parties: retiredSlugs target ${targetSlug} is not a party; skipped`);
      continue;
    }
    for (const oldSlug of normalizeArray(group.slugs)) {
      // A slug that is still a party of its own, or already another party's old address, stays so.
      if (byId.has(`party:${oldSlug}`) || claimed.has(oldSlug)) continue;
      target.previousSlugs = [...new Set([...(target.previousSlugs || []), oldSlug])];
      claimed.add(oldSlug);
    }
  }

  const details = Object.fromEntries([...byId.values()].map((party) => [party.slug, {
    ...party,
    subtitle: compactJoin([party.shortName, formatYearRange(party.firstYear, party.lastYear), `${party.relatedElections.length} linked elections`]),
    interactiveUrl: party.relatedElections.find((/** @type {{ interactiveUrl?: string }} */ e) => e.interactiveUrl)?.interactiveUrl || null,
    // A label seen on a handful of ballot papers and in no election's party table, and not a
    // party in the curated registry: listed behind "Show ballot-paper labels" in Browse, so the
    // parties a reader is looking for are not lost among 500 one-off spellings.
    ballotLabel: !registry.has(party.slug) && party.relatedElections.length === 0
      && party.occurrenceCount < BALLOT_LABEL_MAX_OCCURRENCES ? true : undefined
  }]));
  const items = Object.values(details).map((party) => compactObject({
    id: party.id,
    slug: party.slug,
    type: 'party',
    title: party.title,
    subtitle: party.subtitle,
    // Searched by the list filter (site/browse/util.js searchableText), so the initials, the full name
    // and the ballot-paper spellings all find the party.
    shortName: party.shortName,
    knownAliases: party.knownAliases?.length ? party.knownAliases : undefined,
    previousSlugs: party.previousSlugs,
    ballotLabel: party.ballotLabel,
    occurrenceCount: party.occurrenceCount,
    fileCount: party.fileCount,
    firstYear: party.firstYear,
    lastYear: party.lastYear,
    relatedElectionCount: party.relatedElections.length,
    totals: party.totals,
    colour: party.colour,
    browseUrl: party.browseUrl
  })).sort((a, b) => (b.occurrenceCount - a.occurrenceCount) || (b.relatedElectionCount - a.relatedElectionCount) || a.title.localeCompare(b.title));

  // Every name a party is known by, folded, to its slug: Browse (site/browse/printed-labels.js partyLinkHtml) links the party names in a
  // person's elections and a contest's candidates with it (one small file, not parties.json).
  /** @type {Record<string, string>} */
  const partyNames = {};
  // The resolver's names first, so a label links to the party its candidacies are counted under.
  for (const [key, id] of resolver.aliasToId) {
    const slug = id.replace(/^party:/, '');
    if (key && details[slug]) partyNames[key] = slug;
  }
  for (const party of Object.values(details)) {
    for (const name of [party.title, party.canonicalName, party.shortName, ...party.observedNames, ...party.knownAliases]) {
      const key = normalizeName(name);
      if (key && !(key in partyNames)) partyNames[key] = party.slug;
    }
  }
  // Every page a result is counted under is among the list's values, so a row that carries its party's id links by it
  // (packages/core/src/party-browse-slugs.mjs partyPageSlug): a party whose every name is another's
  // too ("Protestant Unionist" of 1985-97) is listed under its slug's words.
  const linked = new Set(Object.values(partyNames));
  for (const [slug, party] of Object.entries(details)) if (party.relatedElections.length && !linked.has(slug)) partyNames[normalizeName(slug)] ??= slug;

  return { parties: items, partyDetails: details, partyNames, folds };
}

/**
 * Facets for Browse's People and Parties filters.
 *
 * Each party gets the bodies it contested and the decades it contested them in, from its
 * election party tables and from its candidates' candidacies (a ballot-paper label is in no
 * party table). The People filter options are returned: the bodies, decades and parties with
 * how many people each holds; each party has its record's key, which is what /_api/persons?party=
 * matches, and every spelling of it in the person records.
 * @param {(PartyItem & { bodies?: string[], decades?: string[] })[]} parties
 * @param {Record<string, { slug: string, relatedElections?: { key: string, date?: string }[] }>} partyDetails
 * @param {PersonItem[]} persons
 * @param {Map<string, ElectionDetail>} electionDetails
 * @param {Record<string, string>} partyNames
 */
export function addListFacets(parties, partyDetails, persons, electionDetails, partyNames) {
  const bodyOf = (/** @type {string} */ key) => cleanText(electionDetails.get(key)?.body || '');
  const decadeOf = (/** @type {unknown} */ year) => (Number(year) > 0 ? `${Math.floor(Number(year) / 10) * 10}s` : '');
  const partyFacts = new Map();
  const factsFor = (/** @type {string} */ slug) => {
    if (!partyFacts.has(slug)) partyFacts.set(slug, { bodies: new Map(), decades: new Set() });
    return partyFacts.get(slug);
  };
  for (const party of Object.values(partyDetails)) {
    for (const row of party.relatedElections || []) {
      const facts = factsFor(party.slug);
      const body = bodyOf(row.key);
      if (body) facts.bodies.set(body, (facts.bodies.get(body) || 0) + 1);
      const decade = decadeOf(String(row.date || '').slice(0, 4));
      if (decade) facts.decades.add(decade);
    }
  }
  const count = (/** @type {Map<string, number>} */ map, /** @type {string} */ key) => { if (key) map.set(key, (map.get(key) || 0) + 1); };
  const personBodies = new Map();
  const personDecades = new Map();
  const personElected = new Map();
  const personParties = new Map();
  for (const person of persons) {
    const bodies = new Set();
    const decades = new Set();
    const partySlugs = new Set();
    for (const row of person['elections'] || []) {
      const body = bodyOf(row.key);
      const decade = decadeOf(row.year);
      if (body) bodies.add(body);
      if (decade) decades.add(decade);
      const name = cleanText(row.party || '');
      // By the record where the contest carries it: "Protestant Unionist" of 1985 is not the party of 1966-71.
      const slug = name ? partyPageSlug(partyNames, name, row) : null;
      if (!slug) continue;
      partySlugs.add(slug);
      const facts = factsFor(slug);
      if (body && !(partyDetails[slug]?.relatedElections || []).length) facts.bodies.set(body, (facts.bodies.get(body) || 0) + 1);
      if (decade) facts.decades.add(decade);
      if (!personParties.has(slug)) personParties.set(slug, { names: new Set(), people: new Set() });
      personParties.get(slug).names.add(name);
    }
    for (const body of bodies) count(personBodies, body);
    for (const decade of decades) count(personDecades, decade);
    count(personElected, Number(person['totals']?.elected) > 0 ? 'yes' : 'no');
    for (const slug of partySlugs) personParties.get(slug).people.add(person['slug']);
  }
  for (const party of parties) {
    const facts = partyFacts.get(party.slug);
    if (!facts) continue;
    const bodies = [...facts.bodies.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([body]) => body);
    if (bodies.length) party.bodies = bodies;
    if (facts.decades.size) party.decades = [...facts.decades].sort();
  }
  const titleOf = new Map(parties.map((party) => [party.slug, party.title]));
  const counted = (/** @type {Map<string, number>} */ map) => [...map.entries()].map(([value, n]) => ({ value, count: n }));
  return {
    body: counted(personBodies).sort((a, b) => a.value.localeCompare(b.value)),
    decade: counted(personDecades).sort((a, b) => a.value.localeCompare(b.value)),
    elected: counted(personElected).sort((a, b) => b.value.localeCompare(a.value)),
    // A party a single person stood for is left out of the menu (their record still finds it).
    party: [...personParties.entries()]
      .filter(([, entry]) => entry.people.size >= 2)
      .map(([slug, entry]) => ({ value: slug, label: titleOf.get(slug) || slug, count: entry.people.size, key: partyRecordKey(slug), names: [...entry.names].sort() }))
      .sort((a, b) => a.label.localeCompare(b.label))
  };
}
