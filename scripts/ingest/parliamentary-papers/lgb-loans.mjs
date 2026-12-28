// @ts-check
// The loans for sanitary works that the Local Government Board for Ireland sanctioned, list by list, as one table.
//
// lgb-loans.txt holds each yearly list as read from the page images:
//   # the year ended 31 March|the total printed under the list
//   Authority|its kind|£ or £.s.d|purpose|date|image of the scan|note
// The lists of 1883 to 1885 print their totals to the pound. The list of 1889 is in the one report that is not held.
import { LGB_PAPERS } from './lgb-reports.mjs';

const pence = (/** @type {string} */ f) => { const [l = 0, s = 0, d = 0] = f.split('.').map(Number); return l * 240 + s * 12 + d; };

/** @param {string} text @returns {{ header: string[], rows: string[][] }} */
export function loansTable(text) {
  /** @type {{ year: string, printed: string, rows: string[][], sum: number }[]} */
  const lists = [];
  for (const line of text.split(/\r?\n/).filter(Boolean)) {
    if (line.startsWith('# ')) { const [year = '', printed = ''] = line.slice(2).split('|'); lists.push({ year, printed, rows: [], sum: 0 }); continue; }
    const list = lists.at(-1);
    const [authority = '', kind = '', amount = '', purpose = '', date = '', page = '', note = ''] = line.split('|');
    const paper = LGB_PAPERS[`lgb-${list?.year}`];
    if (!list || !paper || !/^\d+(\.1?\d\.1?\d)?$/.test(amount) || !/^18\d\d-\d\d(-\d\d)?$/.test(date)) throw new Error(`loans: ${line}`);
    list.sum += pence(amount);
    list.rows.push([list.year, authority, kind, (pence(amount) / 240).toFixed(4).replace(/\.0000$/, ''), purpose, date, page, note, paper.cite, `https://archive.org/details/${paper.item}-1001`]);
  }
  const wrong = lists.filter((l) => (l.printed.includes('.') ? l.sum !== pence(l.printed) : Math.abs(l.sum - pence(l.printed)) >= 240));
  if (wrong.length) throw new Error(`loans: ${wrong.map((l) => `${l.year} adds to ${l.sum / 240}, ${l.printed} printed`).join('; ')}`);
  return { header: ['Year_ended_31_March', 'Authority', 'Kind', 'Loan_pounds', 'Purpose', 'Sanctioned', 'Image', 'Note', 'Paper', 'Scan'], rows: lists.flatMap((l) => l.rows) };
}
