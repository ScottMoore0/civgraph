/**
 * What each result screen shows of one contest, read from its HTML into one shape, so that the
 * comparison (compare.mjs) reads every screen alike. Pure.
 */
import { factsOf, figure, tablesOf, textOf } from './read-html.mjs';

/** @typedef {import('./read-html.mjs').Cell} Cell */
/** @typedef {import('./read-html.mjs').Table} Table */
/**
 * @typedef {{ name: string, votes: number | null, elected: boolean | null, counts: Map<number, number> }} ShownCandidate
 * @typedef {{ party: string, stood: number | null, elected: number | null, votes: number | null, votesChange: number | null }} ShownParty
 * @typedef {{ candidates?: ShownCandidate[], parties?: ShownParty[], facts: Record<string, number | null>, notes: string[], ballots?: Map<number, number> }} Shown
 *   ballots: a contest decided by repeated ballots, with the votes in all the screen gives of each
 */

/** A person's name as its cell gives it: the link's text, without the name as printed beside it. @param {Cell | undefined} cell */
function nameIn(cell) {
  if (!cell) return '';
  const link = /<(button|a)\b[^>]*>([\s\S]*?)<\/\1>/.exec(cell.html);
  return textOf(link ? /** @type {string} */ (link[2]) : cell.html.replace(/<span[^>]*>\s*\(as printed[\s\S]*$/, '')).replace(/\s*\(as printed.*$/, '');
}

/** @param {Table} table @param {RegExp} head */
const column = (table, head) => table.heads.findIndex((h) => head.test(h));
/** @param {Table} table @param {string} cls */
const rowsOf = (table, cls) => table.rows.filter((r) => (r.attrs['class'] || '').split(/\s+/).includes(cls));

/** The summary rows of the map's tables (Valid, Turnout, Spoiled, Electorate) as facts. @param {Table} table @param {number} label @param {number} at */
function summaryFacts(table, label, at) {
  /** @type {Record<string, number | null>} */
  const facts = {};
  const names = /** @type {Record<string, string>} */ ({ Valid: 'valid', Turnout: 'total', Spoiled: 'spoiled', Electorate: 'electorate' });
  for (const row of rowsOf(table, 'election-table-summary-row')) {
    const name = names[row.cells[label]?.text || ''];
    if (!name) continue;
    facts[name] = figure(row.cells[at]?.value);
    if (name === 'total') facts['turnout'] = figure(row.cells.find((c) => /%$/.test(c.value))?.value);
  }
  return facts;
}

/** The map panel's By Party view, an STV or block-vote contest. @param {string} html @returns {Shown | null} */
export function mapPartyView(html) {
  const table = tablesOf(html).find((t) => /--constituency-party/.test(t.attrs['class'] || ''));
  if (!table) return null;
  const at = column(table, /^(1st prefs|Votes)$/);
  const number = (/** @type {string | undefined} */ v) => (v === undefined || v === '' ? null : Number(v));
  return {
    parties: rowsOf(table, 'election-party-row').map((r) => ({
      party: r.attrs['data-party'] || '', stood: number(r.attrs['data-stood']), elected: number(r.attrs['data-elected']),
      votes: number(r.attrs['data-firstprefs']), votesChange: number(r.attrs['data-firstprefsdelta']),
    })),
    facts: summaryFacts(table, 2, at),
    notes: rowsOf(table, 'election-table-note-row').map((r) => r.cells.map((c) => c.text).filter((t) => t && t !== '-').join(' ')),
  };
}

/** The map panel's By Count view. @param {string} html @param {unknown[]} [visible] the source's number of each count column, in order @returns {Shown | null} */
export function mapCountView(html, visible = []) {
  const table = tablesOf(html).find((t) => /\belection-count-table\b/.test(t.attrs['class'] || ''));
  if (!table) return null;
  const name = column(table, /^Name$/);
  const votes = column(table, /^(1st pref|Votes)$/);
  if (name < 0 || votes < 0) return null;
  const counts = table.heads.map((h) => { const n = figure(/^(?:Count|Stage|Round) (\d+)/.exec(h)?.[1]); return n && visible.length ? Number(visible[n - 2]) : n; });
  return {
    candidates: rowsOf(table, 'election-count-row').map((r) => ({
      name: nameIn(r.cells[name]), votes: figure(r.cells[votes]?.value), elected: /--elected/.test(r.attrs['class'] || ''),
      counts: new Map(r.cells.flatMap((c, i) => { const n = counts[i]; const v = figure(c.value); return n && v !== null ? [[n, v]] : []; })),
    })),
    facts: summaryFacts(table, name, votes),
    notes: [],
  };
}

/** The map panel's one table of a plurality contest. @param {string} html @returns {Shown | null} */
export function mapPluralityView(html) {
  const table = tablesOf(html).find((t) => /--single-seat-fptp/.test(t.attrs['class'] || ''));
  if (!table) return null;
  return {
    candidates: table.rows.filter((r) => figure(r.cells[0]?.text) !== null).map((r) => ({
      name: nameIn(r.cells[1]), votes: figure(r.cells[4]?.text), elected: /elected/.test(r.attrs['class'] || ''), counts: new Map(),
    })),
    facts: summaryFacts(table, 1, 4),
    notes: [],
  };
}

/** The map panel's referendum table. @param {string} html @returns {Shown | null} */
export function mapReferendumView(html) {
  const table = tablesOf(html).find((t) => /--referendum/.test(t.attrs['class'] || ''));
  if (!table) return null;
  return {
    candidates: table.rows.filter((r) => figure(r.cells[0]?.text) !== null).map((r) => ({ name: r.cells[2]?.text || '', votes: figure(r.cells[3]?.value), elected: null, counts: new Map() })),
    facts: summaryFacts(table, 2, 3),
    notes: [],
  };
}

/** Facts by the words each page uses for them. @param {Record<string, string>} list */
function namedFacts(list) {
  /** @type {Record<string, string>} */
  const names = { Seats: 'seats', Electorate: 'electorate', 'Total poll': 'total', 'Spoiled ballots': 'spoiled', Invalid: 'spoiled', 'Valid poll': 'valid', Valid: 'valid', Turnout: 'turnout', Quota: 'quota', Majority: 'majority', Counts: 'counts' };
  return Object.fromEntries(Object.entries(list).flatMap(([k, v]) => (names[k] ? [[names[k], figure(v)]] : [])));
}

/**
 * A contest decided by repeated ballots, whose table is the same on every page (core
 * repeated-ballots.mjs ballotTable): each candidate's votes at each ballot, then rows of what the
 * source gives of each ballot, which are not candidates. Null for any other table.
 * @param {Table} table @returns {Shown | null}
 */
function ballotsShown(table) {
  if (!/--ballots\b/.test(table.attrs['class'] || '')) return null;
  const ballots = table.heads.map((h) => figure(/^Ballot (\d+)$/.exec(h)?.[1]));
  const votesAt = (/** @type {import('./read-html.mjs').TableRow} */ r) => new Map(r.cells.flatMap((c, i) => { const n = ballots[i]; const v = figure(c.text); return n && v !== null ? [/** @type {[number, number]} */ ([n, v])] : []; }));
  const facts = table.rows.filter((r) => /-table__fact\b/.test(r.attrs['class'] || ''));
  const inAll = facts.find((r) => r.cells[0]?.text === 'Votes in all');
  return {
    candidates: table.rows.filter((r) => !facts.includes(r)).map((r) => ({ name: nameIn(r.cells[0]), votes: null, elected: /cg-elected|__elected/.test(r.attrs['class'] || ''), counts: votesAt(r) })),
    facts: {},
    notes: [],
    ballots: inAll ? votesAt(inAll) : new Map(),
  };
}

/** The Elections app's contest page. @param {string} html @returns {Shown | null} */
export function appContestPage(html) {
  const table = tablesOf(html).find((t) => /\bel-sheet\b/.test(t.attrs['class'] || ''));
  if (!table) return null;
  const voted = ballotsShown(table);
  if (voted) return { ...voted, facts: namedFacts(factsOf(html, 'el-stats')) };
  const stages = table.heads.map((h) => figure(/^(?:Count|Stage|Round) (\d+)/.exec(h)?.[1]));
  const votes = column(table, /^(First preferences|Votes)$/);
  const total = (/** @type {Cell | undefined} */ c) => figure(textOf((c?.html || '').replace(/<span class="el-transfer[^"]*">[^<]*<\/span>/g, '')));
  const list = column(table, /^List$/) === 0;
  return {
    candidates: list ? [] : table.rows.filter((r) => !/\bel-(nt|total)\b/.test(r.attrs['class'] || '')).map((r) => {
      const counts = new Map(r.cells.flatMap((c, i) => { const n = stages[i]; const v = total(c); return n && v !== null ? [[n, v]] : []; }));
      return { name: nameIn(r.cells[0]), votes: votes >= 0 ? figure(r.cells[votes]?.text) : counts.get(1) ?? null, elected: /cg-elected/.test(r.attrs['class'] || ''), counts };
    }),
    facts: namedFacts(factsOf(html, 'el-stats')),
    notes: list ? ['list'] : [],
  };
}

/** Browse's contest panel. @param {string} html @returns {Shown | null} */
export function browsePanel(html) {
  const table = tablesOf(html)[0];
  if (!table) return null;
  const voted = ballotsShown(table);
  if (voted) return { ...voted, facts: namedFacts(factsOf(html, 'browse-reader-facts')) };
  const votes = column(table, /^(1st pref|Votes)$/);
  return {
    candidates: table.rows.map((r) => ({ name: nameIn(r.cells[0]), votes: figure(r.cells[votes]?.html.replace(/<span class="browse-as-values">[\s\S]*$/, '').replace(/<[^>]+>/g, '')), elected: /__elected/.test(r.attrs['class'] || ''), counts: new Map() })),
    facts: namedFacts(factsOf(html, 'browse-reader-facts')),
    notes: [],
  };
}
