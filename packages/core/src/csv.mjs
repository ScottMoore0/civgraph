/**
 * CSV as Civgraph's list downloads write it (RFC 4180: comma-separated, CRLF line ends, a field
 * quoted when it holds a comma, a quote or a line break). A field that would start a spreadsheet
 * formula (an equals, plus, minus or at sign first) is written with a leading apostrophe, so a
 * downloaded list cannot run one
 * (Browse's list exports, 28 Nov 2026). And read back, as the site's own CSV files are (parseCsv).
 * Pure: the Workers, the pages and Node use it.
 */

/** Whether a townland's row has a figure of any year, or a page of its own. @param {Record<string, unknown>} row */
const hasFigures = (row) => Object.entries(row).some(([column, value]) => value && (/_1[89]\d\d/.test(column) || column === 'Pages'));

/**
 * The rows of a townland table with the pieces' figures filled in. A townland the map draws in pieces is one line of the census:
 * a piece's row names it (Part_of, "tl-dublin-50631") and gets its figures, under the piece's own id and name. A piece that shares
 * the line in some of the books only has the figures of those books in its own row, which stays as it is.
 * @template {Record<string, unknown>} R
 * @param {R[]} rows one county's
 * @returns {R[]}
 */
export function withPieces(rows) {
  if (!rows.some((row) => row['Part_of'])) return rows;
  const byId = new Map(rows.map((row) => [row['Id'], row]));
  return rows.map((row) => {
    const whole = row['Part_of'] ? byId.get(String(row['Part_of']).split('-').at(-1)) : undefined;
    if (!whole || hasFigures(row)) return row;
    const own = Object.fromEntries(['Id', 'Geography', 'Parish', 'Barony', 'Part_of', 'Shared_with'].filter((c) => c in row).map((c) => [c, row[c]]));
    return /** @type {R} */ ({ ...whole, ...own });
  });
}

/**
 * One CSV field.
 * @param {unknown} value
 * @returns {string}
 */
export function csvField(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * A CSV document: a header row, then the rows.
 * @param {readonly string[]} headers
 * @param {readonly (readonly unknown[])[]} rows
 * @returns {string}
 */
export function toCsv(headers, rows) {
  return `${[headers, ...rows].map((row) => row.map(csvField).join(',')).join('\r\n')}\r\n`;
}

/**
 * A CSV document read back: its header, and each row by column name. Quoted cells, doubled quotes, CRLF or LF.
 * @param {unknown} text
 */
export function parseCsv(text) {
  /** @type {string[][]} */
  const records = [];
  /** @type {string[]} */
  let row = [];
  let cell = '';
  let quoted = false;
  const src = String(text || '').replace(/^﻿/, '');
  for (let i = 0; i < src.length; i += 1) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((v) => v !== '')) records.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v !== '')) records.push(row);
  const header = records.shift() || [];
  const rows = records.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i] ?? ''])));
  return { header, rows };
}
