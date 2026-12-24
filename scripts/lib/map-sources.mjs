/**
 * Each map's one list of sources (owner, 23 Dec 2026): Phelim Birch's numbered sources first, word for
 * word, then any of ours that add something ("Further sources"). Pure: build-catalogue.mjs writes the
 * result into data/catalogue/map-about.json, which the Details page and the Browse records read.
 *
 * Their sources are written per heading, and one heading may cover several versions of a map
 * ("Sources (Fingal):"). Each version has only its own: a list marked with its map (`map`, from the
 * importer's hand list) goes to that map alone; one that is not marked goes to the map under whose
 * heading it stands, or, under a row of several maps, to all of them, as nothing says which it is for
 * (`shared` lists those).
 *
 * Ours are the map's own references (maps.json). A map with none of theirs shows them all, as its
 * sources. On a map with some of theirs, each of ours has a verdict in
 * data/catalogue/reference-verdicts.json, with a reason: `repeat` (one of theirs is the same source),
 * `download` (a link to a file, which goes to the Download menu) or `keep` (it adds something). A
 * reference with no verdict is a problem the catalogue check fails on, so none is dropped unseen;
 * until it has one it is kept. On a map with none of theirs, only a `download` verdict means
 * anything: that file goes to the Download menu, and the rest of ours stay its sources (`ours`;
 * owner, 23 Dec 2026, item 1h: "move 23 download links").
 */

/** @typedef {{ text: string, url?: string }} Segment */
/** @typedef {{ n: string, text: string | Segment[], map?: string }} SourceItem */
/** @typedef {{ label?: string, map?: string, items: SourceItem[] }} SourceGroup */
/** @typedef {{ label?: string, url?: string, note?: string, fields?: import('@civgraph/core/reference-fields.mjs').ReferenceFields, accessed?: string }} Reference */
/** @typedef {'repeat' | 'download' | 'keep'} VerdictKind */
/** What becomes of one reference, and why. `of`: the number of the source of theirs it repeats. @typedef {{ map: string, url?: string, label?: string, verdict: VerdictKind, of?: string, reason: string }} Verdict */
/** @typedef {{ id: string, label: string, of?: string }} Member */
/** @typedef {{ id: string, members: Member[], local?: Member[] }} Row */
/** One of their details lists (scripts/build/catalogue/map-details.mjs). @typedef {{ label?: string, map?: string, fields: Record<string, string | Segment[]> }} DetailList */
/** @typedef {{ text?: unknown[], refs?: unknown, by?: string, links?: { label: string, url: string }[], sources?: SourceGroup[], details?: DetailList[] }} Description */
/** `ours`: on a map with none of theirs whose files went to the Download menu, the references it still shows as its sources. @typedef {{ sources: SourceGroup[], further: Reference[], downloads: Reference[], ours?: Reference[], base?: string }} MapSources */

/** The key a reference is known by: its address, else its words. @param {Reference} r */
export const referenceKey = (r) => (r.url || '').trim() || (r.label || '').trim();

/**
 * The lists of a heading (or row) that are for one map.
 * @template {{ label?: string, map?: string }} L
 * @param {L[] | undefined} lists
 * @param {string} heading the map the heading is of
 * @param {string} id
 */
const listsFor = (lists, heading, id) => (lists || []).filter((g) => (g.map || heading) === id);

/** A list alone under its map needs no label to tell it from another. @param {SourceGroup[]} groups @returns {SourceGroup[]} */
const plainGroups = (groups) => groups.map(({ label, map: _map, items }) => ({ ...(label && groups.length > 1 ? { label } : {}), items }));

/**
 * @param {{ rows: Row[], descriptions: { rows: Record<string, Description>, maps: Record<string, Description> }, references: (id: string) => Reference[], verdicts: Verdict[] }} input
 * @returns {{ maps: Map<string, MapSources>, shared: { row: string, maps: string[], items: number }[], problems: string[] }}
 */
export function mapSources({ rows, descriptions, references, verdicts }) {
  /** @type {Map<string, MapSources>} */
  const maps = new Map();
  /** @type {{ row: string, maps: string[], items: number }[]} */
  const shared = [];
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, Verdict[]>} */
  const byMap = new Map();
  for (const v of verdicts) byMap.set(v.map, [...(byMap.get(v.map) || []), v]);
  /** @type {Set<Verdict>} */
  const used = new Set();
  for (const row of rows) {
    const members = [...row.members, ...(row.local || [])];
    const own = descriptions.rows[row.id];
    const loose = (own?.sources || []).filter((g) => !g.map);
    if (loose.length && members.length > 1) shared.push({ row: row.id, maps: members.map((m) => m.id), items: loose.reduce((n, g) => n + g.items.length, 0) });
    for (const m of members) {
      // The heading that covers a version: its own, else that of the map it is a version of.
      const mine = descriptions.maps[m.id];
      const over = m.of && !mine ? descriptions.maps[m.of] : undefined;
      const named = [...listsFor(over?.sources, m.of || '', m.id), ...listsFor(over?.details, m.of || '', m.id)].length > 0;
      const groups = [
        ...listsFor(mine?.sources, m.id, m.id),
        ...listsFor(over?.sources, m.of || '', m.id),
        ...(own?.sources || []).filter((g) => (g.map ? g.map === m.id : true)),
      ];
      const refs = references(m.id);
      /** @type {MapSources} */
      const out = { sources: plainGroups(groups), further: [], downloads: [], ...(named && m.of ? { base: m.of } : {}) };
      if (groups.length) {
        const numbers = new Set(groups.flatMap((g) => g.items.map((i) => i.n)));
        for (const r of refs) {
          const v = (byMap.get(m.id) || []).find((x) => !used.has(x) && referenceKey(x) === referenceKey(r));
          if (!v) { problems.push(`${m.id}: the reference "${r.label || r.url}" has no verdict`); out.further.push(r); continue; }
          used.add(v);
          if (!v.reason) problems.push(`${m.id}: the verdict on "${r.label || r.url}" gives no reason`);
          if (v.verdict === 'repeat' && !(v.of && numbers.has(v.of))) problems.push(`${m.id}: "${r.label || r.url}" is said to repeat source [${v.of || '?'}], which the map does not show`);
          if (v.verdict === 'download' && !r.url) problems.push(`${m.id}: "${r.label}" is said to be a download and has no address`);
          if (v.verdict === 'keep') out.further.push(r);
          if (v.verdict === 'download' && r.url) out.downloads.push(r);
        }
      }
      if (!groups.length && !out.base) {
        // None of theirs: ours are its sources, but a publisher's file goes to the Download menu.
        const files = (byMap.get(m.id) || []).filter((v) => v.verdict === 'download');
        const kept = refs.filter((r) => {
          const v = files.find((x) => !used.has(x) && referenceKey(x) === referenceKey(r));
          if (!v) return true;
          used.add(v);
          if (!v.reason) problems.push(`${m.id}: the verdict on "${r.label || r.url}" gives no reason`);
          if (!r.url) { problems.push(`${m.id}: "${r.label}" is said to be a download and has no address`); return true; }
          out.downloads.push(r);
          return false;
        });
        if (out.downloads.length) maps.set(m.id, { ...out, ours: kept });
        continue;
      }
      maps.set(m.id, out);
    }
  }
  for (const v of verdicts) if (!used.has(v)) problems.push(`${v.map}: a verdict on "${v.label || v.url}", which is not a reference of a map with sources of Phelim Birch's (on a map with none, only a download verdict on one of its references)`);
  return { maps, shared, problems };
}

/** A source's words, its links' words included. @param {string | Segment[]} text */
const wordsOf = (text) => (typeof text === 'string' ? text : text.map((s) => s.text).join('')).trim();

/**
 * The same one list for a record that keeps its references flat (Browse and the API's map records):
 * Phelim Birch's sources in their order, each in their words with its first link, then ours that add
 * something, marked `further`. A map with none of theirs keeps its own references as they are.
 * @param {{ sources?: SourceGroup[], further?: Reference[], ours?: Reference[] } | undefined} about the map's part of map-about.json
 * @param {Reference[]} references the map's own references
 * @param {(id: string) => string | null} mapUrl where a source that is another Civgraph map leads
 * @returns {(Reference & { further?: true })[]}
 */
export function combinedReferences(about, references, mapUrl) {
  const theirs = (about?.sources || []).flatMap((g) => g.items.map((item) => ({ item, label: g.label && (about?.sources || []).length > 1 ? `${g.label}: ` : '' })));
  // None of theirs: ours, less the files that went to the Download menu.
  if (!theirs.length) return about?.ours || references;
  /** @type {Set<string>} */
  const seen = new Set();
  return [
    ...theirs.map(({ item, label }) => {
      const url = typeof item.text === 'string' ? (item.map ? mapUrl(item.map) : undefined) : item.text.find((s) => s.url)?.url;
      // A page numbers one address once: two of their sources at one address stay two.
      const link = url && !seen.has(url) ? url : undefined;
      if (link) seen.add(link);
      return { label: `${label}${wordsOf(item.text)}`, ...(link ? { url: link } : {}) };
    }),
    ...(about?.further || []).map((r) => ({ ...r, further: /** @type {const} */ (true) })),
  ];
}
