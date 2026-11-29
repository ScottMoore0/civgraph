/**
 * Sample data for rendering the map app's components in isolation: unit tests, and the design
 * system's gallery specimens (packages/ui/src/gallery/route.js APP_SPECIMENS). Each sample is the input of a
 * pure renderer, shaped as the app hands it over; the colours come from the registries, as on the
 * map. Nothing in the app imports this module.
 */
import partyPalettes from '../../../registries/src/browser/party-palettes.mjs';
import { CENSUS_RAMPS, MAP_COLOURS } from './colours.mjs';

/** A party's colour in the map's Republic of Ireland palette (the registry's mapRoi part): each entry is [name, colour]. */
const roi = (/** @type {string} */ party) => /** @type {string} */ ((partyPalettes.mapRoi.find(([name]) => name === party) || [party, MAP_COLOURS.partyGrey])[1]);
const ramp = CENSUS_RAMPS['viridis'] || [];

/**
 * The legend (packages/map/src/views/legend-view.mjs legendBodyHtml): an election's winners with 15
 * rows (so "and 1 more" shows), a census statistic, two editions of one series and an
 * approximate stretch.
 * @type {import('./legend-view.mjs').LegendParts}
 */
export const LEGEND_SAMPLE = {
  election: {
    title: 'Winner',
    unit: 'constituency',
    election: 'Dáil Éireann general election, 29 November 2024',
    items: [
      { party: 'fianna fail', abbreviation: 'FF', name: 'Fianna Fáil', colour: roi('fianna fail'), count: 12 },
      { party: 'sinn fein', abbreviation: 'SF', name: 'Sinn Féin', colour: roi('sinn fein'), count: 11 },
      { party: 'fine gael', abbreviation: 'FG', name: 'Fine Gael', colour: roi('fine gael'), count: 9 },
      { party: 'labour', abbreviation: 'Lab', name: 'Labour Party', colour: roi('labour'), count: 3 },
      ...['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].map((letter) => ({
        party: `independent ${letter}`, abbreviation: `Ind${letter}`, name: `Independent ${letter}`, colour: MAP_COLOURS.partyGrey, count: 1,
      })),
    ],
    ramp: null,
    keyNotes: [{ kind: 'hatch', text: 'Results not available or incomplete', count: 2 }],
    seats: true,
    bars: false,
  },
  statistics: [{
    id: 'census-1911-population',
    entry: { name: 'Population, 1911', source: { title: 'Census of Ireland, 1911' }, noFigureNote: 'No figure printed for this area.' },
    classes: ramp.slice(0, 4).map((colour, i) => ({ colour, label: `${i * 500}–${i * 500 + 499}`, count: 10 + i })),
    licence: { short: 'OGL', name: 'Open Government Licence' },
  }],
  layers: [
    { id: 'townlands-1911', name: 'Townlands, 1911', colour: MAP_COLOURS.layerLine, role: 'older' },
    { id: 'townlands-2020', name: 'Townlands, 2020', colour: MAP_COLOURS.layerLine, role: 'newer' },
  ],
  showLayers: true,
  approximate: [{ name: 'Townlands, 1911', colour: MAP_COLOURS.olderEdition, note: 'Traced from the six-inch sheets; some stretches are approximate.' }],
  electionMapId: 'election-dil-ireann-2024-11-29',
};

/**
 * The party strip (packages/map/src/views/party-strip-view.mjs partyStripHtml): seats won by party at
 * a Dáil election, eleven chips, so it scrolls sideways at phone width, with the seat-dot note and
 * the SVG download.
 * @type {import('./party-strip-view.mjs').PartyStripModel}
 */
export const PARTY_STRIP_SAMPLE = {
  groups: [{
    label: null,
    count: 'seats',
    items: [
      { party: 'fianna fail', abbreviation: 'FF', name: 'Fianna Fáil', colour: roi('fianna fail'), count: 48 },
      { party: 'sinn fein', abbreviation: 'SF', name: 'Sinn Féin', colour: roi('sinn fein'), count: 39 },
      { party: 'fine gael', abbreviation: 'FG', name: 'Fine Gael', colour: roi('fine gael'), count: 38 },
      { party: 'independent', abbreviation: 'Ind', name: 'Independent', colour: MAP_COLOURS.partyGrey, count: 16 },
      { party: 'labour', abbreviation: 'Lab', name: 'Labour Party', colour: roi('labour'), count: 11 },
      { party: 'social democrats', abbreviation: 'SD', name: 'Social Democrats', colour: roi('social democrats'), count: 11 },
      { party: 'independent ireland', abbreviation: 'II', name: 'Independent Ireland', colour: roi('independent ireland'), count: 4 },
      { party: 'aontu', abbreviation: 'Aon', name: 'Aontú', colour: roi('aontu'), count: 2 },
      { party: 'people before profit', abbreviation: 'PBP', name: 'People Before Profit–Solidarity', colour: roi('people before profit'), count: 3 },
      { party: 'green party', abbreviation: 'GP', name: 'Green Party', colour: roi('green party'), count: 1 },
      { party: 'ceann comhairle', abbreviation: 'CC', name: 'Ceann Comhairle', colour: MAP_COLOURS.partyGrey, count: 1 },
    ],
  }],
  seatDots: true,
  bars: false,
  electionMapId: 'election-dil-ireann-2024-11-29',
};

/**
 * The constituency hover card (packages/map/src/views/election-hover-card.mjs constituencyCardHtml): a
 * five-seat STV contest, its winners, turnout, quota and largest first-preference shares.
 * @type {import('./election-hover-card.mjs').ConstituencyCard}
 */
export const HOVER_CARD_SAMPLE = {
  title: 'Longford Westmeath',
  subtitle: '5 seats',
  winners: [
    { name: 'Joe Flaherty', party: { label: 'FF', name: 'Fianna Fáil', colour: roi('fianna fail') } },
    { name: 'Peter Burke', party: { label: 'FG', name: 'Fine Gael', colour: roi('fine gael') } },
    { name: 'Micheál Carrigy', party: { label: 'FG', name: 'Fine Gael', colour: roi('fine gael') } },
    { name: 'Sorca Clarke', party: { label: 'SF', name: 'Sinn Féin', colour: roi('sinn fein') } },
    { name: 'Kevin Boxer Moran', party: { label: 'Ind', name: 'Independent', colour: MAP_COLOURS.partyGrey } },
  ],
  turnout: 61.2,
  majority: null,
  quota: 12345,
  shares: [
    { party: { label: 'FG', name: 'Fine Gael', colour: roi('fine gael') }, pct: 29.8 },
    { party: { label: 'FF', name: 'Fianna Fáil', colour: roi('fianna fail') }, pct: 22.4 },
    { party: { label: 'Ind', name: 'Independent', colour: MAP_COLOURS.partyGrey }, pct: 18.5 },
    { party: { label: 'SF', name: 'Sinn Féin', colour: roi('sinn fein') }, pct: 14.1 },
  ],
};

/**
 * The election results tables (packages/map/src/views/election-renderer.mjs renderElectionSummaryFromViewModel):
 * a two-constituency STV election. `RESULTS_SAMPLE` draws the party table; with `selectedResult`
 * set to one of its results and `view` 'counts', the count table of that constituency.
 */
const candidate = (/** @type {string} */ name, /** @type {string} */ party, /** @type {number[]} */ totals, /** @type {boolean} */ elected) => ({
  // Every candidate below has a total at each count, the first count's among them.
  name, party, elected, firstPrefs: /** @type {number} */ (totals[0]), votes: /** @type {number} */ (totals[0]), finalVotes: /** @type {number} */ (totals[totals.length - 1]),
  status: elected ? 'Elected' : 'Excluded',
  counts: totals.map((total, i) => ({
    count: i + 1, total, transfers: i ? total - /** @type {number} */ (totals[i - 1]) : null,
    status: elected && total >= /** @type {number} */ (totals[totals.length - 1]) && i === totals.length - 1 ? 'Elected' : '',
  })),
});
const SAMPLE_RESULTS = [
  {
    constituency: 'Northborough', matched: true, seatsTotal: 3, validPoll: 40000, quota: 10001, turnoutPct: 61.2,
    winnerParty: 'Fianna Fáil', leadingParty: 'Fianna Fáil', countNumbers: [1, 2, 3],
    candidates: [
      candidate('Áine Byrne', 'Fianna Fáil', [11200, 11200, 11200], true),
      candidate('Ciarán Walsh', 'Sinn Féin', [9800, 10150, 10420], true),
      candidate('Deirdre Kelly', 'Fine Gael', [8700, 9300, 10050], true),
      candidate('Eoin Doyle', 'Labour Party', [6100, 6450, 6450], false),
      candidate('Fionn Ryan', 'Independent', [4200, 4200, 4200], false),
    ],
  },
  {
    constituency: 'Southwick', matched: true, seatsTotal: 3, validPoll: 36000, quota: 9001, turnoutPct: 58.4,
    winnerParty: 'Sinn Féin', leadingParty: 'Sinn Féin', countNumbers: [1, 2],
    candidates: [
      candidate('Gráinne Murphy', 'Sinn Féin', [10400, 10400], true),
      candidate('Hugh Nolan', 'Fine Gael', [9100, 9100], true),
      candidate('Íde Quinn', 'Fianna Fáil', [8300, 9050], true),
      candidate('John Power', 'Green Party', [8200, 8200], false),
    ],
  },
];
/** @type {Parameters<typeof import('./election-renderer.mjs').renderElectionSummaryFromViewModel>[0]} */
export const RESULTS_SAMPLE = {
  bundle: { displayTitle: 'Sample general election, 2024', results: SAMPLE_RESULTS },
  results: SAMPLE_RESULTS,
  previousResults: [],
  view: 'party',
  localGovernment: false,
};

/**
 * The trend chart (packages/map/src/views/election-trend-chart.mjs buildTrendChartModel, then
 * layoutTrendChart and renderTrendChartSvg, or mountTrendChart): four parties' shares across
 * four general elections.
 * @type {import('./election-trend-chart.mjs').TrendPoint[]}
 */
export const TREND_POINTS_SAMPLE = (() => {
  // The first four parties of the registry's Republic of Ireland palette, by the names the election
  // manager hands over (the palette's keys are folded: 'fianna fail'; the display names are the
  // legend sample's above), and their shares (%) at each election, in that order.
  /** @type {Record<string, string>} */
  const NAMES = Object.fromEntries((LEGEND_SAMPLE.election?.items ?? []).map((item) => [item.party, item.name]));
  // Each palette entry is [name, colour].
  const keys = [...new Set(partyPalettes.mapRoi.map(([name]) => /** @type {string} */ (name)))].slice(0, 4);
  /** @type {[string, number[]][]} */
  const elections = [
    ['2011-02-25', [17.4, 36.1, 9.9, 19.5]],
    ['2016-02-26', [24.3, 25.5, 13.8, 6.6]],
    ['2020-02-08', [22.2, 20.9, 24.5, 4.4]],
    ['2024-11-29', [21.9, 20.8, 19.0, 4.6]],
  ];
  return elections.flatMap(([date, shares]) => keys.map((key, i) => ({
    // Four shares an election, one a key.
    party: NAMES[key] || key, share: /** @type {number} */ (shares[i]), colour: roi(key), entry: { key: `dail|${date}`, body: 'Dáil Éireann', date },
  })));
})();

/**
 * The timeline: its ticks and year labels (packages/map/src/views/timeline-view.mjs
 * timelineTicksHtml, with `year` as its yearOf) and the list of changes between two editions
 * (timelineChangesPanelHtml).
 */
export const TIMELINE_ITEMS_SAMPLE = ['1921-05-24', '1925-04-03', '1929-05-22', '1933-11-30', '1938-02-09', '1945-06-14', '1949-02-10', '1953-10-22']
  .map((date, i) => ({ date, minor: i % 3 === 2 }));
/** @param {{ date?: unknown }} item */
export const timelineSampleYear = (item) => Number(String(item?.date ?? '').slice(0, 4)) || NaN;
/** @type {import('./timeline-view.mjs').TimelineChangeView} */
export const TIMELINE_CHANGES_SAMPLE = {
  fromLabel: '1977', toLabel: '1985', dateLabels: ['1985'], skipped: 1,
  since: { selected: 'wards-1977', options: [{ mapId: 'wards-1977', label: '1977', preceding: true }, { mapId: 'wards-1973', label: '1973', preceding: false }] },
  parts: [{ label: '1985', text: '3 changes (1 rename), 120 ha in all.' }],
  changes: [
    { type: 'created', text: 'Carnmoney formed from Newtownabbey', key: 'a:1' },
    { type: 'renamed', text: 'Larne Lough renamed Larne', key: 'a:2' },
    { type: 'transfer', text: '120 ha from Antrim to Ballyclare', key: 'a:3', step: '1977' },
  ],
  note: 'The 1977 review moved several ward boundaries.',
};

/**
 * The SVG transfers view (packages/map/src/views/stv-transfers-model.mjs buildTransfersModel, then
 * stv-transfers-layout.mjs and stv-transfers-svg.mjs): a made-up three-seat Northern Ireland count
 * in the payload's own shape (one row a candidate a stage), with fractional transfer values, a
 * surplus at stage 2 and an exclusion at stage 3.
 */
export const TRANSFERS_SAMPLE = (() => {
  // The legend sample's parties (its items name them as the map does), by palette key.
  const partyName = (/** @type {string} */ key) => (LEGEND_SAMPLE.election?.items ?? []).find((item) => item.party === key)?.name || 'Independent';
  const keys = (LEGEND_SAMPLE.election?.items ?? []).slice(0, 4).map((item) => item.party);
  /** @type {Array<[string, number[]]>} name and total at each stage; the first four stand for the legend's first four parties */
  const people = [
    ['Áine Byrne', [3100, 2501, 2501]],
    ['Ciarán Walsh', [2300, 2500.5, 2800.5]],
    ['Deirdre Kelly', [2100, 2250.25, 2650.25]],
    ['Eoin Doyle', [1500, 1600, 1950]],
    ['Fionn Ryan', [1000, 1120.75, 0]],
  ];
  const nt = [0, 27.5, 98.25];
  const rows = people.flatMap(([name, totals], i) => totals.map((total, k) => ({
    Candidate_Id: String(i + 1), Count_Number: String(k + 1), candidateName: name, Party_Name: partyName(keys[i] || ''),
    Party_Colour: keys[i] ? roi(/** @type {string} */ (keys[i])) : MAP_COLOURS.partyGrey,
    Total_Votes: total.toFixed(2), Transfers: (k ? total - /** @type {number} */ (totals[k - 1]) : 0).toFixed(2),
    Status: i < 3 ? 'Elected' : i === 4 ? 'Excluded' : '',
  })));
  const ntRows = nt.map((total, k) => ({
    Candidate_Id: 'nontransferable', Count_Number: String(k + 1), candidateName: 'Non-transferable', Party_Name: 'Non-transferable',
    Total_Votes: total.toFixed(2), Transfers: (k ? total - /** @type {number} */ (nt[k - 1]) : 0).toFixed(2), Status: '',
  }));
  return {
    constituency: 'Northborough',
    bodySlug: 'northern-ireland-assembly',
    payload: {
      Constituency: {
        countInfo: { Constituency_Name: 'Northborough', Number_Of_Seats: '3', Quota: '2501', Valid_Poll: '10000', Total_Poll: '10120', Total_Electorate: '16500' },
        countGroup: [...rows, ...ntRows],
      },
    },
  };
})();
