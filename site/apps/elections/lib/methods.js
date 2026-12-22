/**
 * How the Elections app works out the figures it does not read from a source, and the short
 * notes that point to it (stream el-tables, 14 Nov 2026). Each worked-out figure carries its own
 * note where it is shown (EL2, owner 13 Nov 2026: no blanket disclaimers), and the note links to
 * its section of the methods page (/elections/methods/, views/methods.js), which says exactly how
 * the figure is made. The words are the code's: change the code, change the words here (the unit
 * test holds the numbers that are constants elsewhere, such as the swingometer's limit).
 *
 * Every sentence is keyed for translation in data/i18n/strings/elections.txt (R10: the language
 * runtime translates a text node by its wording, so a paragraph is one text node). Pure (no DOM):
 * unit test elections-app-methods.test.mjs.
 */
import { escapeHtml as esc } from '../../../pkg/core/src/html.js';
import { bodiesWithPagesOnlyContests } from '../../../pkg/registries/src/browser/election-type-names.mjs';

/** The methods page's address. */
export const METHODS_URL = '/elections/methods/';

/**
 * One derivation: its anchor on the methods page, its heading, the words of the link that points
 * to it from a figure, and its paragraphs.
 * @typedef {{ id: MethodId, title: string, link: string, paragraphs: string[] }} Method
 * @typedef {'shares' | 'losers' | 'change' | 'swing' | 'turnout' | 'majority' | 'party-labels' | 'incumbency' | 'seat-estimates' | 'swingometer' | 'notional' | 'checked' | 'coverage' | 'credits'} MethodId
 */

/** @type {ReadonlyArray<Method>} */
export const METHODS = Object.freeze([
  {
    id: 'shares',
    title: 'Vote shares',
    link: 'How shares are worked out',
    paragraphs: [
      "A party's share of the vote at an election is its candidates' votes added up, divided by the votes of every candidate in the contests that went to a poll, as a percentage. Under the single transferable vote the votes are first preferences.",
      'A contest returned unopposed counts towards seats and candidates but has no votes, so it adds nothing to either side of the division. Where some contests of an election have no recorded votes, the shares are of the contests that have them, and the page says how many those are.',
      "A candidate's share in a contest is their votes divided by the contest's valid poll as the source gives it. Where the source gives no valid poll, the candidates' votes added up stand for it, and the contest page says so.",
      "In the pivot tables, a share of the votes or seats in the column is a cell's votes or seats divided by those of its whole column. The average candidate share is the plain mean of each candidate's share of their own contest's valid poll.",
    ],
  },
  {
    id: 'losers',
    title: 'Shares when the losing candidates are missing',
    link: 'How these shares are affected',
    paragraphs: [
      'Some contests are on file with only the members elected: the source printed no losing candidates, or the sources read so far name only the winners. A contest counts as one of these when it went to a poll and has no more candidates on file than seats.',
      "Their votes are counted as they are. An election's party votes and shares therefore leave out the losing candidates' votes in those contests, and a contest's own shares are of the elected members' votes alone. No majority is given for such a contest, since the runner-up's votes are not known. Each page with such figures says how many contests are affected.",
    ],
  },
  {
    id: 'change',
    title: 'Change since the previous election',
    link: 'How change is worked out',
    paragraphs: [
      "The seat change (±) is a party's seats at this election minus its seats at the body's previous general election. The share change (± pts) is the difference between its two vote shares, in percentage points. A vote change is given only when both elections have recorded votes.",
      'Change is shown between general elections only: a bye-election is not compared, since the election before it filled every seat. Parties are matched by their names as the party table gives them (see party labels); a party that won seats last time and did not stand this time is listed with its losses.',
      'Compare sets any two elections side by side the same way. Between two bodies, parties are matched by their labels only. Contest by contest, contests are matched by name, and a contest is marked changed when its winning party differs, or, where it elects several members, the party with most seats.',
    ],
  },
  {
    id: 'swing',
    title: 'Swing on the results map',
    link: 'How swing is worked out',
    paragraphs: [
      "The map's change mode shows, area by area, a party's share at this election minus its share at an earlier election of the same body fought on the same boundaries, in percentage points. A party's share in an area is its votes there divided by all the votes there (first preferences under the single transferable vote).",
      'Parties are matched by their ballot label as printed. An area with no recorded votes at either election is hatched. No change is mapped across a boundary change: the notional results carry votes across one.',
    ],
  },
  {
    id: 'turnout',
    title: 'Turnout',
    link: 'How turnout is worked out',
    paragraphs: [
      "A contest's turnout is the figure its source gives. Where the source gives none but gives the total poll and the electorate, turnout is the total poll divided by the electorate, as a percentage. Where it gives no total poll either, but a valid poll, and each ballot was one vote (a single seat, or the single transferable vote), turnout is the valid poll divided by the electorate: spoilt ballots are not in the valid poll, so the true turnout was a little higher. The contest page says which way a turnout was worked out. Where the source gives the turnout but not the total poll, the total poll is the electorate times the turnout, rounded to a whole vote.",
      "An election's turnout is the votes cast divided by the electorate, added up across every contest that went to a poll. It is given only where every one of those contests has both figures on file: on the total poll, spoilt papers included, where they all have it, or else on the valid votes, which leave the spoilt papers out and so come out a little low. The page says which. Contests returned unopposed had no poll and are not counted. Where a contest lacks a figure, or several votes on one paper mean the votes are not a count of papers, no overall turnout is given, only the median of the contests' turnouts. The pivot tables' average turnout is the plain mean of the contests' turnouts, each contest counted once.",
    ],
  },
  {
    id: 'majority',
    title: 'Majority and quota',
    link: 'How the majority is worked out',
    paragraphs: [
      "Under first past the post the majority is the winner's votes minus the runner-up's. It is the source's figure where the source gives one; otherwise it is worked out from the candidates' votes, and the contest page says so. Its percentage is of the valid poll.",
      "Under the single transferable vote a contest gives its quota instead, as the source states it. Progress to the quota is each candidate's votes at their last count divided by the quota.",
    ],
  },
  {
    id: 'party-labels',
    title: 'Party labels',
    link: 'How party labels are grouped',
    paragraphs: [
      'Candidates stand under the label printed on the ballot paper, and the records keep that label as printed.',
      "An election's party table counts each party once. Every candidacy's label is read as a party on file: another spelling of the party, its other name or an earlier one (Official Sinn Féin, Sinn Féin The Workers' Party and the Republican Clubs, for one, are the Workers' Party), so its labels count as that party, under the party's name. Where a candidate's label differs from the party's name, it is shown beside it as printed. A label that belongs to no party on file is a party of its own, shown as printed.",
      "The pivot tables' Party, the swingometer and the notional results count parties the same way. The pivot tables' Party (ballot label) keeps each label as printed, so one party can appear there under several spellings. A candidacy with no label reads No party recorded.",
    ],
  },
  {
    id: 'incumbency',
    title: 'Incumbency',
    link: 'How incumbency is worked out',
    paragraphs: [
      "Incumbency is worked out, not taken from a source. A candidate counts as an incumbent when the same person, by Civgraph's person link, was elected to the same body at its previous general election or at a bye-election since. Someone elected then who left the body before this election still counts.",
      'Incumbency is unknown for a candidacy with no person link, and for every candidacy at the first election of a body that Civgraph holds.',
    ],
  },
  {
    id: 'seat-estimates',
    title: 'Seat estimates',
    link: 'How seats are estimated',
    paragraphs: [
      "The swingometer and the notional results estimate seats from vote shares. Under first past the post a contest's seat goes to the party with the largest share.",
      "Under the single transferable vote each contest is counted again, candidate by candidate. The quota is the valid votes ÷ (seats + 1), plus one, fractions dropped. A candidate at or over it is elected and their surplus passed on, the largest first; with no surplus left, the lowest candidate is excluded and all their votes passed on; when the candidates still in the count are no more than the seats left, they are elected. When a swing moves a party's vote, each of its candidates keeps their part of it.",
      "A transfer is shared among the parties with candidates still in the count, the donor's own party among them, and the votes not transferred, by weights worked out from the counts on record: for each party, how its surpluses and exclusions went to each other party, to its own candidates and to no one. Each election's weights come from its own counts, drawn towards those of all the body's counts where its own are few; an election with no counts on record uses the body's. Within a party a transfer goes to its candidates in proportion to their votes.",
      "The model is tested by counting again every contest on record whose candidates all have first preferences, using weights from the body's other elections only, and comparing the seats it gives with the seats won. It is used only for a body where it gives fewer seats to the wrong party, over at least ten contests, than quotas of first preferences do (a seat for each whole quota of 100 ÷ (seats + 1) per cent of the vote, the rest to the largest remainders). The table below gives the test's results.",
      'These are estimates, not forecasts. The notional results show them as they are; the swingometer applies only their change to the seats actually won (below).',
    ],
  },
  {
    id: 'swingometer',
    title: 'The swingometer',
    link: 'How the swingometer works',
    paragraphs: [
      "The swingometer starts from a base election's votes by contest and party (first preferences under the single transferable vote). Moving a party's slider adds that many points to its share in every contest: a uniform swing. A share cannot fall below zero, and each contest's shares are then scaled to add up to 100. Seats are then estimated as above.",
      "Each party with at least 0.5% of the base election's vote has a slider, from −15 to +15 points. The base seats are the seats each party actually won. A change moves a contest's seats only where the estimate with the change differs from the estimate without it: a party loses as many of the seats it won as the estimate takes from it, and those seats go to the parties the estimate gives seats to. The new share is each party's share of the whole vote with its change applied, scaled with the others to add up to 100. No poll is used.",
    ],
  },
  {
    id: 'notional',
    title: 'Notional results',
    link: 'How notional results are worked out',
    paragraphs: [
      "A notional result estimates how an election would have gone on new boundaries. Each old constituency's votes are shared out among the new constituencies that take in part of it, by one of two weights: the share of its 2021 usual residents living in each (population-weighted, with each 2021 Data Zone counted whole in the old and new constituency that hold its central point), or the share of its land area (area-weighted).",
      "A new constituency's notional votes are the sum, over the old constituencies, of each one's votes times its weight. Each new constituency has as many seats as the base election's contests had on average, estimated from its notional shares as above. The projection takes the shares you type, works out each party's change from its notional share, and applies that change as a uniform swing. These are Civgraph's estimates, not official notional results.",
    ],
  },
  {
    id: 'checked',
    title: 'Data checked dates',
    link: 'What the checked date means',
    paragraphs: [
      "Where Civgraph fetched a source and compared it with a contest figure by figure, the source carries the day of that comparison. A contest page gives, beside its figures, the latest such day among the sources that agreed with every figure compared, and each source in its list gives its own day.",
      'A source that was compared but disagreed somewhere carries its day too, with what differed. Sources checked another way, such as a printed volume read page by page, carry no day.',
    ],
  },
  {
    id: 'coverage',
    title: 'Where an election is on file in part',
    link: 'What is on file',
    paragraphs: [
      "Some elections are on file only in part. An election's page says so where it applies, with figures counted from the records behind that page rather than taken from a fixed list.",
      "For the Republic's local elections, the page gives how many local electoral areas have results, out of the number that voted where that number is on file. For an election by the single transferable vote, it gives how many contests with a poll have no stage-by-stage count in the sources Civgraph holds: their pages give the first preferences only, without transfers. Where only the members elected are known, as for many Seanad panel elections, it gives how many contests have no votes recorded.",
      "For Northern Ireland's councils before 1973, a round that holds fewer divisions or wards than the council elected says how many are filed, on the round's page and on each of its contests.",
    ],
  },
  {
    id: 'credits',
    title: 'Results compilations used with credit',
    link: 'Results compilations used with credit',
    paragraphs: [
      'Results compiled by ARK Northern Ireland Elections (Nicholas Whyte, ark.ac.uk/elections) and by ElectionsIreland.org (Christopher Took and Seán Donnelly) are used with credit to them. Every contest that uses either names it among its sources, with the page each figure came from.',
      'Where one of them disagrees with an official or printed source, the official or printed figure is kept, and the citation of the compilation says what differed.',
    ],
  },
]);

/** The methods by id. */
const BY_ID = new Map(METHODS.map((m) => [m.id, m]));

/**
 * The link from a figure to its method.
 * @param {MethodId} id
 */
export function methodLink(id) {
  const m = BY_ID.get(id);
  if (!m) throw new Error(`no method ${id}`);
  return `<a class="el-method-link" href="${METHODS_URL}#${m.id}">${esc(m.link)}</a>`;
}

/** The short notes beside worked-out figures (keys of data/i18n/strings/elections.txt). */
export const METHOD_NOTE = Object.freeze({
  changeSince: "Change is against this body's previous general election.",
  partyGrouped: "The labels of one party are counted as that party; a label that differs from the party's name is shown beside it as printed.",
  turnoutDerived: 'Worked out from the total poll and the electorate.',
  turnoutFromValid: 'Worked out from the valid poll and the electorate: spoilt ballots are not in the valid poll.',
  turnoutSomeDerived: 'Where a source gives no turnout, it is worked out from the poll and the electorate.',
  validDerived: "The source gives no valid poll: the candidates' votes added up stand for it.",
  majorityDerived: "Worked out from the candidates' votes.",
  shareOfPolled: 'Shares are of the votes cast in contests with a poll.',
  mapShare: "Each area's share is the party's votes there divided by all the votes there.",
  mapSwing: "Each area's change is the party's share now minus its share then, in points, on the same boundaries.",
  mapTurnout: "Each area's turnout as its source gives it, or worked out from the total poll and the electorate.",
  labelsAsPrinted: 'Parties here are ballot labels as printed.',
  compareChange: 'Seat and share changes are later minus earlier.',
  uniformSwing: 'Every contest moves by the same points (uniform swing).',
  notionalWeights: "Each old constituency's votes are shared out by the weights chosen above.",
});

/**
 * A short note beside a worked-out figure, with the link to its method: one paragraph, one
 * span a sentence (so each is translated by its wording).
 * @param {MethodId} id
 * @param {string[]} [sentences]
 * @param {string} [cls]
 */
export function methodNote(id, sentences = [], cls = 'el-muted el-method') {
  return `<p class="${cls}" data-method="${esc(id)}">${sentences.map((s) => `<span>${esc(s)}</span> `).join('')}${methodLink(id)}</p>`;
}

/** The words of the transfer model's test table on the methods page. */
export const SEAT_TEST_TEXT = Object.freeze({
  caption: 'The transfer model tested against the seats won, by body',
  body: 'Body',
  contests: 'Contests',
  seats: 'Seats',
  model: 'Seats to the wrong party: transfer model',
  quotas: 'Seats to the wrong party: quotas of first preferences',
  used: 'Used',
  yes: 'yes',
  no: 'no',
  none: "The test results are not available here: they are built with the pivot tables' data.",
});

/**
 * The rows of the transfer model's test table (the extracts' transfer table `bodies`): each body
 * tested, with the seats each estimate gave to the wrong party, the most seats first. A body with
 * contests out of the tools (the registry's pagesOnly) is left out, as stvModel leaves it out.
 * @param {{ bodies?: Record<string, { backtest: { contests: number, seats: number, model: number, firstPreferences: number }, shown: boolean }> } | null} table
 * @param {(slug: string) => string} nameOf
 * @returns {Array<{ slug: string, name: string, contests: number, seats: number, model: number, quotas: number, used: boolean }>}
 */
export function seatTestRows(table, nameOf) {
  return Object.entries(table?.bodies || {})
    .filter(([slug, b]) => b.backtest.contests > 0 && !bodiesWithPagesOnlyContests.includes(slug))
    .map(([slug, b]) => ({ slug, name: nameOf(slug), contests: b.backtest.contests, seats: b.backtest.seats, model: b.backtest.model, quotas: b.backtest.firstPreferences, used: !!b.shown }))
    .sort((a, b) => b.seats - a.seats || a.name.localeCompare(b.name));
}

/** Every fixed sentence of this module, for the key test. */
export const METHOD_STRINGS = Object.freeze([
  ...METHODS.flatMap((m) => [m.title, m.link, ...m.paragraphs]),
  ...Object.values(METHOD_NOTE),
  ...Object.values(SEAT_TEST_TEXT),
]);

/** The pivot measures whose figures are worked out, and their methods. */
const PIVOT_MEASURE_METHOD = /** @type {Readonly<Record<string, MethodId>>} */ (Object.freeze({
  share: 'shares', seat_share: 'shares', avg_share: 'shares', turnout: 'turnout',
}));
/** The pivot notes (lib/limits.js ids) whose figures are worked out, and their methods. */
const PIVOT_LIMIT_METHOD = /** @type {Readonly<Record<string, MethodId>>} */ (Object.freeze({
  incumbency: 'incumbency', party: 'party-labels',
}));

/**
 * The method links of a pivot table: one for its measure when that is worked out, and one for
 * each of its notes (by the note's id) that is.
 * @param {{ measure: string }} settings
 * @returns {{ measure: MethodId | null, limits: Readonly<Record<string, MethodId>> }}
 */
export function pivotMethodLinks(settings) {
  return { measure: PIVOT_MEASURE_METHOD[settings.measure] || null, limits: PIVOT_LIMIT_METHOD };
}
