#!/usr/bin/env node
/**
 * Office pages for Browse: data/browse/offices.json (the list) and
 * data/browse/details/offices/<office id>.json (one page per office: who held it, when, how the
 * tenure began and ended, each cited). Browse (site/browse/person.js) renders them at /browse/offices/<id>.
 *
 * Built from the facts model (docs/facts-model.md): data/offices/offices.json and
 * data/offices/tenures/*.json, with the people from data/browse/persons.json and the parties
 * from data/browse/parties.json. Only offices someone is recorded as holding get a page.
 * Run after scripts/build/build-browse-indexes.mjs (npm run records:build does; the output is in the
 * records build's Browse tree, loaded into D1 as office_cards).
 *
 *   node scripts/build/build-office-pages.mjs [--check]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { TENURE_ROLES, browsePartySlugResolver, formatSpan, indexFactsModel, loadFactsModel } from '../lib/facts-model.mjs';
import { BROWSE_DIR } from '@civgraph/loader/paths.mjs';
import { renamesOfOffice, sameSeeOffices } from '@civgraph/registries/offices.mjs';

const ROOT = process.cwd();
// The Browse tree the records build writes (tmp/records/browse; CIVGRAPH_BUILD_DIR=legacy for data/browse).
const BROWSE = BROWSE_DIR;
const OUT_DIR = path.join(BROWSE, 'details', 'offices');
const CHECK = process.argv.includes('--check');
/** @typedef {import('@civgraph/types').Institution} Institution */
/**
 * @param {string} rel
 * @param {unknown} fallback
 */
const readJson = (rel, fallback) => {
  const full = path.isAbsolute(rel) ? rel : path.join(ROOT, rel);
  return existsSync(full) ? JSON.parse(readFileSync(full, 'utf8')) : fallback;
};
const compact = (/** @type {Record<string, unknown>} */ object) => Object.fromEntries(Object.entries(object).filter(([, v]) => v !== undefined && v !== null && v !== ''
  && !(Array.isArray(v) && !v.length)));

/** @type {Record<string, string>} */
const KIND_LABELS = {
  'head-of-government': 'Head of government', 'deputy-head-of-government': 'Deputy head of government', 'head-of-state': 'Head of state',
  minister: 'Minister', 'minister-of-state': 'Minister of state', 'junior-minister': 'Junior minister', 'secretary-of-state': 'Secretary of state',
  'chief-whip': 'Chief whip', 'leader-of-house': 'Leader of the house', speaker: 'Speaker', 'deputy-speaker': 'Deputy speaker',
  'presiding-officer': 'Presiding officer', 'law-officer': 'Law officer', chair: 'Chair', 'civil-service-head': 'Head of the civil service',
  commissioner: 'Commissioner', mayor: 'Mayor', 'deputy-mayor': 'Deputy mayor', 'council-chair': 'Council chair', 'council-vice-chair': 'Council vice-chair',
  'council-committee': 'Council committee', 'council-chief-executive': 'Council chief executive', 'county-lieutenant': 'Lieutenant of a county', 'high-sheriff': 'High sheriff',
  councillor: 'Council seat', 'party-leader': 'Party leader', 'party-deputy-leader': 'Party deputy leader', 'party-president': 'Party president',
  'party-vice-president': 'Party vice-president', 'party-chair': 'Party chair', 'party-vice-chair': 'Party vice-chair',
  'party-general-secretary': 'Party general secretary', 'party-chief-whip': 'Party chief whip', 'party-secretary': 'Party secretary',
  'party-group-leader': 'Leader of a party group', 'nominated-member': 'Nominated member',
  member: 'Member', 'chief-secretary': 'Chief secretary', 'opposition-spokesperson': 'Opposition spokesperson',
  viceroy: 'Viceroy', judge: 'Judge', official: 'Office of state', 'department-head': 'Head of a department',
  'chief-executive': 'Chief executive', 'church-leader': 'Church leader', 'party-officer': 'Party officer',
};
/** @type {Record<string, string>} an official by the body he served */
const OFFICERS_OF = { council: 'Council officer', 'board-of-guardians': 'Officer of a board of guardians' };
/** @type {Record<string, string>} */
const JURISDICTIONS = { 'northern-ireland': 'Northern Ireland', ireland: 'Ireland', 'united-kingdom': 'United Kingdom', europe: 'Europe' };
/** @type {Record<string, string>} */
const BEGAN = { elected: 'elected', appointed: 'appointed', 'co-opted': 'co-opted', acting: 'acting', 'by-succession': 'by succession' };
/** @type {Record<string, string>} */
const ENDED = { resigned: 'resigned', dismissed: 'dismissed', died: 'died in office', 'term-ended': 'term ended', defeated: 'defeated', 'office-abolished': 'office abolished' };

function main() {
  const model = loadFactsModel(ROOT);
  const index = indexFactsModel(model);
  const personsManifest = readJson(path.join(BROWSE, 'persons.json'), { shards: [] });
  const persons = new Map();
  for (const shard of personsManifest.shards || []) {
    for (const p of readJson(path.join(BROWSE, 'person-shards', shard.name), { items: [] }).items || []) persons.set(String(p.id), p);
  }
  const parties = readJson(path.join(BROWSE, 'parties.json'), { items: [] }).items || [];
  const partyNames = readJson(path.join(BROWSE, 'party-names.json'), { items: {} }).items || {};
  const registry = readJson('data/elections/parties/party_registry.json', { entities: [] }).entities || [];
  const slugOfParty = browsePartySlugResolver(registry, partyNames, new Set(parties.map((/** @type {{ slug: string }} */ p) => p.slug)));
  const partyTitle = (/** @type {string} */ slug) => parties.find((/** @type {{ slug: string, title?: string }} */ p) => p.slug === slug)?.title;

  const items = [];
  const details = [];
  let missingPeople = 0;
  // the offices that get a page: a rename links to the title before or after only where it has one
  const withPage = new Set(model.offices.filter((o) => (index.tenuresByOffice.get(o.id) || []).length).map((o) => o.id));
  // a body the state dissolved has one page at least: an office no one is recorded in, where none of its offices has a holder
  /** @type {Map<string, string>} */
  const dissolutionPage = new Map();
  for (const office of model.offices) {
    if (index.institutionById.get(office.institution)?.dissolutions && !model.offices.some((o) => o.institution === office.institution && withPage.has(o.id))
      && !dissolutionPage.has(office.institution)) dissolutionPage.set(office.institution, office.id);
  }
  for (const id of dissolutionPage.values()) withPage.add(id);
  const renamesDoc = { renames: model.officesDoc.renames || [] };
  const seesDoc = { sees: model.officesDoc.sees || [], offices: model.offices };
  for (const office of model.offices) {
    const tenures = index.tenuresByOffice.get(office.id) || [];
    if (!withPage.has(office.id)) continue;
    const institution = index.institutionById.get(office.institution) || /** @type {Partial<Institution>} */ ({});
    const partyId = office.partyId || institution.partyId;
    const partySlug = partyId ? slugOfParty(partyId) : null;
    const holders = tenures.map((t) => {
      const p = persons.get(String(t.personId));
      if (!p) missingPeople += 1;
      return compact({
        personSlug: p?.slug, name: p?.title || p?.name || `person ${t.personId}`, role: t.role ? TENURE_ROLES[t.role] : undefined,
        start: t.start, startBy: t.startBy, end: t.end,
        // the two halves of `held` where the source gives no start or no end, for the page's From and To columns
        inPostBy: t.start ? undefined : formatSpan(null, null, { startBy: t.startBy }), stillInPost: t.end ? undefined : formatSpan(null, null, { stillInPostOn: t.stillInPostOn }), held: formatSpan(t.start, t.end, { startBy: t.startBy, stillInPostOn: t.stillInPostOn }),
        // a null began or ended reads BEGAN['null'] or ENDED['null'], which is undefined, and compact() drops it
        began: BEGAN[/** @type {string} */ (t.began)], ended: ENDED[/** @type {string} */ (t.ended)], contestKey: t.contest, note: t.note,
        sharedWith: t.sharedWith?.map((id) => ({ personSlug: persons.get(id)?.slug, name: persons.get(id)?.title || persons.get(id)?.name || `person ${id}` })),
        citations: (t.citations || []).map((c) => compact({ title: c.title, url: c.url, note: c.readerNote })),
      });
    });
    const years = tenures.flatMap((t) => [t.start || t.startBy, t.end || t.stillInPostOn]).filter(Boolean).map((d) => Number(String(d).slice(0, 4)));
    const firstYear = years.length ? Math.min(...years) : null;
    const lastYear = years.length ? Math.max(...years) : null;
    const base = compact({
      id: `office:${office.id}`,
      slug: office.id,
      type: 'office',
      title: office.name,
      subtitle: [institution.name, holders.length ? `${holders.length} holder record${holders.length === 1 ? '' : 's'}` : null, firstYear ? (firstYear === lastYear ? `${firstYear}` : `${firstYear}–${lastYear}`) : null].filter(Boolean).join(' / '),
      institution: institution.name,
      // a council's committees wait behind a button of the offices list (site/browse/lists.js)
      councilCommittee: office.kind === 'council-committee' || undefined,
      jurisdiction: JURISDICTIONS[office.jurisdiction] || office.jurisdiction,
      // a town clerk is an official of a council, not of the state, and a clerk of a union one of its guardians
      kind: (office.kind === 'official' && OFFICERS_OF[String(institution.kind)]) || KIND_LABELS[office.kind] || office.kind,
      party: partySlug ? partyTitle(partySlug) : undefined,
      partySlug: partySlug || undefined,
      holderCount: holders.length || undefined,
      firstYear, lastYear,
      browseUrl: `/browse/offices/${encodeURIComponent(office.id)}`,
    });
    items.push(base);
    details.push(compact({
      ...base,
      nameHistory: office.nameHistory,
      // the department renames that join this title to the one before and after it, oldest first
      renames: renamesOfOffice(renamesDoc, office.id).map((r) => compact({
        relation: r.relation, name: r.name, officeSlug: r.office && withPage.has(r.office) ? r.office : undefined, date: r.date,
        citations: r.rename.citations.map((c) => compact({ title: c.title, url: c.url })),
      })),
      // the bishops of the same see in the other church, those with a page
      sameSee: sameSeeOffices(seesDoc, office.id).filter((o) => withPage.has(o.id)).map((o) => ({ name: o.name, officeSlug: o.id })),
      // when the state dissolved the body and who took its place, on every office of it but its committees
      dissolutions: office.kind === 'council-committee' ? undefined : (institution.dissolutions || []).map((d) => compact({
        dissolved: d.dissolved, until: d.restored || d.abolished, abolished: d.abolished ? true : undefined, replacedBy: d.replacedBy,
        commissioners: (d.commissioners || []).map((c) => compact({ name: c.name, personSlug: c.personId ? persons.get(c.personId)?.slug : undefined })),
        citations: d.citations.map((c) => compact({ title: c.title, url: c.url })),
      })),
      note: office.note,
      existed: formatSpan(office.start, office.end) || undefined,
      holders,
      sources: [...new Map(tenures.flatMap((t) => t.citations || []).map((c) => [c.title.replace(/, p\. \d+.*$/, ''), { title: c.title.replace(/, p\. \d+.*$/, ''), url: c.url || undefined }])).values()].map(compact),
    }));
  }
  // every item's title is its office's name, a string
  items.sort((a, b) => /** @type {string} */ (a['title']).localeCompare(/** @type {string} */ (b['title'])));
  if (!CHECK) {
    if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(path.join(BROWSE, 'offices.json'), JSON.stringify({ schemaVersion: 1, total: items.length, items }));
    for (const d of details) writeFileSync(path.join(OUT_DIR, `${d['slug']}.json`), JSON.stringify({ schemaVersion: 1, item: d }));
  }
  console.log(`${CHECK ? 'would write' : 'wrote'} ${items.length} office pages -> data/browse/offices.json, details/offices/`
    + (missingPeople ? ` (WARNING: ${missingPeople} tenure(s) name a person missing from the persons index)` : ''));
}

main();
