/**
 * Browse's entity pages and their "what links here" (Browse review phases 2 and 3, owner-approved
 * 28 Nov 2026), built from the tables the ingests before it wrote:
 *
 *   browse_entities  one row a constituency, election body, publisher or place: a small card for
 *                    lists and search, and the page's JSON (`detail`)
 *   browse_links     the records that link to a record of any type, by relation, every one
 *                    (LINK_CAP is only a safety cap), the most recent first: read by target
 *                    for "what links here" with true counts, and by source for a page's own links
 *
 * The types:
 *   constituencies  one per election body and contest name (r_elections.body_slug, contests.slug),
 *                   never merged across bodies: a same-named constituency of another body is
 *                   linked (sameName), not merged. Its boundary versions are the maps its contests
 *                   were drawn on (r_elections.source_map_id), by date. Referendum bodies and
 *                   bodies whose elections never have more than one contest (a whole-area body:
 *                   president, mayor, a party leadership) have none.
 *   bodies          one per election body with elections, referendum bodies apart; its terms run
 *                   from one general election to the next.
 *   publishers      the publishers of sources and maps: a provider string resolved through the
 *                   providers registry and the attribution registry (data/database/providers.json)
 *                   becomes that entry; an unresolved one is its own publisher, never merged by
 *                   guesswork. A system account (isSystemAccount) and an election source's body
 *                   are not publishers.
 *   places          the features of one map of each of the catalogue's place series (the series
 *                   of PLACE_SUBJECTS), from its layer's feature index: the primary map (the
 *                   first member), else the first other member, then local map, with an index.
 *                   A series that names a map in `placesFrom` takes them from that map: its own
 *                   was hidden from the catalogue, and the places keep their addresses.
 *                   A series none of whose maps has an index gives none, and the counts say so.
 *
 * Nothing here is written for a reader: every field is a fact of the records (names, dates,
 * counts, slugs), never a sentence (the owner's rule).
 */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { foldSearchText, slugify } from '@civgraph/core/format.js';
import { renameNumberedFeatureId } from '@civgraph/core/layer-renames.mjs';
import { placeFacts } from '@civgraph/core/place-fields.mjs';
import { isSystemAccount, runTogetherKey } from '@civgraph/core/publisher-accounts.mjs';
import { electionBody, electionScope } from '@civgraph/registries/election-bodies.mjs';
import { councilForBodySlug } from '@civgraph/registries/councils.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { TableWriter, readJson, transaction } from './db.mjs';
import { REPO_ROOT } from './paths.mjs';

/** @typedef {import('@civgraph/storage/node').SqliteHandle} SqliteHandle */
/** A value of a parsed card: open JSON, read field by field. @typedef {ReturnType<JSON['parse']>} Json */
/** A card of a Browse table, parsed. @typedef {Record<string, Json>} Card */
/**
 * @typedef {{ key: string, slug: string, body_slug: string, body: string | null, display_title: string | null,
 *   kind: string | null, contest_type: string | null, voting_system: string | null, date: string,
 *   source_map_id: string | null, layer_id: string | null }} ElectionRow
 * @typedef {{ election_key: string, seq: number, name: string, slug: string, seats_total: number | null,
 *   electorate: number | null, turnout_pct: number | null }} ContestRow
 * @typedef {{ person_id: string | null, name: string | null, party_label: string | null, elected: number | null }} CandidacyRow
 * @typedef {{ layer_id: string | null, feature_id: string | null, feature_name: string | null }} FeatureRow
 * @typedef {{ name: string, personSlug: string | null, party: string | null }} Winner
 * @typedef {{ fromType: string, fromSlug: string, fromLabel: string, year: number | null }} Link
 * @typedef {{ type: string, slug: string, title: string, yearFrom: number | null, yearTo: number | null,
 *   card: Record<string, unknown>, detail: Record<string, unknown> }} Entity
 * @typedef {{ subject: string, series: string, primary: string, mapId: string, layerId: string | null, places: number,
 *   fallback?: true, missing?: 'no layer' | 'no feature index', truncated?: true }} PlaceSeriesCount
 *   primary: the series' first member; mapId and layerId: the map the places came from (the primary,
 *   or with `fallback` the first other member or local map with a feature index); `missing`: what
 *   the primary lacks when no map of the series has an index.
 * @typedef {{ id?: unknown, name?: unknown, aliases?: unknown, nameFields?: number[], center?: unknown }} FeatureIndexItem
 * @typedef {{ items?: FeatureIndexItem[], truncated?: boolean, nameFields?: string[] }} FeatureIndex
 * @typedef {{ shelves?: unknown[], subjects?: { id: string, name: string, series?: string[] }[],
 *   series?: { id: string, subject?: string, members?: { id: string }[], local?: { id: string }[], placesFrom?: string }[] }} Catalogue
 */

/**
 * The catalogue's own subjects (data/catalogue/catalogue.json `subjects`, by id) whose series'
 * maps are places: their features become Browse places, of the subject's name.
 */
export const PLACE_SUBJECTS = Object.freeze(['counties', 'settlements', 'civil-parishes', 'townlands']);

/** A safety cap: at most this many links of one relation for one target (the most recent first). */
export const LINK_CAP = 50_000;
/** A detail is cut to stay under this many bytes (D1's row limit is 2 MB). */
export const MAX_DETAIL_BYTES = 200_000;
/** The relations of browse_links, in the order a target's links are numbered. */
export const LINK_RELATIONS = Object.freeze(['elected', 'candidate', 'election', 'constituency', 'body', 'register-entry', 'office-holder', 'source', 'map', 'place']);

const CAPS = Object.freeze({ contests: 300, representatives: 300, sameName: 50, constituencies: 500, sources: 300, maps: 500, placeSameName: 20, parties: 12 });

const parse = (/** @type {unknown} */ text) => {
  if (text === null || text === undefined) return null;
  try { return /** @type {Card} */ (JSON.parse(String(text))); } catch { return null; }
};
const year = (/** @type {unknown} */ v) => {
  const m = /^(\d{4})/.exec(String(v ?? '').trim());
  return m ? Number(m[1]) : null;
};
/** @param {unknown} v */
const strings = (v) => (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string').map((x) => String(x).trim()).filter(Boolean);
const fold = (/** @type {unknown} */ v) => foldSearchText(v).replace(/\s+/g, ' ').trim();
const clean = (/** @type {unknown} */ v) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** Ascending on folded text, then the raw text, so the order is the same on every machine. */
const byText = (/** @type {string} */ a, /** @type {string} */ b) => {
  const fa = fold(a);
  const fb = fold(b);
  return fa < fb ? -1 : fa > fb ? 1 : a < b ? -1 : a > b ? 1 : 0;
};
/** Newest first: a date or year string descending, the undated last. */
const newestFirst = (/** @type {unknown} */ a, /** @type {unknown} */ b) => {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  if (!sa !== !sb) return sa ? -1 : 1;
  return sa < sb ? 1 : sa > sb ? -1 : 0;
};
/** The most frequent value (ties: the latest seen). @param {(string | null)[]} values */
const commonest = (values) => {
  /** @type {Map<string, number>} */
  const n = new Map();
  let best = null;
  let bestN = 0;
  for (const v of values) {
    if (!v) continue;
    const c = (n.get(v) || 0) + 1;
    n.set(v, c);
    if (c >= bestN) { best = v; bestN = c; }
  }
  return best;
};

/**
 * A referendum, as Browse's lists tell one (ingest-browse-lists.mjs electionKind): no election
 * kind, and "referendum" in its key or body.
 * @param {ElectionRow} e
 */
const isReferendum = (e) => !e.kind && /referendum/i.test(`${e.key} ${e.body || ''}`);

/**
 * Cuts the named arrays of a detail, in turn, until its JSON is under MAX_DETAIL_BYTES; each
 * array's full count stays in its own count field.
 * @param {Record<string, unknown>} detail
 * @param {string[]} arrays
 */
function fit(detail, arrays) {
  let text = JSON.stringify(detail);
  for (const key of arrays) {
    while (text.length > MAX_DETAIL_BYTES) {
      const list = detail[key];
      if (!Array.isArray(list) || list.length < 2) break;
      detail[key] = list.slice(0, Math.floor(list.length / 2));
      text = JSON.stringify(detail);
    }
  }
  return text;
}

/** The links of every target, by relation, before they are capped and numbered. */
class Links {
  constructor() {
    /** @type {Map<string, { type: string, slug: string, relations: Map<string, Map<string, Link>> }>} */
    this.targets = new Map();
  }

  /**
   * One link; a second from the same record by the same relation keeps the later year.
   * @param {string} targetType @param {string} targetSlug @param {string} relation @param {Link} link
   */
  add(targetType, targetSlug, relation, link) {
    const key = `${targetType}\u0000${targetSlug}`;
    let target = this.targets.get(key);
    if (!target) { target = { type: targetType, slug: targetSlug, relations: new Map() }; this.targets.set(key, target); }
    let links = target.relations.get(relation);
    if (!links) { links = new Map(); target.relations.set(relation, links); }
    const from = `${link.fromType}\u0000${link.fromSlug}`;
    const had = links.get(from);
    if (!had || (link.year ?? -Infinity) > (had.year ?? -Infinity)) links.set(from, link);
  }

  /** @param {TableWriter} writer @param {number} cap */
  write(writer, cap) {
    for (const target of this.targets.values()) {
      let ord = 0;
      const relations = [...target.relations.keys()].sort((a, b) => LINK_RELATIONS.indexOf(a) - LINK_RELATIONS.indexOf(b));
      for (const relation of relations) {
        const links = [...(/** @type {Map<string, Link>} */ (target.relations.get(relation))).values()]
          .sort((a, b) => (b.year ?? -Infinity) - (a.year ?? -Infinity) || byText(a.fromLabel, b.fromLabel) || (a.fromSlug < b.fromSlug ? -1 : 1))
          .slice(0, cap);
        for (const link of links) {
          writer.add({
            target_type: target.type, target_slug: target.slug, ord: ord++, from_type: link.fromType, from_slug: link.fromSlug,
            from_label: link.fromLabel || link.fromSlug, relation, year: link.year,
          });
        }
      }
    }
    return writer.finish();
  }
}

/**
 * @param {SqliteHandle} db
 * @param {{ root?: string, catalogue?: Catalogue, featureIndexDir?: string, linkCap?: number }} [options]
 *   root: the repository (registries, catalogue, feature indexes); catalogue and featureIndexDir
 *   override those read from it (the unit test's fixtures); linkCap the safety cap (LINK_CAP).
 * @returns {{ counts: Record<string, number>, stats: { byType: Record<string, number>, places: PlaceSeriesCount[], slugCollisions: number } }}
 */
export function ingestBrowseEntities(db, { root = REPO_ROOT, catalogue, featureIndexDir, linkCap = LINK_CAP } = {}) {
  const bodiesRegistry = loadRegistry('election-bodies', { root });
  const councils = loadRegistry('councils', { root });
  const providers = loadRegistry('providers', { root });
  const attribution = /** @type {{ providers?: { id: string, name: string, aliases?: string[] }[] }} */ (readJson(path.join(root, 'data', 'database', 'providers.json'), { providers: [] }));
  const cat = catalogue || /** @type {Catalogue} */ (readJson(path.join(root, 'data', 'catalogue', 'catalogue.json')));
  const indexDir = featureIndexDir || path.join(root, 'render', 'metadata', 'feature-indexes');

  /** @type {Entity[]} */
  const entities = [];
  const links = new Links();
  let slugCollisions = 0;

  // ---------------------------------------------------------------- the records it reads
  const elections = /** @type {ElectionRow[]} */ (db.prepare(
    'SELECT key, slug, body_slug, body, display_title, kind, contest_type, voting_system, date, source_map_id, layer_id FROM r_elections ORDER BY date, key').all());
  const electionByKey = new Map(elections.map((e) => [e.key, e]));
  /** @type {Map<string, ContestRow[]>} */
  const contestsOf = new Map();
  for (const c of /** @type {ContestRow[]} */ (db.prepare('SELECT election_key, seq, name, slug, seats_total, electorate, turnout_pct FROM contests ORDER BY election_key, seq').all())) {
    const list = contestsOf.get(c.election_key);
    if (list) list.push(c); else contestsOf.set(c.election_key, [c]);
  }
  /** @type {Map<string, FeatureRow>} */
  const featureOf = new Map();
  for (const f of /** @type {(FeatureRow & { election_key: string, contest_seq: number })[]} */ (db.prepare('SELECT election_key, contest_seq, layer_id, feature_id, feature_name FROM contest_features').all())) {
    featureOf.set(`${f.election_key}\u0000${f.contest_seq}`, f);
  }
  /** @type {Map<string, CandidacyRow[]>} */
  const candidaciesOf = new Map();
  for (const c of /** @type {(CandidacyRow & { election_key: string, contest_seq: number })[]} */ (db.prepare('SELECT election_key, contest_seq, person_id, name, party_label, elected FROM candidacies ORDER BY election_key, contest_seq, ord').all())) {
    const key = `${c.election_key}\u0000${c.contest_seq}`;
    const list = candidaciesOf.get(key);
    if (list) list.push(c); else candidaciesOf.set(key, [c]);
  }
  const personSlug = new Map(/** @type {{ id: string, slug: string }[]} */ (db.prepare('SELECT id, slug FROM person_cards WHERE id IS NOT NULL').all()).map((r) => [r.id, r.slug]));
  /** @type {Map<string, { slug: string, title: string, card: Card }>} */
  const mapById = new Map();
  /** @type {{ slug: string, title: string, card: Card }[]} */
  const mapCards = [];
  for (const row of /** @type {{ slug: string, id: string | null, title: string | null, card: string }[]} */ (db.prepare('SELECT slug, id, title, card FROM map_cards ORDER BY ord, slug').all())) {
    const card = parse(row.card) || {};
    const map = { slug: row.slug, title: clean(row.title || card['title'] || row.slug), card };
    mapCards.push(map);
    const id = row.id || card['id'];
    if (id && !mapById.has(String(id))) mapById.set(String(id), map);
  }

  // ---------------------------------------------------------------- bodies and constituencies
  /** @type {Map<string, ElectionRow[]>} */
  const electionsOf = new Map();
  for (const e of elections) {
    const list = electionsOf.get(e.body_slug);
    if (list) list.push(e); else electionsOf.set(e.body_slug, [e]);
  }
  /** @type {Set<string>} */
  const bodySlugs = new Set();
  /** @type {Set<string>} */
  const districtedBodies = new Set();
  for (const [slug, list] of electionsOf) {
    if (list.every(isReferendum)) continue;
    bodySlugs.add(slug);
    if (list.some((e) => (contestsOf.get(e.key)?.length || 0) > 1)) districtedBodies.add(slug);
  }
  /** @param {string} slug */
  const bodyName = (slug) => {
    const list = electionsOf.get(slug) || [];
    const latest = [...list].reverse().find((e) => e.body)?.body;
    return clean(electionBody(bodiesRegistry, slug)?.name || councilForBodySlug(councils, slug)?.name || latest || slug);
  };

  /**
   * @typedef {{ slug: string, bodySlug: string, contestSlug: string, names: string[],
   *   contests: { e: ElectionRow, c: ContestRow }[] }} Group
   */
  /** @type {Map<string, Group>} */
  const groups = new Map();
  for (const e of elections) {
    if (!districtedBodies.has(e.body_slug)) continue;
    for (const c of contestsOf.get(e.key) || []) {
      const key = `${e.body_slug}\u0000${c.slug}`;
      let group = groups.get(key);
      if (!group) { group = { slug: '', bodySlug: e.body_slug, contestSlug: c.slug, names: [], contests: [] }; groups.set(key, group); }
      group.contests.push({ e, c });
      const name = clean(c.name);
      if (name && !group.names.includes(name)) group.names.push(name);
    }
  }
  const usedSlugs = new Set();
  /** @param {string} type @param {string} slug */
  const unique = (type, slug) => {
    let s = slug;
    for (let n = 2; usedSlugs.has(`${type}\u0000${s}`); n += 1) { s = `${slug}-${n}`; slugCollisions += 1; }
    usedSlugs.add(`${type}\u0000${s}`);
    return s;
  };
  const orderedGroups = [...groups.values()].sort((a, b) => a.bodySlug < b.bodySlug ? -1 : a.bodySlug > b.bodySlug ? 1 : a.contestSlug < b.contestSlug ? -1 : a.contestSlug > b.contestSlug ? 1 : 0);
  for (const g of orderedGroups) g.slug = unique('constituencies', `${g.bodySlug}-${g.contestSlug}`);
  /** @type {Map<string, Group[]>} */
  const byContestSlug = new Map();
  for (const g of orderedGroups) {
    const list = byContestSlug.get(g.contestSlug);
    if (list) list.push(g); else byContestSlug.set(g.contestSlug, [g]);
  }
  const titleOf = (/** @type {Group} */ g) => clean(/** @type {{ c: ContestRow }} */ (g.contests[g.contests.length - 1]).c.name) || g.contestSlug;
  /** @type {Map<string, { slug: string, title: string, firstYear: number | null, lastYear: number | null }[]>} */
  const constituenciesOfBody = new Map();

  for (const g of orderedGroups) {
    const title = titleOf(g);
    const body = { slug: g.bodySlug, name: bodyName(g.bodySlug) };
    const first = /** @type {{ e: ElectionRow }} */ (g.contests[0]).e;
    const last = /** @type {{ e: ElectionRow }} */ (g.contests[g.contests.length - 1]).e;
    const seats = g.contests.map(({ c }) => c.seats_total).filter((n) => Number.isFinite(n)).map(Number);
    /** @type {Map<string, { mapId: string | null, layerId: string | null, mapSlug?: string, mapTitle?: string, featureId: string | null, featureName: string | null, from: string, to: string, contestCount: number }>} */
    const versions = new Map();
    /** @type {Map<string, { name: string, personSlug: string | null, party: string | null, from: string, to: string, times: number }>} */
    const reps = new Map();
    /** @type {Record<string, unknown>[]} */
    const contests = [];
    for (const { e, c } of g.contests) {
      const feature = featureOf.get(`${e.key}\u0000${c.seq}`);
      const mapKey = e.source_map_id || '';
      let version = versions.get(mapKey);
      if (!version) {
        const map = e.source_map_id ? mapById.get(e.source_map_id) : undefined;
        version = { mapId: e.source_map_id, layerId: null, ...(map ? { mapSlug: map.slug, mapTitle: map.title } : {}), featureId: null, featureName: null, from: e.date, to: e.date, contestCount: 0 };
        versions.set(mapKey, version);
      }
      version.to = e.date;
      version.contestCount += 1;
      version.layerId = feature?.layer_id || e.layer_id || version.layerId;
      if (feature?.feature_id) { version.featureId = feature.feature_id; version.featureName = feature.feature_name; }
      const contestSlug = `${e.slug}-${c.slug}`;
      const electionTitle = clean(e.display_title || e.key);
      /** @type {Winner[]} */
      const winners = [];
      for (const cand of candidaciesOf.get(`${e.key}\u0000${c.seq}`) || []) {
        const slug = cand.person_id ? personSlug.get(cand.person_id) || null : null;
        const name = clean(cand.name);
        if (slug) links.add('constituencies', g.slug, cand.elected ? 'elected' : 'candidate', { fromType: 'persons', fromSlug: slug, fromLabel: name, year: year(e.date) });
        if (!cand.elected) continue;
        winners.push({ name, personSlug: slug, party: cand.party_label || null });
        const who = cand.person_id ? `id:${cand.person_id}` : `name:${fold(name)}`;
        const rep = reps.get(who);
        if (rep) { rep.to = e.date; rep.times += 1; rep.party = cand.party_label || rep.party; rep.name = name || rep.name; } else reps.set(who, { name, personSlug: slug, party: cand.party_label || null, from: e.date, to: e.date, times: 1 });
      }
      contests.push({
        electionKey: e.key, electionSlug: e.slug, slug: contestSlug, title: electionTitle, date: e.date, kind: e.kind || e.contest_type || null,
        seats: c.seats_total, electorate: c.electorate, turnoutPct: c.turnout_pct, winners,
      });
      links.add('constituencies', g.slug, 'election', { fromType: 'elections', fromSlug: contestSlug, fromLabel: electionTitle, year: year(e.date) });
    }
    // A person both elected and beaten here is linked once, as elected.
    const target = links.targets.get(`constituencies\u0000${g.slug}`);
    const elected = target?.relations.get('elected');
    const stood = target?.relations.get('candidate');
    if (elected && stood) for (const key of elected.keys()) stood.delete(key);
    if (stood && !stood.size) target?.relations.delete('candidate');

    for (const v of versions.values()) {
      if (v.mapSlug) links.add('maps', v.mapSlug, 'constituency', { fromType: 'constituencies', fromSlug: g.slug, fromLabel: title, year: year(v.to) });
    }
    const sameName = (byContestSlug.get(g.contestSlug) || []).filter((o) => o !== g).slice(0, CAPS.sameName)
      .map((o) => ({ slug: o.slug, title: titleOf(o), body: bodyName(o.bodySlug) }));
    const firstYear = year(first.date);
    const lastYear = year(last.date);
    const representatives = [...reps.values()].sort((a, b) => newestFirst(a.to, b.to) || newestFirst(a.from, b.from) || byText(a.name, b.name));
    const detail = {
      slug: g.slug, title, names: g.names.filter((n) => n !== title), body, seats: seats.length ? { min: Math.min(...seats), max: Math.max(...seats) } : null,
      firstYear, lastYear, contestCount: g.contests.length,
      versions: [...versions.values()],
      contests: contests.reverse().slice(0, CAPS.contests),
      representativeCount: representatives.length,
      representatives: representatives.slice(0, CAPS.representatives),
      sameName,
    };
    entities.push({
      type: 'constituencies', slug: g.slug, title, yearFrom: firstYear, yearTo: lastYear,
      card: { slug: g.slug, title, names: detail.names, body: body.name, bodySlug: body.slug, firstYear, lastYear, contestCount: g.contests.length },
      detail,
    });
    const list = constituenciesOfBody.get(g.bodySlug);
    const row = { slug: g.slug, title, firstYear, lastYear };
    if (list) list.push(row); else constituenciesOfBody.set(g.bodySlug, [row]);
  }

  for (const slug of [...bodySlugs].sort()) {
    const list = /** @type {ElectionRow[]} */ (electionsOf.get(slug));
    const registered = electionBody(bodiesRegistry, slug);
    const council = councilForBodySlug(councils, slug);
    const title = bodyName(slug);
    const first = /** @type {ElectionRow} */ (list[0]);
    const last = /** @type {ElectionRow} */ (list[list.length - 1]);
    const generals = list.filter((e) => e.kind === 'general');
    const byElections = list.filter((e) => e.kind === 'by-election');
    const terms = generals.map((e, i) => {
      const next = generals[i + 1];
      const to = next ? next.date : null;
      const contests = contestsOf.get(e.key) || [];
      /** @type {Map<string, number>} */
      const parties = new Map();
      let elected = 0;
      for (const c of contests) {
        for (const cand of candidaciesOf.get(`${e.key}\u0000${c.seq}`) || []) {
          if (!cand.elected) continue;
          elected += 1;
          if (cand.party_label) parties.set(cand.party_label, (parties.get(cand.party_label) || 0) + 1);
        }
      }
      return {
        electionKey: e.key, electionSlug: e.slug, title: clean(e.display_title || e.key), from: e.date, to,
        contests: contests.length, seats: contests.reduce((n, c) => n + (Number(c.seats_total) || 0), 0), elected,
        byElections: byElections.filter((b) => b.date >= e.date && (to === null || b.date < to)).map((b) => ({ electionSlug: b.slug, title: clean(b.display_title || b.key), date: b.date })),
        parties: [...parties].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).slice(0, CAPS.parties).map(([name, seats]) => ({ name, seats })),
      };
    });
    const constituencies = (constituenciesOfBody.get(slug) || []).sort((a, b) => byText(a.title, b.title));
    const votingSystems = [...new Set(list.map((e) => e.voting_system).filter(Boolean))];
    const councilType = council ? councils.types[council.type]?.label || council.type : null;
    const detail = {
      slug, title, officialName: registered?.officialName || council?.officialName || null,
      jurisdiction: electionScope(bodiesRegistry, slug, last.date), typeLabel: registered?.typeLabel || null, councilType,
      counties: council?.counties || null, websites: council?.websites?.hosts || null,
      events: council?.events?.map((ev) => ({ type: ev.type, between: ev.between })) || null,
      votingSystem: registered?.votingSystem || commonest(list.map((e) => e.voting_system)), votingSystems,
      firstYear: year(first.date), lastYear: year(last.date),
      electionCount: list.length, generalCount: generals.length, byElectionCount: byElections.length, constituencyCount: constituencies.length,
      terms,
      constituencies: constituencies.slice(0, CAPS.constituencies),
      sources: registered?.sources || [],
    };
    entities.push({
      type: 'bodies', slug, title, yearFrom: detail.firstYear, yearTo: detail.lastYear,
      card: { slug, title, officialName: detail.officialName, jurisdiction: detail.jurisdiction, firstYear: detail.firstYear, lastYear: detail.lastYear, electionCount: list.length, constituencyCount: constituencies.length },
      detail,
    });
    for (const e of list) links.add('bodies', slug, 'election', { fromType: 'elections', fromSlug: e.slug, fromLabel: clean(e.display_title || e.key), year: year(e.date) });
  }

  // ---------------------------------------------------------------- publishers
  /** @typedef {{ slug: string, title: string, short: string | null, jurisdiction: string | null, registryId: string | null, attributionId: string | null }} Publisher */
  /** @type {Map<string, Publisher>} */
  const resolved = new Map();
  for (const p of providers.providers) {
    const entry = { slug: p.id, title: p.full, short: p.short, jurisdiction: p.jurisdiction || null, registryId: p.id, attributionId: p.body || null };
    for (const name of [p.name, p.full, ...(p.aliases || [])]) if (!resolved.has(name)) resolved.set(name, entry);
  }
  const byBody = new Map(providers.providers.filter((p) => p.body).map((p) => [p.body, /** @type {Publisher} */ (resolved.get(p.name))]));
  for (const d of attribution.providers || []) {
    const entry = byBody.get(d.id) || { slug: d.id, title: d.name, short: null, jurisdiction: null, registryId: null, attributionId: d.id };
    for (const name of [d.name, ...(d.aliases || [])]) if (!resolved.has(name)) resolved.set(name, entry);
  }
  /**
   * @typedef {Publisher & { aliases: Set<string>, sources: { slug: string, title: string, date: string | null, category: string | null }[],
   *   maps: { slug: string, title: string }[], categories: Map<string, number> }} PublisherAcc
   */
  /** @type {Map<string, PublisherAcc>} */
  const publishers = new Map();
  // A system account (a portal login, an administrator account, words run together, a staging
  // placeholder: packages/core/src/publisher-accounts.mjs) is no publisher, unless run together
  // it spells a registered one ("OpenDataNI").
  /** @type {Map<string, Publisher>} */
  const byRunTogether = new Map();
  for (const [name, entry] of resolved) if (!byRunTogether.has(runTogetherKey(name))) byRunTogether.set(runTogetherKey(name), entry);
  /** @param {string} name */
  const publisherOf = (name) => {
    const known = resolved.get(name) || (isSystemAccount(name) ? byRunTogether.get(runTogetherKey(name)) : undefined);
    if (!known && isSystemAccount(name)) return null;
    const base = known || { slug: slugify(name), title: name, short: null, jurisdiction: null, registryId: null, attributionId: null };
    let acc = publishers.get(base.slug);
    if (!acc) { acc = { ...base, aliases: new Set(), sources: [], maps: [], categories: new Map() }; publishers.set(base.slug, acc); }
    acc.aliases.add(name);
    return acc;
  };
  for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM sources ORDER BY ord, slug').all())) {
    const card = parse(row.card);
    if (!card) continue;
    const title = clean(String(card['title'] || row.slug).replace(/^[:\s]+/, '')) || row.slug;
    const date = card['date'] ? String(card['date']) : null;
    if (card['type'] === 'election-source') {
      // Its provider is the election's body: linked to the body, not a publisher.
      const key = String(card['id'] || '').replace(/^election-source:/, '');
      const e = electionByKey.get(key);
      if (e && bodySlugs.has(e.body_slug)) links.add('bodies', e.body_slug, 'source', { fromType: 'sources', fromSlug: row.slug, fromLabel: title, year: year(date) });
      continue;
    }
    const category = card['category'] ? clean(card['category']) : null;
    const seen = new Set();
    for (const name of strings(card['provider'])) {
      const acc = publisherOf(name);
      if (!acc || seen.has(acc.slug)) continue;
      seen.add(acc.slug);
      acc.sources.push({ slug: row.slug, title, date, category });
      if (category) acc.categories.set(category, (acc.categories.get(category) || 0) + 1);
      links.add('publishers', acc.slug, 'source', { fromType: 'sources', fromSlug: row.slug, fromLabel: title, year: year(date) });
    }
  }
  for (const map of mapCards) {
    const seen = new Set();
    const years = (Array.isArray(map.card['years']) ? map.card['years'] : [map.card['date']]).map(year).filter((y) => y !== null);
    for (const name of strings(map.card['provider'])) {
      const acc = publisherOf(name);
      if (!acc || seen.has(acc.slug)) continue;
      seen.add(acc.slug);
      acc.maps.push({ slug: map.slug, title: map.title });
      links.add('publishers', acc.slug, 'map', { fromType: 'maps', fromSlug: map.slug, fromLabel: map.title, year: years.length ? Math.max(...years) : null });
    }
  }
  for (const acc of publishers.values()) {
    const sources = [...acc.sources].sort((a, b) => newestFirst(a.date, b.date) || byText(a.title, b.title));
    const years = acc.sources.map((s) => year(s.date)).filter((y) => y !== null);
    const detail = {
      slug: acc.slug, title: acc.title, short: acc.short, jurisdiction: acc.jurisdiction, registryId: acc.registryId, attributionId: acc.attributionId,
      aliases: [...acc.aliases].sort(byText), sourceCount: acc.sources.length, mapCount: acc.maps.length,
      categories: [...acc.categories].sort((a, b) => b[1] - a[1] || byText(a[0], b[0])).map(([name, count]) => ({ name, count })),
      sources: sources.slice(0, CAPS.sources),
      maps: acc.maps.slice(0, CAPS.maps),
    };
    entities.push({
      type: 'publishers', slug: acc.slug, title: acc.title, yearFrom: years.length ? Math.min(...years) : null, yearTo: years.length ? Math.max(...years) : null,
      card: { slug: acc.slug, title: acc.title, short: acc.short, jurisdiction: acc.jurisdiction, aliases: detail.aliases, sourceCount: detail.sourceCount, mapCount: detail.mapCount },
      detail,
    });
  }

  // ---------------------------------------------------------------- places
  /** @type {Map<string, { layer_id: string, index_url: string | null }[]>} */
  const layersOf = new Map();
  for (const l of /** @type {{ layer_id: string, map_id: string | null, index_url: string | null }[]} */ (db.prepare(
    "SELECT layer_id, map_id, json_extract(record, '$.featureIndexUrl') AS index_url FROM layers WHERE alias_of IS NULL ORDER BY ord, layer_id").all())) {
    if (!l.map_id) continue;
    const list = layersOf.get(l.map_id);
    if (list) list.push(l); else layersOf.set(l.map_id, [l]);
  }
  /** @type {PlaceSeriesCount[]} */
  const placeCounts = [];
  /** @type {{ slug: string, title: string, kind: string, aliases: string[], within: { barony?: string, county?: string, province?: string }, map: { slug: string, title: string } | undefined, layerId: string, featureId: string, center: unknown }[]} */
  const places = [];
  const seriesById = new Map((cat.series || []).map((s) => [s.id, s]));
  for (const subjectId of PLACE_SUBJECTS) {
    const subject = (cat.subjects || []).find((s) => s.id === subjectId);
    if (!subject) continue;
    const seriesList = (subject.series || []).map((id) => seriesById.get(id)).filter((s) => s !== undefined);
    for (const series of seriesList) {
      // The primary map (the series' first member), else the first of its other members, then of
      // its local maps, that has a feature index: a place comes from one map of each series.
      const candidates = [...(series.members || []), ...(series.local || [])].map((m) => m.id).filter(Boolean);
      const primary = candidates[0];
      if (!primary) continue;
      /** @type {{ mapId: string, layer: { layer_id: string }, file: string } | undefined} */
      let found;
      for (const mapId of series.placesFrom ? [series.placesFrom, ...candidates] : candidates) {
        found = (layersOf.get(mapId) || []).map((l) => ({
          mapId,
          layer: l,
          // The layer's own index (its featureIndexUrl), else the one named after it.
          file: l.index_url && !/^https?:/i.test(l.index_url) ? path.join(indexDir, path.basename(String(l.index_url).split('?')[0] || '')) : path.join(indexDir, `${l.layer_id}.json`),
        })).find((x) => existsSync(x.file));
        if (found) break;
      }
      const primaryLayers = layersOf.get(primary) || [];
      /** @type {PlaceSeriesCount} */
      const count = { subject: subject.name, series: series.id, primary, mapId: found?.mapId || primary, layerId: found?.layer.layer_id || primaryLayers[0]?.layer_id || null, places: 0 };
      placeCounts.push(count);
      if (!found) { count.missing = primaryLayers.length ? 'no feature index' : 'no layer'; continue; }
      if (found.mapId !== primary) count.fallback = true;
      const mapId = found.mapId;
      const index = /** @type {FeatureIndex} */ (readJson(found.file));
      if (index.truncated) count.truncated = true;
      const map = mapById.get(mapId);
      for (const item of index.items || []) {
        const title = clean(item.name);
        if (!title || item.id === undefined || item.id === null) continue;
        const featureId = String(item.id);
        // The county or barony a place lies in is a fact about it, never another name for it.
        const facts = placeFacts(mapId, index, item);
        const aliases = [...new Set(facts.names.map(clean))].filter((a) => fold(a) !== fold(title));
        // A feature numbered under its layer's old id (<map>-vector-test-<n>) keeps that id, but
        // its slug takes the new spelling (launch decision D6); the old slug answers 301.
        let slug = `${slugify(title)}-${slugify(renameNumberedFeatureId(featureId))}`;
        if (usedSlugs.has(`places\u0000${slug}`)) { slug = `${slugify(title)}-${slugify(found.layer.layer_id)}-${slugify(renameNumberedFeatureId(featureId))}`; slugCollisions += 1; }
        slug = unique('places', slug);
        places.push({ slug, title, kind: subject.name, aliases, within: facts.within, map, layerId: found.layer.layer_id, featureId, center: Array.isArray(item.center) ? item.center : null });
        count.places += 1;
      }
    }
  }
  /** @type {Map<string, typeof places>} */
  const placesByName = new Map();
  for (const p of places) {
    const key = fold(p.title);
    const list = placesByName.get(key);
    if (list) list.push(p); else placesByName.set(key, [p]);
  }
  for (const p of places) {
    const sameName = (placesByName.get(fold(p.title)) || []).filter((o) => o !== p).slice(0, CAPS.placeSameName).map((o) => ({ slug: o.slug, title: o.title, kind: o.kind }));
    const detail = {
      slug: p.slug, title: p.title, kind: p.kind, aliases: p.aliases, ...p.within, mapSlug: p.map?.slug || null, mapTitle: p.map?.title || null,
      layerId: p.layerId, featureId: p.featureId, center: p.center, sameName,
    };
    if (p.map) links.add('maps', p.map.slug, 'place', { fromType: 'places', fromSlug: p.slug, fromLabel: p.title, year: null });
    entities.push({
      type: 'places', slug: p.slug, title: p.title, yearFrom: null, yearTo: null,
      card: { slug: p.slug, title: p.title, kind: p.kind, mapSlug: detail.mapSlug, center: p.center },
      detail,
    });
  }

  // ---------------------------------------------------------------- links to the other types
  for (const row of /** @type {{ slug: string, card: string }[]} */ (db.prepare('SELECT slug, card FROM register_entries ORDER BY ord, slug').all())) {
    const card = parse(row.card);
    if (!card?.['personSlug']) continue;
    links.add('persons', String(card['personSlug']), 'register-entry', { fromType: 'register-interests', fromSlug: row.slug, fromLabel: clean(card['title'] || row.slug), year: year(card['date']) });
  }
  for (const row of /** @type {{ slug: string, title: string | null, detail: string | null }[]} */ (db.prepare('SELECT slug, title, detail FROM office_cards ORDER BY ord, slug').all())) {
    const detail = parse(row.detail);
    const holders = Array.isArray(detail?.['holders']) ? detail['holders'] : [];
    for (const holder of holders) {
      if (!holder?.personSlug) continue;
      links.add('persons', String(holder.personSlug), 'office-holder', { fromType: 'offices', fromSlug: row.slug, fromLabel: clean(row.title || detail?.['title'] || row.slug), year: year(holder.start) ?? year(holder.end) });
    }
  }

  // ---------------------------------------------------------------- write
  const typeOrder = ['bodies', 'constituencies', 'publishers', 'places'];
  const kindOrder = PLACE_SUBJECTS.map((id) => (cat.subjects || []).find((s) => s.id === id)?.name || id);
  entities.sort((a, b) => typeOrder.indexOf(a.type) - typeOrder.indexOf(b.type)
    || (a.type === 'places' ? kindOrder.indexOf(String(a.card['kind'])) - kindOrder.indexOf(String(b.card['kind'])) : 0)
    || byText(a.title, b.title) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  /** @type {Record<string, number>} */
  const byType = {};
  const counts = { browse_entities: 0, browse_links: 0 };
  transaction(db, () => {
    const writer = new TableWriter(db, 'browse_entities');
    /** @type {Record<string, number>} */
    const ords = {};
    for (const entity of entities) {
      const ord = ords[entity.type] ?? 0;
      ords[entity.type] = ord + 1;
      byType[entity.type] = (byType[entity.type] || 0) + 1;
      writer.add({
        type: entity.type, slug: entity.slug, title: entity.title, ord, year_from: entity.yearFrom, year_to: entity.yearTo,
        card: JSON.stringify(entity.card), detail: fit(entity.detail, ['contests', 'representatives', 'sources', 'maps', 'constituencies', 'terms']),
      });
    }
    counts.browse_entities = writer.finish();
    counts.browse_links = links.write(new TableWriter(db, 'browse_links'), linkCap);
  });
  return { counts, stats: { byType, places: placeCounts, slugCollisions } };
}
