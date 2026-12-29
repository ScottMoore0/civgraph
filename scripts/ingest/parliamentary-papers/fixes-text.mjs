// @ts-check
/**
 * The corrections file (data/elections/corrections/source-checked-fixes.json) with one batch's note and records put
 * in, the rest of its text as it was: its accents are written two ways, so writing the whole of it anew would touch
 * thousands of other lines. The batch keeps its place, so a later
 * batch stays after it, and a second run writes the same text.
 */

/** A record as the file writes it. @param {unknown} record */
export const written = (record) => JSON.stringify(record, null, 2).replace(/^/gm, '    ');

/** @param {string} text @param {string} batch @param {string} note @param {unknown[]} records */
export function withRecords(text, batch, note, records) {
  const own = `    {\n      "batch": ${JSON.stringify(batch)},`;
  const noted = `    ${JSON.stringify(batch)}: `;
  const said = `${noted}${JSON.stringify(note)}`;
  let out = text.includes(`\n${noted}`)
    ? text.split('\n').map((line) => (line.startsWith(noted) ? `${said}${line.endsWith(',') ? ',' : ''}` : line)).join('\n')
    : text.replace(/^  "batches": \{\n/m, (open) => `${open}${said},\n`);
  const place = out.indexOf(own);
  for (let at = place; at >= 0; at = out.indexOf(own)) {
    const end = out.indexOf('\n    }', at) + '\n    }'.length;
    out = out[end] === ',' ? out.slice(0, at) + out.slice(end + 2) : out.slice(0, at).replace(/,\n$/, '\n') + out.slice(end + 1);
  }
  const block = records.map(written).join(',\n');
  if (place >= 0 && out.startsWith('    {', place)) return `${out.slice(0, place)}${block},\n${out.slice(place)}`;
  const close = out.lastIndexOf('\n  ]\n}');
  if (close < 0 || out[close - 1] !== '}') throw new Error('source-checked-fixes.json: its last record was not found');
  return `${out.slice(0, close)},\n${block}${out.slice(close)}`;
}
