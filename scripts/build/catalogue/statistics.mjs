/**
 * The statistics in the catalogue's arrangement: one card (a row of the catalogue) a subject, with
 * its places, years and area types inside.
 *
 * The subject "census-statistics" of catalogue.source.json holds what is curated: its `cards` (a
 * topic, its name, the topics of other censuses `with` it, the everyday `words` a reader may search
 * for), its `areas` (each area type's plain and official names, largest areas first) and its
 * `themes` (the headings, with their topics in order). A statistic no row lists joins its topic's
 * card, or starts one named after the topic. A topic's change maps, and the same question put to
 * other ages or worded anew, share its card. So a new statistic needs only its entry in
 * data/database/data-entries/.
 *
 * Shared by build-catalogue.mjs and scripts/check/rules/catalogue.mjs. Pure.
 */

export const STATISTICS_SUBJECT = 'census-statistics';

/** @typedef {{ id: string, hidden?: boolean, topic: string, topicLabel: string, theme: string, year?: number, period?: string, areaType: string, jurisdiction: string, estimate?: boolean }} Statistic */
/** Where a statistic sits among its card's choices. @typedef {import('@civgraph/map/views/statistic-choices.mjs').StatisticAt} StatisticAt */
/** @typedef {{ id: string, name: string, subject: string, scope?: string, scopes?: string[], arrangement: string, members: string[], toBeAdded?: string[], labels?: Record<string, string>, moreYears?: Record<string, number[]>, aliases?: string[], at?: Record<string, StatisticAt>, pick?: string }} Row */
/** A heading: the themes (of the entries) under it, and its topics in order. @typedef {{ id: string, name: string, themes: string[], topics?: string[] }} Theme */
/** @typedef {{ topic: string, name?: string, with?: string[], words?: string[], pick?: string }} Card */
/** @typedef {{ type: string, name: string, official: string, size: number }} Area */
/** @typedef {{ id: string, series?: string[], themes?: Theme[], cards?: Card[], areas?: Area[] }} Subject */

/** The places, in the order the card lists them. */
const PLACES = ['ni', 'roi', 'ireland'];
const SCOPES = new Map([['ni', 'Northern Ireland'], ['roi', 'Republic of Ireland'], ['ireland', 'Ireland']]);
const SHORT = new Map([['ni', 'NI'], ['roi', 'ROI'], ['ireland', 'Ireland']]);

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

/** "ROI change 2016–2022, by county or city". @param {Statistic} e @param {string} area @param {boolean} country whether the card has more than one place */
function labelOf(e, area, country) {
  const change = isChange(e) ? (country ? 'change ' : 'Change ') : '';
  return `${country ? `${SHORT.get(e.jurisdiction)} ` : ''}${change}${when(e)}${e.estimate ? ' (estimate)' : ''}, by ${area.charAt(0).toLowerCase()}${area.slice(1)}`;
}

/**
 * The arrangement with every statistic on a card, and every card under a heading.
 * @template {{ subjects: Subject[], series: Row[], hidden?: { id: string }[], seriesRedirects?: Record<string, string> }} S
 * @param {S} source
 * @param {Statistic[]} entries
 * @returns {S}
 */
export function withStatistics(source, entries) {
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
    if (card?.pick) row.pick = card.pick;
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
    if (!areas.size) continue;
    row.at = Object.fromEntries(own.map((e) => {
      const counted = labels.get(rowTopic(e.topic, topics));
      const note = noteOf(e, row.name, counted === main ? '' : counted);
      return [e.id, /** @type {StatisticAt} */ ([PLACES.indexOf(e.jurisdiction), when(e), at(e), Number(isChange(e)), ...(note ? [note] : [])])];
    }));
  }

  // Each heading's cards: the topics it lists, in order, then the rest of its themes.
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
  return {
    ...source,
    series: [...series, ...added],
    subjects: source.subjects.map((sub) => (sub === subject ? { ...sub, series: listed, themes } : sub)),
    ...(Object.keys(merged).length ? { seriesRedirects: { ...source.seriesRedirects, ...merged } } : {}),
  };
}
