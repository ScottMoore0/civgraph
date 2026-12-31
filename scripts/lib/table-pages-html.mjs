// @ts-check
/**
 * The pages that give one work's facts as tables (/pages/town-councils, /pages/boundary-commission-1925, /pages/boroughs-1835)
 * as HTML, from data/tables/*.json and the pages' keyed words. Pure: unit test table-pages.test.mjs.
 * Read by scripts/build/build-table-pages.mjs.
 */
import { dateText, siteNumber, slugify } from '@civgraph/core/format.js';

/**
 * @typedef {{ from?: string, to: string, orLater?: boolean, kind?: string, earlier?: string, lasted?: boolean }} Period  `earlier`: what the council was before, without a break
 * @typedef {{ town: string, county: string, periods: Period[], page: string }} Town
 * @typedef {{ town: string, source: string, from?: string, to?: string, kind?: string }} OtherDates  what another table or source gives for a town
 * @typedef {{ source: Record<string, string | number>, towns: Town[], alsoGiven: OtherDates[] }} TownCouncils
 * @typedef {{ section: string, area: string, to: string, county: string, division: string, whole: boolean, acres?: number, catholics?: number,
 *   others?: number, page: string, named?: string[], workedOut?: string[], divided?: string[], notSettled?: string[], nearly?: boolean, listedAbove?: boolean }} Division
 * @typedef {{ set: string, place: string, county?: string, total: number, catholics: number, others: number, page: string, sum?: boolean }} Place
 * @typedef {{ area: string, decision: string, page: string, quote: string }} Reason  a short passage of the report, as printed
 * @typedef {{ place: string, total: number, source?: string }} OtherTotal  another total for a place; without a source, the parts added up
 * @typedef {{ areas: Record<string, string>, alsoGiven: OtherTotal[], source: Record<string, string | number>, reasons: Reason[], divisions: Division[], places: Place[],
 *   catholicShare: { years: number[], page: string, areas: { place: string, shares: number[] }[] } }} BoundaryCommission
 * @typedef {import('@civgraph/types').BodyFactsDocument} BodyFacts
 * @typedef {BodyFacts['facts'][number]} BodyFact
 * @typedef {{ town: string, county: string, body: string, electors1835?: string }} Borough
 * @typedef {{ boroughs: Borough[], bodyFacts: BodyFacts, electors: Record<string, string>[] }} Boroughs1835  electors: the rows of the return of January 1835
 * @typedef {(key: string, values?: Record<string, string | number>) => string} Words  the page's words, by the last part of their key
 */

/** @param {string | number} s */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** @param {number | undefined} n */
const num = (n) => (n === undefined ? '' : siteNumber(n));

/** @param {string} label @param {string[]} heads @param {number[]} numeric  the columns of figures @param {string[]} rows */
function table(label, heads, numeric, rows) {
  const th = heads.map((h, i) => `<th scope="col"${numeric.includes(i) ? ' class="cg-num"' : ''}>${esc(h)}</th>`).join('');
  return `<div class="cg-table-wrap" tabindex="0" role="region" aria-label="${esc(label)}"><table class="cg-table cg-table--compact">\n<thead><tr>${th}</tr></thead>\n<tbody>\n${rows.join('\n')}\n</tbody></table></div>`;
}

/** Facts as a list of labels and values (component 16, cg-facts). @param {[string, string][]} rows */
const facts = (rows) => `<dl class="cg-facts">${rows.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;

/** @param {TownCouncils} data @param {Words} w */
export function townCouncilsHtml(data, w) {
  const rows = data.towns.map((t) => {
    const span = t.periods.length > 1 ? ` rowspan="${t.periods.length}"` : '';
    return t.periods.map((p, i) => `<tr>${i ? '' : `<th scope="row"${span}>${esc(t.town)}</th><td${span}>${esc(t.county)}</td>`}`
      + `<td>${esc(p.from || w('not_known'))}</td><td>${esc(p.orLater ? w('or_later', { year: p.to }) : p.to)}</td><td>${esc(p.kind || w(p.lasted === false ? 'did_not_last' : 'not_given'))}</td><td>${esc(p.earlier || '')}</td>${i ? '' : `<td class="cg-num"${span}>${esc(t.page)}</td>`}</tr>`).join('\n');
  });
  return [
    `<h1>${esc(w('title'))}</h1>`,
    facts([
      [w('key_towns'), siteNumber(data.towns.length)], [w('key_source'), String(data.source['citation'])], [w('col_page'), w('page_of')], [w('key_ni'), w('ni_source')],
    ]),
    table(w('title'), [w('col_town'), w('col_county'), w('col_from'), w('col_to'), w('col_kind'), w('col_earlier'), w('col_page')], [6], rows),
    `<h2 id="also-given">${esc(w('also_given'))}</h2>`,
    table(w('also_given'), [w('col_town'), w('key_source'), w('col_from'), w('col_to'), w('col_kind')], [],
      data.alsoGiven.map((o) => `<tr><th scope="row">${esc(o.town)}</th>${[o.source, o.from, o.to, o.kind].map((v) => `<td>${esc(v || '')}</td>`).join('')}</tr>`)),
  ].join('\n');
}

/** The totals of the divisions that would have moved one way. @param {Division[]} divisions */
export function totals(divisions) {
  /** @param {'acres' | 'catholics' | 'others'} f */
  const sum = (f) => divisions.reduce((n, d) => n + (d[f] || 0), 0);
  return { acres: sum('acres'), catholics: sum('catholics'), others: sum('others'), people: sum('catholics') + sum('others') };
}

/** A division's townlands, a line for each way they are known, as HTML. @param {Division} d @param {Words} w */
function townlands(d, w) {
  const parts = /** @type {[string, string[] | undefined][]} */ ([['named', d.named], ['worked_out', d.workedOut], ['divided', d.divided], ['not_settled', d.notSettled]]);
  return [d.whole ? w('whole_division') : '', d.listedAbove ? w('listed_above') : '', ...parts.map(([key, names]) => (names?.length ? `${w(key)}: ${names.join(', ')}` : ''))].filter(Boolean).map(esc).join('<br>');
}

/** @param {Division[]} divisions @param {string} label @param {Words} w */
function divisionTable(divisions, label, w) {
  const t = totals(divisions);
  const rows = divisions.map((d) => `<tr><th scope="row">${esc(d.division)}${d.nearly ? '*' : ''}</th><td>${esc(d.county)}</td><td class="cg-num">${num(d.acres)}</td>`
    + `<td class="cg-num">${num(d.catholics)}</td><td class="cg-num">${num(d.others)}</td><td class="table-page__names">${townlands(d, w)}</td><td class="cg-num">${esc(d.page)}</td></tr>`);
  rows.push(`<tr class="table-page__total"><th scope="row">${esc(w('total'))}</th><td></td><td class="cg-num">${num(t.acres)}</td><td class="cg-num">${num(t.catholics)}</td><td class="cg-num">${num(t.others)}</td><td></td><td class="cg-num">146</td></tr>`);
  return table(label, [w('col_division'), w('col_county'), w('col_acres'), w('col_catholics'), w('col_others'), w('col_townlands'), w('col_page')], [2, 3, 4, 6], rows);
}

/** @param {BoundaryCommission} data @param {Words} w */
export function boundaryCommissionHtml(data, w) {
  const free = data.divisions.filter((d) => d.to === 'Irish Free State');
  const north = data.divisions.filter((d) => d.to === 'Northern Ireland');
  const [f, n] = [totals(free), totals(north)];
  const sets = [...new Set(data.places.map((p) => p.set))];
  const placeTables = sets.map((set) => {
    const area = data.areas[set] ?? w(`places_${set}`);
    const rows = data.places.filter((p) => p.set === set).map((p) => `<tr${p.sum ? ' class="table-page__total"' : ''}><th scope="row">${esc(p.place)}</th>`
      + `<td>${esc(p.county || '')}</td><td class="cg-num">${num(p.total)}</td><td class="cg-num">${num(p.catholics)}</td><td class="cg-num">${num(p.others)}</td><td class="cg-num">${esc(p.page)}</td></tr>`);
    return `<h3>${esc(area)}</h3>\n${table(area, [w('col_place'), w('col_county'), w('col_people'), w('col_catholics'), w('col_others'), w('col_page')], [2, 3, 4, 5], rows)}`;
  });
  const share = data.catholicShare;
  const way = (/** @type {'free' | 'north'} */ to) => w('proposed_way', { way: w(`decision_${to}`) });
  const percent = (/** @type {number} */ v) => siteNumber(v, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return [
    `<h1>${esc(w('title'))}</h1>`,
    facts([[w('key_changed'), w('changed')], [w('key_source'), String(data.source['citation'])], [w('col_people'), w('people_year')]]),
    table(w('col_proposed'), [w('col_proposed'), w('col_acres'), w('col_people')], [1, 2],
      /** @type {[string, typeof f][]} */ ([['decision_free', f], ['decision_north', n]]).map(([key, t]) => `<tr><th scope="row">${esc(w(key))}</th><td class="cg-num">${num(t.acres)}</td><td class="cg-num">${num(t.people)}</td></tr>`)),
    `<h2 id="reasons">${esc(w('col_reason'))}</h2>`,
    table(w('col_reason'), [w('col_area'), w('col_proposed'), w('col_reason'), w('col_page')], [3],
      data.reasons.map((r) => `<tr><th scope="row">${esc(r.area)}</th><td>${esc(w(`decision_${r.decision}`))}</td><td class="table-page__names">“${esc(r.quote)}”</td><td class="cg-num">${esc(r.page)}</td></tr>`)),
    `<h2 id="to-the-free-state">${esc(way('free'))}</h2>`,
    facts([[w('named'), w('means_named')], [w('worked_out'), w('means_worked_out')], [w('divided'), w('means_divided')], ['*', w('means_nearly')]]),
    divisionTable(free, way('free'), w),
    `<h2 id="to-northern-ireland">${esc(way('north'))}</h2>`,
    divisionTable(north, way('north'), w),
    `<h2 id="people-by-place">${esc(w('places'))}</h2>`,
    ...placeTables,
    `<h3>${esc(w('also_given'))}</h3>`,
    table(w('also_given'), [w('col_place'), w('col_people'), w('key_source')], [1], data.alsoGiven.map((o) => `<tr><th scope="row">${esc(o.place)}</th><td class="cg-num">${num(o.total)}</td><td>${esc(o.source || w('calculated'))}</td></tr>`)),
    `<h2 id="catholic-share">${esc(w('share'))}</h2>`,
    table(w('share'), [w('col_place'), ...share.years.map(String)], share.years.map((_, i) => i + 1),
      share.areas.map((a) => `<tr><th scope="row">${esc(a.place)}</th>${a.shares.map((v) => `<td class="cg-num">${percent(v)}</td>`).join('')}</tr>`)),
    facts([[w('col_page'), share.page]]),
  ].join('\n');
}

/** The order of a borough's facts. */
const BODY_FACT_KINDS = ['corporators', 'burgesses', 'freemen', 'electors', 'revenue', 'expenditure', 'debt', 'patron'];
/** The source whose tables cover every borough, compared in the first table. */
const GENERAL_REPORT = 'mc1835-report';

/** What a fact says: its figure as the source qualifies it, whom it counts or what it covers, and its quotation. @param {BodyFact} f @param {Words} w */
export function bodyFactText(f, w) {
  if (f.kind === 'corporators') {
    const parts = /** @type {[string, number | undefined][]} */ ([['fixed_number', f.definite], ['no_fixed_number', f.indefinite], ['total', f.total]]);
    return parts.filter(([, n]) => n !== undefined).map(([key, n]) => w(key, { n: num(n) })).join(', ');
  }
  const irish = f.money?.currency === 'irish' && !/Irish|late currency/.test(f.money.printed) ? ` ${w('irish')}` : '';
  const figure = f.money ? f.money.printed + irish : f.numberPrinted || num(f.number);
  const yearly = figure && f.period === 'a year' ? `${figure} ${f.period}` : figure;
  const said = yearly && f.measure ? w(`measure_${f.measure.replace('-', '_')}`, { n: yearly }) : yearly;
  const covers = [f.who, f.period === 'average' || f.period === 'a year' ? undefined : f.period].filter(Boolean).join(', ');
  const whole = said && covers ? `${said} (${covers})` : said;
  return [whole, f.quote && `“${f.quote.replace(/“/g, '‘').replace(/”/g, '’')}”`].filter(Boolean).join('. ').replace('.. “', '. “');
}

/**
 * The rows of a borough: a sum the First Report repeats, to the letter, from the report on the borough is one row
 * with both sources (repeats: the borough's own report). A sum that one of them qualifies (about, more than), prints in another way or gives in another currency is a row of its own.
 * @param {BodyFact[]} facts @returns {{ fact: BodyFact, repeats: BodyFact | undefined }[]}
 */
export function bodyFactRows(facts) {
  const sum = (/** @type {BodyFact} */ f) => (f.money && !f.measure ? [f.body, f.kind, f.money.printed, f.money.currency || ''].join('|') : undefined);
  const general = facts.filter((f) => f.source === GENERAL_REPORT && !f.quote);
  const pairs = new Map(general.map((f) => [f, facts.find((x) => x.source !== GENERAL_REPORT && sum(x) !== undefined && sum(x) === sum(f))]));
  const repeated = new Set(pairs.values());
  return facts.filter((f) => !repeated.has(f)).map((fact) => ({ fact, repeats: pairs.get(fact) }));
}

/** @param {Boroughs1835} data @param {Words} w */
export function boroughs1835Html(data, w) {
  const of = (/** @type {Borough} */ b) => data.bodyFacts.facts.filter((f) => f.body === b.body);
  const label = (/** @type {BodyFact} */ f) => w(`kind_${f.period === 'average' ? 'average_' : ''}${f.kind}`);
  const when = (/** @type {BodyFact} */ f) => (f.date ? dateText(f.date) : w(`when_${f.when}`));
  const cell = (/** @type {BodyFact[]} */ facts, /** @type {string} */ kind) => {
    const f = facts.find((x) => x.kind === kind && x.source === GENERAL_REPORT);
    return `<td>${f ? esc(f.total === undefined ? bodyFactText(f, w) : num(f.total)) : ''}</td>`;
  };
  // Two boroughs of one name (St Johnstown) are told apart by their county, in the heading and in its address.
  const shared = new Set(data.boroughs.map((b) => b.town).filter((town, i, all) => all.indexOf(town) !== i));
  const name = (/** @type {Borough} */ b) => (shared.has(b.town) ? `${b.town} (${b.county})` : b.town);
  const cite = (/** @type {BodyFact} */ f) => w('source_page', { source: w(`source_${f.source.replace(/-/g, '_')}`), page: f.page });
  const index = data.boroughs.map((b) => `<tr><th scope="row"><a href="#${slugify(name(b))}">${esc(b.town)}</a></th><td>${esc(b.county)}</td>${['corporators', 'revenue', 'expenditure', 'debt'].map((k) => cell(of(b), k)).join('')}</tr>`);
  const sections = data.boroughs.map((b) => {
    const rows = bodyFactRows(of(b)).sort((x, y) => BODY_FACT_KINDS.indexOf(x.fact.kind) - BODY_FACT_KINDS.indexOf(y.fact.kind)).map(({ fact: f, repeats: local }) => ({
      kind: f.kind, what: label(f), when: when(f),
      text: bodyFactText({ ...f, ...(local?.period && { period: local.period }), ...(local?.quote && { quote: local.quote }) }, w),
      source: [cite(f), local && (local.quote ? w('source_quotation', { source: cite(local) }) : cite(local))].filter(Boolean).join('; '),
    }));
    const later = data.electors.find((r) => r['Geography'] === b.electors1835);
    if (later) {
      const last = rows.map((r) => r.kind).lastIndexOf('electors');
      rows.splice(last + 1, 0, { kind: 'electors', what: w('kind_electors'), when: w('when_1835'), text: num(Number(later['Electors'])), source: w('source_page', { source: w('source_return'), page: String(later['Page']) }) });
    }
    return `<h2 id="${slugify(name(b))}">${esc(name(b))}</h2>\n${table(name(b), [w('col_what'), w('col_when'), w('col_figure'), w('col_source')], [],
      rows.map((r) => `<tr><th scope="row">${esc(r.what)}</th><td>${esc(r.when)}</td><td>${esc(r.text)}</td><td>${esc(r.source)}</td></tr>`))}`;
  });
  return [
    `<h1>${esc(w('title'))}</h1>`,
    facts([
      [w('col_source'), w('source')], [w('kind_corporators'), w('corporators')],
      [w('when_inquiry'), w('inquiry_meaning')], [w('when_earlier'), w('earlier_meaning')], [w('key_blank'), w('blank')],
    ]),
    table(w('title'), [w('col_borough'), w('col_county'), w('kind_corporators'), w('kind_average_revenue'), w('kind_average_expenditure'), w('kind_debt')], [], index),
    ...sections,
  ].join('\n');
}
