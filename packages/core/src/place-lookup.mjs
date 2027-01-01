/**
 * The place lookup (owner decision O-B, 29 Nov 2026): a Northern Ireland postcode district or
 * sector, or a Republic townland or electoral division, and every constituency, ward or division
 * it was in, with who won each time. Pure: the names folding, the postcode reading, the matching of
 * a name in the names index, the grouping of the contests, and the page's HTML, shared by the
 * Pages Function that serves the page without JavaScript (packages/api/src/handlers/elections/
 * app-head.js), the answer of /_api/elections?view=lookup (packages/api/src/handlers/elections/
 * lookup.js) and the Elections app's view (site/apps/elections/views/lookup.js, served at /pkg/).
 *
 * The data are built ahead of time by scripts/build/elections-app/place_lookup.py, whose
 * fold_place_name is the twin of foldPlaceName below (tests/fixtures/place-lookup/fold-cases.json
 * holds both to the same answers). Nothing a visitor types is sent anywhere but Civgraph.
 */
import { formatDisplayDate } from './date-format.mjs';
import { foldSearchText, numberText } from './format.js';
import { escapeHtml, html, join, raw, toHtmlString } from './html.js';
import { partyAbbrHtml } from './party-names.mjs';

/**
 * A place name folded for matching: no accents, lower case, "&" as "and", apostrophes dropped,
 * every run of other characters one space, and "St" as "saint".
 * @param {unknown} value
 * @returns {string}
 */
export function foldPlaceName(value) {
  return foldSearchText(value)
    .replace(/&/g, ' and ')
    .replace(/[‘'`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^st (?=\S)/, 'saint ')
    .replace(/ st (?=\S)/g, ' saint ');
}

/** The names file of a folded name: its first two letters or digits ("ba", "bt"). @param {string} folded */
export function nameKey(folded) {
  const compact = String(folded || '').replace(/ /g, '');
  return (compact.slice(0, 2) || '__').padEnd(2, '_');
}

/**
 * A Northern Ireland postcode read from what was typed: the district (BT9) and, when given, the
 * sector (BT9 5). The rest of a full postcode is dropped, never kept or looked up: only districts
 * and sectors are held.
 * @param {unknown} value
 * @returns {{ district: string, sector: string | null } | null}
 */
export function readPostcode(value) {
  const m = String(value ?? '').trim().toUpperCase().match(/^BT\s*(\d{1,2})(?:\s*(\d)(?:\s*[A-Z]{0,2})?)?$/);
  if (!m) return null;
  const district = `BT${Number(m[1])}`;
  return { district, sector: m[2] !== undefined ? `${district} ${m[2]}` : null };
}

/** The place id of a postcode district or sector ("pc-BT9", "pc-BT9-5"). @param {string} code */
export const postcodePlaceId = (code) => `pc-${String(code).replace(/ /g, '-')}`;

/**
 * What a visitor may type, kept to what the lookup uses: a full postcode becomes its sector, so the
 * address bar and the request never carry more than the sector.
 * @param {unknown} value
 * @returns {string}
 */
export function lookupQuery(value) {
  const pc = readPostcode(value);
  if (pc) return pc.sector || pc.district;
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** The places file of a place id: FNV-1a (32 bits) of the id, modulo the number of files. @param {string} id @param {number} shards */
export function shardOf(id, shards) {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % shards;
}

/** The places file name of a shard ("007.json"). @param {number} shard */
export const shardFile = (shard) => `${String(shard).padStart(3, '0')}.json`;

/**
 * One name of the names index: [id, name, kind, county, ed, district].
 * @typedef {[string, string, string, string, string, string]} NameEntry
 * @typedef {{ id: string, name: string, kind: string, county: string, ed: string, district: string }} PlaceMatch
 */

/**
 * The places a name finds in its names file: every exact match (folded), else those that start
 * with it, at most `limit`.
 * @param {ReadonlyArray<NameEntry>} entries
 * @param {string} query
 * @param {number} [limit]
 * @returns {PlaceMatch[]}
 */
export function matchNames(entries, query, limit = 40) {
  const q = foldPlaceName(query);
  if (!q) return [];
  const exact = [];
  const prefix = [];
  for (const e of entries) {
    const f = foldPlaceName(e[1]);
    if (f === q) exact.push(e);
    else if (f.startsWith(q)) prefix.push(e);
  }
  /** @type {Set<string>} */
  const seen = new Set();
  /** @type {PlaceMatch[]} */
  const out = [];
  for (const e of exact.length ? exact : prefix) {
    if (seen.has(e[0])) continue;
    seen.add(e[0]);
    out.push({ id: e[0], name: e[1], kind: e[2], county: e[3] || '', ed: e[4] || '', district: e[5] || '' });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * A place's parts in the boundary layers, as the contests query takes them: [layer id, feature id,
 * share 0-1] for every election layer that shares the boundary file.
 * @param {ReadonlyArray<[number, string, number]>} parts  [layer index, feature id, thousandths]
 * @param {ReadonlyArray<{ layerIds: string[] }>} layers   the lookup index's layers
 * @returns {Array<[string, string, number]>}
 */
export function layerParts(parts, layers) {
  /** @type {Array<[string, string, number]>} */
  const out = [];
  for (const [idx, fid, permille] of parts) {
    for (const layerId of layers[idx]?.layerIds || []) out.push([layerId, String(fid), permille / 1000]);
  }
  return out;
}

/**
 * @typedef {{ name: string, party: string | null, personSlug: string | null }} LookupWinner
 * @typedef {{ key: string, slug: string | null, title: string, body: string, bodySlug: string, date: string, kind: string | null,
 *   seq: number, contest: string, contestSlug: string | null, seats: number | null, share: number, winners: LookupWinner[] }} LookupContest
 * @typedef {{ key: string, slug: string | null, title: string | null, body: string | null, bodySlug: string | null, date: string | null, kind: string | null,
 *   seq: number, contest: string | null, contestSlug: string | null, seats: number | null, share: number | null,
 *   winner: string | null, party: string | null, personSlug: string | null }} LookupRow  one row of the contests query
 */

/** The records' marker for a candidacy with no party label, shown as no party. */
const NO_PARTY = /^no party recorded$/i;

/**
 * The contests query's rows (one per winner) as contests, each with its winners, oldest first.
 * @param {ReadonlyArray<LookupRow>} rows
 * @returns {LookupContest[]}
 */
export function contestsOf(rows) {
  /** @type {Map<string, LookupContest>} */
  const by = new Map();
  for (const r of rows) {
    const id = `${r.key}|${r.seq}`;
    let c = by.get(id);
    if (!c) {
      c = {
        key: r.key, slug: r.slug || null, title: r.title || r.key, body: r.body || r.bodySlug || '', bodySlug: r.bodySlug || '',
        date: r.date || '', kind: r.kind || null, seq: r.seq, contest: r.contest || '', contestSlug: r.contestSlug || null,
        seats: r.seats ?? null, share: Number(r.share) || 0, winners: [],
      };
      by.set(id, c);
    }
    if (r.winner && !c.winners.some((w) => w.name === r.winner && w.personSlug === (r.personSlug || null))) {
      c.winners.push({ name: r.winner, party: r.party && !NO_PARTY.test(r.party) ? r.party : null, personSlug: r.personSlug || null });
    }
  }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key) || a.seq - b.seq);
}

/**
 * The contests by body, each body's in date order; the bodies in the order of their first contest.
 * @param {ReadonlyArray<LookupContest>} contests
 * @returns {Array<{ body: string, bodySlug: string, contests: LookupContest[] }>}
 */
export function byBody(contests) {
  /** @type {Map<string, { body: string, bodySlug: string, contests: LookupContest[] }>} */
  const out = new Map();
  for (const c of contests) {
    const g = out.get(c.bodySlug) || { body: c.body, bodySlug: c.bodySlug, contests: [] };
    g.contests.push(c);
    out.set(c.bodySlug, g);
  }
  return [...out.values()];
}

/**
 * The electoral areas of a name (the contests query's areasNamed): a contest slug, its contests and
 * the bodies that held them (`body` names it where there is one).
 * @typedef {{ slug: string, name: string, contests: number, bodies: number, body: string, firstYear: number, lastYear: number }} LookupArea
 */

/** What an electoral area's link says after its name. @param {LookupArea} a */
const areaContext = (a) => fill(LOOKUP_TEXT.areaContests, {
  body: a.bodies > 1 ? fill(LOOKUP_TEXT.areaBodies, { n: numberText(a.bodies) }) : a.body,
  years: a.firstYear === a.lastYear ? String(a.firstYear) : `${a.firstYear}–${a.lastYear}`,
  n: numberText(a.contests),
});

/** The page's fixed words (keys of data/i18n/strings/elections.txt). */
export const LOOKUP_TEXT = Object.freeze({
  title: 'Look up a place',
  lead: 'Type a Northern Ireland postcode district or sector (BT9, BT9 5), or a townland or electoral division in the Republic. The page lists the constituencies, wards and divisions the place was in, and who won, at each election whose areas are on a Civgraph boundary map.',
  label: 'Postcode, townland or electoral division',
  button: 'Look up',
  choose: 'More than one place has this name. Choose one:',
  areas: 'Constituencies, wards and other electoral areas',
  places: 'Townlands and electoral divisions',
  areaContests: '{body}, {years}: {n} contests',
  areaBodies: '{n} elected bodies',
  none: 'No place of that name is held. Try a postcode district (BT9) or sector (BT9 5), or the townland or electoral division name.',
  noContests: 'No contest held in this place is on a boundary map yet.',
  coverage: 'Only contests matched to a boundary map are listed, so there are gaps: Westminster elections before 1885, the Dáil\'s from 1921 to 1944 and the Republic\'s council elections before 2009 have no map on file. Where a place lies in more than one area, each is listed with the share of the place in it.',
  share: '{pct} of the place',
  elected: 'Elected',
  date: 'Date',
  election: 'Election',
  area: 'Area',
  townland: 'Townland',
  ed: 'Electoral division',
  district: 'Postcode district',
  sector: 'Postcode sector',
  county: 'County {name}',
  inEd: 'electoral division of {name}',
  unavailable: 'The place lookup is not available yet.',
  contests: '{n} contests',
  crumb: 'Elections',
});

/** @param {string} pattern @param {Record<string, string>} values */
const fill = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');

/** @param {string} kind */
const kindLabel = (kind) => ({ townland: LOOKUP_TEXT.townland, ed: LOOKUP_TEXT.ed, 'postcode-district': LOOKUP_TEXT.district, 'postcode-sector': LOOKUP_TEXT.sector })[kind] || kind;

/**
 * A place's description: its kind, electoral division and county.
 * @param {{ kind: string, county?: string, ed?: string }} place
 */
export function placeContext(place) {
  return [kindLabel(place.kind), place.ed ? fill(LOOKUP_TEXT.inEd, { name: place.ed }) : '', place.county ? fill(LOOKUP_TEXT.county, { name: place.county }) : '']
    .filter(Boolean).join(', ');
}

/** The places to choose from. @param {ReadonlyArray<PlaceMatch>} places @param {string} base */
const placeList = (places, base) => html`<ul class="el-list">${join(places.map((m) => html`<li><a href="${base}/lookup/?place=${encodeURIComponent(m.id)}">${m.name}</a> <span class="el-muted">${placeContext(m)}</span></li>`), '')}</ul>`;

/** A share as a whole percentage, or "<1%". @param {number} share */
const pctText = (share) => (share >= 0.995 ? '100%' : share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`);

/**
 * @typedef {object} LookupAnswer  /_api/elections?view=lookup
 * @property {number} schemaVersion
 * @property {string} query
 * @property {PlaceMatch[]} matches        the places the query names (several: the visitor chooses)
 * @property {LookupArea[]} [areas]        the electoral areas of that name, when no place is shown
 * @property {PlaceMatch | null} place     the place shown
 * @property {LookupContest[]} contests
 * @property {Record<string, string>} [credits]  the boundary credits, by place kind
 */

/**
 * The lookup's page body: the form, then the choice of places, or the place's contests by body.
 * @param {LookupAnswer | null} answer  null: nothing asked yet
 * @param {{ base?: string, unavailable?: boolean, query?: string }} [opts]  base: the app's path prefix
 *   (/elections); query: what was asked, for the form when there is no answer
 * @returns {string}
 */
export function lookupHtml(answer, { base = '/elections', unavailable = false, query = '' } = {}) {
  const q = answer?.query || query;
  const form = html`<form class="el-lookup-form" method="get" action="${base}/lookup/" role="search">
    <label for="el-lookup-q">${LOOKUP_TEXT.label}</label>
    <input id="el-lookup-q" name="q" type="search" enterkeyhint="search" value="${q}" autocomplete="off" spellcheck="false" maxlength="80" required>
    <button type="submit" class="cg-button">${LOOKUP_TEXT.button}</button>
  </form>`;
  const head = html`<nav class="el-crumbs" aria-label="Breadcrumb"><a href="${base}/">${LOOKUP_TEXT.crumb}</a> › ${LOOKUP_TEXT.title}</nav>
  <header class="el-head"><h1>${LOOKUP_TEXT.title}</h1><p class="el-lead">${LOOKUP_TEXT.lead}</p></header>`;
  /** @type {import('./html.js').SafeHtml | string} */
  let body = '';
  if (unavailable) body = html`<p class="cg-notice">${LOOKUP_TEXT.unavailable}</p>`;
  else if (answer && !answer.place && answer.areas?.length) {
    body = html`<section aria-labelledby="el-lookup-areas" data-lookup-areas><h2 id="el-lookup-areas">${LOOKUP_TEXT.areas}</h2><ul class="el-list">${join(answer.areas.map((a) => html`<li><a href="${base}/area/${encodeURIComponent(a.slug)}/">${a.name}</a> <span class="el-muted">${areaContext(a)}</span></li>`), '')}</ul></section>
    ${answer.matches.length ? html`<section aria-labelledby="el-lookup-choose"><h2 id="el-lookup-choose">${LOOKUP_TEXT.places}</h2>${placeList(answer.matches, base)}</section>` : ''}`;
  } else if (answer && !answer.place && answer.matches.length > 1) {
    body = html`<section aria-labelledby="el-lookup-choose"><h2 id="el-lookup-choose">${LOOKUP_TEXT.choose}</h2>${placeList(answer.matches, base)}</section>`;
  } else if (answer && !answer.place && q) {
    body = html`<p class="cg-notice" data-lookup-none>${LOOKUP_TEXT.none}</p>`;
  } else if (answer?.place) {
    const p = answer.place;
    const groups = byBody(answer.contests);
    const credit = answer.credits?.[p.kind] || '';
    body = html`<section class="el-lookup-place" aria-labelledby="el-lookup-place" data-place="${p.id}">
      <h2 id="el-lookup-place">${p.name}</h2>
      <p class="el-muted">${placeContext(p)}${answer.contests.length ? html` · ${fill(LOOKUP_TEXT.contests, { n: numberText(answer.contests.length) })}` : ''}</p>
      ${groups.length ? join(groups.map((g) => html`<section class="el-lookup-body" aria-labelledby="el-lookup-${g.bodySlug}">
        <h3 id="el-lookup-${g.bodySlug}">${g.body}</h3>
        <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-lookup-${g.bodySlug}"><table class="cg-table cg-table--compact">
          <thead><tr><th scope="col">${LOOKUP_TEXT.date}</th><th scope="col">${LOOKUP_TEXT.area}</th><th scope="col">${LOOKUP_TEXT.elected}</th></tr></thead>
          <tbody>${join(g.contests.map((c) => html`<tr>
            <td class="el-nowrap">${c.slug ? html`<a href="${base}/${c.slug}/">${formatDisplayDate(c.date)}</a>` : formatDisplayDate(c.date)}</td>
            <th scope="row">${c.slug && c.contestSlug ? html`<a href="${base}/${c.slug}/${c.contestSlug}/">${c.contest}</a>` : c.contest}${c.share < 0.995 ? html` <span class="el-muted">(${fill(LOOKUP_TEXT.share, { pct: pctText(c.share) })})</span>` : ''}</th>
            <td>${join(c.winners.map((w) => html`${w.personSlug ? html`<a href="${base}/person/${w.personSlug}/">${w.name}</a>` : w.name}${w.party ? html` <span class="el-muted">(${raw(partyAbbrHtml(w.party, escapeHtml))})</span>` : ''}`), ', ')}</td>
          </tr>`), '')}</tbody></table></div></section>`), '') : html`<p class="cg-notice">${LOOKUP_TEXT.noContests}</p>`}
      <p class="el-muted">${LOOKUP_TEXT.coverage}${credit ? html` ${credit}.` : ''}</p>
    </section>`;
  }
  return toHtmlString(html`${head}${form}${body}`);
}
