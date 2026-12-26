/**
 * Reading what a result screen shows: its tables and fact lists, as text a reader sees. Pure. The
 * screens' own HTML is regular (one function each writes it), so this reads tags, not a document.
 */

/** @type {Record<string, string>} */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', middot: '·' };

/** @param {string} html */
export function textOf(html) {
  return html
    // What only a screen reader hears, and the change under a figure (cellChange), are not the figure.
    .replace(/<span class="visually-hidden">[^<]*<\/span>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name) => (name[0] === '#'
      ? String.fromCodePoint(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1)))
      : ENTITIES[name.toLowerCase()] ?? whole))
    .replace(/\s+/g, ' ').trim();
}

/** @param {string} attrs @returns {Record<string, string>} */
function attributes(attrs) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const m of attrs.matchAll(/([\w-]+)(?:\s*=\s*"([^"]*)")?/g)) out[/** @type {string} */ (m[1])] = textOf(m[2] || '');
  return out;
}

/** @typedef {{ html: string, text: string, value: string, change: string, attrs: Record<string, string> }} Cell */
/** @typedef {{ attrs: Record<string, string>, cells: Cell[] }} TableRow */
/** @typedef {{ attrs: Record<string, string>, heads: string[], rows: TableRow[], caption: string }} Table */

/** @param {string} html @param {string} tags @returns {Cell[]} */
function cellsOf(html, tags) {
  return [...html.matchAll(new RegExp(`<(${tags})\\b([^>]*)>([\\s\\S]*?)</\\1>`, 'g'))].map((m) => {
    const inner = /** @type {string} */ (m[3]);
    const stack = /<span class="election-cell-value">([\s\S]*?)<\/span>\s*<span class="election-cell-change">([\s\S]*)$/.exec(inner);
    return { html: inner, text: textOf(inner), value: textOf(stack ? /** @type {string} */ (stack[1]) : inner), change: stack ? textOf(/** @type {string} */ (stack[2])) : '', attrs: attributes(/** @type {string} */ (m[2])) };
  });
}

/** Every table: its column heads (the last head row's) and body rows. @param {string} html @returns {Table[]} */
export function tablesOf(html) {
  return [...html.matchAll(/<table\b([^>]*)>([\s\S]*?)<\/table>/g)].map((m) => {
    const inner = /** @type {string} */ (m[2]);
    const head = /<thead\b[^>]*>([\s\S]*?)<\/thead>/.exec(inner)?.[1] || '';
    const headRows = head.split(/<tr\b/).slice(1);
    const body = inner.replace(/<thead\b[\s\S]*?<\/thead>/, '');
    return {
      attrs: attributes(/** @type {string} */ (m[1])),
      heads: cellsOf(headRows.at(-1) || '', 'th').map((c) => c.text),
      rows: [...body.matchAll(/<tr\b([^>]*)>([\s\S]*?)<\/tr>/g)].map((r) => ({ attrs: attributes(/** @type {string} */ (r[1])), cells: cellsOf(/** @type {string} */ (r[2]), 'th|td') })),
      caption: textOf(/<caption\b[^>]*>([\s\S]*?)<\/caption>/.exec(inner)?.[1] || ''),
    };
  });
}

/** The first definition list of a class (or any), as label to its value's text. @param {string} html @param {string} [cls] @returns {Record<string, string>} */
export function factsOf(html, cls = '') {
  const list = new RegExp(`<dl\\b[^>]*${cls}[^>]*>([\\s\\S]*?)</dl>`).exec(html)?.[1] || '';
  return Object.fromEntries([...list.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)]
    .map((m) => [textOf(/** @type {string} */ (m[1])), textOf(/** @type {string} */ (m[2]).replace(/<p class="el-muted[\s\S]*$/, ''))]));
}

/** A figure as printed ("1,688", "51.7%", "−427", "+904"), or null where there is none. @param {unknown} text */
export function figure(text) {
  const t = String(text ?? '').replace(/−/g, '-').replace(/[,\s+]/g, '');
  const m = /^-?\d+(\.\d+)?/.exec(t);
  return m ? Number(m[0]) : null;
}
