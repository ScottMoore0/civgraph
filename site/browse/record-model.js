/**
 * What Browse's record pages show, as pure functions (Browse review, phase 0, 28 Nov 2026): the
 * text repairs, the header's facts, the order of the facts and sources, the grouped sources of an
 * election and the register entries. browse.js renders what these return; the
 * browse-record-model unit test holds them.
 *
 * No prose is made here: every value is a fact from the record, formatted (the owner's rule that
 * the site carries no generated descriptions).
 */
import { contestStages, electionOrder, ordinalKey } from '../pkg/core/src/stv-stages.mjs';
import { countWordFor, nonTransferableNoteFor, paperValueFor } from '../pkg/registries/src/browser/election-type-names.mjs';

/** A value parsed from a Browse answer. @typedef {ReturnType<JSON['parse']>} Json */

/** The named HTML entities source text is seen to carry (register entries, page titles). */
const NAMED_ENTITIES = Object.freeze(/** @type {Record<string, string>} */ ({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', pound: '£', euro: '€',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
  agrave: 'à', egrave: 'è', ograve: 'ò', uuml: 'ü', ouml: 'ö', auml: 'ä', ccedil: 'ç',
}));

/**
 * Text with its HTML entities decoded ("&#124;" is "|", "F&eacute;ile" is "Féile"), so that
 * escaping it for the page does not show the entity itself (Browse review D1, C8). An entity it
 * does not know is left as written.
 * @param {unknown} value
 * @returns {string}
 */
export function decodeEntities(value) {
  return String(value ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return Object.hasOwn(NAMED_ENTITIES, name) ? /** @type {string} */ (NAMED_ENTITIES[name]) : whole;
  });
}

/**
 * Text as a source gave it, with its entities decoded and the replacement characters (U+FFFD,
 * "\ufffd") that a wrong decoding left repaired where the character is certain: before a figure it was
 * a pound sign ("\ufffd9,600" is "£9,600"), between spaces a dash ("9th \ufffd 16th" is "9th – 16th"), after
 * a plural "s" before a space an apostrophe ("Members\ufffd Interests"). Inside a word ("Se\ufffdn") the
 * letter cannot be known and the character stays.
 * @param {unknown} value
 * @returns {string}
 */
export function repairText(value) {
  return decodeEntities(value)
    .replace(/(^|\s)\ufffd(?=\s)/g, '$1–')
    .replace(/\ufffd(?=\d)/g, '£')
    .replace(/(\w)s\ufffd(?=\s)/g, '$1s’');
}

/** A hyphen between two years made an en dash ("1982-2016" is "1982–2016"). @param {unknown} text */
export const enDashYears = (text) => String(text ?? '').replace(/\b(\d{4})-(\d{2,4})\b/g, '$1–$2');

/**
 * The bodies a person was elected to, named as their record names them, in the order of their
 * first election there (the header's "Elected to"; it was read from the register of interests,
 * which left out the Dáil for Gerry Adams, Browse review C2). A contest's body is its election
 * key's prefix ("dail-eireann__2011-02-25").
 * @param {{ bodies?: Json, elections?: Json }} person
 * @param {(name: string) => string} slugify
 * @returns {string[]}
 */
export function personElectedBodies(person, slugify) {
  const names = new Map((Array.isArray(person.bodies) ? person.bodies : []).map((name) => [slugify(String(name)), String(name)]));
  const rows = (Array.isArray(person.elections) ? person.elections : [])
    .filter((row) => row && row.elected === true && row.key)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  /** @type {string[]} */
  const out = [];
  for (const row of rows) {
    const name = names.get(String(row.key).split('__')[0] || '');
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * A contest's outcome for a person, as the Contests table and the facts both say it. A row the
 * record marks not elected is not elected, whatever its status says: the 1996 Forum's regional
 * list rows carry "Elected at constituency" for a list place not won, and the table used to show
 * them "Elected" while the facts said "elected: No" (Browse review D1).
 * @param {{ status?: Json, elected?: Json }} row
 */
export function contestOutcome(row) {
  const status = String(row.status || '').trim();
  const lower = status.toLowerCase();
  if (row.elected === false && /elected at constituency/.test(lower)) return 'Not elected (elected in a constituency)';
  const elected = row.elected !== false && (/^elected|made quota|deemed elected/.test(lower) || (row.elected === true && !/^(not|excluded|eliminated)/.test(lower)));
  if (elected) {
    if (lower === 'made quota') return 'Elected (reached the quota)';
    if (/auto returned/.test(lower)) return 'Elected (returned unopposed)';
    if (/unopposed/.test(lower)) return 'Elected unopposed';
    if (/regional list/.test(lower)) return 'Elected (regional list)';
    return 'Elected';
  }
  if (/^(excluded|eliminated)/.test(lower)) return 'Not elected (excluded)';
  return status || row.elected === false ? 'Not elected' : '';
}

/** A contest's outcome words by its body's word for a round of the count (owner, 28 Nov 2026). */
export const STAGE_OUTCOME_TEXT = Object.freeze({
  stage: Object.freeze({ electedBadge: 'Elected Stage {n}', excludedBadge: 'Excluded Stage {n}/{total}' }),
  count: Object.freeze({ electedBadge: 'Elected Count {n}', excludedBadge: 'Excluded Count {n}/{total}' }),
});

/**
 * Each STV candidate's outcome with its stage, by the shared rules (packages/core/src/stv-stages.mjs):
 * "Elected Stage 1" (the stage they reached the quota), "Excluded Stage 2/6" (the stage at whose end
 * they were lowest, of the stages), "Not elected" for a candidate still in the count when the seats
 * were filled; "Count" for an Irish body, "Stage" for a Northern Ireland one. Null for a candidate
 * whose outcome has no stage (elected unopposed, or no stage known): the caller's own words stand.
 * @param {Json[]} candidates  the contest's candidates (elected, excluded, electedAt, excludedAt, counts)
 * @param {{ quota?: Json, bodySlug?: Json, countNumbers?: Json }} contest
 * @returns {Array<string | null>}
 */
export function stageOutcomes(candidates, { quota = null, bodySlug = '', countNumbers = null } = {}) {
  const stages = contestStages(candidates, { quota });
  const orders = electedOrders(candidates, { quota });
  const numbers = Array.isArray(countNumbers) && countNumbers.length ? countNumbers.map(Number) : candidates.flatMap((c) => (Array.isArray(c?.counts) ? c.counts : []).map((/** @type {Json} */ k) => Number(k?.count)));
  const total = Math.max(1, ...numbers.filter(Number.isFinite));
  const text = STAGE_OUTCOME_TEXT[countWordFor(bodySlug)];
  return candidates.map((c, i) => {
    const s = stages[i];
    if (!s) return null;
    const place = orders[i]?.order ? ` · ${ORDER_OUTCOME_TEXT[ordinalKey(/** @type {number} */ (orders[i]?.order))].replace('{n}', String(orders[i]?.order))}` : '';
    if (c?.elected) return s.electedAt ? `${text.electedBadge.replace('{n}', String(s.electedAt))}${place}` : null;
    if (s.excludedAt) return text.excludedBadge.replace('{n}', String(s.excludedAt)).replace('{total}', String(total));
    return c?.excluded || c?.excludedAt || s.continuing ? 'Not elected' : null;
  });
}

/** The order of election (owner, 28 Nov 2026), one pattern an ordinal ending, and its note. */
export const ORDER_OUTCOME_TEXT = Object.freeze({
  st: '{n}st elected', nd: '{n}nd elected', rd: '{n}rd elected', th: '{n}th elected',
  derived: 'The order of election is derived from the count: the stage each candidate reached the quota, then the larger total. Candidates level at one stage have none.',
});

/**
 * Each candidate's place in the order of election: the records' (electedOrder) where they carry
 * one, else derived from the count where unambiguous (core electionOrder), marked derived.
 * @param {Json[]} candidates @param {{ quota?: Json }} contest
 * @returns {Array<{ order: number | null, derived: boolean }>}
 */
export function electedOrders(candidates, { quota = null } = {}) {
  if (candidates.some((c) => Number(c?.electedOrder) > 0)) {
    return candidates.map((c) => ({ order: Number(c?.electedOrder) > 0 ? Number(c.electedOrder) : null, derived: c?.electedOrderBasis !== 'source' }));
  }
  const stages = contestStages(candidates, { quota });
  return electionOrder(candidates.map((c, i) => ({ elected: c?.elected, electedAt: stages[i]?.electedAt ?? null, counts: c?.counts })), { quota })
    .map((o) => ({ order: o.order, derived: o.order !== null }));
}

/**
 * A contest's count figures as Browse shows them (owner, 28 Nov 2026): the value of one ballot
 * paper (the Seanad panels, 1,000: the figures show votes, with a switch to the printed values)
 * and the note on the non-transferable row by system.
 * @param {{ bodySlug?: Json, votingSystem?: Json }} contest
 */
export function countFigures(contest) {
  return { paperValue: paperValueFor(contest), ntNote: nonTransferableNoteFor(contest) };
}

/** The non-transferable row's notes by system (the registry's nonTransferableNotes picks one). */
export const NT_NOTE_TEXT = Object.freeze({
  ni: 'Papers with no further usable preference, plus the votes lost by rounding fractional transfer values down to two decimal places.',
  irish: 'Non-transferable papers not effective: papers with no further preference for a candidate still in the count.',
  'seanad-panels': 'Papers with no further usable preference. The value lost by disregarding fractions is recorded separately on the result sheet.',
});

/**
 * The header rows of a record: the curated facts, then the graph's pinned statements that say
 * something the curated rows do not. A row that repeats the page's title ("Name: Gerry Adams"
 * under the heading "Gerry Adams") goes, and a pinned statement whose meaning a curated row
 * already has ("Member of political party or label" beside "Parties") goes (Browse review C2).
 * @param {Json[][]} curated  [label, value] rows
 * @param {Json[][]} pinned   [label, value] rows from the graph
 * @param {{ title?: string, sameAs?: Readonly<Record<string, string>> }} [options]
 * @returns {Json[][]}
 */
export function headerRows(curated, pinned, { title = '', sameAs = PINNED_SAME_AS } = {}) {
  const empty = (/** @type {Json} */ v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
  const fold = (/** @type {Json} */ v) => String(v ?? '').trim().toLowerCase();
  const rows = curated.filter(([label, value]) => !empty(value) && !(['name', 'office'].includes(fold(label)) && fold(value) === fold(title)));
  const labels = new Set(rows.map(([label]) => fold(label)));
  for (const [label, value] of pinned) {
    if (empty(value)) continue;
    const key = fold(label);
    const same = Object.hasOwn(sameAs, key) ? String(sameAs[key]).split('|').map(fold) : [];
    if (labels.has(key) || same.some((label) => labels.has(label))) continue;
    labels.add(key);
    rows.push([label, value]);
  }
  return rows;
}

/** A pinned statement's label -> the curated header labels (any of them, "|"-separated) that already say it. */
export const PINNED_SAME_AS = Object.freeze(/** @type {Record<string, string>} */ ({
  'member of political party or label': 'parties',
  'elected body': 'elected to|body',
  'political office': 'offices',
  constituency: 'constituencies',
  date: 'date',
}));

/**
 * A statement's date (its date or point-in-time qualifier, or its own value when it is a date),
 * for ordering a property's values in time; '' when it has none.
 * @param {Json} statement
 */
export function statementDate(statement) {
  const qualifiers = Array.isArray(statement?.qualifiers) ? statement.qualifiers : [];
  const q = qualifiers.find((/** @type {Json} */ x) => ['cg:property:date', 'cg:property:point-in-time', 'cg:property:start-time'].includes(x?.propertyId));
  const text = String(q?.valueText || q?.valueLabel || (statement?.valueType === 'date' ? statement.valueText || statement.valueLabel : '') || '');
  return /^\d{4}/.test(text) ? text : '';
}

/**
 * A property's values in time order, oldest first (as the Contests table above them), the undated
 * after the dated in their own order (Browse review D1: register records were in no order).
 * @template T
 * @param {T[]} statements
 * @returns {T[]}
 */
export function orderStatements(statements) {
  return statements.map((statement, index) => ({ statement, index, date: statementDate(statement) }))
    .sort((a, b) => (a.date && b.date ? a.date.localeCompare(b.date) : a.date ? -1 : b.date ? 1 : 0) || a.index - b.index)
    .map((entry) => entry.statement);
}

/**
 * True for a reference to one of Civgraph's own generated indexes ("Compiled in Civgraph Browse
 * person index"): where a fact was compiled, never where it came from.
 * @param {Json} reference
 */
export function isCompiledInReference(reference) {
  return reference?.sourceKind === 'generated-browse-index' || /^cg:source:civgraph-browse-/.test(String(reference?.sourceId || ''));
}

/**
 * A statement's references as the page lists them: Civgraph's own indexes left out (a circular
 * reference, Browse review D1), and each source once (by its link, else its title and date).
 * @param {Json[]} references
 * @returns {Json[]}
 */
export function publicReferences(references) {
  const seen = new Set();
  /** @type {Json[]} */
  const out = [];
  for (const reference of references || []) {
    if (!reference || isCompiledInReference(reference)) continue;
    const key = String(reference.sourceUrl || `${reference.sourceTitle || reference.sourceRecordId || ''}|${reference.date || ''}`).trim().toLowerCase();
    if (!key || key === '|' || seen.has(key)) continue;
    seen.add(key);
    out.push(reference);
  }
  return out;
}

/** The qualifiers of a statement a reader does not need beside its value. */
const HIDDEN_QUALIFIERS = new Set(['cg:property:name', 'cg:property:elected', 'cg:property:source-row-count', 'cg:property:source-kind']);

/**
 * A qualifier as the facts panel shows it: its label and its value formatted (numbers with
 * separators, dates as the site writes them, a candidature's status as the Contests table words
 * it, text decoded). The value of "first preference votes" on a first-past-the-post contest is
 * its votes: the qualifier is labelled "votes" there.
 * @param {Json} qualifier
 * @param {{ formatNumber: (n: number) => string, formatDate: (d: string) => string, statement?: Json }} format
 * @returns {{ label: string, value: string } | null}
 */
export function qualifierText(qualifier, { formatNumber, formatDate, statement = null }) {
  const id = String(qualifier?.propertyId || '');
  if (!id || HIDDEN_QUALIFIERS.has(id)) return null;
  const raw = String(qualifier.valueLabel ?? qualifier.valueText ?? qualifier.valueId ?? '').trim();
  if (!raw) return null;
  let label = String(qualifier.propertyLabel || id.replace(/^cg:property:/, '').replace(/-/g, ' '));
  let value = repairText(raw);
  if (qualifier.valueType === 'number' && /^-?\d+(\.\d+)?$/.test(raw)) value = formatNumber(Number(raw));
  else if (qualifier.valueType === 'date' || /^\d{4}-\d{2}(-\d{2})?$/.test(raw)) value = formatDate(raw);
  if (id === 'cg:property:candidature-status') {
    const qualifiers = Array.isArray(statement?.qualifiers) ? statement.qualifiers : [];
    const elected = qualifiers.find((/** @type {Json} */ q) => q?.propertyId === 'cg:property:elected');
    value = contestOutcome({ status: raw, elected: elected ? /^(yes|true)$/i.test(String(elected.valueText || elected.valueLabel)) : undefined }) || value;
    label = 'result';
  }
  if (id === 'cg:property:first-preference-votes' && /house-of-commons|westminster/.test(String(statement?.valueId || ''))) label = 'votes';
  return { label, value };
}

/**
 * An election's sources as one row a source, not one a link: the untitled pages of one site
 * ("electionsireland.org", one page a contest) are one row, with the contests they cover summed
 * (Browse review C5: 30 identical "electionsireland.org, 1 of 30" rows on the 1927 election).
 * Titled sources stay as they are, in the order given.
 * @param {Json[]} sources  { title, publisher, url, host, kind, contests, archiveUrl, urlDead }
 * @returns {Json[]} the same shape; a merged row has `pages` (how many links it stands for) and
 *   the url of its site
 */
export function groupElectionSources(sources) {
  /** @type {Json[]} */
  const out = [];
  /** @type {Map<string, Json>} */
  const byHost = new Map();
  for (const source of sources || []) {
    const title = String(source?.title || '').trim();
    const host = String(source?.host || '').replace(/^www\./, '');
    if (title || !host) { out.push(source); continue; }
    const merged = byHost.get(host);
    if (merged) {
      merged.contests = (Number(merged.contests) || 0) + (Number(source.contests) || 0);
      merged.pages += 1;
      continue;
    }
    const row = { ...source, title: host, pages: 1, url: source.url, contests: Number(source.contests) || 0, archiveUrl: null, urlDead: null };
    byHost.set(host, row);
    out.push(row);
  }
  for (const row of byHost.values()) {
    if (row.pages > 1) row.url = `https://${row.host}/`;
  }
  return out;
}

/**
 * A text's shape with its letters' accents and any replacement character made one wildcard, so
 * "F\ufffdile" and "Féile" have one shape.
 * @param {string} text
 */
const textShape = (text) => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '?').toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The words of some texts that are spelt with letters beyond ASCII, by their shape (textShape):
 * the vocabulary that repairWords mends damaged words from. A shape spelt two ways is left out.
 * @param {unknown[]} texts
 * @returns {Map<string, string>}
 */
export function accentedWords(texts) {
  /** @type {Map<string, string | null>} */
  const out = new Map();
  for (const text of texts) {
    for (const word of decodeEntities(text).match(/[\p{L}\p{M}'’]+/gu) || []) {
      if (word.includes('\ufffd') || /^[\x00-\x7f]+$/.test(word)) continue;
      const shape = textShape(word);
      out.set(shape, out.has(shape) && out.get(shape) !== word ? null : word);
    }
  }
  return /** @type {Map<string, string>} */ (new Map([...out].filter(([, word]) => word)));
}

/**
 * Text with each word a wrong decoding damaged ("F\ufffdile") mended from a word of the same
 * shape the same record spells correctly ("Féile"); a word with no such twin is left as it is.
 * @param {string} text
 * @param {Map<string, string>} vocabulary  accentedWords
 */
export function repairWords(text, vocabulary) {
  if (!text.includes('\ufffd') || !vocabulary.size) return text;
  return text.replace(/[\p{L}\p{M}'’\ufffd]+/gu, (word) => (word.includes('\ufffd') && vocabulary.get(textShape(word))) || word);
}

/**
 * A register entry's interests with categories that differ only in case merged into one
 * ("Unremunerated Interests" and "Unremunerated interests", Browse review C8): the first
 * spelling is kept, the texts joined (a text the other already says, in a better spelling, once),
 * nil only if every part was nil. Damaged words are mended from the record's own spellings.
 * @param {Json[]} interests
 * @returns {Json[]}
 */
export function mergeInterestCategories(interests) {
  const vocabulary = accentedWords((interests || []).flatMap((i) => [i?.category, i?.interestText, i?.interestSummary]));
  const mend = (/** @type {unknown} */ t) => repairWords(repairText(t), vocabulary);
  /** @type {Map<string, Json>} */
  const byCategory = new Map();
  /** @type {Json[]} */
  const out = [];
  for (const interest of interests || []) {
    const key = mend(interest?.category || '').trim().toLowerCase();
    const existing = key ? byCategory.get(key) : null;
    if (!existing) {
      const copy = { ...interest };
      if (copy.interestText) copy.interestText = mend(copy.interestText);
      if (key) byCategory.set(key, copy);
      out.push(copy);
      continue;
    }
    /** @type {Map<string, string>} */
    const byShape = new Map();
    for (const text of [existing.interestText || existing.interestSummary, interest.interestText || interest.interestSummary]) {
      const mended = mend(text).trim();
      if (!mended) continue;
      const shape = textShape(mended.replace(/[.\s]+$/, ''));
      const kept = byShape.get(shape);
      // Of two spellings of one text, the one without a replacement character.
      if (!kept || (kept.includes('\ufffd') && !mended.includes('\ufffd'))) byShape.set(shape, mended);
    }
    existing.interestText = [...byShape.values()].join(' ');
    existing.isNone = Boolean(existing.isNone && interest.isNone);
    existing.sourceRefs = [...(existing.sourceRefs || []), ...(interest.sourceRefs || [])];
  }
  return out;
}

/**
 * A register entry's sources, each once (they were repeated under every category, Browse review
 * C8): one a title and date, the linked copy kept where one of them has a link; in the order
 * first met, the entry's own sources first.
 * @param {Json} item
 * Each says what its link opens (a PDF, a web page): an edition was often published both ways.
 * @returns {{ title: string, url: string, date: string, format: string }[]}
 */
export function registerSources(item) {
  const refs = [
    ...(Array.isArray(item?.sourceRefs) ? item.sourceRefs : []),
    ...(Array.isArray(item?.interests) ? item.interests.flatMap((/** @type {Json} */ i) => (Array.isArray(i?.sourceRefs) ? i.sourceRefs : [])) : []),
  ];
  /** @type {Map<string, { title: string, url: string, date: string, format: string }>} */
  const byKey = new Map();
  const formatOf = (/** @type {string} */ url) => (/\.pdf(?:$|[?#])/i.test(url) ? 'PDF' : /\.html?(?:$|[?#])/i.test(url) ? 'web page' : '');
  const urls = new Set();
  for (const ref of refs) {
    const url = /^https?:\/\//i.test(String(ref?.sourceUrl || '')) ? String(ref.sourceUrl) : '';
    const title = repairText(ref?.sourceTitle || '').trim();
    const date = String(ref?.date || ref?.editionDate || '').trim();
    if (!url && !title) continue;
    if (url && urls.has(url)) continue;
    const key = title ? `${title}|${date}`.toLowerCase() : url;
    const kept = byKey.get(key);
    if (kept) {
      if (url && !kept.url) { kept.url = url; kept.format = formatOf(url); urls.add(url); }
      else if (url && kept.url !== url) { urls.add(url); byKey.set(`${key}|${url}`, { title, url, date, format: formatOf(url) }); }
      continue;
    }
    if (url) urls.add(url);
    byKey.set(key, { title: title || url, url, date, format: url ? formatOf(url) : '' });
  }
  return [...byKey.values()];
}

/**
 * The fields of a record that are the data pipeline's own state, never shown to a reader
 * (Browse review C3): matching counts, placeholders, parent keys, thumbnails' asset ids, source
 * row counts and the like.
 */
export const PIPELINE_FIELDS = Object.freeze(new Set([
  'matchedCount', 'unmatchedCount', 'matched', 'matchedFeature', 'placeholder', 'parentElectionKey', 'parentKey',
  'electionKey', 'entryKind', 'resultKind', 'sourceRowCount', 'sourceCount', 'duplicateSourceRowCount',
  'thumbnailAsset', 'thumb', 'ord', 'grp', 'of', 'rawMetadata', 'publicationStatus', 'recordKind',
]));

/**
 * A subtitle with the pipeline's words taken out: "30 constituencies; 30 unmatched" is
 * "30 constituencies", and " / " separators become " · ".
 * @param {unknown} subtitle
 */
export function publicSubtitle(subtitle) {
  return enDashYears(String(subtitle ?? '')
    .split(/\s*;\s*/)
    .filter((part) => !/\bunmatched\b|\bmatched\b|placeholder/i.test(part))
    .join('; ')
    .replace(/\s+\/\s+/g, ' · ')
    .trim());
}
