// @ts-check
/**
 * A section of a book given in full (data/texts/*.md) as HTML: the small part of Markdown those
 * files use, and nothing else. Headings (## to ####), paragraphs, tables, *italic*, \* for a
 * printed asterisk, [p. 21] where a page of the book begins (a link target, #p21), lettered and
 * roman items ("(a) ..."), and Civgraph's own notes, any other words in square brackets.
 * Pure: unit test source-texts.test.mjs. Read by scripts/build/build-source-texts.mjs.
 */

const PAGE = /\[p\. (\d+)\]/g;
const NOTE = /\[(?!p\. \d)([^\]]+)\]/g;

/** @param {string} s */
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A heading's id: its words, with a number when the text has it twice. @param {string} text @param {Map<string, number>} used */
function headingId(text, used) {
  const base = text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
  const n = (used.get(base) || 0) + 1;
  used.set(base, n);
  return n > 1 ? `${base}-${n}` : base;
}

/** A line's inline marks. @param {string} text */
export function inlineHtml(text) {
  return esc(text)
    .replace(/\\\*/g, '\u0000')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\u0000/g, '*')
    .replace(NOTE, '<span class="source-text__note">[$1]</span>')
    .replace(PAGE, '<a class="source-text__page" id="p$1" href="#p$1">[p. $1]</a>');
}

/** @param {string} line  a table line */
const cells = (line) => line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

/**
 * @param {string[]} lines  a table's lines, the second its rule
 * @param {string} label
 */
function tableHtml(lines, label) {
  const [head = '', , ...rows] = lines;
  const th = cells(head).map((c, i) => `<th scope="col"${i ? ' class="cg-num"' : ''}>${inlineHtml(c)}</th>`).join('');
  const body = rows.map((r) => {
    const [first = '', ...rest] = cells(r);
    return `<tr><th scope="row">${inlineHtml(first)}</th>${rest.map((c) => `<td class="cg-num">${inlineHtml(c)}</td>`).join('')}</tr>`;
  }).join('\n');
  return `<div class="cg-table-wrap" tabindex="0" role="region" aria-label="${esc(label)}"><table class="cg-table cg-table--compact">\n<thead><tr>${th}</tr></thead>\n<tbody>\n${body}\n</tbody></table></div>`;
}

/**
 * The text as HTML, with its headings of levels 2 and 3 for a contents list and its page numbers.
 * @param {string} markdown
 * @returns {{ html: string, headings: { level: number, id: string, text: string }[], pages: number[], notes: string[] }}
 */
export function sourceTextHtml(markdown) {
  /** @type {{ level: number, id: string, text: string }[]} */
  const headings = [];
  /** @type {Map<string, number>} */
  const used = new Map();
  const blocks = markdown.replace(/\r\n/g, '\n').split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const out = blocks.map((block) => {
    const h = /^(#{2,4}) (.+)$/.exec(block);
    if (h) {
      const level = /** @type {string} */ (h[1]).length;
      const text = /** @type {string} */ (h[2]);
      const id = headingId(text, used);
      if (level < 4) headings.push({ level, id, text });
      return `<h${level} id="${id}">${inlineHtml(text)}</h${level}>`;
    }
    const lines = block.split('\n');
    if (lines[0]?.startsWith('|')) return tableHtml(lines, headings.at(-1)?.text || '');
    if (lines.length > 1) throw new Error(`source text: a paragraph over several lines: "${lines[0]?.slice(0, 60)}"`);
    return `<p${/^\((?:[a-e]|i{1,3}|iv)\) /.test(block.replace(/^\[p\. \d+\] /, '')) ? ' class="source-text__item"' : ''}>${inlineHtml(block)}</p>`;
  });
  return {
    html: out.join('\n'),
    headings,
    pages: [...markdown.matchAll(PAGE)].map((m) => Number(m[1])),
    notes: [...markdown.matchAll(NOTE)].map((m) => /** @type {string} */ (m[1])),
  };
}
