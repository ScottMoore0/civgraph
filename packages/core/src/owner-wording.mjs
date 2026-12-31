// @ts-check
/**
 * The owner's sign-off of the site's wording (owner's rule: no AI prose on the site). A notice,
 * legend note or warning written for him is a DRAFT in data/owner-wording.json until he approves
 * it; the build carries the draft so he can see it in place, and the publish refuses while any is
 * a draft, or while an approved text has changed since he approved it
 * (scripts/check/rules/owner-wording.mjs, run by scripts/publish/publish.sh and by
 * npm run check:owner-wording). Pure: the caller reads the texts. Unit test owner-wording.test.mjs.
 *
 * An item names where its text is used (`at`), each place one of:
 *   i18n:<key>                       a keyed line of data/i18n/strings/*.txt (its English)
 *   i18n-line:<words>                an unkeyed line of those files, by its English
 *   data-entry:<id>:<field>          a field of a statistic (data/database/data-entries/*.json),
 *                                    a dotted path for a nested one (cellText.Join.same)
 *   map-name:<map>                   the name of a map (data/database/maps.json)
 *   facts-text:<file>:<key>          a text of data/facts/<file>.json, which an import writes into the
 *                                    facts it loads (the Northern Ireland Yearbooks' source notes)
 *   map-reference:<map>:<label>      the note of a map's reference (data/database/maps.json),
 *                                    named by the start of its label
 *   map-data-note:<map>              a map's data note (data/database/maps.json, dataNote)
 *   map-orders:<map>                 the orders a map follows and where they are printed (maps.json,
 *                                    boundaryOrders and boundaryOrdersSource; ordersText below)
 *   election-terms:<class>           the label of a class of source in the election downloads' terms
 *                                    (data/elections/open-data-terms.json, classes)
 *   source-kind:<kind>               a kind of source's label (data/registries/source-kinds.json)
 *   voting-system:<system>           a voting system's name (data/registries/election-types.json)
 *   source-text:<file>:<start>        a note of Civgraph's in a printed text the site gives in full
 *                                    (data/texts/<file>.md), named by its first words
 *   row-facts:<row>                  what a catalogue row is, as a sentence or quotation and a table
 *                                    (data/catalogue/row-facts.json; packages/core/src/row-facts.mjs)
 *   contest-source-check:<contest>   the check note of a contest's own source, the contest named by its file
 *                                    (ireland-local/1934-06-26/galway; data/elections-source/data/elections)
 *   contest-source-note:<contest>    the note on how a contest is held, in its own file (sourceNote)
 *   contest-name:<contest>           the name of a contest's constituency, in its own file
 *   contest-correction:<contest>:<field>   what a contest's correction record puts before readers: its reason, or a text it
 *                                    sets (electorateSource, sourceNote; data/elections/corrections/source-checked-fixes.json)
 *   electorate-note:<id>:<field>     a field of a note in data/elections/electorate-notes.json
 *   tenure-note:<term>:<start>       a part of the note of a term from the council minute books or the books on Drogheda,
 *                                    or of a chair of the Dáil or Seanad, named by its first words, or by "(" and
 *                                    them for words in brackets at its end (data/offices/tenures; notePart below)
 *   office-name:<office>             an office's name (data/offices/offices.json)
 *   code-label:<file>:<words>        a label written in a page's own code (codeLabel below)
 *   page-text:<page>:<id>            the paragraph with that id on a page of site/pages (pageText below)
 *   page-meta:<page>:<field>         a page's title or description (the head of site/pages/<page>.html)
 *   page-heading:<page>:<id>         a heading of a page that a build makes from its rows (site/pages/<page>.html)
 *   table-text:<table>:<path>        the words at a dotted path of data/tables/<table>.json, "*" for every
 *                                    member, a line each; table-forms gives their forms, numbers as {n}
 *   body-facts:<path>                the words at a dotted path of every fact about a council
 *                                    (data/offices/body-facts.json), numbers as {n}
 *   election-body:<id>:<field>       a field of an election body (data/registries/election-bodies.json)
 *   institution-name:<id>            a council's or body's name (data/offices/offices.json)
 *   tenure-title:<file>:<words>      one post's own title among a file's terms (their note), named by its words
 *   tenure-text:<file>:<field>       a field of a file of tenures and their citations (data/offices/tenures)
 *   person-fact:<file>:<batch>       what one import says of people (data/elections/persons/reference-<file>.json)
 *                                    of a batch of source-checked fixes
 *   (from page-meta on: scripts/lib/wording-places.mjs)
 * Every place of one item must hold the same text. An approved item keeps the text he approved
 * (`approved.text`) and the day (`approved.on`), from his words in chat.
 *
 * The register can only answer for what is on it, so a name written in the data and not listed would
 * go out unseen: unregisteredNames below refuses every name of a map or statistic that is neither an
 * item nor, unchanged, in config/live-wording-baseline.json (what the site showed on 28 Dec 2026), and
 * unregisteredWords every topic, legend note and value label of a statistic whose words are new.
 *
 * Patterns (owner, 24 Dec 2026: "I approve the patterns and tables."): the register's `patterns`
 * sign off a sentence with blanks (packages/core/src/owner-notes.mjs), each with his words and day
 * and the words as approved; their words in use are keyed in data/i18n/strings/patterns.txt. An
 * item whose status is "generated" is a note made of `parts`, each a pattern and its facts; it
 * passes only when every place holds exactly the approved patterns filled from those facts (and,
 * for a part `from: 'table'`, from the census table of the statistic at that place). A pattern
 * that is not approved, has changed since, or is unknown stops the publish, as does a hand-edited
 * note.
 *
 * Data under a pattern (owner, 28 Dec 2026: "are you sure the wordings can't be done as structured data,
 * templates, patterns, tables etc?"): an item whose status is "fitted" covers texts made of names and
 * values from a source ("Labour Party spokesperson on Agriculture"). It passes only when every line at
 * every place fits one of the approved patterns it names (`fits`), and no blank holds a sentence. Such a
 * pattern may hold its own words (`words`), where no keyed line has them, and may list what a blank can be
 * (`blanks`); a blank called `passage` is a quotation, and may hold sentences. An item whose status is "reused" is a label already in use: it passes only while its text is
 * the one at `from`, a place or an approved item (item:<id>), that no draft holds.
 */

import { composeNote } from './owner-notes.mjs';

/**
 * The words a map's orders put before readers: a line an order, then where they are printed; null when it has none.
 * @param {{ boundaryOrders?: { divisions: string, made: string, purposes?: string[][] }[], boundaryOrdersSource?: string } | undefined} map
 * @returns {string | null}
 */
export function ordersText(map) {
  if (!map?.boundaryOrders?.length) return null;
  const lines = map.boundaryOrders.map((o) => `${o.divisions}, made ${o.made}: ${(o.purposes || []).map((p) => p.join(' ')).join('; ')}`);
  return [...lines, map.boundaryOrdersSource].filter(Boolean).join('\n');
}

/**
 * The words of the paragraph with this id, its tags and line breaks left out; null when the page has none.
 * @param {string} html
 * @param {string} id
 * @returns {string | null}
 */
export function pageText(html, id) {
  const found = [...html.matchAll(/<p id="([a-z0-9-]+)"[^>]*>([\s\S]*?)<\/p>/g)].filter((m) => m[1] === id);
  return found.length === 1 ? String(found[0]?.[2]).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : null;
}

/**
 * The part of a term's note that begins with these words; its parts are joined by "; " or " · ". A start that opens
 * a bracket names the words in brackets that end a part. Null when there is none.
 * @param {string | null | undefined} note
 * @param {string} start
 * @returns {string | null}
 */
export function notePart(note, start) {
  const parts = (note || '').split(/; | · /);
  return (start.startsWith('(') ? parts.map((part) => /\([^()]*\)$/.exec(part)?.[0] || '') : parts).find((part) => part.startsWith(start)) ?? null;
}

/**
 * The words when a page's code still holds them as a whole label: in quotes, or as markup text. Null when it does not.
 * @param {string} code
 * @param {string} words
 * @returns {string | null}
 */
export function codeLabel(code, words) {
  const at = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return words && new RegExp(`['"\`>]${at}['"\`<:]`).test(code) ? words : null;
}

/**
 * @typedef {{ on: string, text: string, words?: string }} Approval
 * @typedef {{ id: string, status: 'draft' | 'approved' | 'generated' | 'fitted' | 'reused', at: string[], fits?: string[], from?: string, approved?: Approval, parts?: import('./owner-notes.mjs').NotePart[] }} WordingItem
 * @typedef {{ id: string, status: 'draft' | 'approved', fills?: string, words?: string, blanks?: Record<string, string[]>, approved?: Approval }} WordingPattern
 * @typedef {{ schemaVersion: number, about?: string, patterns?: WordingPattern[], items: WordingItem[] }} WordingRegister
 * @typedef {{ patternWords?: (id: string) => string | null, tableAt?: (place: string) => import('./owner-notes.mjs').TableFacts | null }} PatternSources
 *   patternWords: a pattern's words as the site uses them (its keyed line); tableAt: the census table of the statistic at a place
 */

/**
 * The patterns the owner approved as they stand: each one's approved words, by id. A pattern that
 * is a draft, or whose words in use differ from those he approved, is left out (and refused).
 * @param {WordingRegister} register
 * @param {(id: string) => string | null} patternWords
 * @returns {{ approved: Map<string, string>, refusals: string[] }}
 */
export function approvedPatterns(register, patternWords) {
  /** @type {Map<string, string>} */
  const approved = new Map();
  /** @type {string[]} */
  const refusals = [];
  const ids = new Set();
  for (const pattern of register.patterns || []) {
    if (ids.has(pattern.id)) refusals.push(`pattern ${pattern.id}: listed twice`);
    ids.add(pattern.id);
    const words = patternWords(pattern.id) ?? pattern.words ?? null;
    if (words === null) refusals.push(`pattern ${pattern.id}: its words are not keyed`);
    else if (pattern.status !== 'approved' || !pattern.approved?.text || !pattern.approved.on) refusals.push(`pattern ${pattern.id}: a draft the owner has not approved: "${words}"`);
    else if (pattern.approved.text !== words) refusals.push(`pattern ${pattern.id}: changed since the owner approved it`);
    else approved.set(pattern.id, pattern.approved.text);
  }
  return { approved, refusals };
}

/**
 * Why the publish must wait: one line an item that is a draft, has changed since it was approved,
 * or cannot be found where it says it is used. None when every item is approved as it stands.
 * @param {WordingRegister} register
 * @param {(place: string) => string | null} textAt  the text at a place, or null when there is none
 * @param {PatternSources} [sources]  for the patterns and the notes made from them
 * @returns {string[]}
 */
export function wordingRefusals(register, textAt, sources = {}) {
  const { approved, refusals: out } = approvedPatterns(register, sources.patternWords || (() => null));
  const ids = new Set();
  for (const item of register.items || []) {
    if (ids.has(item.id)) out.push(`${item.id}: listed twice`);
    ids.add(item.id);
    if (!item.at?.length) { out.push(`${item.id}: used nowhere (at is empty)`); continue; }
    if (item.status === 'generated') { out.push(...generatedRefusals(item, textAt, approved, sources.tableAt || (() => null))); continue; }
    if (item.status === 'fitted') { out.push(...fittedRefusals(item, textAt, register.patterns || [], approved)); continue; }
    const texts = item.at.map((place) => ({ place, text: textAt(place) }));
    const missing = texts.filter((t) => t.text === null);
    for (const t of missing) out.push(`${item.id}: no text at ${t.place}`);
    if (missing.length) continue;
    const distinct = [...new Set(texts.map((t) => t.text))];
    if (distinct.length > 1) { out.push(`${item.id}: its places hold ${distinct.length} different texts`); continue; }
    const text = /** @type {string} */ (distinct[0]);
    if (item.status === 'reused') out.push(...reusedRefusals(item, text, register.items, textAt));
    else if (item.status !== 'approved') out.push(`${item.id}: a draft the owner has not approved: "${text}"`);
    else if (!item.approved || item.approved.text !== text) out.push(`${item.id}: changed since the owner approved it`);
  }
  return out;
}

/** A blank that says more than a name or a value: a sentence of its own. */
const SENTENCE = /(?<!\b(?:Co|No|St))[.!?](?:$| [A-Z][a-z]+ [a-z])/;

/**
 * Whether a text is a pattern's words with a name or value in each blank.
 * @param {WordingPattern} pattern
 * @param {string} words
 * @param {string} text
 */
function fits(pattern, words, text) {
  /** @type {string[]} */
  const names = [];
  const shape = words.split(/(\{\w+\})/).map((part) => {
    const name = /^\{(\w+)\}$/.exec(part)?.[1];
    if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    names.push(name);
    const only = pattern.blanks?.[name];
    return only ? `(${only.join('|')})` : '(.+)';
  }).join('');
  const found = new RegExp(`^${shape}$`).exec(text);
  return Boolean(found && names.every((name, i) => name === 'passage' || !SENTENCE.test(String(found[i + 1]))));
}

/**
 * Why data under a pattern stops the publish: a line that fits none of the approved patterns the item names.
 * @param {WordingItem} item
 * @param {(place: string) => string | null} textAt
 * @param {WordingPattern[]} patterns
 * @param {Map<string, string>} approved
 * @returns {string[]}
 */
function fittedRefusals(item, textAt, patterns, approved) {
  const named = item.fits || [];
  const waiting = named.filter((id) => !approved.has(id));
  if (!named.length || waiting.length) return [`${item.id}: ${named.length ? `waits for pattern ${waiting.join(', ')}` : 'names no pattern'}`];
  const usable = patterns.filter((p) => named.includes(p.id));
  return item.at.flatMap((place) => {
    const text = textAt(place);
    if (text === null) return [`${item.id}: no text at ${place}`];
    return text.split('\n').filter((line) => !usable.some((p) => fits(p, String(approved.get(p.id)), line))).map((line) => `${item.id}: fits no approved pattern: "${line}"`);
  });
}

/**
 * Why a label said to be in use already stops the publish.
 * @param {WordingItem} item
 * @param {string} text
 * @param {WordingItem[]} items
 * @param {(place: string) => string | null} textAt
 * @returns {string[]}
 */
function reusedRefusals(item, text, items, textAt) {
  const from = String(item.from || '');
  const source = from.startsWith('item:') ? items.find((i) => i.id === from.slice(5)) : null;
  if (from.startsWith('item:') ? source?.status !== 'approved' : items.some((i) => i.at?.includes(from) && i.status !== 'approved')) return [`${item.id}: ${from || 'nothing'} is not approved`];
  const used = source ? source.approved?.text : textAt(from);
  return used === text ? [] : [`${item.id}: "${text}" is not the label at ${from}`];
}

/**
 * The names the site shows of its statistics and maps, each with its place; those of hidden ones are not read by anyone.
 * @param {Iterable<{ id?: unknown, name?: unknown, hidden?: unknown }>} statistics
 * @param {Iterable<{ id?: unknown, name?: unknown, hidden?: unknown }>} maps
 * @returns {{ place: string, id: string, kind: 'statistics' | 'maps', text: string }[]}
 */
export function shownNames(statistics, maps) {
  const shown = (/** @type {Iterable<{ id?: unknown, name?: unknown, hidden?: unknown }>} */ list) => [...list].filter((e) => !e.hidden).map((e) => ({ id: String(e.id), text: String(e.name ?? '') }));
  return [
    ...shown(statistics).map((e) => ({ ...e, place: `data-entry:${e.id}:name`, kind: /** @type {const} */ ('statistics') })),
    ...shown(maps).map((e) => ({ ...e, place: `map-name:${e.id}`, kind: /** @type {const} */ ('maps') })),
  ];
}

/**
 * One line for every name that no item of the register names and that is not, letter for letter, the
 * name the map had in the baseline.
 * @param {WordingRegister} register
 * @param {ReturnType<typeof shownNames>} names
 * @param {{ statistics: Record<string, string>, maps: Record<string, string> }} baseline
 * @returns {string[]}
 */
export function unregisteredNames(register, names, baseline) {
  const listed = new Set((register.items || []).flatMap((item) => item.at || []));
  return names.filter((n) => !listed.has(n.place) && !(Object.hasOwn(baseline[n.kind], n.id) && baseline[n.kind][n.id] === n.text))
    .map((n) => `${n.place}: a name not on the register: "${n.text}"`);
}

/** The fields of a statistic whose words, besides its name, readers see on the map. */
const WORD_FIELDS = /** @type {const} */ (['topicLabel', 'legendNote', 'valueLabel']);

/**
 * One line for every new topic, legend note and value label of a statistic that is shown and that no
 * item of the register names: new when the site had those words, as that field, on no statistic.
 * @param {WordingRegister} register
 * @param {Iterable<Record<string, unknown>>} statistics
 * @param {{ words: Record<typeof WORD_FIELDS[number], string[]> }} baseline
 * @returns {string[]}
 */
export function unregisteredWords(register, statistics, baseline) {
  const listed = new Set((register.items || []).flatMap((item) => item.at || []));
  const shown = [...statistics].filter((e) => !e['hidden']);
  return WORD_FIELDS.flatMap((field) => {
    const before = new Set(baseline.words[field]);
    return shown.filter((e) => e[field] && !before.has(String(e[field])) && !listed.has(`data-entry:${e['id']}:${field}`))
      .map((e) => `data-entry:${e['id']}:${field}: words not on the register: "${e[field]}"`);
  });
}

/**
 * Why a note made from patterns stops the publish: at each place, the note must be exactly its
 * parts' approved patterns filled from its facts.
 * @param {WordingItem} item
 * @param {(place: string) => string | null} textAt
 * @param {Map<string, string>} approved  the approved patterns' words, by id
 * @param {(place: string) => import('./owner-notes.mjs').TableFacts | null} tableAt
 * @returns {string[]}
 */
function generatedRefusals(item, textAt, approved, tableAt) {
  if (!item.parts?.length) return [`${item.id}: a note from patterns with no parts`];
  /** @type {string[]} */
  const out = [];
  for (const place of item.at) {
    const needsTable = item.parts.some((p) => p.from === 'table');
    const { text, problems } = composeNote(item.parts, (id) => approved.get(id) ?? null, needsTable ? tableAt(place) : null);
    if (problems.length) { out.push(...problems.map((p) => `${item.id}: ${p}`)); continue; }
    const found = textAt(place);
    if (found === null) out.push(`${item.id}: no text at ${place}`);
    else if (found !== text) out.push(`${item.id}: the note at ${place} is not its approved patterns filled from its facts`);
  }
  return out;
}

/**
 * The drafts as the owner reads them: each item's id, places and current text.
 * @param {WordingRegister} register
 * @param {(place: string) => string | null} textAt
 * @returns {Array<{ id: string, status: string, at: string[], text: string | null }>}
 */
export function wordingList(register, textAt) {
  return (register.items || []).map((item) => ({ id: item.id, status: item.status, at: item.at, text: item.at?.length ? textAt(/** @type {string} */ (item.at[0])) : null }));
}
