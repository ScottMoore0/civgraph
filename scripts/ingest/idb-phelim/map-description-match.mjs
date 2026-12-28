/**
 * Matches Phelim Birch's descriptions document (descriptions-docx.mjs catalogueRows) to the
 * catalogue: each row heading to a catalogue row (series), each map heading to a map of that row,
 * and each source naming another Civgraph map ("Counties, 1977 (current)") to that map. Only exact
 * or unambiguous matches count; everything else is listed for the owner, never guessed.
 *
 * Pure: it reads the built catalogue (data/catalogue/catalogue.json) and the row descriptions
 * already on the site (data/catalogue/descriptions.json), passed in.
 *
 * The rules, each a match on the words as written:
 *   - a row: its first paragraph is, word for word, the text of a row description already on the
 *     site (imported from the same document), or its heading is a row's name; where both or
 *     several rows answer, the one both rules name, else the one row whose maps his map headings
 *     name. A heading of two names ("Electoral Divisions (Republic of Ireland) [2019, 1997] /
 *     District Electoral Divisions/Wards [other maps]") is matched by its first paragraph, and
 *     answers to each name in a source.
 *   - a map: its heading, less a trailing "(current)" (his mark for the present-day map), is the
 *     label the row gives one of its maps (an edition, a version, a council's map or a map to be
 *     added), or, failing that, that map's name; the same up to letter case and dashes, if only one.
 *   - a source naming a map: the whole source is "<row>, <map heading>", the row a row heading of
 *     his document or a row's name, the map found in it by the map rule.
 */

import { plain } from './descriptions-docx.mjs';

/** @typedef {import('./descriptions-docx.mjs').DocRow} DocRow */
/** @typedef {import('./descriptions-docx.mjs').DocMap} DocMap */
/** @typedef {import('./descriptions-docx.mjs').Segment} Segment */
/** @typedef {import('./descriptions-docx.mjs').SourceGroup} SourceGroup */
/** @typedef {{ id: string, label: string, of?: string }} CatalogueMember */
/**
 * The catalogue as this reads it: its rows with their maps, and the maps' names.
 * @typedef {{
 *   series: { id: string, name: string, members: CatalogueMember[], local?: CatalogueMember[], todo?: CatalogueMember[] }[],
 *   maps: Record<string, { name?: string }>
 * }} CatalogueLike
 */
/** @typedef {{ rows?: Record<string, { text?: string[], by?: string }> }} DescriptionsLike */
/**
 * A row heading's answer: the row it is (`id`), or why not (`candidates`, `why`).
 * @typedef {{ id: string | null, how: string, candidates: string[], why?: string }} RowMatch
 */
/**
 * A map heading's answer.
 * @typedef {{ id: string | null, how: string, candidates: string[], why?: string }} MapMatch
 */

/** Whitespace collapsed, ends trimmed. @param {string} s */
export const squash = (s) => s.replace(/\s+/g, ' ').trim();
/** Looser: letter case and the kind of dash ignored. @param {string} s */
const loose = (s) => squash(s).toLowerCase().replace(/[‐‑‒–—―]/g, '-');

/**
 * His heading less its status mark, "(current)" (the present-day map), "(unused)" or "(proposed)":
 * "1977 (current)" -> "1977".
 * @param {string} heading
 */
export const withoutCurrent = (heading) => squash(heading.replace(/\s*\((?:current|unused|proposed)\)\s*$/i, ''));

/**
 * A heading or label that is only a date, "25 June 1920", "25 Jun 1920", "Apr 2023" (the first of
 * the month), read as year, month and day; null for anything else ("Census 2021", "NUTS 1999 Level 1").
 * @param {string} s
 * @returns {string | null} "1920-6-25"
 */
export function dateOnly(s) {
  const t = squash(s);
  if (!/^(?:\d{1,2} )?[A-Za-z]{3,9}\.? \d{4}$/.test(t)) return null;
  // The word is a month: the date parser takes it between a day and a year, which it takes no
  // other word for ("15 Census 2001" is no date).
  const word = /[A-Za-z]+/.exec(t)?.[0] || '';
  if (Number.isNaN(Date.parse(`15 ${word} 2001`))) return null;
  const ms = Date.parse(t.replace('.', ''));
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

/**
 * The year a map of a row stands for: its label's, where the label is a year or a date ("1997",
 * "15 Feb 1997"), else the year of the map's date; '' when neither gives one.
 * @param {CatalogueMember} m @param {CatalogueLike['maps']} maps
 */
function yearOf(m, maps) {
  const label = squash(m.label);
  if (/^\d{4}$/.test(label)) return label;
  if (dateOnly(label)) return label.slice(-4);
  return /^(\d{4})/.exec(String(/** @type {{ date?: string }} */ (maps[m.id] || {}).date || ''))?.[1] || '';
}

/**
 * The names a row heading answers to in a source: the heading, and for a heading of two names
 * joined by " / ", each name less its bracketed years ("[2019, 1997]", "[other maps]").
 * @param {string} heading
 * @returns {string[]}
 */
export function headingNames(heading) {
  const names = [squash(heading)];
  if (/\s\/\s/.test(heading)) for (const part of heading.split(/\s\/\s/)) names.push(squash(part.replace(/\[[^\]]*\]/g, '')));
  return [...new Set(names.filter(Boolean))];
}

/**
 * A row's maps, each with its label in the row: editions and versions, councils' maps, maps to be added.
 * @param {CatalogueLike['series'][number]} s
 * @returns {CatalogueMember[]}
 */
export const rowMaps = (s) => [...s.members, ...(s.local || []), ...(s.todo || [])];

/**
 * Which map of a row a map heading names (the map rule above).
 * @param {string} heading
 * @param {CatalogueLike['series'][number]} s
 * @param {CatalogueLike['maps']} maps
 * @returns {MapMatch}
 */
export function matchMap(heading, s, maps) {
  const raw = squash(heading);
  const want = withoutCurrent(heading);
  const all = rowMaps(s);
  const wantDate = dateOnly(want);
  /** @param {(m: CatalogueMember) => boolean} test */
  const ids = (test) => [...new Set(all.filter(test).map((m) => m.id))];
  /** @type {[string, (m: CatalogueMember) => boolean][]} */
  const tries = [
    ['label', (m) => squash(m.label) === raw || squash(m.label) === want],
    ['name', (m) => squash(maps[m.id]?.name || '') === raw || squash(maps[m.id]?.name || '') === want],
    ['label, case and dashes', (m) => loose(m.label) === loose(want)],
    ['name, case and dashes', (m) => loose(maps[m.id]?.name || '') === loose(want)],
    // The same date written another way: "25 June 1920" is the row's "25 Jun 1920".
    ['same date', (m) => !!wantDate && dateOnly(m.label) === wantDate],
    // A bare year: the one edition of the row (not a version of another) dated in that year.
    ['the one edition of that year', (m) => /^\d{4}$/.test(want) && !m.of && yearOf(m, maps) === want],
  ];
  for (const [how, test] of tries) {
    const found = ids(test);
    if (found.length === 1) return { id: /** @type {string} */ (found[0]), how, candidates: found };
    if (found.length > 1) return { id: null, how, candidates: found, why: `${found.length} maps of the row answer to it (${how})` };
  }
  return { id: null, how: '', candidates: [], why: 'no map of the row has this label or name' };
}

/**
 * For the owner's table only, never for importing: the map of a row whose label or name shares the
 * most words with an unmatched heading, with the share (0 to 1); null when none shares a word or two
 * maps tie.
 * @param {string} heading
 * @param {CatalogueLike['series'][number]} s
 * @param {CatalogueLike['maps']} maps
 * @returns {{ id: string, label: string, share: number } | null}
 */
export function closestMap(heading, s, maps) {
  const wordsOf = (/** @type {string} */ t) => new Set(loose(t).match(/[\p{L}\p{N}]+/gu) || []);
  const want = wordsOf(withoutCurrent(heading));
  if (!want.size) return null;
  /** @type {{ id: string, label: string, share: number }[]} */
  const scored = rowMaps(s).map((m) => {
    const have = new Set([...wordsOf(m.label), ...wordsOf(maps[m.id]?.name || '')]);
    const common = [...want].filter((w) => have.has(w)).length;
    return { id: m.id, label: m.label, share: common / want.size };
  }).sort((a, b) => b.share - a.share);
  const [best, next] = scored;
  if (!best || best.share === 0 || (next && next.share === best.share)) return null;
  return { ...best, share: Math.round(best.share * 100) / 100 };
}

/**
 * A map heading under a row that matched no catalogue row (renamed since, or never a row): the one
 * map in the whole catalogue whose label in its row, or whose name, is the heading as written (less
 * its status mark). Looser rules are not tried across rows.
 * @param {string} heading
 * @param {CatalogueLike} catalogue
 * @returns {MapMatch}
 */
export function matchMapAnywhere(heading, catalogue) {
  const raw = squash(heading);
  const want = withoutCurrent(heading);
  /** @type {Set<string>} */
  const found = new Set();
  for (const s of catalogue.series) {
    for (const m of rowMaps(s)) {
      const name = squash(catalogue.maps[m.id]?.name || '');
      if ([raw, want].includes(squash(m.label)) || [raw, want].includes(name)) found.add(m.id);
    }
  }
  const ids = [...found];
  if (ids.length === 1) return { id: /** @type {string} */ (ids[0]), how: 'label or name, across the catalogue', candidates: ids };
  return { id: null, how: '', candidates: ids, why: ids.length ? `${ids.length} maps of the catalogue answer to it` : 'no map of the catalogue has this label or name' };
}

/**
 * A map heading resolved by hand (data/intake/phelim-description-heading-matches.json): the map
 * listed for his row heading and map heading, as written, if that map is in the catalogue. The
 * hand list is read only where the rules above find no map, or where a heading stands more than once
 * in his row (an entry's `nth` says which); each entry says how it was resolved.
 * @param {string} rowHeading
 * @param {string} heading
 * @param {{ row: string, heading: string, nth?: number, id: string, how: string }[]} matches
 * @param {CatalogueLike} catalogue
 * @param {number} [nth] which of the row's headings of these words it is, from 1
 * @returns {MapMatch & { rowId?: string, nth?: number }}
 */
export function matchByHand(rowHeading, heading, matches, catalogue, nth = 1) {
  const hit = matches.find((m) => squash(m.row) === squash(rowHeading) && squash(m.heading) === squash(heading) && (m.nth === undefined || m.nth === nth));
  if (!hit) return { id: null, how: '', candidates: [], why: 'not in the hand list' };
  if (!catalogue.maps[hit.id]) return { id: null, how: '', candidates: [hit.id], why: `the hand list names ${hit.id}, which is not in the catalogue` };
  const row = catalogue.series.find((s) => rowMaps(s).some((m) => m.id === hit.id));
  return { id: hit.id, how: `by hand: ${hit.how}`, candidates: [hit.id], ...(row ? { rowId: row.id } : {}), ...(hit.nth ? { nth: hit.nth } : {}) };
}

/**
 * Which catalogue row each of his row headings is (the row rule above). A row two headings claim
 * is given to neither, and both are listed. A row the rules leave unmatched may be resolved by hand
 * (the hand list's `rows`), if no other heading has that row.
 * @param {DocRow[]} rows
 * @param {CatalogueLike} catalogue
 * @param {DescriptionsLike} descriptions
 * @param {{ row: string, id: string, how: string }[]} [byHand]
 * @returns {Map<DocRow, RowMatch>}
 */
export function matchRows(rows, catalogue, descriptions, byHand = []) {
  /** @type {Map<string, string[]>} */
  const byText = new Map();
  for (const [id, d] of Object.entries(descriptions.rows || {})) {
    const first = d?.text?.[0];
    if (typeof first !== 'string') continue;
    const k = squash(first);
    byText.set(k, [...(byText.get(k) || []), id]);
  }
  const seriesIds = new Set(catalogue.series.map((s) => s.id));
  /** @type {Map<DocRow, RowMatch>} */
  const out = new Map();
  for (const row of rows) {
    const first = row.paragraphs[0] ? squash(plain(row.paragraphs[0])) : '';
    const textIds = (first && byText.get(first) || []).filter((id) => seriesIds.has(id));
    const nameIds = catalogue.series.filter((s) => headingNames(row.heading).includes(squash(s.name))).map((s) => s.id);
    const both = textIds.filter((id) => nameIds.includes(id));
    const any = [...new Set([...textIds, ...nameIds])];
    /** @type {RowMatch} */
    let m;
    if (any.length === 1) m = { id: /** @type {string} */ (any[0]), how: textIds.length ? 'row text' : 'row name', candidates: any };
    else if (both.length === 1) m = { id: /** @type {string} */ (both[0]), how: 'row text and name', candidates: any };
    else if (!any.length) m = { id: null, how: '', candidates: [], why: 'no catalogue row has this name or this text' };
    else {
      // Several rows answer: the one row whose maps his map headings name.
      const pool = both.length ? both : textIds.length ? textIds : nameIds;
      const fits = pool.filter((id) => {
        const s = catalogue.series.find((x) => x.id === id);
        return s && row.maps.some((dm) => matchMap(dm.heading, s, catalogue.maps).id);
      });
      m = fits.length === 1
        ? { id: /** @type {string} */ (fits[0]), how: 'row name, by its map headings', candidates: any }
        : { id: null, how: '', candidates: any, why: `${any.length} catalogue rows answer to it` };
    }
    out.set(row, m);
  }
  // A row two headings claim: neither is taken.
  /** @type {Map<string, DocRow[]>} */
  const claimed = new Map();
  for (const [row, m] of out) if (m.id) claimed.set(m.id, [...(claimed.get(m.id) || []), row]);
  for (const [id, claimants] of claimed) {
    if (claimants.length < 2) continue;
    for (const row of claimants) out.set(row, { id: null, how: '', candidates: [id], why: `${claimants.length} headings of the document answer to row ${id}` });
  }
  // A row resolved by hand, where the rules found none and no other heading has the row.
  for (const [row, m] of out) {
    const hit = m.id ? undefined : byHand.find((h) => squash(h.row) === squash(row.heading));
    if (hit && seriesIds.has(hit.id) && ![...out.values()].some((x) => x.id === hit.id)) out.set(row, { id: hit.id, how: `by hand: ${hit.how}`, candidates: [hit.id] });
  }
  // A row still unmatched (renamed on the site since): the row its maps are in, where at least one
  // of its map headings is the label or name of exactly one map in the whole catalogue and all such
  // maps are in the same row, and no other heading has that row.
  const taken = new Set([...out.values()].map((m) => m.id).filter(Boolean));
  /** @type {Map<string, DocRow[]>} */
  const inferred = new Map();
  for (const [row, m] of out) {
    if (m.id || !row.maps.length) continue;
    const homes = new Set(row.maps.map((dm) => matchMapAnywhere(dm.heading, catalogue).id).filter(Boolean)
      .map((id) => catalogue.series.find((s) => rowMaps(s).some((x) => x.id === id))?.id));
    const home = homes.size === 1 ? [...homes][0] : null;
    if (home && !taken.has(home)) inferred.set(home, [...(inferred.get(home) || []), row]);
  }
  for (const [id, claimants] of inferred) {
    if (claimants.length !== 1) continue;
    const row = /** @type {DocRow} */ (claimants[0]);
    const before = /** @type {RowMatch} */ (out.get(row));
    out.set(row, { id, how: 'by its map headings', candidates: [id, ...before.candidates.filter((c) => c !== id)] });
  }
  return out;
}

/**
 * The rows a source may name, by the names it may use: each matched heading's names, and each
 * catalogue row's name unless a heading of his has it (he cites his own document: "District Electoral
 * Divisions/Wards" is his Republic row, though the catalogue has a pre-partition row of that name). A
 * name two rows share names neither, unless the hand list says whose it is (`rowNames`).
 * @param {Map<DocRow, RowMatch>} rowMatches
 * @param {CatalogueLike} catalogue
 * @param {{ name: string, row: string }[]} [byHand]
 * @returns {Map<string, string | null>} name -> row id, null where ambiguous
 */
export function rowNameIndex(rowMatches, catalogue, byHand = []) {
  /** @type {Map<string, Set<string>>} */
  const ids = new Map();
  const add = (/** @type {string} */ name, /** @type {string} */ id) => ids.set(name, new Set([...(ids.get(name) || []), id]));
  for (const [row, m] of rowMatches) if (m.id) for (const n of headingNames(row.heading)) add(n, m.id);
  const his = new Set(ids.keys());
  for (const s of catalogue.series) if (!his.has(squash(s.name))) add(squash(s.name), s.id);
  return new Map([
    ...[...ids].map(([n, set]) => /** @type {[string, string | null]} */ ([n, set.size === 1 ? /** @type {string} */ ([...set][0]) : null])),
    ...byHand.map(({ name, row }) => /** @type {[string, string]} */ ([squash(name), row]))
  ]);
}

/**
 * The map a source names, where the whole source is "<row>, <map heading>" and both resolve to one
 * map; null otherwise. A row name may itself hold a comma ("Harbours, Ferries & Piers"): every
 * split is tried, and the source names a map only if exactly one split finds one.
 * @param {string} text the source's words, its number taken off
 * @param {Map<string, string | null>} names rowNameIndex
 * @param {CatalogueLike} catalogue
 * @returns {string | null}
 */
export function mapNamedBy(text, names, catalogue) {
  const t = squash(text);
  /** @type {Set<string>} */
  const found = new Set();
  let at = t.indexOf(', ');
  while (at > 0) {
    const rowName = t.slice(0, at);
    const heading = t.slice(at + 2);
    const sid = names.get(rowName);
    const s = sid ? catalogue.series.find((x) => x.id === sid) : null;
    const m = s ? matchMap(heading, s, catalogue.maps) : null;
    if (m?.id) found.add(m.id);
    at = t.indexOf(', ', at + 1);
  }
  return found.size === 1 ? /** @type {string} */ ([...found][0]) : null;
}

/**
 * A paragraph as descriptions.json keeps it: a plain string when it has no link, else its segments.
 * @param {Segment[]} segments
 * @returns {string | Segment[]}
 */
export const keepParagraph = (segments) => (segments.some((s) => s.url) ? segments.map((s) => ({ ...s })) : plain(segments));

/**
 * A source as descriptions.json keeps it: its number, and its words (a string, or segments where
 * it has links). A source that is wholly the name of another Civgraph map carries that map (`map`).
 * @typedef {{ n: string, text: string | Segment[], map?: string }} KeptSource
 * @typedef {{ label?: string, items: KeptSource[] }} KeptGroup
 */

/**
 * Whether a row's description is by someone other than the document's author: an import never
 * changes its words (Local Government Districts is Scott Moore's own; owner, 23 Dec 2026).
 * @param {{ by?: string } | undefined} row a row of descriptions.json
 * @param {string} author the document's author, descriptions.json's `author`
 */
export function byAnother(row, author) {
  return !!row?.by && row.by !== author;
}

/**
 * His source lists as descriptions.json keeps them: the numbers written with nothing after them
 * are left out; a list left with no source is dropped.
 * @param {SourceGroup[]} groups
 * @param {(text: string) => string | null} named mapNamedBy, bound
 * @returns {{ groups: KeptGroup[], linked: { text: string, map: string }[], unlinked: string[] }}
 */
export function keepSources(groups, named) {
  /** @type {{ text: string, map: string }[]} */
  const linked = [];
  /** @type {string[]} */
  const unlinked = [];
  /** @type {KeptGroup[]} */
  const out = [];
  for (const g of groups) {
    const items = g.items.map((it) => {
      /** @type {KeptSource} */
      const kept = { n: it.n, text: keepParagraph(it.segments) };
      if (!it.segments.some((s) => s.url)) {
        const text = plain(it.segments);
        const map = named(text);
        if (map) { kept.map = map; linked.push({ text: squash(text), map }); }
        else if (/^[^,]+(?:,[^,]+)*, [^,]+$/.test(squash(text)) && !/\b(page|pp?\.|accessed|licen[cs]e)\b/i.test(text) && squash(text).length < 120) unlinked.push(squash(text));
      }
      return kept;
    });
    if (items.length) out.push(g.label ? { label: g.label, items } : { items });
  }
  return { groups: out, linked, unlinked };
}

/**
 * A details list as descriptions.json keeps it: its fields as they wrote them, with the version of the
 * map it stands under ("Fingal") and that version's map.
 * @typedef {{ label?: string, map?: string, fields: Partial<Record<import('./descriptions-docx.mjs').DetailField, string | Segment[]>> }} KeptDetails
 */

/**
 * Their details lists as descriptions.json keeps them. A field with nothing after it is left out.
 * @param {import('./descriptions-docx.mjs').DetailList[]} lists
 * @returns {KeptDetails[]}
 */
export function keepDetails(lists) {
  return lists.map((d) => ({
    ...(d.label ? { label: d.label } : {}),
    fields: Object.fromEntries(d.fields.filter((f) => plain(f.segments).trim()).map((f) => [f.name, keepParagraph(f.segments.map((s, i, all) => (i === all.length - 1 && !s.url ? { ...s, text: s.text.trimEnd() } : s)))])),
  }));
}

/**
 * A version of a map or of a row, by the label their list for it has: `in` is the map (or row) under
 * whose heading the list stands, `label` their words in brackets ('' for the list with none), `map` the
 * version's own map, and `how` what makes that certain.
 * @typedef {{ in: string, label: string, map: string, how: string }} VersionGroup
 */

/** The map a labelled list is for. @param {VersionGroup[]} groups @param {string} id @param {string} label @returns {string | undefined} */
export const versionOf = (groups, id, label) => groups.find((g) => g.in === id && g.label === label)?.map;

/**
 * Every source list and details list with the map it is for (`map`), where the hand list says. The
 * words are untouched.
 * @template {{ sources?: (KeptGroup & { map?: string })[], details?: KeptDetails[] }} T
 * @param {Record<string, T>} entries
 * @param {(id: string, label: string) => string | undefined} version
 * @returns {Record<string, T>}
 */
export function withVersions(entries, version) {
  const mark = (/** @type {string} */ id, /** @type {any[]} */ lists) => lists.map(({ map: _was, ...g }) => {
    const map = version(id, g.label || '');
    return map ? { ...(g.label ? { label: g.label } : {}), map, ...g } : g;
  });
  return Object.fromEntries(Object.entries(entries).map(([id, d]) => [id, d.sources || d.details ? { ...d, ...(d.sources ? { sources: mark(id, d.sources) } : {}), ...(d.details ? { details: mark(id, d.details) } : {}) } : d]));
}
