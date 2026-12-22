// The topics of the catalogue's series of statistics, each with its statistics as the pane reads them:
// a measure counted within its topic (packages/map/src/catalogue/statistics.js itemsOf).
import { topicMeasures, topicOf } from '@civgraph/map/catalogue/row-model.mjs';

export const topicsOf = (doc) => doc.series.filter((s) => s.topics).flatMap((s) => s.topics.map((t) => ({
  id: t.id,
  row: s.id,
  measures: topicMeasures(s, t),
  members: s.members.filter((m) => topicOf(s, m) === t).map((m) => ({ ...m, measure: (m.measure ?? 0) - t.from })),
})));
