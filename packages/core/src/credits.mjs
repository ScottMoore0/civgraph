/**
 * A map's credit as people read it: who made the layer (maps.json `provider`, names from the
 * provider registry) and what it was derived from. A layer built for Civgraph from other people's
 * maps (a Poor Law Union map grouped from Phelim Birch's and Paddy Matthews's DED maps) credits its
 * builder as provider and carries "Derived from ..." in `sourceCredits`, so the makers of the maps
 * underneath stay in view without being credited as its makers (owner-approved, 17 Nov 2026). A layer
 * joined from whole areas of another Civgraph map says "Assembled from ..." instead (the European
 * Parliament constituencies, from Counties of Ireland; owner-approved, 24 Nov 2026); both are
 * derived-from lines here.
 * Every place that shows a map's credit (the catalogue rows and citation, the map's Sources panel,
 * the image export, the agent maps index) reads it through here.
 * On the catalogue one map's credit is names alone and its derived-from lines are in its list of
 * sources (mapCreditNames; owner, 26 Dec 2026); a row of several maps, the Sources panel and an
 * exported image, which have no such list, keep the lines (creditLine). Pure.
 */

const DERIVED = /^(?:derived|assembled) from\s/i;
const LETTER = /[\p{L}\p{N}]/u;

/**
 * The "Derived from ..." (or "Assembled from ...") lines of a record's source credits, trimmed, each once.
 * @param {unknown} sourceCredits  maps.json / render-layer `sourceCredits`
 * @returns {string[]}
 */
export function derivedFromLines(sourceCredits) {
  if (!Array.isArray(sourceCredits)) return [];
  /** @type {string[]} */
  const out = [];
  for (const item of sourceCredits) {
    const line = typeof item === 'string' ? item.trim().replace(/\s+/g, ' ') : '';
    if (DERIVED.test(line) && !out.includes(line)) out.push(line);
  }
  return out;
}

/**
 * The derived-from lines of several records (a map and its render layer, or a row's maps), each once.
 * @param {...unknown} sourceCreditLists
 * @returns {string[]}
 */
export function mergedDerivedFromLines(...sourceCreditLists) {
  return derivedFromLines(sourceCreditLists.flatMap((list) => (Array.isArray(list) ? list : [])));
}

/**
 * Lines (as words) said as one when they differ only in the middle, or null when they cannot be.
 * @param {readonly string[][]} kept  two or more lines, none beginning another
 * @returns {string | null}
 */
function joinedLine(kept) {
  const shortest = Math.min(...kept.map((w) => w.length));
  let head = 0;
  while (head < shortest && kept.every((w) => w[head] === /** @type {string[]} two or more lines are given */ (kept[0])[head])) head += 1;
  let tail = 0;
  while (tail < shortest - head && kept.every((w) => w[w.length - 1 - tail] === /** @type {string[]} */ (kept[0])[/** @type {string[]} */ (kept[0]).length - 1 - tail])) tail += 1;
  const middles = kept.map((w) => w.slice(head, w.length - tail).join(' '));
  // Shared words beyond "Derived from the" make the lines one statement; fewer, and they name different maps.
  if (head + tail < 6 || middles.some((m) => !m)) return null;
  const list = middles.length === 2 ? middles.join(' and ') : `${middles.slice(0, -1).join(', ')} and ${middles[middles.length - 1]}`;
  return [.../** @type {string[]} */ (kept[0]).slice(0, head), list, .../** @type {string[]} */ (kept[0]).slice(/** @type {string[]} */ (kept[0]).length - tail)].join(' ');
}

/**
 * The derived-from lines of a row's maps said once for the row. A line that another line begins
 * with is left out (the longer one names the same map and more). Lines that differ only in the
 * middle are said as one, their middles listed: "Derived from the 1 Apr 1921, 1911 census and
 * 1907-12 District Electoral Division maps of Phelim Birch and Paddy Matthews". A line that joins
 * none of the others (the townland boundaries one map was also cut along) stays as it is, in its
 * place in the row's order.
 * @param {readonly string[]} lines  derived-from lines, in the row's order
 * @returns {string[]}
 */
export function combinedDerivedFromLines(lines) {
  const unique = derivedFromLines(lines);
  const words = unique.map((line) => line.split(' '));
  const startsWith = (/** @type {string[]} */ a, /** @type {string[]} */ b) => b.length < a.length && b.every((w, i) => a[i] === w);
  const kept = words.filter((w) => !words.some((other) => startsWith(other, w)));
  /** @type {string[][][]} */
  const groups = [];
  for (const w of kept) {
    const group = groups.find((g) => joinedLine([...g, w]) !== null);
    if (group) group.push(w);
    else groups.push([w]);
  }
  return groups.map((g) => (g.length < 2 ? /** @type {string[]} a group holds one line or more */ (g[0]).join(' ') : /** @type {string} */ (joinedLine(g))));
}

/**
 * One credit line: the providers, then what the layer was derived from.
 * "Scott Moore; derived from the 1911 census District Electoral Division maps of Phelim Birch and
 * Paddy Matthews". With no provider the derived line stands alone, capitalised as written.
 * @param {readonly (string | null | undefined)[]} providers  names as the caller shows them (full or short); blanks are skipped
 * @param {readonly string[]} derived  from derivedFromLines
 * @param {{ separator?: string }} [options]  between providers (default ", ")
 * @returns {string}
 */
export function creditLine(providers, derived, { separator = ', ' } = {}) {
  const names = [...new Set(providers.map((p) => String(p || '').trim()).filter(Boolean))].join(separator);
  const lines = derived.map((line, i) => (names || i > 0 ? line.replace(DERIVED, (m) => m.toLowerCase()) : line));
  return [names, ...lines].filter(Boolean).join('; ');
}

/** A maker a credit can name: the name it is shown by, and every way a derived-from line writes it. @typedef {{ name: string, written: readonly string[] }} CreditMaker */

/**
 * The makers of the providers registry, for finding them in a derived-from line. A body whose name
 * ends in its initials is written by those too: "OSNI" for "Land & Property Services (OSNI)".
 * @param {readonly (readonly string[])[]} entries  each entry's names, the one it is shown by first
 * @returns {CreditMaker[]}
 */
export function creditMakers(entries) {
  return entries.flatMap(([name, ...others]) => {
    if (!name) return [];
    const initials = /\(([A-Z]{3,})\)$/.exec(name)?.[1];
    return [{ name, written: [name, ...others, ...(initials ? [initials] : [])] }];
  });
}

/**
 * The makers some lines name, each once, in the order the lines name them. The longest name wins
 * where one holds another ("Land & Property Services (OSNI)", not "Land & Property Services").
 * @param {readonly string[]} lines
 * @param {readonly CreditMaker[]} makers
 * @returns {string[]}  the names they are shown by
 */
export function makersNamed(lines, makers) {
  const written = makers.flatMap((m) => m.written.map((words) => ({ words, name: m.name }))).sort((a, b) => b.words.length - a.words.length);
  let text = lines.join('\n');
  /** @type {{ name: string, at: number }[]} */
  const found = [];
  for (const { words, name } of written) {
    if (!words) continue;
    for (let at = text.indexOf(words); at >= 0; at = text.indexOf(words, at + words.length)) {
      if (LETTER.test(text[at - 1] || '') || LETTER.test(text[at + words.length] || '')) continue;
      found.push({ name, at });
      text = text.slice(0, at) + ' '.repeat(words.length) + text.slice(at + words.length);
    }
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.name))];
}

/**
 * Whom one map credits, as names alone (owner's rule of 26 Dec 2026: "names on the map, every source
 * in one list on the details page"): the creator Phelim Birch's document gives it, else its providers,
 * then every other maker its derived-from lines name. The lines themselves are in its list of sources,
 * word for word (derivedFromSources), so what was used, and from whom, is still said.
 * @param {{ creator?: string | undefined, provider?: readonly (string | null | undefined)[] | undefined, derivedFrom?: readonly string[] | undefined }} map
 * @param {readonly CreditMaker[]} makers  from creditMakers
 * @returns {string[]}
 */
export function mapCreditNames({ creator, provider = [], derivedFrom = [] }, makers) {
  const own = [...new Set((creator ? [creator] : provider).map((p) => String(p || '').trim()).filter(Boolean))];
  const had = new Set(makersNamed(own, makers));
  return [...own, ...makersNamed(derivedFrom, makers).filter((name) => !had.has(name))];
}

/**
 * One map's credit, the same words wherever the catalogue shows it (its hover text, its Details
 * page, its citation): mapCreditNames, with commas.
 * @param {Parameters<typeof mapCreditNames>[0]} map
 * @param {readonly CreditMaker[]} makers
 * @returns {string}
 */
export const mapCredit = (map, makers) => mapCreditNames(map, makers).join(', ');

/** A map's derived-from lines as entries of its list of sources, word for word. @param {readonly string[]} lines @returns {{ label: string }[]} */
export const derivedFromSources = (lines) => derivedFromLines(lines).map((label) => ({ label }));

/** One maker's share of a row: its providers, what its maps were derived from, and, when it made one map of several, that map's label. @typedef {{ provider: string[], derivedFrom: string[], label?: string }} RowCreditGroup */

/**
 * A row's maps grouped by who made them, so a derived-from line stays with the maps it belongs to:
 * the Administrative Areas row is Scott Moore's editions derived from Paddy Matthews's DED maps
 * plus XrysD's own 1966 edition, not "Scott Moore, XrysD; derived from Paddy Matthews' ..."
 * (owner-approved wording, 27 Nov 2026). Only a row that mixes maps with and without a
 * derived-from line is grouped; in any other row every maker shares the row's line as before.
 * Maps with the same providers and the same derived-from lines form one group, in the row's
 * order; a group's lines are said once (combinedDerivedFromLines). A group of one map, in a row
 * of several, carries that map's label. No mix, or one group: [].
 * @param {readonly { provider?: readonly string[] | undefined, derivedFrom?: readonly string[] | undefined, label?: string | undefined }[]} maps  the row's maps, in its order
 * @returns {RowCreditGroup[]}
 */
export function rowCreditGroups(maps) {
  /** @type {{ key: string, provider: string[], lines: string[], labels: (string | undefined)[] }[]} */
  const groups = [];
  const derived = maps.map((m) => derivedFromLines(m.derivedFrom || []).length > 0);
  if (derived.every(Boolean) || !derived.some(Boolean)) return [];
  for (const m of maps) {
    const provider = [...new Set((m.provider || []).map((p) => String(p || '').trim()).filter(Boolean))];
    const lines = derivedFromLines(m.derivedFrom || []);
    const key = JSON.stringify([provider, lines]);
    const group = groups.find((g) => g.key === key);
    if (group) group.labels.push(m.label);
    else groups.push({ key, provider, lines, labels: [m.label] });
  }
  if (groups.length < 2) return [];
  return groups.map((g) => {
    /** @type {RowCreditGroup} */
    const out = { provider: g.provider, derivedFrom: combinedDerivedFromLines(g.lines) };
    const only = g.labels.length === 1 ? g.labels[0] : '';
    if (only) out.label = only;
    return out;
  });
}

/**
 * A row's credit line: each maker's group (rowCreditGroups) as creditLine says it, the groups
 * joined with " · " and a one-map group followed by its map's label in brackets. A row whose maps
 * share one maker (no `credits`) is its providers and derived-from lines, as before.
 * @param {{ provider?: readonly string[] | undefined, derivedFrom?: readonly string[] | undefined, credits?: readonly RowCreditGroup[] | undefined }} row
 * @param {{ name?: (provider: string) => string | null | undefined }} [options]  how a provider is shown (full or short name)
 * @returns {string}
 */
export function rowCreditLine(row, { name = (p) => p } = {}) {
  const groups = row.credits?.length ? row.credits : [{ provider: [...(row.provider || [])], derivedFrom: [...(row.derivedFrom || [])] }];
  return groups
    .map((g) => {
      const line = creditLine(g.provider.map(name), g.derivedFrom);
      return line && g.label ? `${line} (${g.label})` : line;
    })
    .filter(Boolean)
    .join(' · ');
}

/**
 * The people a row's derived-from lines name, each once, in the order the lines name them. A
 * name counts only as a whole name: "Paddy Matthews" in "Paddy Matthews' maps", not in "Paddy
 * Matthewson".
 * @param {readonly string[]} lines  derived-from lines
 * @param {readonly string[]} people  the people's names as the lines write them (the providers registry's people)
 * @returns {string[]}
 */
export function peopleNamed(lines, people) {
  /** @type {{ person: string, at: number }[]} */
  const found = [];
  const text = lines.join('\n');
  for (const person of new Set(people.map((p) => String(p || '').trim()).filter(Boolean))) {
    for (let at = text.indexOf(person); at >= 0; at = text.indexOf(person, at + 1)) {
      const before = text[at - 1] || '';
      const after = text[at + person.length] || '';
      if (!LETTER.test(before) && !LETTER.test(after)) { found.push({ person, at }); break; }
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.person);
}

/** @param {readonly string[]} names */
const listed = (names) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`);

/**
 * A row's credit as its collapsed row shows it: short enough for a line or two, where
 * rowCreditLine, which the opened row, the citation and the Details page keep, can run to several
 * sentences (the NUTS Regions row's four makers and their derived-from lines; owner's report,
 * 28 Nov 2026). The rule:
 * - a derived-from line that names a person (Paddy Matthews, Phelim Birch) is kept as the people it
 *   names, with its group's providers and its one map's label, so the people whose maps a row was
 *   derived from stay in view on the row (the owner's rule of 27 Nov 2026): "Moore; derived from
 *   Paddy Matthews · XrysD (1966 edition)". A group's own providers are not said again in its
 *   phrase ("assembled by Scott Moore" in a line of Scott Moore's maps);
 * - a derived-from line that names only bodies (TÉ, CSO, OSNI, Eurostat) is left to the opened row;
 *   a row with no person to credit is its providers, each once, in the row's order: "TÉ, OSNI, CSO".
 * @param {{ provider?: readonly string[] | undefined, derivedFrom?: readonly string[] | undefined, credits?: readonly RowCreditGroup[] | undefined }} row
 * @param {{ name?: (provider: string) => string | null | undefined, people?: readonly string[] }} [options]
 *   how a provider is shown (full or short name); the people's names, as derived-from lines write them
 * @returns {string}
 */
export function compactRowCreditLine(row, { name = (p) => p, people = [] } = {}) {
  const groups = row.credits?.length ? row.credits : [{ provider: [...(row.provider || [])], derivedFrom: [...(row.derivedFrom || [])] }];
  const said = groups.map((g) => {
    const own = new Set(g.provider.map((p) => String(p || '').trim()));
    const lines = derivedFromLines(g.derivedFrom);
    const named = peopleNamed(lines, people).filter((p) => !own.has(p));
    // The phrase keeps the line's own word: a map assembled from a person's maps says so.
    const verb = /^assembled/i.test(lines.find((l) => named.some((p) => l.includes(p))) || '') ? 'Assembled from' : 'Derived from';
    return { ...g, phrase: named.length ? `${verb} ${listed(named)}` : '' };
  });
  if (!said.some((g) => g.phrase)) return creditLine(groups.flatMap((g) => g.provider).map(name), []);
  const lines = said
    .map((g) => {
      const line = creditLine(g.provider.map(name), g.phrase ? [g.phrase] : []);
      return line && g.label ? `${line} (${g.label})` : line;
    })
    .filter(Boolean);
  return [...new Set(lines)].join(' · ');
}

/**
 * A row's credit as its collapsed row shows it: the curator's short credit where the row has one
 * (catalogue.source.json `credit`: "Moore, XrysD, Matthews" on Rural and Urban Districts, the
 * owner's decision of 21 Dec 2026 on Phelim Birch's question C-O19), else compactRowCreditLine.
 * The opened row, the Details page and the citation keep the full credit (rowCreditLine).
 * @param {{ credit?: string | undefined, provider?: readonly string[] | undefined, derivedFrom?: readonly string[] | undefined, credits?: readonly RowCreditGroup[] | undefined }} row
 * @param {{ name?: (provider: string) => string | null | undefined, people?: readonly string[] }} [options]
 * @returns {string}
 */
export function shortRowCredit(row, options = {}) {
  const own = typeof row.credit === 'string' ? row.credit.trim() : '';
  return own || compactRowCreditLine(row, options);
}
