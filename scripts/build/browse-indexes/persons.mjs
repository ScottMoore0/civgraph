// Stage: election details, the person registry and reference facts -> Browse person records.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isPartyListCandidacy, NO_LABEL } from '@civgraph/core/election-domain.mjs';
// A person's slug ("naomi-long-51102"): the one rule the pages' person links use too.
import { personSlug } from '@civgraph/core/format.js';
import { lifeCitationText, wikidataLifeCitation } from '@civgraph/core/life-dates.mjs';
import { canonicalElectionTitle } from '../../lib/election-names.mjs';
import { buildPartyVocabulary, classifyPersonName, stripWikipediaQualifier, NOT_A_PERSON } from '../../lib/person-name-artefacts.mjs';
import { referenceOccupations, referenceOffices, referenceRelatives } from '../../lib/reference-person-facts.mjs';
import { loadWikidataPersons, personNotes, personWikidata } from '../../lib/wikidata-persons.mjs';
import { democracyClubGender, dibProfiles, genderFields, niAssemblyGender, officialResultsGender, printedTitleGender, resolveGender, resolveQid, statuteGender, ukParliamentGender, usableQid, wikidataGender } from '../../lib/person-gender.mjs';
import { recordPortrait } from '../../lib/person-portraits.mjs';
import { personReferenceNames } from '../../lib/person-reference-names.mjs';
import { PORTRAITS } from '@civgraph/config/node';
import { applyLedger, personKeepOf, readLedger } from '../../lib/person-address-ledger.mjs';
import { isRetiredPersonId } from '@civgraph/core/retired-person-ids.mjs';
import { browsePartySlugResolver, formatSpan, indexFactsModel, loadFactsModel, tenureTitle } from '../../lib/facts-model.mjs';
import { parseCsv } from '@civgraph/loader/ingest-registries.mjs';
import { ROOT, GENERATED_AT, PERSON_RELATED_LIMIT } from './context.mjs';
import { cleanText, normalizeArray, formatYearRange, compactJoin, compactObject, slugify, normalizeName, mainElectionLayerId, interactiveLayerUrl, extractCandidates, candidateShare, mapToSortedArray } from './records.mjs';
import { readJson } from './json-io.mjs';
import { wikiUrl } from './election-references.mjs';
/** @typedef {import('./types.mjs').ElectionDetail} ElectionDetail */
/** @typedef {import('./types.mjs').RegistryParty} RegistryParty */
/** @typedef {import('./types.mjs').HopPage} HopPage */
/** @typedef {import('./types.mjs').HopMember} HopMember */
/** @typedef {import('./types.mjs').PartyItem} PartyItem */

/**
 * personId -> the name the person's page shows where the names they stood under disagree, or a
 * name on file is a slip (data/elections/persons/display-names.csv, with its source; read by the
 * person registry too, scripts/ingest/persons/display_names.py). Each contest keeps its own name.
 * @returns {Map<string, string>}
 */
function loadDisplayNames() {
  const file = path.join(ROOT, 'data/elections/persons/display-names.csv');
  /** @type {Map<string, string>} */
  const out = new Map();
  if (!existsSync(file)) return out;
  for (const row of parseCsv(readFileSync(file, 'utf8'))) {
    const id = String(row['personId'] || '').trim();
    const name = String(row['displayName'] || '').trim();
    if (/^\d+$/.test(id) && name) out.set(id, name);
  }
  return out;
}
const DISPLAY_NAMES = loadDisplayNames();

/**
 * A referendum has OPTIONS, not candidates.
 *
 * buildPersons walks every candidate row and mints a person from the name, which for a
 * referendum means "Yes" and "No" become people. Measured 2026-08-24: those two entries
 * had accumulated 1,207 elections each and weighed 437 KB apiece, against a median
 * person record of 0.9 KB -- they were the only two rows in the whole 11,964-person
 * index too large for a single D1 statement, and had to be written in chunks.
 *
 * The size was the symptom. The defect is that they are not people: they appear in the
 * persons index, in person search, and as linkable entities from election panes, where
 * clicking "Yes" offers a biography of a referendum option.
 *
 * Detected the same way the runtime does (election-manager.js isReferendumElection):
 * by looking for "referendum" across the contest type, body and key, so one rule governs
 * both and they cannot disagree.
 * @param {{ contestType?: string, type?: string, body?: string } | undefined} election
 * @param {unknown} key
 */
function isReferendumElection(election, key) {
  return [election?.contestType, election?.type, election?.body, key]
    .some((value) => String(value || '').toLowerCase().includes('referendum'));
}

/**
 * The History of Parliament's biographies of the Irish members, 1790-1832 (scripts/ingest/hop), keyed
 * by the sourcePersonId a candidacy carries: "wikipedia:<article>" through Wikidata's HoP ID
 * (P1614), "hop:<page>" for a member with no article, and "person:<id>" where
 * link_hop_members.py matched him by seat. Each page is cited and linked; the birth and death
 * dates are the only facts taken from it, never the Trust's text.
 * @returns {Map<string, { page: HopPage, strong: boolean }[]>}
 */
function loadHopPages() {
  const members = /** @type {HopMember[]} */ (readJson('data/elections/hop/hop-irish-members.json', { members: [] }).members || []);
  if (!members.length) return new Map();
  const consData = /** @type {{ volumes?: Record<string, { title?: string, editor?: string, year?: string | number }>, constituencies?: { path: string, name: string }[] }} */ (readJson('data/elections/hop/hop-irish-constituencies.json', { volumes: {}, constituencies: [] }));
  const volumes = consData.volumes || {};
  // Seat names as HoP gives them ("Co. Antrim"); a seat outside Ireland is named from its slug.
  const seatName = new Map((consData.constituencies || []).map((c) => [hopPageKey(c.path), c.name]));
  // (split gives at least one piece, so pop() finds one)
  const nameSeat = (/** @type {string} */ path) => seatName.get(hopPageKey(path))
    || /** @type {string} */ (String(path).replace(/\/$/, '').split('/').pop()).split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const wikidata = /** @type {{ hop: string, enwiki?: string, wikidata?: string }[]} */ (readJson('data/elections/hop/wikidata-hop-ids.json', { records: [] }).records || []);
  const enwiki = new Map(wikidata.filter((r) => r.enwiki).map((r) => [hopPageKey(`/volume/${r.hop}`), r.enwiki]));
  // The Wikidata item a page describes: the two volumes can head one man differently
  // (FOSTER, later SKEFFINGTON) or disagree on an uncertain birth year (Ruthven ?1772, 1773).
  const item = new Map(wikidata.filter((r) => r.wikidata).map((r) => [hopPageKey(`/volume/${r.hop}`), r.wikidata]));
  const links = /** @type {{ hop?: string, personKey?: string, method?: string }[]} */ (readJson('data/elections/hop/hop-person-links.json', { links: [] }).links || []);
  /** @type {Map<string, { page: HopPage, strong: boolean }[]>} */
  const byKey = new Map();
  // A page reached through its own id or Wikidata is strong evidence; one matched by seat and
  // surname (link_hop_members.py) is weaker, and gives way where the two disagree.
  const add = (/** @type {string | undefined} */ key, /** @type {HopPage} */ page, /** @type {boolean} */ strong) => {
    if (!key) return;
    const list = byKey.get(key) || [];
    const at = list.findIndex((p) => p.page.url === page.url);
    if (at < 0) list.push({ page, strong });
    else if (strong) /** @type {(typeof list)[number]} */ (list[at]).strong = true;
    byKey.set(key, list);
  };
  const pageOf = new Map();
  for (const m of members) {
    const v = volumes[m.volume] || {};
    const page = compactObject({
      title: v.title, edition: [v.editor, v.year].filter(Boolean).join(', '), volume: m.volume,
      url: m.url, heading: m.heading.replace(/\s*\(.*$/, ''), born: m.born, died: m.died,
      seats: (m.seats || []).map((seat) => ({
        constituency: nameSeat(seat.constituency),
        dates: seat.dates,
        // The seat itself (co-antrim and county-antrim are one) and the year he took it.
        key: `${/** @type {string} */ (String(seat.constituency).split('/').pop()).replace(/^(co|county)-/, '').replace(/^queens-co$/, 'queens-county')}|${String(seat.from || '').slice(0, 4)}`
      })),
      // One man has a page in each volume, not always under the same slug ("prittie-hon-
      // francis-aldborough-1779-1853", "prittie-hon-francis-1779-1853"): his Wikidata item
      // is who he is, else his surname and years.
      member: item.get(hopPageKey(m.path)) || memberIdentity(m.path)
    });
    pageOf.set(hopPageKey(m.path), page);
    add(`hop:${m.path.replace(/^\/volume\//, '')}`, page, true);
    const article = enwiki.get(hopPageKey(m.path));
    if (article) add(`wikipedia:${article}`, page, true);
  }
  for (const l of links) {
    const page = pageOf.get(hopPageKey(String(l.hop || '')));
    if (page && l.personKey) add(l.personKey, page, l.method === 'wikidata');
  }
  return byKey;
}

// HoP's links percent-encode the apostrophe in O'Grady (o%E2%80%99grady); Wikidata stores
// the character. Both are looked up decoded.
/**
 * @param {string} p
 */
function hopPageKey(p) {
  try { return decodeURIComponent(p).toLowerCase(); } catch { return p.toLowerCase(); }
}

/**
 * @param {string} path
 */
function memberIdentity(path) {
  const slug = path.replace(/^.*\/member\//, '').replace(/\d{4,}(?=[a-z])/g, '');   // "o8217brien"
  const years = slug.match(/(\d{4})-(\d{4})$/);
  return years ? `${slug.split('-')[0]}:${years[1]}-${years[2]}` : slug;
}

// The more precise of two dates: "1776-08-01" over "1776".
/**
 * @param {string | null | undefined} a
 * @param {string | null | undefined} b
 */
function preciser(a, b) {
  return !a ? b : !b ? a : b.length > a.length ? b : a;
}

/**
 * @param {Map<string, ElectionDetail>} electionDetails
 * @param {PartyItem[]} partyRecords
 * @param {Record<string, string>} [partyNames]
 */
export function buildPersons(electionDetails, partyRecords, partyNames = {}) {
  const byId = new Map();
  // Offices held, and party affiliation over time, from the facts model (docs/facts-model.md).
  const factsModel = loadFactsModel(ROOT);
  const factsIndex = indexFactsModel(factsModel);
  const partyRegistry = /** @type {RegistryParty[]} */ (readJson('data/elections/parties/party_registry.json', { entities: [] }).entities || []);
  const partyPages = new Set(normalizeArray(partyRecords).map((p) => p.slug));
  const partySlugOf = browsePartySlugResolver(partyRegistry, partyNames, partyPages);
  const partyTitleOf = (/** @type {string} */ id) => normalizeArray(partyRecords).find((p) => p.slug === partySlugOf(id))?.title
    || partyRegistry.find((e) => e.id === id)?.name || id;
  const hopPages = loadHopPages();
  let referendumsSkipped = 0;
  let partyLists = 0;
  // Same reasoning as the referendum skip above: these names are not people, so they
  // must not become entries here. Suppressed at the person, never at the candidate row,
  // because the votes are real and only the name is missing. See
  // scripts/lib/person-name-artefacts.mjs.
  const partyVocabulary = buildPartyVocabulary(partyRecords);
  const notPeople = new Map();
  const qualifiersStripped = new Set();
  const candidateLists = new Set();
  for (const [key, election] of electionDetails) {
    if (isReferendumElection(election, key)) { referendumsSkipped += 1; continue; }
    const context = {
      key,
      title: cleanText(election.displayTitle || canonicalElectionTitle(election) || election.body || key),
      date: election.date,
      year: Number(election.year || election.date?.slice(0, 4)) || null,
      interactiveUrl: interactiveLayerUrl(mainElectionLayerId(election))
    };
    const electionBody = cleanText(election.body || '');
    for (const result of normalizeArray(election.results)) {
      // The poll a candidate's first-preference vote is a share of: the contest's valid poll
      // (as the election's own tables compute it). Where the source gives no valid poll, the
      // candidates' votes add up to it only when each voter had one vote to give -- a
      // one-seat contest or STV -- so a block-vote contest is left without a share. Stored on
      // each candidacy so a person's page can show the share without the election's bundle.
      const oneVoteEach = Number(result.seatsTotal) === 1 || /stv/i.test(String(result.votingSystem || ''));
      const contestPoll = Number(result.validPoll || 0)
        || (oneVoteEach ? Number(result.totalVotes || 0) || normalizeArray(result.candidates).reduce((sum, row) => sum + (Number(row.firstPrefs || row.firstPref || row.votes || 0) || 0), 0) : 0);
      for (const candidate of extractCandidates(result)) {
        const name = cleanText(candidate.name || candidate.candidate || candidate.Candidate);
        if (!name) continue;
        // A party's list (the 1996 Forum's "UUP list", candidacyKind "party-list") is a list
        // entry, not a person (owner, 4 Dec 2026): no person record. Its results stay on the
        // election's pages; its old person ids answer with a 301 (core retired-person-ids.mjs).
        if (isPartyListCandidacy(candidate)) { partyLists += 1; continue; }
        const artefactRule = classifyPersonName(name, partyVocabulary);
        if (NOT_A_PERSON.has(artefactRule)) {
          notPeople.set(name, (notPeople.get(name) || 0) + 1);
          continue;
        }
        // The candidate row keeps the source's name; only the person is shown without
        // the Wikipedia scaffolding.
        const displayName = stripWikipediaQualifier(name);
        if (displayName !== name) qualifiersStripped.add(name);
        // A list name that is not a Forum party-list candidacy (those are skipped above, owner
        // 4 Dec 2026) stays in the index and is MARKED: the record says what it is rather than
        // implying a person. See docs/review/PERSON-NAME-ARTEFACTS.md.
        const entryKind = artefactRule === 'candidate-list' ? 'candidate-list' : 'person';
        // The cleaned name where the build made one (the pre-1973 NI councils' printed names,
        // packages/core/src/printed-names.mjs) is the one shown; the slug keeps the name the
        // person ids are keyed on, so no person's address changes.
        const shownName = cleanText(candidate.displayName || '') || displayName;
        // The person's page name: display-names.csv's choice where it has one, else this candidacy's.
        const personName = DISPLAY_NAMES.get(String(candidate.personId ?? '')) || shownName;
        if (entryKind === 'candidate-list') candidateLists.add(displayName);
        const personId = cleanText(candidate.personId || candidate.person_id || candidate.personID || '') || `name:${slugify(name)}`;
        if (!byId.has(personId)) {
          byId.set(personId, {
            id: personId,
            slug: personSlug(personId, displayName),
            type: 'person',
            entryKind,
            title: personName,
            name: personName,
            parties: new Map(),
            constituencies: new Map(),
            genders: new Map(),
            // Every candidacy as the return printed it, for the person's gender (person-gender.mjs).
            genderRows: [],
            // Names a person stood under. A person is many-to-many with names, so this
            // is a list, not a field: see data/elections/persons/name_registry.json.
            names: new Map(),
            elections: [],
            sourceKeys: new Set([`person:${personId}`]),
            officialIds: new Set(),
            totals: { stood: 0, elected: 0, firstPrefs: 0 },
            // The bodies stood for (Dáil Éireann, House of Commons ...), for Browse's filter.
            bodies: new Map(),
            firstYear: null,
            lastYear: null,
            browseUrl: `/browse/persons/${encodeURIComponent(personSlug(personId, displayName))}`
          });
        }
        const person = byId.get(personId);
        if (candidate.sourcePersonId) person.sourceKeys.add(String(candidate.sourcePersonId));
        for (const id of candidate.officialPersonIds || []) person.officialIds.add(String(id));
        const nameId = cleanText(candidate.name_id || '');
        if (nameId) {
          const seen = person.names.get(nameId) || { nameId, name, count: 0 };
          seen.count += 1;
          person.names.set(nameId, seen);
        }
        const party = cleanText(candidate.party || candidate.Party || result.party || '');
        const constituency = cleanText(candidate.constituency || result.constituency || '');
        const gender = cleanText(candidate.gender || candidate.Gender || candidate.genderId || candidate.Gender_Id || '');
        const year = context.year;
        person.parties.set(party || NO_LABEL, (person.parties.get(party || NO_LABEL) || 0) + 1);
        if (constituency) person.constituencies.set(constituency, (person.constituencies.get(constituency) || 0) + 1);
        if (gender) person.genders.set(gender, (person.genders.get(gender) || 0) + 1);
        person.genderRows.push(compactObject({ key: context.key, title: context.title, date: context.date, constituency, name, gender }));
        if (electionBody) person.bodies.set(electionBody, (person.bodies.get(electionBody) || 0) + 1);
        person.totals.stood += 1;
        person.totals.elected += candidate.elected || candidate.counted_as_elected || candidate.outcome === 'Elected' || candidate.status === 'Elected' ? 1 : 0;
        person.totals.firstPrefs += Number(candidate.firstPrefs || candidate.firstPref || candidate.votes || 0);
        person.firstYear = person.firstYear === null ? year : Math.min(person.firstYear, year || person.firstYear);
        person.lastYear = person.lastYear === null ? year : Math.max(person.lastYear, year || person.lastYear);
        if (person.elections.length < PERSON_RELATED_LIMIT) {
          person.elections.push(compactObject({
            ...context,
            party,
            // The party page this contest opens, only where the wording alone would open another
            // party's ("Republican" in the Dáil of 1923 is Sinn Féin): the link follows the record
            // the results count the candidacy under, not the label.
            partySlug: party && partyPages.has(candidate.partyId) && partyNames?.[normalizeName(party)] !== candidate.partyId ? candidate.partyId : undefined,
            // The label as printed (a newspaper's or report's) and the ballot paper description:
            // Browse shows them in its "As printed" column when the reader asks for it. An
            // inferred label carries its flag and evidence in both views.
            partyAsPrinted: cleanText(candidate.partyAsPrinted || candidate.Party_As_Printed || '') || undefined,
            // The candidacy's own cleaned name and its name as printed, where they differ from what
            // is shown (the person page shows "as printed: ..." beside the contest).
            // (Every candidacy has nameParts since Elections phase 0: only a cleaned one has a display name.)
            candidateName: candidate.displayName ? shownName : undefined,
            nameAsPrinted: cleanText(candidate.nameAsPrinted || '') || undefined,
            ballotDescription: cleanText(candidate.ballotDescription || candidate.Ballot_Description || '') || undefined,
            partyInferred: candidate.partyInferred === true || candidate.Party_Inferred === true || undefined,
            partyBasis: cleanText(candidate.partyBasis || candidate.Party_Basis || '') || undefined,
            constituency,
            gender,
            dailAbbreviation: cleanText(candidate.dailAbbreviation || candidate.partyAbbreviation || candidate.Dail_Abbreviation || candidate.Party_Abbreviation || ''),
            officialCandidateId: cleanText(candidate.officialCandidateId || candidate.Official_Candidate_Id || ''),
            officialStatus: cleanText(candidate.officialStatus || candidate.Official_Status || ''),
            status: cleanText(candidate.status || candidate.outcome || ''),
            elected: Boolean(candidate.elected || candidate.counted_as_elected || candidate.outcome === 'Elected'),
            firstPrefs: Number(candidate.firstPrefs || candidate.firstPref || candidate.votes || 0) || null,
            share: candidateShare(candidate, contestPoll)
          }));
        }
      }
    }
  }

  // People who never stood in an election Civgraph holds (Northern Ireland Office ministers,
  // civil servants, party officers), registered so offices and affiliations can name them
  // (data/elections/persons/non-candidate-persons.json, docs/facts-model.md). They get a record
  // like any other person, with no contests.
  let registeredAdded = 0;
  for (const p of factsModel.nonCandidates) {
    const personId = String(p.personId);
    if (byId.has(personId)) continue;
    byId.set(personId, {
      id: personId,
      slug: personSlug(personId, p.displayName),
      type: 'person',
      entryKind: 'person',
      nonCandidate: true,
      title: p.displayName,
      name: p.displayName,
      parties: new Map(),
      constituencies: new Map(),
      genders: new Map(),
      genderRows: [],
      names: new Map(),
      elections: [],
      sourceKeys: new Set([`person:${personId}`]),
      officialIds: new Set(p.officialPersonIds || []),
      totals: { stood: 0, elected: 0, firstPrefs: 0 },
      bodies: new Map(),
      firstYear: null,
      lastYear: null,
      registeredLife: { born: p.born || null, died: p.died || null, source: p.lifeSource || null, qid: (p.officialPersonIds || []).find((/** @type {string} */ id) => id.startsWith('wikidata:'))?.slice('wikidata:'.length) || null },
      browseUrl: `/browse/persons/${encodeURIComponent(personSlug(personId, p.displayName))}`
    });
    registeredAdded += 1;
  }
  if (registeredAdded) console.log(`- persons: ${registeredAdded} registered non-candidate(s) added (people who hold offices but stood in no election held here)`);

  // Old person URLs, kept resolvable.
  //
  // Before candidacies carried registry ids, a person's id was `name:<slugified name>`
  // and the slug was that id slugified again, so Peter Robinson lived at
  // /browse/#/persons/name-peter-robinson. Those links are in the wild and the string no
  // longer appears in any field.
  //
  // This cannot be a redirect. Browse is hash-routed, and a fragment is never sent to
  // the server, so _redirects would never see the slug. findItem() already matches on
  // slug, id or key, so the fix is to make the old form something a record still
  // carries.
  //
  // Only where the name identifies ONE person. Registry ids deliberately separate people
  // who share a name, and the old URL conflated them: pointing it at whichever record
  // happened to sort first would assert an identity the data does not support. An
  // ambiguous old link is better left unresolved than silently answered wrong.
  const byName = new Map();
  for (const person of byId.values()) {
    const key = slugify(person.name);
    if (key) byName.set(key, (byName.get(key) || 0) + 1);
  }
  let aliased = 0;
  let ambiguousAliases = 0;
  for (const person of byId.values()) {
    const key = slugify(person.name);
    if (!key) continue;
    if (byName.get(key) > 1) { ambiguousAliases += 1; continue; }
    // Two forms are carried, not one.
    //
    //   name-peter-robinson   the pre-registry slug, from before candidacies had ids
    //   peter-robinson        the bare name
    //
    // The bare name is the one that matters going forward. The current slug ends in a
    // registry id, and those ids move whenever the registry is rebuilt or people are
    // merged -- which has already happened twice this month. An alias keyed only on the
    // OLD form would leave today's URLs just as fragile as yesterday's. Keyed on the
    // name, a person stays reachable across any number of id changes, for as long as the
    // name identifies them uniquely.
    const aliases = [slugify(`name:${key}`), key]
      .filter((alias) => alias && alias !== person.slug);
    if (aliases.length) {
      person.previousSlugs = [...new Set(aliases)];
      aliased += 1;
    }
  }
  console.log(`- persons: ${aliased} record(s) carry name aliases so their URLs survive an id change; ${ambiguousAliases} left unaliased because the name is shared`);
  // The name keys earlier builds published stay with the person they were published for, even
  // after the name changes, is merged or comes to be shared (the address ledger,
  // scripts/lib/person-address-ledger.mjs): followed through the person-id merges, and ahead of
  // the key this build would give.
  const ledger = applyLedger(readLedger(), [...byId.values()], personKeepOf());
  for (const [id, slugs] of ledger.previousSlugs) {
    const person = byId.get(id);
    if (slugs.length) person.previousSlugs = slugs;
    else delete person.previousSlugs;
  }
  console.log(`- persons: ${ledger.restored} published name key(s) restored from the address ledger, ${ledger.moved} taken back from another record; ${ledger.unresolved.length} whose person no longer resolves${ledger.unresolved.length ? ` (first: ${/** @type {[string, string]} */ (ledger.unresolved[0]).join(' -> ')})` : ''}`);
  // Retired person ids (the Forum's party lists) are answered by a 301, not by a record.
  const retiredKeys = ledger.unresolved.filter(([, id]) => isRetiredPersonId(id));
  if (partyLists) console.log(`- persons: ${partyLists} party-list candidacies are list entries, not people; ${retiredKeys.length} published name key(s) of their retired ids answer with a 301`);
  if (candidateLists.size) {
    console.log(`- persons: ${candidateLists.size} record(s) marked entryKind "candidate-list", not people: ${[...candidateLists].join(', ')}`);
  }
  if (qualifiersStripped.size) {
    console.log(`- persons: stripped a Wikipedia qualifier from ${qualifiersStripped.size} name(s): ${[...qualifiersStripped].join(', ')}`);
  }

  let withHop = 0;
  let severalMembers = 0;
  // Official records of the person (data/elections/persons/official-person-ids.json) and the
  // Wikidata item that ties them together (official-person-crosswalk.json), with the dates
  // Wikidata gives. Shown as links out; the dates fill in where History of Parliament has none.
  const officialDoc = readJson('data/elections/persons/official-person-ids.json', { sources: {} });
  const crosswalkDoc = readJson('data/elections/persons/official-person-crosswalk.json', { ids: {}, people: {} });
  // The Wikidata crosswalk of persons (scripts/lib/wikidata-persons.mjs): the person's item where
  // the official ids give none. It links the item only; dates still come from the ids' items.
  const wikidataPersonsDoc = loadWikidataPersons();
  let withCrosswalkQid = 0;
  // Facts of the linked Wikidata items (data/facts/wikidata-person-facts.json: sex or gender, the
  // Dictionary of Irish Biography id, official ids, and the id check: redirects followed here,
  // deleted and not-human items read as giving nothing), the registers' own gender values
  // (official-gender.json) and the rules of law and print (gender-rules.json). None of these is
  // under data/elections/, so refreshing them never re-stamps person ids. (scripts/lib/person-gender.mjs)
  const wikidataFacts = readJson('data/facts/wikidata-person-facts.json', { items: {} });
  const officialGender = readJson('data/facts/official-gender.json', {});
  const genderRules = readJson('data/facts/gender-rules.json', {});
  let redirectsFollowed = 0;
  let withDib = 0;
  /** @type {Record<string, number>} */
  const genderBySource = {};
  /** @type {{ id: string, name: string, values: string[], sources: string[] }[]} */
  const genderConflicts = [];
  /** @type {{ id: string, name: string, reasons: string[] }[]} */
  const genderHeldBack = [];
  /** @type {{ id: string, name: string, qid: string, reason: string }[]} */
  const suspiciousItems = [];
  // Dates from published reference works (Boylan's Dictionary of Irish Biography), cited by
  // page, for people neither History of Parliament nor Wikidata dates.
  const referenceDates = readJson('data/elections/persons/reference-dates.json', { sources: {}, people: {} });
  const referenceDate = (/** @type {string} */ personId, /** @type {string} */ field) => {
    const r = referenceDates.people?.[personId];
    const work = r && referenceDates.sources?.[r.source];
    if (!r?.[field] || !work) return null;
    const page = String(r.pages?.[field] || r.page || '');
    // a journal article's work names its DOI (the journal-person-facts import); an online work
    // without pages (History of Parliament's biographies) names the entry and its address instead
    const at = page ? (/[-–]/.test(page) ? `pp. ${page.replace('-', '–')}` : `p. ${page}`) : [r.entry, r.url].filter(Boolean).join(', ');
    const edition = [work.edition, work.year].filter(Boolean).join(', ');
    const book = `${work.title}${edition ? ` (${edition})` : ''}${at ? `, ${at}` : ''}${work.doi ? `, doi:${work.doi}` : ''}`;
    // Elliott & Flackes dates are added only where a second source gives the same date
    // (checkedAgainst); where the book is wrong (bookGives), the second sources are the
    // citation and the book's reading is named beside them.
    const checked = (r.checkedAgainst?.[field] || []).map((/** @type {{ title: string }} */ c) => c.title);
    const cited = r.bookGives?.[field]
      ? `${checked.join('; ')} (${book}, gives ${r.bookGives[field]})`
      : [book, ...checked].join('; ');
    // A date the owner settled against History of Parliament (hopGives, with preferOver) is shown in
    // place of HoP's, and HoP's reading is named beside it (Duigenan: HoP "?1737", owner 12 Dec 2026).
    const overHop = Boolean(r.preferOver?.[field] && r.hopGives?.[field]);
    const source = overHop ? `${cited} (History of Parliament gives ${r.hopGives[field]})` : cited;
    // A date the sources give only roughly (approx: Jackie Cahill's "c. 1963") is shown with "c.";
    // an approx that names a year is the last year of a span (Anne Rabbitte's "c. 1970–73").
    const approxTo = /^\d{4}$/.test(String(r.approx?.[field] ?? '')) ? String(r.approx[field]) : undefined;
    return { value: r[field], preferred: Boolean(r.preferOver?.[field]), overHop, approx: Boolean(r.approx?.[field]), approxTo, source };
  };
  const officialProfiles = (/** @type {Set<string>} */ ids, /** @type {string} */ personId) => {
    const out = [];
    const seen = new Set();
    const qids = new Set();
    for (const id of [...ids].sort()) {
      const [system, value] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
      // A Wikidata item held directly (system "wikidata") is the person's item, linked once below.
      if (system === 'wikidata') {
        qids.add(value);
        continue;
      }
      const source = officialDoc.sources?.[system];
      if (source?.personUrl && !seen.has(id)) {
        seen.add(id);
        out.push({ source: source.publisher, label: source.title, url: source.personUrl.replace('{id}', encodeURIComponent(value)), licence: source.licence });
      }
      if (crosswalkDoc.ids?.[id]) qids.add(crosswalkDoc.ids[id]);
    }
    // One Wikidata item, or none: two would mean the record holds two people's ids.
    // (or, when the ids give none, the Wikidata crosswalk's item, without its dates).
    const { qid: heldQid, fromCrosswalk } = personWikidata(qids, wikidataPersonsDoc, personId);
    if (fromCrosswalk) withCrosswalkQid += 1;
    // An item Wikidata has merged into another is linked as the item it became.
    const qid = resolveQid(heldQid, wikidataFacts);
    if (qid && qid !== heldQid) redirectsFollowed += 1;
    if (qid) out.push({ source: 'Wikidata', label: 'Wikidata', url: `https://www.wikidata.org/wiki/${qid}`, licence: 'CC0 1.0' });
    // The person's entry in the Dictionary of Irish Biography, as the item names it (P6829).
    const factsQid = usableQid(heldQid, wikidataFacts);
    const dib = dibProfiles(factsQid, wikidataFacts).map(({ doi, ...profile }) => profile);
    if (dib.length) withDib += 1;
    out.push(...dib);
    return { profiles: out, qid, heldQid, factsQid, life: heldQid && !fromCrosswalk ? crosswalkDoc.people?.[heldQid] || null : null };
  };
  // Offices held and family relations from the same reference work, cited by page
  // (scripts/lib/reference-person-facts.mjs). Seats Civgraph's election results show are
  // not in the files; a Commons seat gives way to History of Parliament's seat list.
  // Formal names official notices print where Civgraph shows a familiar or shorter one ("John
  // Beattie" for Jack Beattie), each cited (scripts/ingest/gazette-spn/build_reference_names.py). Listed on
  // the record and searched as knownAliases; the display name is not changed. A familiar name a
  // newspaper prints (Harry McKnight) is listed as another name only (person-reference-names.mjs).
  const referenceNamesDoc = readJson('data/elections/persons/reference-names.json', { sources: {}, people: {} });
  const referenceOfficeDoc = readJson('data/elections/persons/reference-offices.json', { people: {} });
  const referenceRelationDoc = readJson('data/elections/persons/reference-relations.json', { people: {} });
  // Occupations as a reference work gives them (How Ireland Voted 2020, Appendix B), each cited.
  const referenceOccupationDoc = readJson('data/elections/persons/reference-occupations.json', { people: {} });
  let withOccupation = 0;
  const relativeLookup = (/** @type {string} */ id) => {
    const other = byId.get(id);
    return other ? { title: other.title, slug: other.slug } : null;
  };
  const missingRelatives = new Set();
  let withOffices = 0;
  let withRelatives = 0;
  let withNotes = 0;
  // Portraits from Wikimedia Commons (data/portraits/person-portraits.json, fetched by
  // scripts/ingest/wikipedia/fetch-person-portraits.mjs): the stored copy and its credit, for a
  // person whose item is still the record's; a living person's only while PORTRAITS.showLiving.
  const portraitsDoc = readJson('data/portraits/person-portraits.json', { persons: {} });
  const portraitOptions = { showLiving: PORTRAITS.showLiving, pageWidth: PORTRAITS.widths.page, listWidth: PORTRAITS.widths.list };
  let withPortrait = 0;
  // The references Wikidata gives for those dates (scripts/ingest/facts/fetch-wikidata-life-references.mjs, data/facts/: not a person-registry input):
  // a date is cited to the work Wikidata names ("Dictionary of Irish Biography (via Wikidata)"), or
  // said to be imported from Wikipedia, or to have no reference (owner, 28 Nov 2026).
  const lifeReferencesDoc = readJson('data/facts/wikidata-life-references.json', { labels: {}, people: {} });
  const lifeCitationCounts = { works: 0, imported: 0, unreferenced: 0, plain: 0 };
  const wikidataLifeSource = (/** @type {string | null | undefined} */ qid, /** @type {string} */ field, /** @type {string | null | undefined} */ enwiki) => {
    const statement = qid ? lifeReferencesDoc.people?.[qid]?.[field] : null;
    if (!qid || !statement) {
      lifeCitationCounts.plain += 1;
      return { [`${field}Source`]: 'Wikidata' };
    }
    // An import from English Wikipedia links the article the item names.
    const references = (statement.references || []).map((/** @type {{ importedFrom?: string, url?: string }} */ ref) => (ref.importedFrom === 'Q328' && !ref.url && enwiki ? { ...ref, url: wikiUrl(enwiki) || undefined } : ref));
    const citation = /** @type {import('@civgraph/core/life-dates.mjs').LifeDateCitation} */ (wikidataLifeCitation({ references }, lifeReferencesDoc.labels || {}, `https://www.wikidata.org/wiki/${qid}#${field === 'born' ? 'P569' : 'P570'}`));
    if (citation.works?.length) lifeCitationCounts.works += 1;
    else if (citation.importedFrom) lifeCitationCounts.imported += 1;
    else lifeCitationCounts.unreferenced += 1;
    return { [`${field}Source`]: lifeCitationText(citation), [`${field}Citation`]: citation };
  };
  const lifeDate = (/** @type {unknown[]} */ hop, /** @type {{ life: Record<string, string> | null, qid?: string | null }} */ official, /** @type {{ value: unknown, preferred: boolean, overHop?: boolean, approx?: boolean, approxTo?: string | undefined, source: string } | null} */ reference, /** @type {string} */ field) => {
    // History of Parliament's date stands, unless a reference date settled against it replaces it.
    if (hop.length && !reference?.overHop) return {};
    const wikidata = official.life?.[field];
    if (reference && (reference.preferred || !wikidata)) return { [field]: reference.value, [`${field}Source`]: reference.source, ...(reference.approx ? { [`${field}Approx`]: true } : {}), ...(reference.approxTo ? { [`${field}ApproxTo`]: reference.approxTo } : {}) };
    // wikidata was read from official.life; a date given there with its own source keeps it.
    if (!wikidata) return {};
    const own = /** @type {Record<string, string>} */ (official.life)[`${field}Source`];
    return { [field]: wikidata, ...(own ? { [`${field}Source`]: own } : wikidataLifeSource(official.qid, field, /** @type {Record<string, string>} */ (official.life)['enwiki'])) };
  };
  // A registered non-candidate's dates are Wikidata's unless the register names another source.
  const registeredLifeSource = (/** @type {{ source?: string | null, qid?: string | null }} */ life, /** @type {string} */ field) => (
    !life.source || life.source === 'Wikidata' ? wikidataLifeSource(life.qid, field, null) : { [`${field}Source`]: life.source });
  let withOfficial = 0;
  // A citation as the person page shows it: the work and page, and the link where there is one.
  const shortCitation = (/** @type {{ title?: string, url?: string | null, page?: string | number | null, readerNote?: string }} */ c) => compactObject({ title: c.title, url: c.url || undefined, page: c.page || undefined, note: c.readerNote || undefined });
  const personOffices = (/** @type {string | number} */ personId) => (factsIndex.tenuresByPerson.get(String(personId)) || []).map((t) => {
    // an office or institution the model lacks: every field reads as missing (and an office with no
    // institution finds none)
    const office = factsIndex.officeById.get(t.officeId) || /** @type {Partial<import('../../lib/facts-model.mjs').Office>} */ ({});
    const institution = factsIndex.institutionById.get(/** @type {string} */ (office.institution)) || /** @type {Partial<import('../../lib/facts-model.mjs').Institution>} */ ({});
    return compactObject({
      officeSlug: t.officeId,
      office: tenureTitle(office.name || t.officeId, t),
      institution: institution.name,
      start: t.start, end: t.end,
      held: formatSpan(t.start, t.end, { startBy: t.startBy, stillInPostOn: t.stillInPostOn }),
      startBy: t.startBy || undefined,
      stillInPostOn: t.stillInPostOn || undefined,
      began: t.began || undefined, ended: t.ended || undefined,
      contestKey: t.contest || undefined,
      note: t.note || undefined,
      citations: (t.citations || []).map(shortCitation)
    });
  });
  // Peerages, knighthoods, the Privy Council, lieutenancies and seats in appointed or indirectly
  // chosen bodies (data/elections/persons/honours.json), dated and cited.
  const personHonours = (/** @type {string | number} */ personId) => (factsIndex.honoursByPerson.get(String(personId)) || []).map((h) => compactObject({
    kind: h.kind,
    title: h.title,
    body: h.body || undefined,
    start: h.start, end: h.end,
    held: formatSpan(h.start, h.end, { startBy: h.startBy }),
    ended: h.ended || undefined,
    note: h.note || undefined,
    citations: (h.citations || []).map(shortCitation)
  }));
  // Each interval of a person's affiliation, and the candidacies inside it that carry another
  // party's label: the two are shown side by side, never reconciled by overwriting one.
  const personAffiliations = (/** @type {{ id: string | number, elections?: { key?: string, title?: string, date?: string, party?: string }[] }} */ person) => (factsIndex.affiliationsByPerson.get(String(person.id)) || []).map((a) => {
    const slug = a.partyId ? partySlugOf(a.partyId) : null;
    const inside = (/** @type {{ date?: string }} */ row) => {
      const d = String(row.date || '');
      return d && (!a.start || d >= a.start) && (!a.end || d < a.end);
    };
    const otherLabels = a.kind === 'party' && slug ? normalizeArray(person.elections).filter((row) => inside(row) && row.party && row.party !== NO_LABEL
      && partyNames[normalizeName(row.party)] && partyNames[normalizeName(row.party)] !== slug).map((row) => compactObject({ key: row.key, title: row.title, date: row.date, label: row.party })) : [];
    return compactObject({
      kind: a.kind,
      party: a.partyId ? partyTitleOf(a.partyId) : a.label,
      partySlug: slug || undefined,
      start: a.start, end: a.end,
      startEvent: a.startEvent || undefined, endEvent: a.endEvent || undefined,
      span: formatSpan(a.start, a.end),
      otherLabels: otherLabels.length ? otherLabels : undefined,
      citations: (a.citations || []).map(shortCitation)
    });
  });
  /**
   * The person's gender from every source that names it, with the sources (person-gender.mjs);
   * nothing when they disagree (listed for the owner) or there are none. A record whose career is
   * implausibly long is probably several people, so the law and the printed titles, which speak
   * of one candidacy, are not carried to it.
   * @param {{ id: string | number, name?: string, title?: string, officialIds?: Set<string>, genderRows?: import('../../lib/person-gender.mjs').Candidacy[] }} person
   * @param {{ factsQid?: string | null }} official
   * @param {boolean} implausible
   */
  const personGender = (person, official, implausible) => {
    const ids = (/** @type {string} */ system) => [...(person.officialIds || [])].filter((id) => id.startsWith(`${system}:`)).map((id) => id.slice(system.length + 1));
    const item = official.factsQid ? wikidataFacts.items?.[official.factsQid] || {} : {};
    const rows = person.genderRows || [];
    const printed = implausible ? { evidence: [], heldBack: [] } : printedTitleGender(rows, genderRules);
    const evidence = [
      ...wikidataGender(official.factsQid || null, wikidataFacts),
      ...ukParliamentGender([...ids('ukparliament'), ...(item.ukparliament || [])], officialGender),
      ...niAssemblyGender([...ids('niassembly'), ...(item.niassembly || [])], officialGender, genderRules),
      ...democracyClubGender([...ids('democracyclub'), ...(item.democracyclub || [])], officialGender),
      ...officialResultsGender(rows),
      ...printed.evidence,
      ...(implausible ? [] : statuteGender(rows, genderRules)),
    ];
    const resolution = resolveGender(evidence, printed.heldBack);
    const name = String(person.name || person.title || '');
    if (resolution.conflict) genderConflicts.push({ id: String(person.id), name, values: resolution.conflict, sources: evidence.map((e) => `${e.value}: ${e.citation}`) });
    if (resolution.heldBack.length) genderHeldBack.push({ id: String(person.id), name, reasons: resolution.heldBack });
    if (resolution.value) for (const kind of new Set(evidence.map((e) => e.kind))) genderBySource[kind] = (genderBySource[kind] || 0) + 1;
    return genderFields(resolution);
  };
  const details = Object.fromEntries([...byId.values()].map(({ sourceKeys, officialIds, registeredLife, genderRows, ...person }) => {
    const official = officialProfiles(officialIds, person.id);
    if (official.heldQid && !official.factsQid) {
      suspiciousItems.push({ id: String(person.id), name: String(person.name || ''), qid: official.heldQid, reason: wikidataFacts.missing?.[official.heldQid] ? 'deleted on Wikidata' : 'not an instance of human on Wikidata' });
    }
    if (official.profiles.length) withOfficial += 1;
    /** @type {{ page: HopPage, strong: boolean }[]} */
    const reached = [];
    for (const key of sourceKeys) {
      for (const r of hopPages.get(key) || []) {
        const seen = reached.find((x) => x.page.url === r.page.url);
        if (!seen) reached.push({ ...r });
        else if (r.strong) seen.strong = true;
      }
    }
    const strong = reached.filter((r) => r.strong);
    const hop = (strong.length ? strong : reached).map((r) => r.page);
    hop.sort((a, b) => /** @type {string} */ (a.volume).localeCompare(/** @type {string} */ (b.volume)));   // every HoP page names its volume
    // Pages for two different members on one record (Mervyn Archdall, father and son) mean
    // the record is several people; neither biography, nor its dates, is this record's.
    if (new Set(hop.map((p) => p.member)).size > 1) { severalMembers += 1; hop.length = 0; }
    if (hop.length) withHop += 1;
    const parties = mapToSortedArray(person.parties);
    const constituencies = mapToSortedArray(person.constituencies);
    const genders = mapToSortedArray(person.genders);
    const names = [...person.names.values()].sort((a, b) => b.count - a.count);
    // Largest gap between consecutive candidacy years, which is what makes a span
    // implausible rather than merely long: a 60-year career is possible, a 60-year gap
    // in the middle of one is not.
    const years = [...new Set((person.elections || [])
      .map((/** @type {{ year?: unknown }} */ e) => Number(e.year)).filter((/** @type {number} */ y) => Number.isFinite(y) && y > 0))].sort((a, b) => a - b);
    let careerGapYears = 0;
    for (let i = 1; i < years.length; i += 1) {
      careerGapYears = Math.max(careerGapYears, years[i] - years[i - 1]);
    }
    const officesHeld = referenceOffices(referenceOfficeDoc, person.id, { hasHop: hop.length > 0 });
    const offices = personOffices(person.id);
    const affiliationTimeline = personAffiliations(person);
    const honours = personHonours(person.id);
    const relatives = referenceRelatives(referenceRelationDoc, person.id, relativeLookup, missingRelatives);
    const occupations = referenceOccupations(referenceOccupationDoc, person.id);
    if (occupations.length) withOccupation += 1;
    const gender = personGender({ ...person, officialIds, genderRows }, official, careerGapYears >= 40);
    // A note the crosswalk holds on this person (who the record is, why a date differs), shown
    // on the person's page only.
    const notes = personNotes(wikidataPersonsDoc, person.id);
    if (notes.length) withNotes += 1;
    if (officesHeld.length) withOffices += 1;
    if (relatives.length) withRelatives += 1;
    const detail = {
      ...person,
      parties,
      constituencies,
      genders,
      bodies: mapToSortedArray(person.bodies).map((row) => row.name),
      names,
      nameCount: names.length,
      // Distinct NAMES, not distinct name records. The name layer keys on name_id, so one
      // person can hold two ids carrying the same spelling, and listing those produced
      // "Eamon de Valera, also stood as Eamon de Valera" on 14 records.
      alsoStoodAs: [...new Set(names.slice(1).map((n) => n.name))]
        .filter((n) => n && n !== person.name),
      gender: null,
      // An implausible career is almost certainly several people under one name.
      //
      // audit_person_ids flags 163 of these. "Austin Stack" carries candidacies from 1918
      // and 2024, a 97-year gap; nobody stood in both. They cannot be split mechanically:
      // the candidacy ids on these rows are ROW INDICES -- '1', '8', '2', each carrying
      // many different names -- so there is nothing to attach the two halves to, and a
      // split would leave both unresolvable by anything but the shared name.
      //
      // What can be fixed is the claim. The record no longer presents a 106-year career as
      // a fact; it says the span is implausible and why. A visible doubt beats a confident
      // wrong answer, which is the same reason the registry flags the opposite case
      // needsReview rather than merging on a name.
      ...(careerGapYears >= 40 ? {
        spanImplausible: true,
        careerGapYears,
        reviewNote: `Candidacies ${careerGapYears} years apart are recorded under this name. `
          + 'That is longer than a career, so this is probably more than one person; the '
          + 'records cannot be separated automatically because the source rows carry no '
          + 'usable person identifier.',
      } : {}),
      subtitle: person.nonCandidate
        ? compactJoin([offices[0]?.office, offices[0]?.held])
        : compactJoin([parties[0]?.name, formatYearRange(person.firstYear, person.lastYear), `${person.totals.stood} contests`]),
      interactiveUrl: person.elections[0]?.interactiveUrl || null,
      ...(hop.length ? {
        historyOfParliament: hop.map(({ born, died, member, seats, ...page }) => page),
        // The seats he held and when, as HoP gives them; both volumes list the same seats,
        // so each seat and span is kept once, with the page it came from.
        seatsHeld: (() => {
          const seen = new Map();
          for (const page of hop) {
            for (const seat of page.seats || []) {
              const { key, ...shown } = seat;
              if (!seen.has(key)) seen.set(key, { ...shown, source: page.url });
            }
          }
          return [...seen.values()];
        })(),
        born: hop.map((p) => p.born).reduce(preciser, null),
        died: hop.map((p) => p.died).reduce(preciser, null),
      } : {}),
      ...(official.profiles.length ? { officialProfiles: official.profiles } : {}),
      ...(official.qid ? { wikidata: official.qid } : {}),
      // Dates from Wikidata where History of Parliament gives none, and from a reference work
      // where neither does.
      // (A reference date marked preferOver, which a second source confirms, wins over Wikidata.)
      ...lifeDate(hop, official, referenceDate(person.id, 'born'), 'born'),
      ...lifeDate(hop, official, referenceDate(person.id, 'died'), 'died'),
      ...(officesHeld.length ? { officesHeld } : {}),
      ...(offices.length ? { offices } : {}),
      ...(affiliationTimeline.length ? { affiliationTimeline } : {}),
      ...(honours.length ? { honours } : {}),
      // A registered non-candidate's dates, from Wikidata, where nothing above gives them.
      // (A reference date the second sources confirm and that is preferred stays.)
      ...(registeredLife?.born && !hop.length && !official.life?.born && !referenceDate(person.id, 'born')?.preferred ? { born: registeredLife.born, ...registeredLifeSource(registeredLife, 'born') } : {}),
      ...(registeredLife?.died && !hop.length && !official.life?.died && !referenceDate(person.id, 'died')?.preferred ? { died: registeredLife.died, ...registeredLifeSource(registeredLife, 'died') } : {}),
      ...(relatives.length ? { relatives } : {}),
      ...(occupations.length ? { occupations } : {}),
      ...personReferenceNames(referenceNamesDoc.people?.[person.id]),
      ...(notes.length ? { notes } : {}),
      ...gender,
    };
    const portrait = recordPortrait(portraitsDoc.persons?.[String(person.id)], detail, portraitOptions);
    if (portrait) withPortrait += 1;
    return [detail.slug, portrait ? { ...detail, portrait } : detail];
  }));
  console.log(`- persons: ${withOfficial} record(s) link to an official or Wikidata record of the person`
    + ` (${withCrosswalkQid} through the Wikidata crosswalk)`);
  console.log(`- persons: ${withOffices} record(s) list offices and ${withRelatives} list relatives from a reference work`);
  console.log(`- persons: ${withNotes} record(s) carry a note of their own (identity or dates)`);
  console.log(`- persons: ${withOccupation} record(s) give an occupation from a reference work`);
  console.log(`- persons: ${withPortrait} record(s) carry a portrait${PORTRAITS.showLiving ? '' : ' (living persons not shown: PORTRAITS.showLiving is off)'}`);
  console.log(`- persons: Wikidata dates cited: ${lifeCitationCounts.works} to a work or URL Wikidata names, ${lifeCitationCounts.imported} imported from a Wikimedia project only, ${lifeCitationCounts.unreferenced} with no reference, ${lifeCitationCounts.plain} with no statement on file`);
  const withGender = Object.values(details).filter((d) => d.gender).length;
  console.log(`- persons: gender on ${withGender} record(s) (by source: ${Object.entries(genderBySource).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')}); `
    + `${genderConflicts.length} left without because their sources disagree, ${genderHeldBack.length} printed title(s) held back for checking`);
  console.log(`- persons: ${withDib} record(s) link their Dictionary of Irish Biography entry; ${redirectsFollowed} Wikidata redirect(s) followed; ${suspiciousItems.length} record(s) linked to an item that is deleted or not a person`);
  // For the owner, never published: tmp/ is not part of the site.
  mkdirSync(path.join(ROOT, 'tmp', 'reviews'), { recursive: true });
  // Keeps the last stamp while the review is unchanged (wave 45, item 5: no output takes a new stamp
  // from the clock alone).
  const genderReviewFile = path.join(ROOT, 'tmp', 'reviews', 'person-gender-review.json');
  const genderReview = { conflicts: genderConflicts, heldBack: genderHeldBack, suspiciousItems };
  /** @type {{ generatedAt?: string } | null} */
  let previousGenderReview = null;
  try { previousGenderReview = existsSync(genderReviewFile) ? JSON.parse(readFileSync(genderReviewFile, 'utf8')) : null; } catch { previousGenderReview = null; }
  const genderReviewStamp = previousGenderReview?.generatedAt
    && JSON.stringify({ ...previousGenderReview, generatedAt: null }) === JSON.stringify({ generatedAt: null, ...genderReview })
    ? previousGenderReview.generatedAt : GENERATED_AT;
  writeFileSync(genderReviewFile, `${JSON.stringify({ generatedAt: genderReviewStamp, ...genderReview }, null, 1)}\n`);
  const staleReferenceIds = [...new Set([...Object.keys(referenceOfficeDoc.people || {}), ...Object.keys(referenceRelationDoc.people || {}), ...missingRelatives])]
    .filter((id) => !byId.has(id));
  if (staleReferenceIds.length) {
    console.log(`- persons: WARNING ${staleReferenceIds.length} id(s) in reference-offices/relations.json are not in the person index (merged or renumbered?): ${staleReferenceIds.join(', ')}`);
  }
  if (hopPages.size) {
    console.log(`- persons: ${withHop} record(s) cite their History of Parliament biography; `
      + `${severalMembers} left without, because pages for more than one member reach them`);
  }

  const items = Object.values(details).map((person) => compactObject({
    ...person,
    relatedElectionCount: person.elections.length
  })).sort((a, b) => (b['totals'].elected - a['totals'].elected) || (b['totals'].stood - a['totals'].stood) || a['title'].localeCompare(b['title']));

  if (referendumsSkipped) {
    console.log(`- persons: skipped ${referendumsSkipped} referendum(s); their options are not people`);
  }
  if (notPeople.size) {
    const total = [...notPeople.values()].reduce((sum, n) => sum + n, 0);
    const names = [...notPeople.entries()].sort((a, b) => b[1] - a[1])
      .map(([name, n]) => `${name} (${n})`).join(', ');
    console.log(`- persons: skipped ${total} candidacy row(s) whose name is not a person: ${names}`);
  }
  return { persons: items, personDetails: details };
}
