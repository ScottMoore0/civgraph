/**
 * A body page that tells the story (Elections benchmark improvement 5, approved 29 Nov 2026): the
 * seats by party at each general election, the turnout over time, the governments formed and the
 * size of the house. Pure: shapes the extracts' story table (scripts/build/elections-app/story-model.mjs)
 * and the election-context registry's governments for the view (views/body-story.js).
 * unit test elections-app-improve.test.mjs.
 */

/** The words of the body story (each a line of data/i18n/strings/elections.txt). */
export const BODY_STORY_TEXT = Object.freeze({
  seatsHeading: 'Seats at each general election',
  seatsTitle: 'Seats by party at each general election',
  seatsCaption: 'Seats won by each party at each general election, and the number of members elected. Parties outside the largest are counted together.',
  others: 'Others',
  election: 'Election',
  members: 'Members',
  turnoutHeading: 'Turnout at each general election',
  turnoutTitle: 'Turnout at each general election (%)',
  turnoutCaption: 'The votes cast over the electorate, where every contest that went to a poll has both on file. Where the total poll is not on file for them all, the valid votes are used, which leave out spoilt papers.',
  turnout: 'Turnout (%)',
  contestsCovered: 'Contests counted',
  turnoutNone: 'No general election of this body has the votes and the electorate of every contest on file.',
  governmentsHeading: 'Governments formed',
  governmentsLead: 'Each government or administration as appointed, with its head and the parties in it.',
  appointed: 'Appointed',
  government: 'Government',
  head: 'Head',
  deputy: 'Deputy',
  parties: 'Parties',
  minority: 'minority',
  sources: 'Sources',
  formedAfter: 'Formed after',
  noStory: 'The seats and turnout over time are read from the app\'s data files, which are not available here.',
});

/**
 * @typedef {import('./tables.js').StoryTable} StoryTable
 * @typedef {import('./tables.js').StoryRow} StoryRow
 * @typedef {import('../../../pkg/registries/src/browser/election-context-facts.mjs').Government} Government
 */

/**
 * The columns of the seats chart and table: the `keep` parties with the most seats over all the
 * elections get a series each (in that order), the rest one "others" series.
 * @param {StoryRow[]} rows @param {Record<string, { name: string, colour: string | null }>} parties
 * @param {{ keep?: number, others: string }} o
 */
export function seatSeries(rows, parties, o) {
  /** @type {Map<string, number>} */
  const total = new Map();
  for (const r of rows) for (const [id, n] of r.parties) total.set(id, (total.get(id) || 0) + n);
  const keep = [...total].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, o.keep ?? 8).map(([id]) => id);
  const kept = new Set(keep);
  const series = keep.map((id) => ({ key: id, name: parties[id]?.name || id, colour: parties[id]?.colour || '' }));
  const anyOther = rows.some((r) => r.parties.some(([id]) => !kept.has(id)));
  if (anyOther) series.push({ key: '@others', name: o.others, colour: '' });
  const columns = rows.map((r) => {
    const by = new Map(r.parties);
    const others = r.parties.filter(([id]) => !kept.has(id)).reduce((s, [, n]) => s + n, 0);
    return {
      label: r.date.slice(0, 4),
      key: r.key,
      seats: r.seats,
      parts: series.map((s) => ({ key: s.name, value: s.key === '@others' ? others : by.get(s.key) || 0, colour: s.colour })),
    };
  });
  return { series, columns };
}

/**
 * The turnout points, one a general election (null where it cannot be given).
 * @param {StoryRow[]} rows
 */
export function turnoutPoints(rows) {
  return rows.map((r) => ({ label: r.date.slice(0, 4), key: r.key, value: r.turnout, covered: r.turnoutContests, polled: r.polledContests }));
}

/**
 * A body's governments, in order, each with the general election it followed (the body's last
 * general election on or before the day it was appointed).
 * @param {Government[]} governments @param {string} bodySlug @param {StoryRow[]} elections
 */
export function bodyGovernments(governments, bodySlug, elections) {
  const sorted = [...elections].sort((a, b) => a.date.localeCompare(b.date));
  return governments.filter((g) => g.body === bodySlug).map((g) => {
    const before = sorted.filter((e) => e.date <= g.appointed).at(-1) || null;
    return { ...g, after: before ? { key: before.key, title: before.title } : null };
  });
}
