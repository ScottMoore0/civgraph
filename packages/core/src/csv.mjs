/**
 * CSV as Civgraph's list downloads write it (RFC 4180: comma-separated, CRLF line ends, a field
 * quoted when it holds a comma, a quote or a line break). A field that would start a spreadsheet
 * formula (an equals, plus, minus or at sign first) is written with a leading apostrophe, so a
 * downloaded list cannot run one
 * (Browse's list exports, 28 Nov 2026). Pure: the Workers and Node use it.
 */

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
