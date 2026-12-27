// @ts-check
/**
 * The corrections file (data/elections/corrections/source-checked-fixes.json) with one batch's note and records put
 * in, the rest of its text as it was: its accents are written two ways, so writing the whole of it anew would touch
 * thousands of other lines. A second run writes the same text.
 */

/** A record as the file writes it. @param {unknown} record */
export const written = (record) => JSON.stringify(record, null, 2).replace(/^/gm, '    ');

/** @param {string} text @param {string} batch @param {string} note @param {unknown[]} records */
export function withRecords(text, batch, note, records) {
  const own = `    {\n      "batch": ${JSON.stringify(batch)},`;
  let out = text.split('\n').filter((line) => !line.startsWith(`    ${JSON.stringify(batch)}: `)).join('\n');
  for (let at = out.indexOf(own); at >= 0; at = out.indexOf(own)) {
    const end = out.indexOf('\n    }', at) + '\n    }'.length;
    out = out[end] === ',' ? out.slice(0, at) + out.slice(end + 2) : out.slice(0, at).replace(/,\n$/, '\n') + out.slice(end + 1);
  }
  const block = records.map(written).join(',\n');
  out = out.replace(/^  "batches": \{\n/m, (open) => `${open}    ${JSON.stringify(batch)}: ${JSON.stringify(note)},\n`);
  const close = out.lastIndexOf('\n  ]\n}');
  if (close < 0 || out[close - 1] !== '}') throw new Error('source-checked-fixes.json: its last record was not found');
  return `${out.slice(0, close)},\n${block}${out.slice(close)}`;
}
