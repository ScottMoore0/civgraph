/**
 * The statistics in the catalogue's arrangement: one row a series (Population, Housing ...), as
 * Counties is one row, with its topics, their measures, places, years and area types inside (Phelim
 * Birch, 21 Dec 2026).
 *
 * The subject "census-statistics" of catalogue.source.json holds what is curated: its `cards` (an
 * entries' topic, its name, the topics of other censuses `with` it, the everyday `words` a reader may
 * search for), its `areas` (each area type's plain and official names, largest areas first), its
 * `categories` (Census, Other) and its `themes`: the series of each category, each with its
 * `statistics` in order (Phelim Birch's arrangement of 13, 14 and 21 Dec 2026). It is read in two steps:
 *   1. withTopics: one card a topic. A statistic names the cards it holds; two or more make one topic,
 *      each of them a measure of it, and their old ids redirect to it. An entry no card lists joins its
 *      own topic's card, or starts one named after it, under the series whose `themes` hold its theme.
 *      Its change maps, and the same question put to other ages or worded anew, share its card. So a
 *      new year or area needs only its entry in data/database/data-entries/.
 *   2. withSeriesRows: the topics of a series become one row (`topics`), whose id is
 *      statistics-<series id>, and each topic's id redirects to it. A series of one topic keeps that
 *      topic's id. A row of maps (Road Traffic Collisions) stays the row it is.
 *
 * Shared by build-catalogue.mjs and scripts/check/rules/catalogue.mjs. Pure, but for the jurisdictions
 * registry it reads once.
 */
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { countSourceTables } from './source-tables.mjs';

export const STATISTICS_SUBJECT = 'census-statistics';

/** @typedef {{ id: string, hidden?: boolean, table?: string, source?: { title?: string }, topic: string, topicLabel: string, theme: string, year?: number, period?: string, areaType: string, jurisdiction: string, estimate?: boolean, mode?: string }} Statistic */
/** Where a statistic sits among its card's choices. @typedef {import('@civgraph/map/views/statistic-choices.mjs').StatisticAt} StatisticAt */
/** @typedef {{ id: string, name: string, subject: string, scope?: string, scopes?: string[], arrangement: string, members: string[], toBeAdded?: string[], labels?: Record<string, string>, moreYears?: Record<string, number[]>, aliases?: string[], at?: Record<string, StatisticAt>, measure?: Record<string, number>, measures?: string[], formerly?: Record<string, number>, topics?: Topic[], shows?: Record<number, number>, versions?: string[] }} Row */
/** A topic of a series' row: its measures start at `from` in the row's. @typedef {{ id: string, name: string, from: number, scope: string, aliases?: string[], versions?: string[] }} Topic */
/** One statistic of a series: the rows it holds, in order; an id of its own where it holds two or more; the ids of the statistics that answer the same question another way (Religion, Religious Community Background), whose "Most common" and averages its Show menu names beside its own. @typedef {{ id?: string, name: string, rows: string[], versions?: string[] }} StatisticPlan */
/** A heading (a series of a category): the themes (of the entries) whose unplaced rows fall under it, and its statistics in order. @typedef {{ id: string, name: string, category?: string, themes: string[], statistics?: StatisticPlan[] }} Theme */
/** @typedef {{ id: string, name: string }} Category */
/** `show`: its figures are averages, for the Show menu. @typedef {{ topic: string, name?: string, with?: string[], words?: string[], show?: 'average' }} Card */
/** @typedef {{ type: string, name: string, official: string, size: number }} Area */
/** @typedef {{ id: string, series?: string[], themes?: Theme[], categories?: (Category & { series?: string[] })[], cards?: Card[], areas?: Area[], tables?: number }} Subject */

/** What a measure shows (views/statistic-choices.mjs SHOWS): one category, the most common, an average. */
const [MOST_COMMON, AVERAGE] = [1, 2];

/** The places, in the order the card lists them, with their names (data/registries/jurisdictions.json). */
const { jurisdictions } = loadRegistry('jurisdictions');
const PLACES = jurisdictions.map((j) => j.id);
const SCOPES = new Map(jurisdictions.map((j) => [j.id, j.name]));
const SHORT = new Map(jurisdictions.map((j) => [j.id, j.short]));

/** "2021", "1971–1981". @param {Statistic} e */
const when = (e) => String(e.year || e.period || '');
/** @param {Statistic} e */
const isChange = (e) => e.topic.endsWith('-change');

/**
 * The topic whose card a topic's maps belong on: that of a change map, of the same question put to
 * people aged 16 to 74, or of a question the 2022 census worded anew; else the topic itself.
 * @param {string} topic @param {Set<string>} topics every topic there is
 */
export function rowTopic(topic, topics) {
  const level = topic.replace(/-change$/, '');
  const plain = level.replace(/-(16-74|2022)$/, '');
  // The Republic's change maps of a topic both countries share ("roi-no-car-change", "no-car").
  return [plain, level, level.replace(/^roi-/, '')].find((t) => topics.has(t)) || topic;
}

/**
 * The one short note a choice carries: what it counts, where that is not the card's name; a new
 * question; the ages asked; an estimate.
 * @param {Statistic} e @param {string} name the card's name @param {string | undefined} counted what the topic counts
 */
function noteOf(e, name, counted) {
  const level = e.topic.replace(/-change$/, '');
  // The year and the key say the rest of a name.
  const said = (counted || '').replace(/ \(early censuses\)$| per km²/g, '');
  const notes = [
    said && !name.toLowerCase().includes(said.toLowerCase()) ? said : '',
    /-2022$/.test(level) ? 'New question in 2022' : '',
    /-16-74$/.test(level) ? 'Aged 16–74' : '',
    e.estimate ? 'Estimate' : '',
  ].filter(Boolean);
  return notes.map((note, i) => (i ? note.charAt(0).toLowerCase() + note.slice(1) : note)).join('; ');
}

/**
 * A row's name as a measure of a statistic: "Religion: Catholic" is "Catholic" under Religion.
 * @param {string} name @param {string} statistic
 */
export function measureLabel(name, statistic) {
  const head = `${statistic.toLowerCase()}: `;
  if (!name.toLowerCase().startsWith(head)) return name;
  const rest = name.slice(head.length);
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** An area's name inside a sentence: "small area", but "Stormont constituency", "Garda division". @param {string} area */
const areaInText = (area) => (/^(Dáil|Garda|Stormont|Westminster)\b/.test(area) ? area : area.charAt(0).toLowerCase() + area.slice(1));

/** "ROI change 2016–2022, by county or city". @param {Statistic} e @param {string} area @param {boolean} country whether the card has more than one place */
function labelOf(e, area, country) {
  const change = isChange(e) ? (country ? 'change ' : 'Change ') : '';
  return `${country ? `${SHORT.get(e.jurisdiction)} ` : ''}${change}${when(e)}${e.estimate ? ' (estimate)' : ''}, by ${areaInText(area)}`;
}

/** @typedef {{ subjects: Subject[], series: Row[], hidden?: { id: string }[], seriesRedirects?: Record<string, string>, statisticProblems?: string[], statisticsUnplanned?: string[] }} Arrangement */

/**
 * The arrangement with every statistic in its series' row, and the count of the tables they come from.
 * @template {Arrangement} S
 * @param {S} source
 * @param {Statistic[]} entries
 * @returns {S}
 */
export function withStatistics(source, entries) {
  const out = withSeriesRows(withTopics(source, entries));
  const shown = new Set(out.series.filter((s) => s.topics).flatMap((s) => s.members));
  const { count, problems } = countSourceTables(entries.filter((e) => shown.has(e.id)));
  problems.push(...unnamedAreas(source, entries.filter((e) => shown.has(e.id))));
  return {
    ...out,
    subjects: out.subjects.map((sub) => (sub.id === STATISTICS_SUBJECT && count ? { ...sub, tables: count } : sub)),
    ...(problems.length ? { statisticProblems: [...(out.statisticProblems || []), ...problems] } : {}),
  };
}

/**
 * A shown statistic's area type must have a plain name among the subject's areas: the card's Area
 * box, the strip under the map and the series row all take the name from there, and an area type
 * with none is shown as an empty box (the townland, parish and town maps of w64, 24 Dec 2026).
 * @param {Arrangement} source @param {Statistic[]} shown
 * @returns {string[]}
 */
export function unnamedAreas(source, shown) {
  const subject = source.subjects.find((sub) => sub.id === STATISTICS_SUBJECT);
  const named = new Set((subject?.areas || []).filter((a) => a.name).map((a) => a.type));
  const missing = new Map();
  for (const e of shown) if (!named.has(e.areaType)) missing.set(e.areaType, [...(missing.get(e.areaType) || []), e.id]);
  return [...missing].map(([type, ids]) => `area type "${type}" has no plain name in the statistics subject's areas, so ${ids.length} statistic(s) show an empty Area box (${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ', ...' : ''})`);
}

/**
 * Each series' topics as one row: its measures are the topics' one after the other, and `formerly`
 * gives the measure each old measure row's links open on. The categories list their rows.
 * @template {Arrangement} S
 * @param {S} source  withTopics' arrangement
 * @returns {S}
 */
export function withSeriesRows(source) {
  const subject = source.subjects.find((sub) => sub.id === STATISTICS_SUBJECT);
  if (!subject?.themes) return source;
  const byId = new Map(source.series.map((s) => [s.id, s]));
  /** @type {Map<string, Row>} a topic's id -> its series' row */
  const into = new Map();
  /** @type {Record<string, string>} */
  const redirects = {};
  /** @type {Record<string, string[]>} */
  const listed = {};
  for (const theme of /** @type {(Theme & { series: string[] })[]} */ (subject.themes)) {
    const own = /** @type {Row[]} */ (theme.series.map((id) => byId.get(id)).filter(Boolean));
    const topics = own.filter((r) => r.at);
    const [first] = topics;
    if (first) {
      const id = topics.length > 1 ? `statistics-${theme.id}` : first.id;
      const row = seriesRow(id, theme.name, topics);
      for (const t of topics) {
        into.set(t.id, row);
        if (t.id !== id) redirects[t.id] = id;
      }
    }
    (listed[theme.category || ''] ||= []).push(...new Set(own.map((r) => (into.get(r.id) || r).id)));
  }
  const { themes: _themes, ...rest } = subject;
  const categories = [...(subject.categories || []), ...(listed[''] ? [{ id: '', name: '' }] : [])].map((c) => ({ ...c, series: listed[c.id] || [] })).filter((c) => c.series.length);
  return {
    ...source,
    series: [...new Set(source.series.map((s) => into.get(s.id) || s))],
    subjects: source.subjects.map((sub) => (sub === subject ? { ...rest, series: categories.flatMap((c) => c.series), categories } : sub)),
    ...(Object.keys(redirects).length ? { seriesRedirects: { ...source.seriesRedirects, ...redirects } } : {}),
  };
}

/** One row of several topics. @param {string} id @param {string} name @param {Row[]} parts its topics' cards @returns {Row} */
function seriesRow(id, name, parts) {
  /** @type {Row & { labels: Record<string, string>, at: Record<string, StatisticAt>, measure: Record<string, number>, measures: string[], formerly: Record<string, number>, topics: Topic[] }} */
  const row = { id, name, subject: STATISTICS_SUBJECT, arrangement: 'set', members: [], labels: {}, at: {}, measure: {}, measures: [], formerly: {}, topics: [] };
  const scopes = new Set(parts.flatMap((p) => p.scopes || [p.scope || '']));
  row.scope = scopes.size > 1 ? 'Ireland' : [...scopes][0] || '';
  if (scopes.size > 1) row.scopes = [...SCOPES.values()].filter((s) => scopes.has(s));
  for (const part of parts) {
    const from = row.measures.length;
    row.topics.push({ id: part.id, name: part.name, from, scope: part.scope || '', ...(part.aliases?.length ? { aliases: part.aliases } : {}), ...(part.versions ? { versions: part.versions } : {}) });
    // A topic of the most common category alone says so ("Citizenship: Most common").
    row.measures.push(...(part.measures || [part.shows?.[0] === 1 ? 'Most common' : part.name]));
    for (const [old, i] of Object.entries(part.formerly || {})) row.formerly[old] = from + i;
    for (const [i, show] of Object.entries(part.shows || {})) row.shows = { ...row.shows, [from + Number(i)]: show };
    for (const m of part.members) {
      row.members.push(m);
      row.measure[m] = from + (part.measure?.[m] ?? 0);
    }
    Object.assign(row.at, part.at);
    Object.assign(row.labels, part.labels);
    if (part.moreYears) row.moreYears = { ...row.moreYears, ...part.moreYears };
    if (part.toBeAdded?.length) row.toBeAdded = [...(row.toBeAdded || []), ...part.toBeAdded];
  }
  return row;
}

/**
 * The arrangement with every statistic on its topic's card, and every card under its series.
 * @template {Arrangement} S
 * @param {S} source
 * @param {Statistic[]} entries
 * @returns {S}
 */
export function withTopics(source, entries) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const topics = new Set(entries.map((e) => e.topic));
  const off = new Set((source.hidden || []).map((h) => h.id));
  const subject = source.subjects.find((sub) => sub.id === STATISTICS_SUBJECT);
  const cards = new Map((subject?.cards || []).map((card) => [card.topic, card]));
  const joined = new Map((subject?.cards || []).flatMap((card) => (card.with || []).map((t) => [t, card.topic])));
  const areas = new Map((subject?.areas || []).map((area, i) => [area.type, { ...area, i }]));
  /** @param {string} topic */
  const cardTopic = (topic) => { const t = rowTopic(topic, topics); return joined.get(t) || t; };

  let series = source.series.map((s) => (s.subject === STATISTICS_SUBJECT ? { ...s, members: [...s.members] } : s));
  const order = subject?.series || [];
  let rows = series.filter((s) => s.subject === STATISTICS_SUBJECT).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const placed = new Set(series.flatMap((s) => [...s.members, ...(s.toBeAdded || [])]));
  /** @type {Map<string, Row>} the row of each topic that has one of its own */
  const rowOf = new Map();
  /** @type {Map<Row, string>} */
  const topicOf = new Map();
  /** @type {Record<string, string>} a curator's row whose topic joined another's card -> that card */
  const merged = {};
  for (const row of rows) {
    const first = byId.get(String(row.members[0]));
    if (!first) continue;
    const topic = cardTopic(first.topic);
    const card = rowOf.get(topic);
    if (card && joined.has(rowTopic(first.topic, topics))) {
      card.members.push(...row.members);
      merged[row.id] = card.id;
      continue;
    }
    topicOf.set(row, topic);
    if (!card) rowOf.set(topic, row);
  }
  rows = rows.filter((row) => !merged[row.id]);
  series = series.filter((row) => !merged[row.id]);
  for (const e of entries) {
    if (e.hidden || off.has(e.id) || placed.has(e.id)) continue;
    const topic = cardTopic(e.topic);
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

  const labels = new Map(entries.map((e) => [e.topic, e.topicLabel]));
  for (const row of rows) {
    const own = row.members.map((id) => byId.get(id)).filter((e) => e !== undefined);
    if (!own.length || own.length !== row.members.length) continue;
    const card = cards.get(String(topicOf.get(row)));
    const main = labels.get(String(topicOf.get(row)));
    if (card?.name) row.name = card.name;
    if (card?.words) row.aliases = [...new Set([...(row.aliases || []), ...card.words])];
    const countries = PLACES.filter((j) => own.some((e) => e.jurisdiction === j));
    row.scope = countries.length > 1 ? 'Ireland' : SCOPES.get(String(countries[0])) || row.scope || '';
    if (countries.length > 1) row.scopes = countries.map((j) => String(SCOPES.get(j)));
    const periods = own.filter((e) => e.period);
    if (periods.length) row.moreYears = { ...row.moreYears, ...Object.fromEntries(periods.map((e) => [e.id, [Number(String(e.period).slice(-4))]])) };
    // By place; figures before changes; the newest first; the largest areas first.
    const at = (/** @type {Statistic} */ e) => areas.get(e.areaType)?.i ?? areas.size;
    own.sort((a, b) => PLACES.indexOf(a.jurisdiction) - PLACES.indexOf(b.jurisdiction)
      || Number(isChange(a)) - Number(isChange(b))
      || when(b).slice(-4).localeCompare(when(a).slice(-4)) || when(b).localeCompare(when(a))
      || at(a) - at(b) || a.topic.localeCompare(b.topic));
    row.arrangement = 'set';
    row.members = own.map((e) => e.id);
    row.labels = Object.fromEntries(own.map((e) => [e.id, labelOf(e, areas.get(e.areaType)?.name || e.areaType, countries.length > 1)]));
    const shows = own.every((e) => e.mode === 'most-common') ? MOST_COMMON : card?.show === 'average' ? AVERAGE : 0;
    if (shows) row.shows = { 0: shows };
    if (!areas.size) continue;
    row.at = Object.fromEntries(own.map((e) => {
      const counted = labels.get(rowTopic(e.topic, topics));
      const note = noteOf(e, row.name, counted === main ? '' : counted);
      return [e.id, /** @type {StatisticAt} */ ([PLACES.indexOf(e.jurisdiction), when(e), at(e), Number(isChange(e)), ...(note ? [note] : [])])];
    }));
  }

  // The statistics (Phelim Birch's arrangement): the rows a statistic names become one row, each of
  // them a measure, and their old ids redirect to it; a statistic of one row keeps its row and id.
  /** @type {string[]} */
  const problems = [];
  const rowById = new Map(rows.map((r) => [r.id, r]));
  const ids = new Set(series.map((r) => r.id));
  const categories = new Set((subject?.categories || []).map((c) => c.id));
  /** @type {Map<Row, Row>} a row a statistic names -> the row it is in now */
  const now = new Map();
  /** @type {Record<string, string>} */
  const joinedFrom = {};
  for (const theme of subject?.themes || []) {
    if (subject?.categories && !categories.has(String(theme.category))) problems.push(`series ${theme.id} is in category ${theme.category}, which is not one of the subject's categories`);
    for (const plan of theme.statistics || []) {
      const parts = [];
      for (const id of plan.rows) {
        const row = rowById.get(id);
        if (!row) problems.push(`statistic "${plan.name}" (${theme.id}) names ${id}, which is not a row of the statistics`);
        else if (now.has(row)) problems.push(`${id} is in two statistics: "${plan.name}" (${theme.id}) and another`);
        else parts.push(row);
      }
      const [first] = parts;
      if (!first) continue;
      if (parts.length > 1 && !plan.id) problems.push(`statistic "${plan.name}" (${theme.id}) holds ${parts.length} rows but has no id`);
      if (parts.length === 1 || !plan.id) {
        for (const r of parts) now.set(r, r);
        if (plan.versions) first.versions = plan.versions;
        if (plan.name && first.name !== plan.name) { first.aliases = [...new Set([...(first.aliases || []), first.name])]; first.name = plan.name; }
        continue;
      }
      if (ids.has(plan.id) && !parts.some((r) => r.id === plan.id)) problems.push(`statistic "${plan.name}" has the id ${plan.id}, which another row has`);
      const own = parts.flatMap((r) => r.members.map((id) => byId.get(id))).filter((e) => e !== undefined);
      const countries = PLACES.filter((j) => own.some((e) => e.jurisdiction === j));
      /** @type {Row & { labels: Record<string, string>, at: Record<string, StatisticAt>, measure: Record<string, number>, measures: string[], formerly: Record<string, number> }} */
      const row = { id: plan.id, name: plan.name, subject: STATISTICS_SUBJECT, arrangement: 'set', members: [], labels: {}, at: {}, measure: {}, measures: [], formerly: {} };
      row.scope = countries.length > 1 ? 'Ireland' : SCOPES.get(String(countries[0])) || first.scope || '';
      if (countries.length > 1) row.scopes = countries.map((j) => String(SCOPES.get(j)));
      parts.forEach((part, i) => {
        const label = measureLabel(part.name, plan.name);
        row.measures.push(label);
        if (part.shows?.[0]) row.shows = { ...row.shows, [i]: part.shows[0] };
        if (part.id !== row.id) row.formerly[part.id] = i;
        for (const id of part.members) {
          const e = byId.get(id);
          row.members.push(id);
          row.measure[id] = i;
          const at = part.at?.[id];
          if (at) row.at[id] = at;
          // The map's title puts the measure before it (row-model.mjs mapTitle).
          row.labels[id] = e ? labelOf(e, areas.get(e.areaType)?.name || e.areaType, countries.length > 1) : part.labels?.[id] || id;
        }
        if (part.moreYears) row.moreYears = { ...row.moreYears, ...part.moreYears };
        if (part.toBeAdded?.length) row.toBeAdded = [...(row.toBeAdded || []), ...part.toBeAdded];
      });
      row.aliases = [...new Set(parts.flatMap((r) => [r.name, ...(r.aliases || [])]).concat(row.measures))].filter((a) => a !== row.name);
      if (!Object.keys(row.at).length) delete (/** @type {Partial<typeof row>} */ (row)).at;
      if (!Object.keys(row.formerly).length) delete (/** @type {Partial<typeof row>} */ (row)).formerly;
      if (plan.versions) row.versions = plan.versions;
      topicOf.set(row, String(topicOf.get(first)));
      for (const part of parts) {
        now.set(part, row);
        if (part.id !== row.id) joinedFrom[part.id] = row.id;
      }
    }
  }
  const swap = (/** @type {Row[]} */ list) => [...new Set(list.map((r) => now.get(r) || r))];
  rows = swap(rows);
  series = swap(series);
  const planned = new Set(now.values());

  // Each heading's rows: the statistics it lists, in order, then the rows no statistic names whose
  // entries' theme it holds.
  const left = new Set(rows);
  const themes = (subject?.themes || []).map((theme) => {
    const named = [...new Set((theme.statistics || []).flatMap((plan) => plan.rows.map((id) => now.get(/** @type {Row} */ (rowById.get(id)))).filter((r) => r !== undefined)))];
    const at = (/** @type {Row} */ r) => { const i = named.indexOf(r); return i < 0 ? Infinity : i; };
    const own = [...left].filter((r) => at(r) < Infinity || (!planned.has(r) && theme.themes.includes(String(byId.get(String(r.members[0]))?.theme))))
      .sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
    for (const r of own) left.delete(r);
    return { id: theme.id, name: theme.name, ...(theme.category ? { category: theme.category } : {}), series: own.map((r) => r.id) };
  }).filter((t) => t.series.length);
  const unplanned = subject?.themes?.some((t) => t.statistics) ? rows.filter((r) => !planned.has(r)).map((r) => r.id) : [];
  if (left.size && subject?.themes) themes.push({ id: 'other', name: 'Other statistics', series: [...left].map((r) => r.id) });
  for (const theme of subject?.themes || []) {
    const here = new Set(themes.find((t) => t.id === theme.id)?.series);
    for (const plan of theme.statistics || []) for (const id of plan.versions || []) if (!here.has(id)) problems.push(`statistic "${plan.name}" (${theme.id}) names the version ${id}, which is not a statistic of its series`);
  }
  const listed = themes.length ? themes.flatMap((t) => t.series) : rows.map((r) => r.id);

  const added = rows.filter((r) => !series.includes(r));
  return {
    ...source,
    series: [...series, ...added],
    subjects: source.subjects.map((sub) => (sub === subject ? { ...sub, series: listed, themes } : sub)),
    ...(Object.keys(merged).length || Object.keys(joinedFrom).length ? { seriesRedirects: { ...source.seriesRedirects, ...merged, ...joinedFrom } } : {}),
    ...(problems.length ? { statisticProblems: problems } : {}),
    ...(unplanned.length ? { statisticsUnplanned: unplanned } : {}),
  };
}
