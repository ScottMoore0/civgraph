/**
 * The statistics in the catalogue's arrangement: one row a topic, its years and area types inside.
 *
 * The curator's rows (catalogue.source.json, subject "census-statistics") keep their names and
 * labels. A statistic no row lists joins the row its topic is already in, or starts one named after
 * the topic. A topic's change maps, and the same question put to other ages or worded anew, share
 * its row, and their chips say so. The subject's `themes` are the headings of the Statistics
 * section: the topics each holds, in order; a topic not listed follows the rest of its theme. So a
 * new statistic needs only its entry in data/database/data-entries/.
 *
 * Shared by build-catalogue.mjs and scripts/check/rules/catalogue.mjs. Pure.
 */

export const STATISTICS_SUBJECT = 'census-statistics';

/** @typedef {{ id: string, hidden?: boolean, topic: string, topicLabel: string, theme: string, year?: number, period?: string, areaType: string, jurisdiction: string, estimate?: boolean }} Statistic */
/** @typedef {{ id: string, name: string, subject: string, scope?: string, scopes?: string[], arrangement: string, members: string[], toBeAdded?: string[], labels?: Record<string, string>, moreYears?: Record<string, number[]> }} Row */
/** A heading: the themes (of the entries) under it, and its topics in order. @typedef {{ id: string, name: string, themes: string[], topics?: string[] }} Theme */
/** @typedef {{ id: string, series?: string[], themes?: Theme[] }} Subject */

/** Area types, largest areas first; one not matched here follows them. */
const AREA_ORDER = [/^(Country|State)/, /^(Region|NUTS|ITL)/, /^(County|LGD|Local Authority|City)/i, /Constituenc|Assembly Area/, /^(DEA|LEA|Local Electoral)/, /^Ward/, /^Settlement/, /^(Electoral Division|DED)/, /^Super Output/, /^Super Data Zone/, /^Data Zone/, /^Small Area/, /^Output Area/];
/** @param {string} areaType */
const areaRank = (areaType) => {
  const i = AREA_ORDER.findIndex((pattern) => pattern.test(areaType.replace(/^CSO /, '')));
  return i < 0 ? AREA_ORDER.length : i;
};

const SCOPES = new Map([['ni', 'Northern Ireland'], ['roi', 'Republic of Ireland'], ['ireland', 'Ireland']]);
const SHORT = new Map([['ni', 'NI'], ['roi', 'ROI'], ['ireland', 'Ireland']]);

/** "2021", "1971–1981". @param {Statistic} e */
const when = (e) => String(e.year || e.period || '');
/** @param {Statistic} e */
const isChange = (e) => e.topic.endsWith('-change');

/**
 * The topic whose row a topic's maps belong in: that of a change map, of the same question put to
 * people aged 16 to 74, or of a question the 2022 census worded anew; else the topic itself.
 * @param {string} topic @param {Set<string>} topics every topic there is
 */
export function rowTopic(topic, topics) {
  const level = topic.replace(/-change$/, '');
  const plain = level.replace(/-(16-74|2022)$/, '');
  // The Republic's change maps of a topic both countries share ("roi-no-car-change", "no-car").
  return [plain, level, level.replace(/^roi-/, '')].find((t) => topics.has(t)) || topic;
}

/** The newest first, larger areas first. @param {Statistic} a @param {Statistic} b */
const newestFirst = (a, b) => when(b).slice(-4).localeCompare(when(a).slice(-4))
  || areaRank(a.areaType) - areaRank(b.areaType)
  || a.areaType.localeCompare(b.areaType)
  || when(b).localeCompare(when(a))
  || a.topic.localeCompare(b.topic);

/**
 * A row's maps in order. The closed row shows only the first few, so they lead: the newest figures
 * of the island, Northern Ireland and the Republic, then the newest change of each. The rest
 * follow by country, figures before changes.
 * @param {Statistic[]} own
 */
function inRowOrder(own) {
  const sorted = [...own].sort((a, b) => a.jurisdiction.localeCompare(b.jurisdiction) || Number(isChange(a)) - Number(isChange(b)) || newestFirst(a, b));
  const lead = [false, true].flatMap((change) => ['ireland', 'ni', 'roi'].flatMap((j) => sorted.find((e) => e.jurisdiction === j && isChange(e) === change) || []));
  return [...lead, ...sorted.filter((e) => !lead.includes(e))];
}

/**
 * "NI 2021, by Ward 2014"; "ROI change 2016–2022, by County"; "2011 (aged 16–74, estimate), by DEA 2014".
 * @param {Statistic} e @param {string} main the row's own topic @param {boolean} country whether the row has more than one
 */
function chipLabel(e, main, country) {
  const level = e.topic.replace(/-change$/, '');
  const said = [
    level !== main && /-2022$/.test(level) ? 'new question' : '',
    level !== main && /-16-74$/.test(level) ? 'aged 16–74' : '',
    e.estimate ? 'estimate' : '',
  ].filter(Boolean).join(', ');
  const change = isChange(e) ? (country ? 'change ' : 'Change ') : '';
  return `${country ? `${SHORT.get(e.jurisdiction)} ` : ''}${change}${when(e)}${said ? ` (${said})` : ''}, by ${e.areaType}`;
}

/**
 * The arrangement with every statistic in a row, and every row under a heading.
 * @template {{ subjects: Subject[], series: Row[], hidden?: { id: string }[] }} S
 * @param {S} source
 * @param {Statistic[]} entries
 * @returns {S}
 */
export function withStatistics(source, entries) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const topics = new Set(entries.map((e) => e.topic));
  const off = new Set((source.hidden || []).map((h) => h.id));
  const series = source.series.map((s) => (s.subject === STATISTICS_SUBJECT ? { ...s, members: [...s.members] } : s));
  const subject = source.subjects.find((sub) => sub.id === STATISTICS_SUBJECT);
  const order = subject?.series || [];
  const rows = series.filter((s) => s.subject === STATISTICS_SUBJECT).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const placed = new Set(series.flatMap((s) => [...s.members, ...(s.toBeAdded || [])]));
  /** @type {Map<string, Row>} the row of each topic that has one of its own */
  const rowOf = new Map();
  /** @type {Map<Row, string>} */
  const topicOf = new Map();
  for (const row of rows) {
    const first = byId.get(String(row.members[0]));
    if (!first) continue;
    const topic = rowTopic(first.topic, topics);
    topicOf.set(row, topic);
    if (!rowOf.has(topic)) rowOf.set(topic, row);
  }
  for (const e of entries) {
    if (e.hidden || off.has(e.id) || placed.has(e.id)) continue;
    const topic = rowTopic(e.topic, topics);
    let row = rowOf.get(topic);
    if (!row) {
      row = { id: `${STATISTICS_SUBJECT}-${topic}`, name: (entries.find((x) => x.topic === topic) || e).topicLabel, subject: STATISTICS_SUBJECT, arrangement: 'set', members: [] };
      if (series.some((s) => s.id === row?.id)) row.id += '-figures';
      rowOf.set(topic, row);
      topicOf.set(row, topic);
      rows.push(row);
    }
    row.members.push(e.id);
  }

  for (const row of rows) {
    const own = row.members.map((id) => byId.get(id)).filter((e) => e !== undefined);
    if (!own.length || own.length !== row.members.length) continue;
    const countries = [...new Set(own.map((e) => e.jurisdiction))];
    row.scope = countries.length > 1 ? 'Ireland' : SCOPES.get(String(countries[0])) || row.scope || '';
    if (countries.length > 1) row.scopes = countries.map((j) => String(SCOPES.get(j)));
    const periods = own.filter((e) => e.period);
    if (periods.length) row.moreYears = { ...row.moreYears, ...Object.fromEntries(periods.map((e) => [e.id, [Number(String(e.period).slice(-4))]])) };
    if (row.arrangement !== 'set') continue;
    const ordered = inRowOrder(own);
    row.members = ordered.map((e) => e.id);
    row.labels = Object.fromEntries(ordered.map((e) => [e.id, row.labels?.[e.id] ? `${countries.length > 1 ? `${SHORT.get(e.jurisdiction)} ` : ''}${row.labels[e.id]}` : chipLabel(e, String(topicOf.get(row)), countries.length > 1)]));
  }

  // Each heading's rows: the topics it lists, in order, then the rest of its themes.
  const left = new Set(rows);
  const themes = (subject?.themes || []).map((theme) => {
    const at = (/** @type {Row} */ r) => { const i = (theme.topics || []).indexOf(String(topicOf.get(r))); return i < 0 ? Infinity : i; };
    const own = [...left].filter((r) => at(r) < Infinity || theme.themes.includes(String(byId.get(String(r.members[0]))?.theme)))
      .sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
    for (const r of own) left.delete(r);
    return { id: theme.id, name: theme.name, series: own.map((r) => r.id) };
  }).filter((t) => t.series.length);
  if (left.size && subject?.themes) themes.push({ id: 'other', name: 'Other statistics', series: [...left].map((r) => r.id) });
  const listed = themes.length ? themes.flatMap((t) => t.series) : rows.map((r) => r.id);

  const added = rows.filter((r) => !series.includes(r));
  return { ...source, series: [...series, ...added], subjects: source.subjects.map((sub) => (sub === subject ? { ...sub, series: listed, themes } : sub)) };
}
