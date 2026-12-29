/**
 * Phelim Birch's descriptions document (his Google Doc "Civgraph Descriptions & Sources", exported
 * as Word), read into its catalogue rows and their maps: a row heading (Heading 3), the row's own
 * text and sources, then a heading for each map of the row (Heading 4) with the map's description
 * paragraphs and its "Sources:" lists, each entry numbered as he numbered it ([1], [2] ...).
 *
 * Pure: it reads the XML text of word/document.xml and of its relationships file
 * (word/_rels/document.xml.rels), which import-map-descriptions.mjs takes out of the .docx.
 * Nothing here rewords anything: the words are his, run for run; only the XML is taken away.
 *
 * His note at the head of the document: "Anything in red is AI-written and is to be rewritten
 * manually". A run's colour is kept, so that what is red can be left out (isRed). Red in a details
 * list is another thing: a value they do not know and ask for ("Creator: ?"), so it does not make
 * the text above it red.
 */

/**
 * A stretch of a paragraph: its words, and the address it links to where it is a link.
 * @typedef {{ text: string, url?: string }} Segment
 */
/**
 * A run of the document as written: its words, its colour (hex, '' when it has none) and link.
 * @typedef {{ text: string, color: string, url?: string }} Run
 */
/**
 * A paragraph: its style ('Heading3', 'Heading4', '' for body text), whether it is a list item,
 * and its runs.
 * @typedef {{ style: string, list: boolean, runs: Run[] }} Paragraph
 */
/**
 * One numbered source: its number as written ("1") and its words with their links.
 * @typedef {{ n: string, segments: Segment[] }} SourceItem
 */
/**
 * A "Sources:" list, or a labelled one ("Sources (Ungeneralised):" has the label "Ungeneralised").
 * `empty` counts the numbers written with nothing after them ("[3]"), which are left out.
 * @typedef {{ label: string, items: SourceItem[], empty: string[] }} SourceGroup
 */
/**
 * A details list ("Creator: Phelim Birch", "Licence: CC BY 4.0" ...; Dec 2026): its fields in their
 * order, each value as written with its links. `label` is that of the source list it stands under
 * ("Fingal"), which names the version of the map it describes.
 * @typedef {{ label: string, fields: { name: DetailField, segments: Segment[] }[] }} DetailList
 */
/**
 * What the document says under a heading: its paragraphs, its source lists, its details lists, the
 * paragraphs after the sources that are none of these (`trailing`, reported, never imported) and
 * whether any of it is red (`red`: the colours seen).
 * @typedef {{ paragraphs: Segment[][], sources: SourceGroup[], details: DetailList[], trailing: Segment[][], red: string[] }} Body
 */
/** @typedef {Body & { heading: string, order: number }} DocMap */
/** @typedef {Body & { heading: string, order: number, maps: DocMap[] }} DocRow */

/** @param {string} s */
const unescapeXml = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&amp;/g, '&');

/**
 * Whether a run colour is red: any shade whose red channel is strong and well above green and blue
 * (ff0000, cc0000, e06666, 980000 ...). Black, greys, orange and the link blue 1155cc are not.
 * @param {string} hex six hex digits, '' or 'auto'
 */
export function isRed(hex) {
  if (!/^[0-9a-f]{6}$/i.test(hex || '')) return false;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const most = Math.max(/** @type {number} */ (g), /** @type {number} */ (b));
  return /** @type {number} */ (r) >= 0x90 && most <= 0x80 && /** @type {number} */ (r) - most >= 0x60;
}

/**
 * The link targets of the document's relationships file, by relationship id.
 * @param {string} relsXml
 * @returns {Map<string, string>}
 */
export function relationshipTargets(relsXml) {
  /** @type {Map<string, string>} */
  const out = new Map();
  for (const m of relsXml.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attrs = m[1] || '';
    const id = /\bId="([^"]*)"/.exec(attrs)?.[1];
    const target = /\bTarget="([^"]*)"/.exec(attrs)?.[1];
    if (id && target !== undefined) out.set(id, unescapeXml(target));
  }
  return out;
}

/**
 * The words of one run (<w:r>): its text, tabs and line breaks, in order.
 * @param {string} run
 */
function runText(run) {
  let text = '';
  for (const m of run.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:t\s*\/>|<w:tab\/>|<w:(?:br|cr)(?:\s[^>]*)?\/>/g)) {
    if (m[1] !== undefined) text += unescapeXml(m[1]);
    else if (m[0].startsWith('<w:tab')) text += '\t';
    else if (/^<w:(br|cr)/.test(m[0])) text += '\n';
  }
  return text;
}

/**
 * The paragraphs of word/document.xml, with their style, list flag and runs (colour and link).
 * Paragraphs inside tables are read like any other.
 * @param {string} documentXml
 * @param {string} relsXml
 * @returns {Paragraph[]}
 */
export function docxParagraphs(documentXml, relsXml) {
  const targets = relationshipTargets(relsXml);
  const start = documentXml.indexOf('<w:body');
  const body = start >= 0 ? documentXml.slice(start) : documentXml;
  /** @type {Paragraph[]} */
  const out = [];
  for (const pm of body.matchAll(/<w:p\b(?:\s[^>]*)?>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g)) {
    const p = pm[1] || '';
    const style = /<w:pStyle w:val="([^"]+)"/.exec(p)?.[1] || '';
    const list = /<w:numPr>/.test(p);
    /** @type {Run[]} */
    const runs = [];
    /** @type {string | undefined} */
    let url;
    const re = /<w:hyperlink\b([^>]*)>|<\/w:hyperlink>|<w:r\b(?:\s[^>]*)?>([\s\S]*?)<\/w:r>/g;
    for (const m of p.matchAll(re)) {
      if (m[0].startsWith('<w:hyperlink')) {
        const rid = /\br:id="([^"]+)"/.exec(m[1] || '')?.[1];
        url = rid ? targets.get(rid) : undefined;
        continue;
      }
      if (m[0] === '</w:hyperlink>') { url = undefined; continue; }
      const run = m[2] || '';
      const rpr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(run)?.[1] || '';
      const color = /<w:color w:val="([^"]+)"/.exec(rpr)?.[1] || '';
      const text = runText(run);
      if (!text) continue;
      runs.push(url ? { text, color, url } : { text, color });
    }
    out.push({ style, list, runs });
  }
  return out;
}

/**
 * A paragraph's words as one string.
 * @param {{ text: string }[]} parts
 */
export const plain = (parts) => parts.map((r) => r.text).join('');

/**
 * A paragraph's runs joined into segments: neighbouring runs with the same link (or none) become
 * one, colours dropped. The words are unchanged.
 * @param {Run[]} runs
 * @returns {Segment[]}
 */
export function segmentsOf(runs) {
  /** @type {Segment[]} */
  const out = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    if (last && last.url === r.url) last.text += r.text;
    else out.push(r.url ? { text: r.text, url: r.url } : { text: r.text });
  }
  return out;
}

/** "Sources:" or "Sources (Ungeneralised):"; the label in brackets is kept as written. */
const SOURCES_HEADING = /^\s*Sources?(?:\s*\((.*)\))?\s*:\s*$/;
/** A numbered source: "[1] ..." (the number as written). */
const SOURCE_ITEM = /^\s*\[(\d+)\]\s?/;

/**
 * Takes the number off the front of a source's segments: "[2] Counties, 1957" -> "Counties, 1957".
 * @param {Segment[]} segments
 * @returns {{ n: string, segments: Segment[] }}
 */
function splitNumber(segments) {
  const first = segments[0];
  const m = first ? SOURCE_ITEM.exec(first.text) : null;
  if (!first || !m) return { n: '', segments };
  const rest = first.text.slice(m[0].length);
  /** @type {Segment[]} */
  const tail = rest ? [{ ...first, text: rest }] : [];
  return { n: /** @type {string} */ (m[1]), segments: [...tail, ...segments.slice(1)] };
}

/**
 * The fields of their details lists, by their names for them: a map's, then a category's.
 * @typedef {'name' | 'date' | 'description' | 'creator' | 'section' | 'extent' | 'labelEnglish' | 'labelIrish' | 'labelUlsterScots' | 'featureCount' | 'id' | 'further' | 'licence' | 'dates' | 'countSource'} DetailField
 */
/** @type {ReadonlyMap<string, DetailField>} */
export const DETAIL_FIELDS = new Map([
  ['Layer list/details page/tab name', 'name'], ['Date/month/year', 'date'], ['Description', 'description'],
  ['Creator', 'creator'], ['Section', 'section'], ['Geographical extent', 'extent'],
  ['Label property (English)', 'labelEnglish'], ['Label property (Irish)', 'labelIrish'], ['Label property (Ulster-Scots)', 'labelUlsterScots'],
  ['Feature count', 'featureCount'], ['ID', 'id'], ['Further information', 'further'], ['Licence', 'licence'],
  ['Date/month/year range', 'dates'], ['Feature count source', 'countSource'],
]);

/**
 * A line of a details list: its field and its value, the field's name and colon taken off.
 * @param {Segment[]} segments
 * @returns {{ name: DetailField, segments: Segment[] } | null}
 */
export function detailLine(segments) {
  const text = plain(segments);
  const colon = text.indexOf(':');
  const name = colon > 0 ? DETAIL_FIELDS.get(text.slice(0, colon).trim()) : undefined;
  if (!name) return null;
  let skip = colon + 1 + (/^\s*/.exec(text.slice(colon + 1))?.[0].length || 0);
  /** @type {Segment[]} */
  const value = [];
  for (const s of segments) {
    const rest = s.text.slice(Math.min(skip, s.text.length));
    skip = Math.max(0, skip - s.text.length);
    if (rest) value.push({ ...s, text: rest });
  }
  return { name, segments: value };
}

/** @returns {Body} */
const emptyBody = () => ({ paragraphs: [], sources: [], details: [], trailing: [], red: [] });

/**
 * Adds one body paragraph to a heading's body: a "Sources" line opens a list, a numbered line
 * joins the open list, anything else is a description paragraph (before any list) or trailing
 * (after one). Blank paragraphs are spacing and are dropped.
 * @param {Body} body @param {Paragraph} p
 */
function addParagraph(body, p) {
  const text = plain(p.runs);
  if (!text.trim()) return;
  const segments = segmentsOf(p.runs);
  const detail = detailLine(segments);
  if (!detail) for (const r of p.runs) if (r.text.trim() && isRed(r.color) && !body.red.includes(r.color.toLowerCase())) body.red.push(r.color.toLowerCase());
  const heading = SOURCES_HEADING.exec(text);
  if (heading) { body.sources.push({ label: (heading[1] || '').trim(), items: [], empty: [] }); return; }
  const open = body.sources[body.sources.length - 1];
  if (detail) {
    const label = open?.label || '';
    const last = body.details[body.details.length - 1];
    // A field said again, or a new source list before it, begins the next list.
    if (last && last.label === label && !last.fields.some((f) => f.name === detail.name)) last.fields.push(detail);
    else body.details.push({ label, fields: [detail] });
    return;
  }
  if (open && SOURCE_ITEM.test(text)) {
    const { n, segments: rest } = splitNumber(segments);
    if (plain(rest).trim()) open.items.push({ n, segments: rest });
    else open.empty.push(n);
    return;
  }
  if (body.sources.length) body.trailing.push(segments);
  else body.paragraphs.push(segments);
}

/**
 * The catalogue part of the document: every row heading (Heading 3) from `first` up to the first
 * paragraph `stop` matches (the elections, or "Handy references"), each with its text, its sources
 * and its maps (Heading 4). An empty heading is skipped (its body, if any, joins nothing).
 * @param {Paragraph[]} paragraphs
 * @param {{ first: string, stop: (p: Paragraph) => boolean }} bounds
 * @returns {DocRow[]}
 */
export function catalogueRows(paragraphs, { first, stop }) {
  /** @type {DocRow[]} */
  const rows = [];
  let started = false;
  /** @type {Body | null} */
  let current = null;
  let order = 0;
  for (const p of paragraphs) {
    const text = plain(p.runs).trim();
    if (!started) {
      if (p.style === 'Heading3' && text === first) started = true;
      else continue;
    }
    if (stop(p)) break;
    // A section's own heading ("Transport", since 27 Dec 2026) ends the row before it.
    if (p.style === 'Heading1' || p.style === 'Heading2') { current = null; continue; }
    if (p.style === 'Heading3') {
      if (!text) { current = null; continue; }
      /** @type {DocRow} */
      const row = { heading: text, order: order++, maps: [], ...emptyBody() };
      rows.push(row);
      current = row;
      continue;
    }
    if (p.style === 'Heading4') {
      const row = rows[rows.length - 1];
      if (!row || !text) { current = null; continue; }
      /** @type {DocMap} */
      const map = { heading: text, order: order++, ...emptyBody() };
      row.maps.push(map);
      current = map;
      continue;
    }
    if (current) addParagraph(current, p);
  }
  return rows;
}

/**
 * A heading's body with something to show: a description paragraph or a source.
 * @param {Body} body
 */
export const hasContent = (body) => body.paragraphs.length > 0 || body.sources.some((g) => g.items.length > 0);

/**
 * A line that only gives a link, as his rows end: "Wikipedia page: https://...", "Wikipedia pages:"
 * (the addresses on the lines after it), an address alone, or a line that is all link ("List of
 * Catholic dioceses in Ireland - Wikipedia"). What is left once the linked words and the addresses
 * are taken out is nothing, or a short label ending in a colon.
 * @param {Segment[]} segments
 */
export function isLinkLine(segments) {
  const rest = segments.filter((s) => !s.url).map((s) => s.text).join('').replace(/https?:\/\/\S+/g, '').trim();
  const linked = segments.some((s) => s.url) || /https?:\/\//.test(plain(segments));
  if (!rest) return linked;
  return /^[^:]{1,60}:$/.test(rest) && (linked || /\bpages?:$/i.test(rest));
}

/**
 * His note in place of a description: "(Redundant category, no description needed)",
 * "(To be written by Scott)".
 * @param {string} text
 */
export const isNote = (text) => /^\s*\((?:redundant category|to be written)\b[^)]*\)\s*$/i.test(text);

/**
 * His note that a row needs no description: "(Redundant category, no description needed)".
 * @param {string} text
 */
export const isRedundantNote = (text) => /^\s*\(redundant category\b[^)]*\)\s*$/i.test(text);

/**
 * A placeholder rather than a description: "(To be written by Scott)", "(To be written)".
 * @param {Body} body
 */
export const isPlaceholder = (body) => body.paragraphs.length > 0
  && body.paragraphs.every((p) => /^\s*\(to be written\b[^)]*\)\s*$/i.test(plain(p)))
  && !body.sources.some((g) => g.items.length);
