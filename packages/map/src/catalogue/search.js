/**
 * Search for the rebuilt catalogue. Pure: no DOM, no fetch -- the caller supplies the catalogue
 * (data/catalogue/catalogue.json) and, when a place search is wanted, the place list
 * (data/catalogue/places.json). Tested by tests/catalogue/search.test.mjs.
 *
 * What it does that the current search does not:
 *   - typo tolerance: a word of five letters or more matches with one letter wrong
 *     ("townlnds" finds Townlands);
 *   - periods: a year ("1911") or decade ("1900s") in the query is a date filter, not a word,
 *     so "census 1911" finds census maps whose editions include 1911; one year also finds a map
 *     known by that year ("wards 1993": the wards of the 1992 Order, in the file "Wards 1993");
 *   - series, not rows: a match on one edition returns its series, with the matching editions;
 *   - constituencies: "Dungannon" finds the elections Dungannon was contested in;
 *   - places: a named ward, district or parish returns the maps that draw it.
 */
import councilSearch from '../../../registries/src/browser/council-search.mjs';
import electionBodies from '../../../registries/src/browser/election-bodies.mjs';
import { personSlug } from '../../../core/src/format.js';
import { recordPagePath } from '../../../ui/src/page-types.mjs';

/**
 * The rebuilt catalogue (data/catalogue/catalogue.json, scripts/build/catalogue/build-catalogue.mjs),
 * the parts searched here.
 * @typedef {{ id: string, label: string, of?: string, at?: unknown, measure?: number }} CatalogueMember
 * @typedef {{ ready?: number, incomplete?: number }} SeriesStatus
 * @typedef {{
 *   id: string,
 *   name: string,
 *   subject: string,
 *   shelf: string,
 *   scope?: string,
 *   members: CatalogueMember[],
 *   local?: CatalogueMember[],
 *   years?: number[] | null,
 *   aliases?: string[],
 *   alt?: string[],
 *   provider?: string[],
 *   status?: SeriesStatus,
 *   topics?: { id: string, name: string, from: number, aliases?: string[], alt?: string[] }[],
 *   measures?: string[]
 * }} CatalogueSeries
 * @typedef {{ name?: string, date?: string, keywords?: string[], bounds?: number[] }} CatalogueMapRecord
 * @typedef {{
 *   key: string,
 *   title: string,
 *   body: string,
 *   bodySlug: string,
 *   date: string,
 *   kind?: string,
 *   contestType?: string,
 *   subtitle?: string,
 *   scope?: string,
 *   members?: Array<{ key: string, label: string, title: string, date: string }>,
 *   bodySlugs?: string[],
 *   scopes?: string[],
 *   shortLabel?: string
 * }} CatalogueElection
 * @typedef {{
 *   subjects: Array<{ id: string, name: string, kind?: string }>,
 *   shelves: Array<{ id: string, name: string }>,
 *   series: CatalogueSeries[],
 *   maps: Record<string, CatalogueMapRecord>,
 *   elections: CatalogueElection[],
 *   contestIndex?: Record<string, string[]>
 * }} Catalogue
 * @typedef {{ id: string, title?: string, date?: string, dateDisplay?: string, authors?: string[], keywords?: string[] }} CatalogueBook
 */

/**
 * data/catalogue/places.json: the map ids, and each named feature as
 * [name, index into maps, west, south, east, north].
 * @typedef {{ maps: string[], places: Array<[string, number, number, number, number, number]> }} PlacesDoc
 * @typedef {{ name: string, norm: string, map: string, bbox: number[] }} PlaceRow
 */

/**
 * One person of data/catalogue/people.json: id, name, party and constituency (indexes into the
 * file's tables), first and last year, contests stood and won, the contests, then (when there
 * are any) their other names and their Browse slug.
 * @typedef {[
 *   id: string,
 *   name: string,
 *   party: number,
 *   constituency: number,
 *   firstYear: number,
 *   lastYear: number,
 *   stood: number,
 *   won: number,
 *   contests: number[][],
 *   otherNames?: string[],
 *   slug?: string
 * ]} PersonRow
 */

const DIACRITICS = /[̀-ͯ]/g;
/** @param {unknown} text */
export function normalise(text) {
  return String(text ?? '')
    .normalize('NFKD').replace(DIACRITICS, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}
/** @param {unknown} text */
export const tokenise = (text) => normalise(text).split(' ').filter(Boolean);

const STOP = new Set(['the', 'of', 'and', 'in', 'a', 'an', 'for', 'to', 'on', 'map', 'maps']);
export const STOP_WORDS = STOP;

/**
 * Years and decades in a query, and the words left over.
 * @param {unknown} query
 * @returns {{ words: string[], period: { from: number, to: number } | null }}
 */
export function parseQuery(query) {
  /** @type {string[]} */
  const words = [];
  // The years named so far, widened by each (both null until the first).
  /** @type {{ from: number | null, to: number | null }} */
  const span = { from: null, to: null };
  const widen = (/** @type {number} */ a, /** @type {number} */ b) => {
    span.from = span.from === null ? a : Math.min(span.from, a);
    span.to = span.to === null ? b : Math.max(span.to, b);
  };
  for (const raw of String(query ?? '').split(/\s+/)) {
    const w = raw.trim();
    if (!w) continue;
    let m;
    if ((m = /^(1[5-9]\d|20\d)0s$/.exec(w))) widen(Number(`${m[1]}0`), Number(`${m[1]}9`));
    else if ((m = /^(1[5-9]\d\d|20\d\d)\s*[-–]\s*(1[5-9]\d\d|20\d\d)$/.exec(w))) widen(Number(m[1]), Number(m[2]));
    else if ((m = /^(1[5-9]\d\d|20\d\d)$/.exec(w))) widen(Number(m[1]), Number(m[1]));
    else words.push(...tokenise(w));
  }
  const meaningful = words.filter((t) => !STOP.has(t));
  return { words: meaningful.length ? meaningful : words, period: span.from === null || span.to === null ? null : { from: span.from, to: span.to } };
}

/**
 * Damerau-free edit distance, stopping as soon as it exceeds `max`.
 * @param {string} a
 * @param {string} b
 */
export function withinOneEdit(a, b) {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i += 1; j += 1; continue; }
    edits += 1;
    if (edits > 1) return false;
    if (la > lb) i += 1;
    else if (lb > la) j += 1;
    else { i += 1; j += 1; }
  }
  return edits + (la - i) + (lb - j) <= 1;
}

/**
 * How well a query word matches a document word: 1 exact, 0.8 prefix, 0.5 one typo, 0 none.
 * @param {string} q
 * @param {string} d
 */
export function wordMatch(q, d) {
  if (d === q) return 1;
  if (q.length >= 2 && d.startsWith(q)) return 0.8;
  if (q.length >= 5 && withinOneEdit(q, d)) return 0.5;
  if (q.length >= 6 && d.length > q.length && withinOneEdit(q, d.slice(0, q.length))) return 0.4;
  return 0;
}

/**
 * @param {string} word
 * @param {string[]} tokens
 */
function bestIn(word, tokens) {
  let best = 0;
  for (const t of tokens) {
    const s = wordMatch(word, t);
    if (s > best) best = s;
    if (best === 1) break;
  }
  return best;
}

/**
 * @param {number[] | null} span  [from, to] years
 * @param {{ from: number, to: number } | null} period
 */
const overlaps = (span, period) => !period || (span && /** @type {number} */ (span[0]) <= period.to && /** @type {number} */ (span[1]) >= period.from);

/*
 * What people call each body, beside its formal name. The catalogue titles say "2019 UK general
 * election in Northern Ireland" and the body "House of Commons of the United Kingdom", so a search
 * for "Westminster 2019" (the name on the shelf) found nothing, and nor did "NI local 2023" or
 * "Belfast City Council 2023" (UX review 2026-10-30, #14). The councils' aliases come from the
 * councils registry (searchAliases; registries/browser/council-search.json).
 */
/** @type {Record<string, string>} */
const BODY_ALIASES = {
  'house-of-commons-of-the-united-kingdom': 'Westminster House of Commons UK parliament MP',
  'dail-eireann': 'Dáil Dail Irish TD Oireachtas',
  'seanad-eireann': 'Seanad Senate senator Oireachtas',
  'parliament-of-northern-ireland': 'Stormont NI Parliament Northern Ireland Parliament',
  'northern-ireland-assembly': 'Assembly NI Assembly Stormont MLA',
  'northern-ireland-constitutional-convention': 'NI Convention Constitutional Convention',
  'northern-ireland-forum-for-political-dialogue': 'NI Forum Forum',
  'local-government': 'NI local council councils district council LGD local elections',
  'european-parliament': 'European Euro EU MEP European Parliament NI',
  'ireland-european': 'European Euro EU MEP European Parliament Irish',
  'ireland-president': 'presidential president Uachtaran Irish',
  'ireland-referendum': 'referendum referenda Irish',
  'northern-ireland-referendum': 'referendum referenda NI',
  ...councilSearch.catalogueBodyAliases,
  // The bodies the election-bodies registry describes (data/registries/election-bodies.json).
  ...Object.fromEntries(Object.entries(/** @type {Record<string, { searchTerms?: string }>} */ (electionBodies)).filter(([, b]) => b.searchTerms).map(([id, b]) => [id, b.searchTerms]))
};

// The councils a Northern Ireland local election chose: the eleven since 2014 (the 2014 vote
// elected them in shadow), the twenty-six from 1973 to 2011; and the Republic's city and county
// councils (since 2014; before then more town and borough councils, which the LEA names already
// carry). The councils registry holds them (searchName), as it does the council aliases above.
const { ni2014: NI_COUNCILS_2014, ni1973: NI_COUNCILS_1973, ireland: IRISH_COUNCILS } = councilSearch.catalogueCouncilNames;

/**
 * The other names an election goes by: its body's, and for a local election its councils'.
 * @param {CatalogueElection} e
 */
export function electionAliases(e) {
  // A grouped entry goes by its members' names: their bodies' and places' words, and their labels.
  if (e.members?.length) {
    return [...(e.bodySlugs || [e.bodySlug]).map((slug) => BODY_ALIASES[slug] || ''), ...e.members.map((m) => m.label),
      ...(e.scopes || []).map(scopeAlias)].join(' ');
  }
  const out = [BODY_ALIASES[e.bodySlug] || ''];
  const year = Number(String(e.date).slice(0, 4)) || 0;
  if (e.bodySlug === 'local-government') {
    // A by-election's body is its council ("Craigavon"); a general election chose them all.
    if (e.kind === 'by-election') out.push(e.body);
    else out.push(...(year >= 2014 ? NI_COUNCILS_2014 : NI_COUNCILS_1973));
  }
  if (e.bodySlug === 'ireland-local') out.push(...IRISH_COUNCILS);
  const scope = scopeAlias(e.scope);
  if (scope) out.push(scope);
  return out.join(' ');
}

/** The short words for where an election was held. @param {string | undefined} scope */
function scopeAlias(scope) {
  if (scope === 'Northern Ireland') return 'NI';
  if (scope === 'Republic of Ireland') return 'Irish ROI';
  return '';
}

/**
 * The year a map is known by where that is not its date's: the one year in its record's name
 * ("Wards 1993", dated 1 August 1992). A name with no year, or with several, gives none.
 * @param {{ name?: string }} rec @param {number | null} dated
 * @returns {{ known?: number }}
 */
export function knownYear(rec, dated) {
  const years = [...new Set((rec.name || '').match(/(?<!\d)\d{4}(?!\d)/g) || [])].map(Number);
  const [year] = years;
  return dated && years.length === 1 && year && year >= 1500 && year < 2100 && year !== dated ? { known: year } : {};
}

/** @typedef {{ id: string, tokens: string[], year: number | null, known?: number }} SeriesMember */
/** @typedef {Array<[string[], number]>} SearchFields */
/**
 * One searchable thing: a series of maps, a topic of a series of statistics, an election or a book.
 * @typedef {{ type: 'series', id: string, topic?: string, row?: string, span: number[] | null, scope: string, kind: string, status: SeriesStatus | undefined, name: string, fields: SearchFields, members: SeriesMember[] }
 *   | { type: 'election', id: string, span: number[] | null, name: string, fields: SearchFields, bodyTokens: string[] }
 *   | { type: 'book', id: string, span: number[] | null, name: string, fields: SearchFields }} SearchDoc
 */
/**
 * A search hit: the thing's id and score, for a series its matching editions, and for a series of
 * statistics the topics found, best first.
 * @typedef {{ id: string, score: number, members?: string[], topics?: string[] }} SearchHit
 */
/**
 * A place search result: a name, and the maps that draw it.
 * @typedef {{ name: string, exact: boolean, hits: Array<{ map: string, bbox: number[] }> }} PlaceHit
 */

export class CatalogueSearch {
  /**
   * @param {Catalogue} catalogue
   * @param {{ books?: CatalogueBook[] }} [options]
   */
  constructor(catalogue, { books = [] } = {}) {
    this.catalogue = catalogue;
    const subjectName = new Map(catalogue.subjects.map((s) => [s.id, s.name]));
    const shelfName = new Map(catalogue.shelves.map((s) => [s.id, s.name]));
    /** @type {SearchDoc[]} */
    this.docs = [];
    /** Names of topics with a year in them ("Homes built before 1919"): typed whole, the year is a word. */
    this.datedNames = new Set(catalogue.series.flatMap((s) => (s.topics || []).flatMap((t) => t.aliases || [])).map(normalise).filter((n) => /\d{4}/.test(n)));
    for (const s of catalogue.series) {
      // Each topic of a series of statistics is found on its own, by its names and its measures.
      const parts = s.topics?.length ? s.topics.map((t, i) => ({ t, until: s.topics?.[i + 1]?.from ?? Infinity })) : [null];
      for (const part of parts) {
        const own = [...s.members, ...(s.local || [])].filter((m) => !part || ((m.measure ?? 0) >= part.t.from && (m.measure ?? 0) < part.until));
        const members = own.map((m) => {
          const rec = catalogue.maps[m.id] || {};
          const year = /(\d{4})/.exec(rec.date || '');
          return { id: m.id, tokens: tokenise(`${part ? s.measures?.[m.measure ?? 0] || '' : ''} ${m.label} ${rec.name || ''}`), year: year ? Number(year[1]) : null, ...(part ? {} : knownYear(rec, year ? Number(year[1]) : null)) };
        });
        const years = members.flatMap((m) => m.year ?? []);
        const named = part ? part.t : s;
        this.docs.push({
          type: 'series',
          id: s.id,
          span: part ? (years.length ? [Math.min(...years), Math.max(...years)] : null) : s.years || null,
          scope: s.scope || '',
          kind: (catalogue.subjects.find((x) => x.id === s.subject) || {}).kind || '',
          status: s.status,
          name: normalise(named.name),
          ...(part ? { topic: part.t.id, row: normalise(s.name) } : {}),
          fields: [
            [tokenise(named.name), 10],
            [tokenise((named.aliases || []).join(' ')), 8],
            ...(part ? /** @type {SearchFields} */ ([[tokenise(s.name), 6]]) : []),
            [tokenise(subjectName.get(s.subject)), 4],
            [tokenise(shelfName.get(s.shelf)), 2],
            [tokenise(s.scope), 2],
            [members.flatMap((m) => m.tokens), 3],
            [tokenise((s.provider || []).join(' ')), 2],
            // The row's other names, generated by the catalogue build (Irish names from the map-name
            // overlay, the names the row was known by before): keywords are no longer searched
            // (Phelim Birch's notes, 19 Nov 2026).
            [tokenise((named.alt || []).join(' ')), 6],
          ],
          members,
        });
      }
    }
    for (const e of catalogue.elections) {
      const year = Number(String(e.date).slice(0, 4)) || null;
      const bodyTokens = tokenise(e.body);
      const aliasTokens = tokenise(electionAliases(e));
      this.docs.push({
        type: 'election',
        id: e.key,
        span: year ? [year, year] : null,
        name: normalise(e.title),
        fields: [[tokenise(e.title), 8], [aliasTokens, 5], [bodyTokens, 3], [tokenise(e.kind), 2], [tokenise(e.subtitle), 1]],
        // The words that name the body: "Westminster", "Dáil", "Belfast City Council".
        bodyTokens: [...bodyTokens, ...aliasTokens],
      });
    }
    for (const b of books) {
      const year = /(\d{4})/.exec(String(b.date || b.dateDisplay || ''));
      this.docs.push({
        type: 'book',
        id: b.id,
        span: year ? [Number(year[1]), Number(year[1])] : null,
        name: normalise(b.title),
        fields: [[tokenise(b.title), 8], [tokenise((b.authors || []).join(' ')), 4], [tokenise((b.keywords || []).join(' ')), 2]],
      });
    }
    // Constituency names, normalised, for the elections they were contested in. The first load
    // (?view=pane-core) has no index; setContests adds it when it comes (?view=contests).
    /** @type {Array<{ name: string, norm: string, keys: string[] }>} */
    this.contests = [];
    this.setContests(catalogue.contestIndex);
    /** @type {{ maps: string[], rows: PlaceRow[] } | null} */
    this.places = null;
  }

  /**
   * Load the contest index (constituency name -> election keys) to enable contest search.
   * @param {Record<string, string[]> | null | undefined} index
   */
  setContests(index) {
    this.contests = Object.entries(index || {}).map(([name, keys]) => ({ name, norm: normalise(name), keys }));
  }

  /**
   * Load the place list (data/catalogue/places.json) to enable place search.
   * @param {PlacesDoc | null | undefined} doc
   */
  setPlaces(doc) {
    this.places = doc ? { maps: doc.maps, rows: doc.places.map((p) => ({ name: p[0], norm: normalise(p[0]), map: /** @type {string} */ (doc.maps[p[1]]), bbox: /** @type {number[]} */ (p.slice(2, 6)) })) } : null;
  }

  /**
   * @param {string} query
   * @param {{scope?:string, kind?:string, from?:number, to?:number, includeToAdd?:boolean, types?:string[]}} filters
   * @returns {{ series: SearchHit[], elections: SearchHit[], books: SearchHit[], places: PlaceHit[], contests: { name: string, keys: string[], exact: boolean }[], period: { from: number, to: number } | null, words: string[], namesBody: boolean }}
   *   namesBody: every word of the query names an election's body ("Westminster", "Dáil", "NI
   *   local"), so the reader is after elections, not the parties or people sharing a word.
   */
  query(query, filters = {}) {
    const { words, period: qPeriod } = this.datedNames.has(normalise(query)) ? { words: tokenise(query), period: null } : parseQuery(query);
    const fPeriod = filters.from || filters.to ? { from: filters.from || 0, to: filters.to || 9999 } : null;
    const period = qPeriod && fPeriod ? { from: Math.max(qPeriod.from, fPeriod.from), to: Math.min(qPeriod.to, fPeriod.to) } : (qPeriod || fPeriod);
    const phrase = words.join(' ');
    /** @type {{ series: SearchHit[], elections: SearchHit[], books: SearchHit[], places: PlaceHit[], contests: { name: string, keys: string[], exact: boolean }[], period: { from: number, to: number } | null, words: string[], namesBody: boolean }} */
    const out = { series: [], elections: [], books: [], places: [], contests: [], period: qPeriod, words, namesBody: false };
    if (!words.length && !qPeriod) return out;

    /** @type {SearchHit[]} */
    const topicHits = [];
    for (const doc of this.docs) {
      if (doc.type === 'series') {
        if (filters.scope && doc.scope !== filters.scope) continue;
        if (filters.kind && doc.kind !== filters.kind) continue;
        if (!filters.includeToAdd && doc.status && !doc.status.ready && !doc.status.incomplete) continue;
      }
      // One year typed also finds the maps known by it (knownYear); the date filter stays on their dates.
      const known = doc.type === 'series' && qPeriod && qPeriod.from === qPeriod.to
        ? doc.members.filter((m) => m.known === qPeriod.from && (!fPeriod || (m.year && m.year >= fPeriod.from && m.year <= fPeriod.to))) : [];
      if (!overlaps(doc.span, period) && !known.length) continue;
      let score = 0;
      let all = true;
      for (const w of words) {
        let best = 0;
        for (const [tokens, weight] of doc.fields) {
          const s = bestIn(w, tokens) * weight;
          if (s > best) best = s;
        }
        if (!best) { all = false; break; }
        score += best;
      }
      if (!all) continue;
      if (!words.length) score = 1;
      const names = doc.type === 'series' && doc.row ? [doc.name, doc.row] : [doc.name];
      if (phrase && names.includes(phrase)) score += 12;
      else if (phrase && names.some((n) => n.startsWith(phrase))) score += 6;
      else if (phrase && names.some((n) => n.includes(phrase))) score += 3;
      /** @type {SearchHit} */
      const hit = { id: doc.id, score };
      if (doc.type === 'series') {
        // The editions that match: by words where they name one, by period where one is given.
        hit.members = doc.members.filter((m) => (!period || (m.year && m.year >= period.from && m.year <= period.to) || known.includes(m))
          && (!words.length || words.every((w) => bestIn(w, m.tokens) > 0) || !words.some((w) => doc.members.some((x) => bestIn(w, x.tokens) > 0)))).map((m) => m.id);
        if (period && !hit.members.length && doc.members.some((m) => m.year)) continue;
        if (doc.status && !doc.status.ready) hit.score -= 1;
        if (doc.topic) topicHits.push({ ...hit, topics: [doc.topic] });
        else out.series.push(hit);
      } else if (doc.type === 'election') {
        if (words.length && words.every((w) => bestIn(w, doc.bodyTokens) >= 0.8)) out.namesBody = true;
        out.elections.push(hit);
      } else out.books.push(hit);
    }

    if (phrase && phrase.length >= 3) {
      for (const c of this.contests) {
        if (c.norm === phrase || c.norm.startsWith(phrase)) out.contests.push({ name: c.name, keys: c.keys, exact: c.norm === phrase });
      }
      out.contests.sort((a, b) => Number(b.exact) - Number(a.exact) || a.name.localeCompare(b.name));
      out.contests = out.contests.slice(0, 12);
      if (this.places) {
        /** @type {Map<string, PlaceHit>} */
        const byName = new Map();
        for (const p of this.places.rows) {
          if (!(p.norm === phrase || p.norm.startsWith(phrase))) continue;
          const key = p.norm;
          if (!byName.has(key)) byName.set(key, { name: p.name, exact: p.norm === phrase, hits: [] });
          /** @type {PlaceHit} */ (byName.get(key)).hits.push({ map: p.map, bbox: p.bbox });
        }
        out.places = [...byName.values()]
          .sort((a, b) => Number(b.exact) - Number(a.exact) || b.hits.length - a.hits.length || a.name.localeCompare(b.name))
          .slice(0, 15);
      }
    }
    /**
     * @param {SearchHit} a
     * @param {SearchHit} b
     */
    const byScore = (a, b) => b.score - a.score;
    // A series of statistics is one hit, as good as its best topic.
    /** @type {Map<string, SearchHit>} */
    const rows = new Map();
    for (const hit of topicHits.sort(byScore)) {
      const row = rows.get(hit.id);
      if (row) { row.topics?.push(...(hit.topics || [])); row.members?.push(...(hit.members || [])); } else rows.set(hit.id, hit);
    }
    out.series.push(...rows.values());
    out.series.sort(byScore);
    out.elections.sort(byScore);
    out.books.sort(byScore);
    return out;
  }
}

/**
 * Series whose maps cover a point, by layer bounds; and the named features there, by box.
 * @param {Pick<Catalogue, 'series' | 'maps'>} catalogue  the series and their maps' records are all it reads
 * @param {{ rows: PlaceRow[] } | null | undefined} places  CatalogueSearch's places
 * @param {number} lng
 * @param {number} lat
 */
export function coveringPoint(catalogue, places, lng, lat) {
  /** @param {number[] | undefined} b  [west, south, east, north] */
  const inBox = (b) => b && lng >= /** @type {number} */ (b[0]) && lng <= /** @type {number} */ (b[2]) && lat >= /** @type {number} */ (b[1]) && lat <= /** @type {number} */ (b[3]);
  /** @type {Array<{ id: string, members: string[] }>} */
  const series = [];
  for (const s of catalogue.series) {
    const members = s.members.filter((m) => inBox(catalogue.maps[m.id]?.bounds)).map((m) => m.id);
    if (members.length) series.push({ id: s.id, members });
  }
  /** @type {Array<{ name: string, map: string, bbox: number[] }>} */
  const named = [];
  if (places) {
    for (const p of places.rows) if (inBox(p.bbox)) named.push({ name: p.name, map: p.map, bbox: p.bbox });
  }
  return { series, named };
}

/**
 * Search everyone who stood in an election (data/catalogue/people.json, built by
 * build-catalogue.mjs). Every word must match a word of the name or one of its other forms: as
 * typed, or as the start of it ("robins" finds Robinson), or, for words of six letters or more,
 * with one letter wrong ("paisly"). A year or decade keeps people active then ("robinson 1998").
 * Ties go to the better known: more contests won, then more stood.
 */
export class PeopleSearch {
  /** @param {{ people: PersonRow[] }} doc  data/catalogue/people.json */
  constructor(doc) {
    this.doc = doc;
    this.rows = doc.people.map((row) => ({
      row,
      norm: normalise(row[1]),
      tokens: [...new Set(tokenise([row[1], ...((Array.isArray(row[9]) && row[9]) || [])].join(' ')))],
    }));
  }

  /**
   * @param {unknown} query
   * @param {{ limit?: number }} [options]
   * @returns {Array<{ row: PersonRow, score: number }>}
   */
  query(query, { limit = 200 } = {}) {
    const { words, period } = parseQuery(query);
    if (!words.length) return [];
    const phrase = words.join(' ');
    /**
     * @param {string} q
     * @param {string} d
     */
    const match = (q, d) => {
      if (d === q) return 1;
      if (q.length >= 2 && d.startsWith(q)) return 0.8;
      if (q.length >= 6 && withinOneEdit(q, d)) return 0.5;
      return 0;
    };
    /** @type {Array<{ row: PersonRow, score: number }>} */
    const out = [];
    for (const x of this.rows) {
      const [, , , , first, last] = x.row;
      if (period && (last < period.from || first > period.to)) continue;
      let score = 0;
      let ok = true;
      for (const w of words) {
        let best = 0;
        for (const t of x.tokens) {
          const s = match(w, t);
          if (s > best) best = s;
          if (best === 1) break;
        }
        if (!best) { ok = false; break; }
        score += best;
      }
      if (!ok) continue;
      if (x.norm === phrase) score += 3;
      else if (x.norm.startsWith(phrase)) score += 1.5;
      out.push({ row: x.row, score });
    }
    out.sort((a, b) => b.score - a.score || b.row[7] - a.row[7] || b.row[6] - a.row[6] || a.row[1].localeCompare(b.row[1]));
    return out.slice(0, limit);
  }

  /**
   * A person's record slug: Browse's, else their name and id as Browse makes it (personSlug).
   * @param {PersonRow} row
   */
  static slug(row) {
    return row[10] || personSlug(row[0], row[1]);
  }

  /**
   * A person's Browse page.
   * @param {PersonRow} row
   */
  static url(row) {
    // The person's own page, which the server renders with their title and link-preview tags.
    return recordPagePath('persons', PeopleSearch.slug(row));
  }
}
