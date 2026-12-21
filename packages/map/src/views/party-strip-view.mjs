/**
 * The party strip: an election's key as a row of party chips just above the timeline slider
 * (owner-approved 28 Nov 2026, map UI review item 2). It replaced the party list of the legend box
 * over the map, which covered a fifth of it, and since 9 Dec 2026 the box's other election keys too:
 * a colour scale comes first; hatching and the other swatches that are not a party are behind a button.
 *
 * Each chip is the party's colour, its short label (the full name is its tooltip and its spoken
 * text) and the seats it won, largest first: seats, not constituencies won, as the results pane
 * counts them and as a multi-seat STV contest needs. An election with no seat counts (a
 * presidential election's areas, a referendum) keeps what the legend counted, labelled so.
 *
 * Pure, so a test or a gallery specimen can render it with sample data
 * (packages/map/src/views/specimens.mjs); the app's updateMapLegend (packages/map/src/app/legend.js)
 * gathers the model from the election manager (partyStripModel) and writes the markup.
 */
import { escapeHtml } from '../../../core/src/html.js';
import { siteNumber } from '../../../core/src/format.js';
import { legendInk } from './legend-view.mjs';
import { stripeGradient } from '../../../core/src/seat-ties.mjs';
import { MODE_HINTS } from './mode-hints.mjs';

/** @typedef {import('./legend-view.mjs').LegendModel} LegendModel */

/**
 * One chip: a party (or, for an election coloured by candidate, a candidate).
 * @typedef {{ party: string, abbreviation: string, name: string, colour: string, count: number }} PartyChip
 */
/**
 * What the chips count: seats won, or the areas the legend counted.
 * @typedef {'seats' | 'constituencies-won' | 'constituencies-led' | 'areas-won' | 'areas-led' | 'councils-won' | 'councils-led'} PartyStripCount
 */
/**
 * One election's chips. A grouped entry (election-groups.mjs) has one a member, each labelled.
 * @typedef {{ label: string | null, count: PartyStripCount, items: PartyChip[] }} PartyStripGroup
 */
/**
 * The strip as the app draws it.
 * @typedef {object} PartyStripModel
 * @property {PartyStripGroup[]} groups
 * @property {boolean} seatDots one dot per seat is drawn on the map
 * @property {boolean} bars vote-share bars are drawn on the map
 * @property {LegendModel['ramp'] & { title: string } | null} [ramp] the scale the areas are coloured by, with what it measures
 * @property {import('./legend-view.mjs').LegendKeyNote[]} [notes] swatches that are not a party
 * @property {string | null} [mode] the colouring shown (election/palette.mjs MODE_LABELS), for the heading's hint
 * @property {{ mode: string } | null} [colourings] the switch between Most votes and Most seats, with the mode shown (either or neither); null where the election does not offer both
 * @property {string} [coloured] what the areas are coloured by, in words
 * @property {string | null} electionMapId the map an SVG of this view can be downloaded of
 */
/** A party's seats from a seats-and-votes summary (buildPartySummary, the NI council party summary): its name, its labels in the results when it has an id, and its candidates' colour. @typedef {{ party: string, seats: number, colour?: string, labels?: string[] }} SeatRow */

/** The label of each count, singular and plural. @type {Record<PartyStripCount, [string, string, string]>} */
const COUNT_WORDS = {
  seats: ['Seats won', 'seat', 'seats'],
  'constituencies-won': ['Constituencies won', 'constituency won', 'constituencies won'],
  'constituencies-led': ['Constituencies led', 'constituency led', 'constituencies led'],
  'areas-won': ['Areas won', 'area won', 'areas won'],
  'areas-led': ['Areas led', 'area led', 'areas led'],
  'councils-won': ['Councils won', 'council won', 'councils won'],
  'councils-led': ['Councils led', 'council led', 'councils led']
};

/** @param {unknown} value */
const esc = (value) => escapeHtml(String(value ?? ''));

/**
 * What the legend counted, as a strip count: its unit (constituency, area, council) and whether a
 * winner or a leader colours it.
 * @param {LegendModel} legend
 * @returns {PartyStripCount}
 */
export function legendCount(legend) {
  const unit = legend.unit === 'council' ? 'councils' : legend.unit === 'area' ? 'areas' : 'constituencies';
  const led = /lead|votes/i.test(String(legend.title || ''));
  return /** @type {PartyStripCount} */ (`${unit}-${led ? 'led' : 'won'}`);
}

/**
 * One election's chips: its seats by party when its results count any, else the legend's own
 * rows (areas coloured), else null (a colour ramp with no seats has no party key).
 * @param {{
 *   seatRows?: SeatRow[] | null,
 *   legend?: LegendModel | null,
 *   describe: (party: string, row?: SeatRow) => { abbreviation: string, name: string, colour: string },
 *   label?: string | null
 * }} parts  `describe` gives a party's short label, full name and map colour (given its seat row, when it has one)
 * @returns {PartyStripGroup | null}
 */
export function partyStripGroup({ seatRows, legend, describe, label = null }) {
  const won = (seatRows || []).filter((row) => Number(row.seats) > 0);
  if (won.length) {
    /** @type {Map<string, PartyChip>} */
    const byParty = new Map();
    for (const row of won) {
      const known = byParty.get(row.party);
      if (known) {
        known.count += Number(row.seats);
        continue;
      }
      const party = describe(row.party, row);
      byParty.set(row.party, { party: row.party, abbreviation: party.abbreviation || row.party, name: party.name || row.party, colour: party.colour, count: Number(row.seats) });
    }
    return { label, count: 'seats', items: [...byParty.values()].sort(byCount) };
  }
  if (legend?.items?.length) {
    return { label, count: legendCount(legend), items: legend.items.map((item) => ({ ...item, party: item.party || item.name })).sort(byCount) };
  }
  return null;
}

/**
 * A seat row's chip colour, as the map draws the party: the colour its areas are filled in, else
 * the colour of its seat dots (its candidates' colour), each found by the party's name or any of
 * its labels in the results (the legend and the dots know a party by its label, "DUP"; the seat
 * summary names it, "Democratic Unionist Party"); else what `fallback` makes of the party and the
 * summary's colour.
 * @param {ReadonlyArray<(name: string) => string | undefined>} lookups the area colours, then the dot colours
 * @param {string} party
 * @param {SeatRow | undefined} row
 * @param {(name: string, explicit: string) => string} fallback
 * @returns {string}
 */
export function stripChipColour(lookups, party, row, fallback) {
  const names = [party, ...(row?.labels || [])].filter(Boolean);
  for (const lookup of lookups) {
    for (const name of names) {
      const colour = lookup(name);
      if (colour) return colour;
    }
  }
  return fallback(party, String(row?.colour || ''));
}

/** @param {PartyChip} a @param {PartyChip} b */
function byCount(a, b) {
  return b.count - a.count || a.name.localeCompare(b.name);
}

/**
 * The strip's heading for a count ("Seats won").
 * @param {PartyStripCount} count
 */
export function partyStripCountLabel(count) {
  return (COUNT_WORDS[count] || COUNT_WORDS.seats)[0];
}

/**
 * A chip's words in full: "Fianna Fáil: 48 seats".
 * @param {PartyChip} item
 * @param {PartyStripCount} count
 */
export function partyChipText(item, count) {
  const [, one, many] = COUNT_WORDS[count] || COUNT_WORDS.seats;
  return `${item.name}: ${siteNumber(item.count)} ${item.count === 1 ? one : many}`;
}

/**
 * A chip's short label: the abbreviation when it is short, else the name cut to the first word.
 * @param {PartyChip} item
 */
function chipLabel(item) {
  const abbreviation = String(item.abbreviation || '').trim();
  if (abbreviation && abbreviation.length <= 8) return abbreviation;
  const name = String(item.name || item.party || '').trim();
  return name.length <= 12 ? name : `${name.slice(0, 11)}…`;
}

/** @param {import('./legend-view.mjs').LegendKeyNote} note */
const noteSwatch = ({ kind, colours }) => (kind === 'note' ? '' : `<i class="test2-map-legend__swatch test2-map-legend__swatch--${esc(kind)}"${colours?.length ? ` style="background:${esc(stripeGradient(colours))}"` : ''} aria-hidden="true"></i>`);

/** What the areas are coloured by and the swatches that are not a party, over the map. @param {PartyStripModel} model */
export const electionNotesHtml = ({ notes = [], coloured }) => `${coloured ? `<h2 class="test2-statistic-key__name">${esc(coloured)}</h2>` : ''}<ul class="test2-map-legend__list">${notes.map((note) => `<li>${noteSwatch(note) || '<i></i>'}<span class="test2-map-legend__name">${esc(note.text)}</span>${note.count === undefined ? '' : `<span class="test2-map-legend__count">${esc(siteNumber(note.count))}</span>`}</li>`).join('')}</ul>`;

/** The switch's buttons, by the colouring mode each sets, and its name (keyed in data/i18n/strings/app.txt). */
export const COLOURING_WORDS = Object.freeze({ group: 'Colour the map by', topVotes: 'Most votes', winner: 'Most seats' });

/**
 * The switch between the two party colourings (owner, 20 Dec 2026): two buttons, the one shown
 * pressed; neither is where the Style picker has another. A phone shows one word of each. Wired by
 * app/legend.js.
 * @param {string} mode
 */
function colouringSwitch(mode) {
  const button = (/** @type {'topVotes' | 'winner'} */ id) => `<button type="button" data-election-colouring="${id}" aria-pressed="${String(mode === id)}" aria-label="${esc(COLOURING_WORDS[id])}" title="${esc(MODE_HINTS[id])}"><span class="test2-party-strip__colouring-long">${esc(COLOURING_WORDS[id])}</span><span class="test2-party-strip__colouring-short">${id === 'topVotes' ? 'Votes' : 'Seats'}</span></button>`;
  return `<div class="test2-party-strip__colouring" role="group" aria-label="${esc(COLOURING_WORDS.group)}">${button('topVotes')}${button('winner')}</div>`;
}

/** The words of the buttons at the chips' two ends (owner, 18 Dec 2026; keyed in data/i18n/strings/app.txt). */
export const SCROLL_WORDS = { back: 'Scroll the parties left', forward: 'Scroll the parties right' };

/**
 * A button at one end of the chips that scrolls them (app/strip-scroll.js wires it, shows it when
 * the chips overflow and disables it at an end). Hidden until then.
 * @param {'back' | 'forward'} way
 */
function scrollButton(way) {
  const path = way === 'back' ? 'm15 18-6-6 6-6' : 'm9 18 6-6-6-6';
  return `<button type="button" class="test2-party-strip__scroll test2-party-strip__scroll--${way}" data-strip-scroll="${way}" aria-label="${esc(SCROLL_WORDS[way])}" title="${esc(SCROLL_WORDS[way])}" aria-controls="electionPartyStripList" hidden>`
    + `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg></button>`;
}

/**
 * The strip's markup: the colour scale, a labelled list of chips per group with the keys that are
 * not a party, the seat-dot note and the SVG download.
 * The list scrolls sideways when it is wider than the map: by the buttons at its two ends, by
 * dragging it, by a finger, and by the keys (it is focusable). Each chip says its party and count
 * in words, not only by colour and position.
 * @param {PartyStripModel | null} model
 * @returns {string}
 */
export function partyStripHtml(model) {
  const groups = (model?.groups || []).filter((group) => group.items.length);
  const notes = (model?.notes || []).filter((note) => note.text);
  const ramp = model?.ramp;
  if (!model || !(groups.length || notes.length || ramp)) return '';
  const counts = new Set(groups.map((group) => group.count));
  const sameCount = counts.size === 1;
  const heading = sameCount ? partyStripCountLabel(/** @type {PartyStripCount} */ (groups[0]?.count)) : 'Parties';
  // What the areas' colours are based on, on the heading's hover and for a screen reader: areas
  // won (the Winner mode) or led (the Leading party mode).
  const shownCount = sameCount ? String(groups[0]?.count || '') : '';
  const areas = shownCount.endsWith('-won') || shownCount.endsWith('-led');
  const hint = areas && model.mode === 'topVotes' ? MODE_HINTS['topVotes'] : shownCount.endsWith('-won') ? MODE_HINTS['winner'] : shownCount.endsWith('-led') ? MODE_HINTS['leadingParty'] : '';
  const note = [model.coloured, model.seatDots
    ? 'One dot per seat on the map, in the colour of the party that won it'
    : model.bars ? 'Bars on the map: each party\'s share of the vote' : ''].filter(Boolean).join('. ');
  const groupHtml = groups.map((group) => {
    const groupLabel = group.label ? `<li class="test2-party-strip__group" role="presentation"><span class="test2-party-strip__group-label">${esc(group.label)}</span>${sameCount ? '' : `<span class="visually-hidden">: ${esc(partyStripCountLabel(group.count))}</span>`}</li>` : '';
    return groupLabel + group.items.map((item) => {
      const text = partyChipText(item, group.count);
      return `<li class="test2-party-strip__chip" title="${esc(text)}" data-party="${esc(item.party)}">`
        + `<span class="test2-party-strip__swatch" style="background:${esc(item.colour)};color:${legendInk(item.colour)}" aria-hidden="true"></span>`
        + `<span class="test2-party-strip__label" aria-hidden="true">${esc(chipLabel(item))}</span>`
        + `<span class="test2-party-strip__count" aria-hidden="true">${esc(siteNumber(item.count))}</span>`
        + `<span class="visually-hidden">${esc(text)}</span></li>`;
    }).join('');
  }).join('');
  // Hatching and the like: a button with their swatches, as a council election's parties fill many
  // screens' width; the words open over the map (electionNotesHtml).
  const key = notes.length ? `<button type="button" class="test2-party-strip__export test2-party-strip__key" data-election-notes aria-haspopup="dialog" title="${esc(notes.map((n) => n.text).join('; '))}">${notes.map(noteSwatch).join('')}<span>Key</span></button>` : '';
  const download = model.electionMapId ? `<button type="button" class="test2-party-strip__export" data-map-image-export="${esc(model.electionMapId)}" title="Download map (SVG)" aria-label="Download map (SVG)"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg><span class="test2-party-strip__export-text" data-export-label>SVG</span></button>` : '';
  const scale = ramp ? `<p class="test2-party-strip__ramp"><b>${esc(ramp.title)}</b> <span>${esc(ramp.low)}</span><i style="background:${esc(ramp.gradient)}" aria-hidden="true"></i><span class="visually-hidden"> to </span><span>${esc(ramp.high)}</span></p>` : '';
  const colouring = model.colourings ? colouringSwitch(model.colourings.mode) : '';
  if (!groupHtml) return colouring + scale + key + download;
  return `${colouring}${scale}<p class="test2-party-strip__heading" id="electionPartyStripHeading">`
    + (model.seatDots ? '<span class="test2-party-strip__dots" aria-hidden="true"><i></i><i></i><i></i></span>' : '')
    + `<span${hint ? ` title="${esc(hint)}"` : ''}>${esc(heading)}</span>${hint ? `<span class="visually-hidden">. ${esc(hint)}</span>` : ''}${note ? `<span class="visually-hidden">. ${esc(note)}</span>` : ''}</p>`
    + scrollButton('back')
    + `<ul class="test2-party-strip__list" tabindex="0" aria-labelledby="electionPartyStripHeading" id="electionPartyStripList"${note ? ` title="${esc(note)}"` : ''}>${groupHtml}</ul>`
    + scrollButton('forward')
    + key + download;
}
