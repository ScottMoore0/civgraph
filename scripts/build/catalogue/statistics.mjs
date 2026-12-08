/**
 * The statistics in the catalogue's arrangement: one row a topic, its years and area types inside.
 *
 * The curator's rows (catalogue.source.json, subject "census-statistics") keep their names, places
 * and labels. A statistic no row lists joins the row its topic is already in, or starts one named
 * after the topic, placed after the rows of its theme. So a new statistic needs only its entry in
 * data/database/data-entries/, never a line in catalogue.source.json.
 *
 * Shared by build-catalogue.mjs and scripts/check/rules/catalogue.mjs. Pure.
 */

export const STATISTICS_SUBJECT = 'census-statistics';

/** @typedef {{ id: string, hidden?: boolean, topic: string, topicLabel: string, theme: string, year?: number, period?: string, areaType: string, jurisdiction: string }} Statistic */
/** @typedef {{ id: string, name: string, subject: string, scope?: string, arrangement: string, members: string[], toBeAdded?: string[], labels?: Record<string, string>, moreYears?: Record<string, number[]> }} Row */
/** @typedef {{ id: string, series?: string[] }} Subject */

/** The order of the themes' new rows; a theme not listed follows. */
const THEMES = ['population', 'age', 'households', 'housing', 'birthplace', 'identity', 'ethnicity', 'religion', 'language', 'health', 'education', 'work', 'travel', 'deprivation'];
/** @param {string} theme */
const themeRank = (theme) => (THEMES.includes(theme) ? THEMES.indexOf(theme) : THEMES.length);

/** Area types, largest areas first; one not matched here follows them. */
const AREA_ORDER = [/^(Country|State)/, /^(Region|NUTS|ITL)/, /^(County|LGD|Local Authority|City)/, /Constituenc|Assembly Area/, /^(DEA|LEA|Local Electoral)/, /^Ward/, /^Settlement/, /^(Electoral Division|DED)/, /^Super Output/, /^Super Data Zone/, /^Data Zone/, /^Small Area/, /^Output Area/];
/** @param {string} areaType */
const areaRank = (areaType) => {
  const i = AREA_ORDER.findIndex((pattern) => pattern.test(areaType.replace(/^CSO /, '')));
  return i < 0 ? AREA_ORDER.length : i;
};

const SCOPES = new Map([['ni', 'Northern Ireland'], ['roi', 'Republic of Ireland'], ['ireland', 'Ireland']]);
const SHORT = new Map([['ni', 'NI'], ['roi', 'ROI'], ['ireland', 'Ireland']]);

/** "2021", "1971–1981". @param {Statistic} e */
const when = (e) => String(e.year || e.period || '');

/** The island, Northern Ireland, the Republic; the latest first, larger areas first.
 * @param {Statistic} a @param {Statistic} b */
const inRowOrder = (a, b) => a.jurisdiction.localeCompare(b.jurisdiction)
  || when(b).slice(-4).localeCompare(when(a).slice(-4))
  || areaRank(a.areaType) - areaRank(b.areaType)
  || a.areaType.localeCompare(b.areaType)
  || a.topic.localeCompare(b.topic);

/**
 * The arrangement with every statistic in a row.
 * @template {{ subjects: Subject[], series: Row[], hidden?: { id: string }[] }} S
 * @param {S} source
 * @param {Statistic[]} entries
 * @returns {S}
 */
export function withStatistics(source, entries) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const off = new Set((source.hidden || []).map((h) => h.id));
  const series = source.series.map((s) => (s.subject === STATISTICS_SUBJECT ? { ...s, members: [...s.members] } : s));
  const order = source.subjects.find((sub) => sub.id === STATISTICS_SUBJECT)?.series || [];
  const rows = series.filter((s) => s.subject === STATISTICS_SUBJECT).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const placed = new Set(series.flatMap((s) => [...s.members, ...(s.toBeAdded || [])]));
  /** @type {Map<string, Row>} the row each topic is in */
  const rowOfTopic = new Map();
  for (const row of rows) for (const id of row.members) { const topic = byId.get(id)?.topic; if (topic && !rowOfTopic.has(topic)) rowOfTopic.set(topic, row); }

  const themeOf = (/** @type {Row} */ row) => byId.get(/** @type {string} */ (row.members[0]))?.theme || '';
  const unplaced = entries.filter((e) => !e.hidden && !off.has(e.id) && !placed.has(e.id))
    .sort((a, b) => themeRank(a.theme) - themeRank(b.theme) || a.theme.localeCompare(b.theme));
  for (const e of unplaced) {
    let row = rowOfTopic.get(e.topic);
    if (!row) {
      row = { id: `${STATISTICS_SUBJECT}-${e.topic}`, name: e.topicLabel, subject: STATISTICS_SUBJECT, arrangement: 'set', members: [] };
      if (series.some((s) => s.id === row?.id)) row.id += '-figures';
      rowOfTopic.set(e.topic, row);
      // After the last row of its theme, or of them all when it is the theme's first.
      const last = rows.findLastIndex((r) => themeOf(r) === e.theme);
      rows.splice(last < 0 ? rows.length : last + 1, 0, row);
    }
    row.members.push(e.id);
  }

  for (const row of rows) {
    const own = row.members.map((id) => byId.get(id)).filter((e) => e !== undefined);
    if (own.length !== row.members.length) continue;
    const countries = [...new Set(own.map((e) => e.jurisdiction))];
    row.scope = countries.length > 1 ? 'Ireland' : SCOPES.get(String(countries[0])) || row.scope || '';
    const periods = own.filter((e) => e.period);
    if (periods.length) row.moreYears = { ...row.moreYears, ...Object.fromEntries(periods.map((e) => [e.id, [Number(String(e.period).slice(-4))]])) };
    if (row.arrangement !== 'set') continue;
    own.sort(inRowOrder);
    row.members = own.map((e) => e.id);
    row.labels = Object.fromEntries(own.map((e) => [e.id, `${countries.length > 1 ? `${SHORT.get(e.jurisdiction)} ` : ''}${row.labels?.[e.id] || `${when(e)}, by ${e.areaType}`}`]));
  }

  const added = rows.filter((r) => !series.includes(r));
  return { ...source, series: [...series, ...added], subjects: source.subjects.map((sub) => (sub.id === STATISTICS_SUBJECT ? { ...sub, series: rows.map((r) => r.id) } : sub)) };
}
