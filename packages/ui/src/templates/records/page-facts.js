/**
 * The facts the server-rendered record pages derive from their records (Browse review phase 2,
 * 28 Nov 2026), as pure functions: a person's seats and party years from their contests, the
 * identifiers in their official records, an election's sources grouped by publisher, the
 * previous and next contest of a constituency, a register entry's interests in the register's
 * order and their texts' fields. The templates (person.js, election.js, register-interest.js,
 * office.js, map.js) render what these return; the record-templates unit test holds them.
 *
 * Nothing here writes a sentence: every value is a fact of the record, grouped or counted. The
 * text repairs and the register's field names follow the Browse client's record model
 * (site/browse/record-model.js) and its register panel, which the served page cannot share with
 * the server (packages/ui is not served); they are the server's own, under their own names.
 */
import { slugify } from '@civgraph/core/format.js';
import providersSlice from '@civgraph/registries/browser/providers.mjs';

/** A value parsed from a record's JSON. @typedef {ReturnType<JSON['parse']>} Json */

/**
 * @typedef {{ key?: string, title?: string, date?: string, year?: number | null, constituency?: string,
 *   party?: string, elected?: boolean, status?: string }} Candidacy  one of a person's contests
 * @typedef {{ constituency: string, body: string, bodySlug: string, runs: [number, number][] }} SeatRun
 *   a seat won: the year runs of its consecutive wins
 * @typedef {{ party: string, from: number | null, to: number | null, contests: number, first: Candidacy, last: Candidacy }} PartySpan
 * @typedef {{ title?: string | null, publisher?: string | null, url?: string | null, host?: string | null,
 *   contests?: number | null, archiveUrl?: string | null }} SourceRow  a citation of an election's results
 * @typedef {{ provider: string, contests: number, items: { label: string, url?: string, note?: string }[] }} ProviderGroup
 */

/** The named HTML entities source text is seen to carry. */
const ENTITIES = Object.freeze(/** @type {Record<string, string>} */ ({
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', pound: '£', euro: '€',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú',
}));

/**
 * Source text as the page shows it: entities decoded ("F&eacute;ile" is "Féile"), and the
 * replacement character a wrong decoding left mended where the character is certain (before a
 * figure a pound sign, between spaces a dash, after a plural "s" an apostrophe).
 * @param {unknown} value
 * @returns {string}
 */
export function repairedText(value) {
  return String(value ?? '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
      if (name[0] === '#') {
        const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
      }
      return Object.hasOwn(ENTITIES, name) ? /** @type {string} */ (ENTITIES[name]) : whole;
    })
    .replace(/(^|\s)�(?=\s)/g, '$1–')
    .replace(/�(?=\d)/g, '£')
    .replace(/(\w)s�(?=\s)/g, '$1s’');
}

/** A year of a date or year ("1983-06-09" is 1983), or null. @param {unknown} value */
export const leadingYear = (value) => {
  const m = /^(\d{4})/.exec(String(value ?? '').trim());
  return m ? Number(m[1]) : null;
};

/** The body slug of an election key ("dail-eireann__2016-02-26" is "dail-eireann"). @param {unknown} key */
export const bodySlugOfKey = (key) => String(key || '').split('__')[0] || '';

/**
 * The name of the body an election key belongs to, as the person record names its bodies (its
 * `bodies`, matched by slug), else ''.
 * @param {unknown} key
 * @param {readonly unknown[] | null | undefined} bodies
 */
export function bodyNameOfKey(key, bodies) {
  const slug = bodySlugOfKey(key);
  const name = (bodies || []).map(String).find((b) => slugify(b) === slug);
  return name || '';
}

/**
 * The constituency page of a contest a person stood in: /browse/constituencies/<body>-<seat>, when
 * the page links to it (its slug is among `linked`, the person's links to constituencies); else ''.
 * @param {Pick<Candidacy, 'key' | 'constituency'>} row
 * @param {readonly string[]} linked
 */
export function constituencyPath(row, linked) {
  if (!row.key || !row.constituency) return '';
  const slug = `${bodySlugOfKey(row.key)}-${slugify(row.constituency)}`;
  return linked.includes(slug) ? `/browse/constituencies/${encodeURIComponent(slug)}` : '';
}

/**
 * Oldest first, the undated last, else in their own order.
 * @template {Candidacy} T
 * @param {readonly T[] | null | undefined} rows
 * @returns {T[]}
 */
export function oldestFirst(rows) {
  return (rows || []).map((row, i) => ({ row, i }))
    .sort((a, b) => {
      const da = String(a.row.date || a.row.year || '');
      const db = String(b.row.date || b.row.year || '');
      return (da && db ? da.localeCompare(db) : da ? -1 : db ? 1 : 0) || a.i - b.i;
    })
    .map(({ row }) => row);
}

/**
 * Year runs ([[1983, 1987], [1997, 2010]]) of a seat's wins: consecutive wins are one run, a
 * contest there not won ends it.
 * @param {readonly Candidacy[]} rows  one seat's contests, oldest first
 * @returns {[number, number][]}
 */
function winRuns(rows) {
  /** @type {[number, number][]} */
  const runs = [];
  let open = false;
  for (const row of rows) {
    const year = leadingYear(row.date) ?? (Number(row.year) || null);
    if (!row.elected) { open = false; continue; }
    if (year === null) continue;
    const last = runs[runs.length - 1];
    if (open && last) last[1] = year;
    else runs.push([year, year]);
    open = true;
  }
  return runs;
}

/**
 * The seats a person won, by body and constituency, in the order first won, each with the year
 * runs of its wins (the elections they were returned at, not their tenure).
 * @param {readonly Candidacy[] | null | undefined} elections
 * @param {readonly unknown[] | null | undefined} bodies  the record's bodies, by name
 * @returns {SeatRun[]}
 */
export function seatRuns(elections, bodies) {
  /** @type {Map<string, { constituency: string, bodySlug: string, rows: Candidacy[] }>} */
  const seats = new Map();
  for (const row of oldestFirst(elections)) {
    if (!row.key || !row.constituency) continue;
    const bodySlug = bodySlugOfKey(row.key);
    const id = `${bodySlug}\u0000${slugify(row.constituency)}`;
    const seat = seats.get(id);
    if (seat) seat.rows.push(row);
    else seats.set(id, { constituency: row.constituency, bodySlug, rows: [row] });
  }
  return [...seats.values()]
    .map((s) => ({ constituency: s.constituency, body: bodyNameOfKey(s.rows[0]?.key, bodies), bodySlug: s.bodySlug, runs: winRuns(s.rows) }))
    .filter((s) => s.runs.length);
}

/** "1983–1987, 1997–2010" (a run of one year is that year). @param {readonly [number, number][]} runs */
export const runsText = (runs) => runs.map(([a, b]) => (a === b ? String(a) : `${a}–${b}`)).join(', ');

/**
 * The parties a person stood for, in the order first stood for, with the years of their first and
 * last contest for each and those two contests (whose sources the page cites for the years).
 * @param {readonly Candidacy[] | null | undefined} elections
 * @returns {PartySpan[]}
 */
export function partySpans(elections) {
  /** @type {Map<string, PartySpan>} */
  const spans = new Map();
  for (const row of oldestFirst(elections)) {
    const party = String(row.party || '').trim();
    if (!party) continue;
    const year = leadingYear(row.date) ?? (Number(row.year) || null);
    const span = spans.get(party);
    if (!span) { spans.set(party, { party, from: year, to: year, contests: 1, first: row, last: row }); continue; }
    span.contests += 1;
    span.last = row;
    if (year !== null) {
      span.from = span.from === null ? year : Math.min(span.from, year);
      span.to = span.to === null ? year : Math.max(span.to, year);
    }
  }
  return [...spans.values()];
}

/**
 * The identifier an official record's address carries: the member id of the UK Parliament, the
 * Oireachtas member code, Democracy Club's person number, the Assembly's person id, a Wikidata
 * item. '' when the address carries none of these.
 * @param {unknown} url
 */
export function profileIdentifier(url) {
  const href = String(url || '');
  const patterns = [
    /members\.parliament\.uk\/member\/(\d+)/i,
    /oireachtas\.ie\/[a-z]{2}\/members\/member\/([^/?#]+)/i,
    /whocanivotefor\.co\.uk\/person\/(\d+)/i,
    /niassembly\.gov\.uk\/[^?#]*[?&]per(?:son)?id=(\d+)/i,
    /wikidata\.org\/wiki\/(Q\d+)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(href);
    if (m?.[1]) return decodeURIComponent(m[1]);
  }
  return '';
}

/**
 * The identifiers of a person's official records for the header: one per record that names an
 * identifier in its address, by source; Wikidata only when the record has no Wikidata id of its own.
 * @param {readonly { source?: string, label?: string, url?: string }[] | null | undefined} profiles
 * @param {{ wikidata?: string | null }} [options]
 * @returns {{ label: string, value: string, href: string }[]}
 */
export function profileIds(profiles, { wikidata = null } = {}) {
  /** @type {{ label: string, value: string, href: string }[]} */
  const out = [];
  for (const p of profiles || []) {
    const value = profileIdentifier(p.url);
    if (!value || !/^https?:\/\//i.test(String(p.url || ''))) continue;
    if (wikidata && /^Q\d+$/.test(value)) continue;
    const label = String(p.source || p.label || '').trim();
    if (!label || out.some((row) => row.label === label && row.value === value)) continue;
    out.push({ label, value, href: String(p.url) });
  }
  return out;
}

/** A site's name from a URL ("www.electionsireland.org/..." is "electionsireland.org"). @param {unknown} url */
const siteName = (url) => {
  const m = /^https?:\/\/([^/?#]+)/i.exec(String(url || ''));
  return m?.[1] ? m[1].replace(/^www\./i, '').toLowerCase() : '';
};

/**
 * Whether a citation is Civgraph's own index (the compiled-records line, a Browse page or file):
 * where a fact was compiled, never where it came from.
 * @param {{ title?: string | null, url?: string | null }} row
 */
export const ownIndexSource = (row) => /compiled in civgraph/i.test(`${row.title || ''} ${row.url || ''}`)
  || /^\/(data\/)?browse\//.test(String(row.url || ''));

/**
 * An election's or a person's sources grouped by who published them (Browse review C5 and phase
 * 0.7): one group a publisher (the citation's publisher, else its site). In a group, the titled
 * sources are listed one by one; the untitled pages of one site (one a contest) are one item, the
 * site, with how many pages it stands for. `contests` sums the contests each row covers (an
 * election's source rows carry their count; a person's, one a contest), at most `total`.
 * @param {readonly SourceRow[] | null | undefined} rows
 * @param {{ total?: number }} [options]
 * @returns {ProviderGroup[]}
 */
export function providerGroups(rows, { total = Infinity } = {}) {
  /** @type {Map<string, { provider: string, contests: number, titled: Map<string, { label: string, url?: string, note?: string }>, pages: Set<string>, host: string }>} */
  const groups = new Map();
  for (const row of rows || []) {
    if (ownIndexSource(row)) continue;
    const url = /^https?:\/\//i.test(String(row.url || '')) ? String(row.url) : '';
    const host = String(row.host || '').replace(/^www\./i, '').toLowerCase() || siteName(url);
    const title = repairedText(row.title).trim();
    const publisher = repairedText(row.publisher).trim();
    const provider = publisher || host || title;
    if (!provider) continue;
    const id = provider.toLowerCase();
    let group = groups.get(id);
    if (!group) { group = { provider, contests: 0, titled: new Map(), pages: new Set(), host }; groups.set(id, group); }
    group.contests += Number(row.contests) > 0 ? Number(row.contests) : 1;
    if (title && title.toLowerCase() !== provider.toLowerCase()) {
      const key = url || title.toLowerCase();
      if (!group.titled.has(key)) group.titled.set(key, { label: title, ...(url ? { url } : {}), ...(publisher ? { note: publisher } : {}) });
    } else if (url) group.pages.add(url);
    else group.pages.add(`${provider}\u0000`);
  }
  return [...groups.values()].map((g) => {
    const pages = [...g.pages].filter((p) => !p.endsWith('\u0000'));
    /** @type {{ label: string, url?: string, note?: string }[]} */
    const items = [...g.titled.values()];
    if (pages.length === 1) items.push({ label: g.provider, url: /** @type {string} */ (pages[0]) });
    else if (pages.length > 1) items.push({ label: g.provider, url: g.host ? `https://${g.host}/` : /** @type {string} */ (pages[0]), note: `${pages.length} pages` });
    else if (!items.length) items.push({ label: g.provider });
    return { provider: g.provider, contests: Math.min(g.contests, total), items };
  }).sort((a, b) => b.contests - a.contests);
}

/**
 * The contest before and after one in its constituency's list (a constituency record's contests,
 * newest first): previous is the older one.
 * @template {{ slug?: string }} T
 * @param {readonly T[] | null | undefined} contests
 * @param {string} slug  the contest page's slug
 * @returns {{ previous: T | null, next: T | null }}
 */
export function seriesNeighbours(contests, slug) {
  const list = contests || [];
  const i = list.findIndex((c) => c.slug === slug);
  if (i < 0) return { previous: null, next: null };
  return { previous: list[i + 1] || null, next: i > 0 ? list[i - 1] || null : null };
}

/**
 * The publisher page slug of a provider name: its id in the providers registry (by full name,
 * short name or alias), else the name slugified. The page links to it only when the record's links
 * name that publisher.
 * @param {unknown} name
 */
export function publisherSlug(name) {
  const text = String(name || '').trim();
  if (!text) return '';
  for (const entry of /** @type {Json[]} */ (providersSlice.providers || [])) {
    const [id, full, short, aliases] = /** @type {[string, string, string, string[] | undefined]} */ (entry);
    if (text === full || text === short || (aliases || []).includes(text)) return id;
  }
  return slugify(text);
}

/**
 * Each provider with the publisher page it links to: the registry's (or the name's) slug when the
 * record links to it; else, when the record names one provider and links one publisher, that one.
 * @param {readonly unknown[]} names
 * @param {readonly string[]} linked  the record's links to publishers
 * @returns {{ name: string, href: string }[]}
 */
export function publisherLinks(names, linked) {
  const list = names.map((n) => String(n || '').trim()).filter(Boolean);
  return list.map((name) => {
    const slug = publisherSlug(name);
    const target = linked.includes(slug) ? slug : list.length === 1 && linked.length === 1 ? linked[0] : '';
    return { name, href: target ? `/browse/publishers/${encodeURIComponent(target)}` : '' };
  });
}

/** The labels a register entry's text is divided by, as the registers print them. */
export const INTEREST_FIELDS = Object.freeze([
  'Summary', 'Description', 'Regularity Of Payment', 'Period For Hours Worked', 'Payment Type', 'Monetary Value',
  'Hours Worked', 'Registration Date', 'Published Date', 'Parent interest details', 'Job Title', 'Payer Name',
  'Payer Public Address', 'Location', 'Property Owner Details', 'Is Land', 'Country', 'Land Use',
  'Miscellaneous Interest Type', 'Name of donor', 'Address of donor', 'Amount of donation', 'Date received',
  'Date accepted', 'Destination', 'Purpose of visit', 'Who paid', 'Value',
]);

const FIELD_PATTERN = new RegExp(`(^|\\s)(${INTEREST_FIELDS.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}):\\s*`, 'gi');

/**
 * A declared interest's text divided into its fields ("Payer Name: …"), with any text before the
 * first field. A text with fewer than two fields is all leading text.
 * @param {unknown} text
 * @returns {{ leading: string, fields: [string, string][] }}
 */
export function interestFields(text) {
  const clean = repairedText(text)
    .replace(/([a-z)])([A-Z][a-z]+ interest details:)/g, '$1 $2')
    .replace(/(\d{4})(Parent interest details:)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  const matches = [...clean.matchAll(FIELD_PATTERN)];
  if (matches.length < 2) return { leading: clean, fields: [] };
  const first = /** @type {RegExpExecArray} */ (matches[0]);
  /** @type {[string, string][]} */
  const fields = [];
  for (let i = 0; i < matches.length; i += 1) {
    const m = /** @type {RegExpExecArray} */ (matches[i]);
    const start = m.index + m[0].length;
    const end = i + 1 < matches.length ? /** @type {RegExpExecArray} */ (matches[i + 1]).index : clean.length;
    const value = clean.slice(start, end).trim();
    const label = String(m[2]).replace(/\b(Of|For|And|The|In|Uk)\b/g, (w) => (w.toLowerCase() === 'uk' ? 'UK' : w.toLowerCase()));
    if (value) fields.push([label, value]);
  }
  return { leading: clean.slice(0, first.index + String(first[1]).length).trim(), fields };
}

/**
 * @typedef {{ category?: string, interestText?: string, interestSummary?: string, isNone?: boolean,
 *   sourceRefs?: Json[] }} Interest  one declared interest of a register entry
 */

/**
 * A register entry's interests, one a category (categories that differ only in case are one, the
 * first spelling kept, their texts joined, nil only if every part was), in the order of the
 * entry's own category list, then any category it does not list, in their order.
 * @param {readonly Interest[] | null | undefined} interests
 * @param {readonly unknown[] | null | undefined} categories
 * @returns {Interest[]}
 */
export function orderedInterests(interests, categories) {
  const fold = (/** @type {unknown} */ c) => repairedText(c).trim().toLowerCase();
  /** @type {Map<string, Interest>} */
  const byCategory = new Map();
  /** @type {Interest[]} */
  const loose = [];
  for (const interest of interests || []) {
    const key = fold(interest.category);
    const text = repairedText(interest.interestText || interest.interestSummary || '').trim();
    const kept = key ? byCategory.get(key) : undefined;
    if (!kept) {
      const copy = { ...interest, interestText: text };
      if (key) byCategory.set(key, copy); else loose.push(copy);
      continue;
    }
    if (text && !String(kept.interestText || '').includes(text)) kept.interestText = [kept.interestText, text].filter(Boolean).join(' ');
    kept.isNone = Boolean(kept.isNone && interest.isNone);
    kept.sourceRefs = [...(kept.sourceRefs || []), ...(interest.sourceRefs || [])];
  }
  const order = (categories || []).map(fold);
  const rank = (/** @type {string} */ key) => (order.includes(key) ? order.indexOf(key) : order.length);
  return [...byCategory.entries()]
    .map(([key, interest], i) => ({ interest, r: rank(key), i }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(({ interest }) => interest)
    .concat(loose);
}

/**
 * A register entry's sources, each once (title and date, the linked copy kept), the entry's own
 * first, then its interests'; each says what its link opens (a PDF, a web page).
 * @param {{ sourceRefs?: Json[], interests?: Interest[] } | null | undefined} item
 * @returns {{ title: string, url: string, date: string, format: string }[]}
 */
export function registerSourceList(item) {
  const refs = [...(item?.sourceRefs || []), ...(item?.interests || []).flatMap((i) => i.sourceRefs || [])];
  /** @type {Map<string, { title: string, url: string, date: string, format: string }>} */
  const byKey = new Map();
  const formatOf = (/** @type {string} */ url) => (/\.pdf(?:$|[?#])/i.test(url) ? 'PDF' : /\.html?(?:$|[?#])/i.test(url) ? 'web page' : '');
  for (const ref of refs) {
    const url = /^https?:\/\//i.test(String(ref?.sourceUrl || '')) ? String(ref.sourceUrl) : '';
    const title = repairedText(ref?.sourceTitle || '').trim();
    const date = String(ref?.date || ref?.editionDate || '').trim();
    if (!url && !title) continue;
    const key = url || `${title}|${date}`.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, { title: title || url, url, date, format: url ? formatOf(url) : '' });
  }
  return [...byKey.values()];
}

/**
 * A count-by-count table's rows: each candidate (in the page's order, by their ord) with their
 * total at each count, '' where the count did not record one; and how many counts there were.
 * @param {readonly { ord: number }[]} candidates
 * @param {readonly { ord: number, countNumber: number, totalVotes: number | null }[] | null | undefined} counts
 * @returns {{ counts: number, rows: { ord: number, totals: (number | null)[] }[] }}
 */
export function countGrid(candidates, counts) {
  const list = counts || [];
  const n = list.reduce((max, c) => Math.max(max, Number(c.countNumber) || 0), 0);
  if (!n) return { counts: 0, rows: [] };
  /** @type {Map<number, (number | null)[]>} */
  const byOrd = new Map();
  for (const c of list) {
    const k = Number(c.countNumber);
    if (!(k >= 1)) continue;
    let totals = byOrd.get(c.ord);
    if (!totals) { totals = Array.from({ length: n }, () => null); byOrd.set(c.ord, totals); }
    totals[k - 1] = c.totalVotes === null || c.totalVotes === undefined ? null : Number(c.totalVotes);
  }
  return { counts: n, rows: candidates.filter((c) => byOrd.has(c.ord)).map((c) => ({ ord: c.ord, totals: /** @type {(number | null)[]} */ (byOrd.get(c.ord)) })) };
}

/**
 * An election card's references as the page numbers them: label and link only (the notes are the
 * build's words), without the placeholders that stand for the contests' own sources (a result
 * reference with no link) and without a work already cited under the start of its title
 * (`cited`, the labels numbered so far).
 * @param {readonly { label?: string, url?: string, role?: string }[] | null | undefined} references
 * @param {readonly (string | null | undefined)[]} [cited]
 * @returns {{ label: string, url?: string }[]}
 */
export function cardReferences(references, cited = []) {
  const seen = cited.map((l) => String(l || '').trim().toLowerCase()).filter(Boolean);
  /** @type {{ label: string, url?: string }[]} */
  const out = [];
  for (const r of references || []) {
    const label = repairedText(r.label).trim();
    const url = /^https?:\/\//i.test(String(r.url || '')) ? String(r.url) : '';
    if (!label || (!url && /result-source$/.test(String(r.role || '')))) continue;
    const lower = label.toLowerCase();
    if (!url && seen.some((s) => lower.startsWith(s) || s.startsWith(lower))) continue;
    seen.push(lower);
    out.push(url ? { label, url } : { label });
  }
  return out;
}

/**
 * The label of each kind of party event (keyed for translation in data/i18n/strings/browse.txt).
 * A party's timeline is shown as facts: a date, one of these labels, and what it links to. The
 * build's stock sentences ("Founded.", "First contest in Civgraph's records: ...") are never shown.
 * @type {Readonly<Record<string, string>>}
 */
export const PARTY_EVENT_LABELS = Object.freeze({
  founded: 'Founded',
  'first-contest': 'First contest on record',
  'last-contest': 'Latest contest on record',
  split: 'Split',
  'split-from': 'Formed by a split',
  renamed: 'Renamed',
  'merged-into': 'Merged into another party',
  're-formed': 'Re-formed',
  'began-organising-in-ni': 'Began organising in Northern Ireland',
  dissolved: 'Dissolved',
  note: 'Note',
});

/** The sentences the build writes for an event, which a page never shows as text. */
const STOCK_EVENT_TEXT = /^(?:Founded|Dissolved|Re-formed|Formed by a split|Merged into another party|Began organising in Northern Ireland)\.\s*/;
const RECORDS_EVENT_TEXT = /^(?:First|Latest) contest in Civgraph['’]s records: (.+?)\.?$/;

/**
 * One party timeline event as facts.
 * @param {{ kind?: string, text?: string, electionKey?: string, related?: { slug?: string, title?: string, relation?: string }[] }} event
 * @returns {{ label: string, election: { key: string, title: string } | null, related: { slug?: string, title: string }[], detail: string }}
 *   detail is the event's own text when it is more than the build's stock sentence (a cited note
 *   or account from the lineage research), else ''
 */
export function partyEventFacts(event) {
  const text = String(event?.text || '').trim();
  const records = RECORDS_EVENT_TEXT.exec(text);
  // An election's event names the election: the title in the build's sentence, or the text itself.
  const election = event?.electionKey ? { key: String(event.electionKey), title: records?.[1] || text || String(event.electionKey) } : null;
  const detail = election ? '' : text.replace(STOCK_EVENT_TEXT, '').trim();
  return {
    label: PARTY_EVENT_LABELS[String(event?.kind || '')] || PARTY_EVENT_LABELS['note'] || 'Note',
    election,
    related: (event?.related || []).filter((r) => r && r.title).map((r) => ({ ...(r.slug ? { slug: r.slug } : {}), title: String(r.title) })),
    detail,
  };
}
