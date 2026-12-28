/**
 * What a map's Details page takes from Phelim Birch's details lists (descriptions.json `details`:
 * "Creator: ...", "Geographical extent: ...", "Licence: ..."; owner, 23 Dec 2026), settled against our
 * own records. Pure; build-catalogue.mjs writes the result into data/catalogue/map-about.json.
 *
 * Their words are shown as written wherever our records agree with them or have nothing. A value they
 * do not know ("?", "X Counties" for a count) is ours to fill, and one that contradicts our records
 * stays ours: nothing is guessed, and `differences` lists each for the owner. The map's name, date,
 * section and id are ours already on the page; theirs are only compared.
 */

/** @typedef {string | { text: string, url?: string }[]} Words */
/** @typedef {import('../../lib/map-sources.mjs').DetailList} DetailList */
/** A licence, with whom it covers where there is more than one. @typedef {{ name: string, url?: string, credit?: string[] }} LicenceOut */
/**
 * @typedef {{ id: string, name: string, date: string, provider: string[], section: string, extent: string,
 *   labels: { english: string, irish: string }, features: number | null, unit: string, licences: LicenceOut[], links: string[] }} OwnFacts
 */
/** @typedef {{ creator?: string, extent?: string, labels?: { english?: string, irish?: string, ulsterScots?: string }, count?: { n: number, unit: string }, licence?: LicenceOut[], further?: string[] }} DetailsOut */
/** @typedef {{ map: string, field: string, theirs: string, ours: string, shown: 'theirs' | 'ours' | 'neither', why: string }} Difference */

/** @param {Words | undefined} value */
export const wordsOf = (value) => (value === undefined ? '' : typeof value === 'string' ? value : value.map((s) => s.text).join('')).replace(/\s+/g, ' ').trim();
/** A value left for us to find. @param {string} v */
const unknown = (v) => !v || /\?/.test(v);
const NONE = 'N/A';

/** Two addresses of one page: http or https, with or without a last slash. @param {string} a @param {string} b */
const sameAddress = (a, b) => { const plain = (/** @type {string} */ u) => u.replace(/^https?:/, '').replace(/\/$/, ''); return plain(a) === plain(b); };

/** The bodies a "Creator" names, without the places in brackets after them: "Tailte Éireann (ROI)". @param {string} creator */
const creators = (creator) => creator.split(/,\s*/).map((c) => c.replace(/\s*\((?:NI|ROI|city centres & islands)\)$/, '').trim()).filter(Boolean);

/** @param {string} name */
const licenceKey = (name) => name.toLowerCase().replace(/licen[cs]e|international|creative commons|open government/g, (w) => ({ 'open government': 'ogl', 'creative commons': 'cc' })[w] || '').replace(/v\.?\s*3(\.0)?/, '3').replace(/[^a-z0-9]+/g, '');

/** A date of ours as they write one: "1955-04-01" -> "01 Apr 1955". @param {string} iso @param {readonly string[]} months */
const dayText = (iso, months) => {
  const m = /^(\d{4})(?:-(\d{2})-(\d{2}))?$/.exec(iso);
  return m ? (m[2] ? `${m[3]} ${String(months[Number(m[2]) - 1]).slice(0, 3)} ${m[1]}` : m[1]) : iso;
};

/** Dates without a day's leading nought: he writes "1 Jun 2014" and "01 Jun 2014". @param {string} s */
const plainDays = (s) => s.replace(/\b0(\d [A-Z])/g, '$1');

/**
 * @param {DetailList} list
 * @param {OwnFacts} own
 * @param {{ providerKey: (name: string) => string, months: readonly string[] }} registry
 * @returns {{ details: DetailsOut, differences: Difference[] }}
 */
export function settleDetails(list, own, { providerKey, months }) {
  const f = (/** @type {string} */ name) => wordsOf(list.fields[name]);
  /** @type {DetailsOut} */
  const details = {};
  /** @type {Difference[]} */
  const differences = [];
  /** @param {string} field @param {string} theirs @param {string} ours @param {Difference['shown']} shown @param {string} why */
  const differ = (field, theirs, ours, shown, why) => { differences.push({ map: own.id, field, theirs, ours, shown, why }); };

  // Creator: the same bodies as ours, in their words.
  const creator = f('creator');
  if (creator) {
    const theirs = new Set(creators(creator).map(providerKey));
    const ours = new Set(own.provider.map(providerKey));
    const same = theirs.size === ours.size && [...theirs].every((k) => ours.has(k));
    if (unknown(creator)) differ('Creator', creator, own.provider.join(', '), 'ours', 'they ask for it');
    else if (same || !ours.size) details.creator = creator;
    else differ('Creator', creator, own.provider.join(', '), 'ours', 'our record credits others');
  }

  const extent = f('extent');
  if (extent && !unknown(extent)) {
    const wide = { ROI: 'Republic of Ireland', NI: 'Northern Ireland' }[extent];
    // A map of one place in an all-island row is narrower than the row, not at odds with it.
    if (wide && own.extent !== 'Ireland' && own.extent !== wide) differ('Geographical extent', extent, own.extent, 'ours', 'our row is of another place');
    else details.extent = extent;
  }

  /** @type {NonNullable<DetailsOut['labels']>} */
  const labels = {};
  for (const [field, key, ours] of /** @type {Array<[string, 'english' | 'irish' | 'ulsterScots', string]>} */ ([['labelEnglish', 'english', own.labels.english], ['labelIrish', 'irish', own.labels.irish], ['labelUlsterScots', 'ulsterScots', '']])) {
    const theirs = f(field);
    const title = `Label property (${{ english: 'English', irish: 'Irish', ulsterScots: 'Ulster-Scots' }[key]})`;
    if (!theirs || (theirs === NONE && !ours)) { if (ours) labels[key] = ours; continue; }
    if (unknown(theirs)) { if (ours) labels[key] = ours; differ(title, theirs, ours || 'none', ours ? 'ours' : 'neither', 'they ask for it'); continue; }
    if (!ours || theirs === ours || theirs.split(/,\s*/).some((p) => p.replace(/\s*\(.*\)$/, '') === ours)) { labels[key] = theirs; continue; }
    labels[key] = ours;
    differ(title, theirs, ours, 'ours', 'our map is labelled by another property');
  }
  if (Object.keys(labels).length) details.labels = labels;

  // Their "X Counties" leaves the number to us; the word for it is theirs.
  const count = f('featureCount');
  if (count && count !== NONE) {
    const unit = count.replace(/^(?:X|[\d,]+)\s+/, '');
    if (own.features && own.unit && unit.toLowerCase() === own.unit.toLowerCase()) details.count = { n: own.features, unit };
    else if (own.features) { details.count = { n: own.features, unit: own.unit || unit }; if (own.unit) differ('Feature count', count, `${own.features} ${own.unit}`, 'ours', 'another word for them'); } else differ('Feature count', count, 'none', 'neither', 'we have no count');
  }

  const licence = f('licence');
  const ours = own.licences.map((l) => `${l.name}${l.credit?.length ? ` (${l.credit.join(', ')})` : ''}`).join(', ');
  if (licence) {
    const agrees = own.licences.length === 1 && licenceKey(licence) === licenceKey(own.licences[0]?.name || '');
    // Several licences, each for its part: theirs names the parts by place, ours by the body.
    const parts = own.licences.length > 1 && own.licences.every((l) => licenceKey(licence).includes(licenceKey(l.name)));
    if (unknown(licence)) { if (ours) details.licence = own.licences; differ('Licence', licence, ours || 'none recorded', ours ? 'ours' : 'neither', 'they ask for it'); }
    else if (agrees) details.licence = [{ ...(own.licences[0]?.url ? { url: own.licences[0].url } : {}), name: licence }];
    else if (parts) details.licence = [{ name: licence }];
    else if (!own.licences.length) { details.licence = [{ name: licence }]; if (licence !== 'No licence specified') differ('Licence', licence, 'none recorded', 'theirs', 'our record has none'); }
    else { details.licence = own.licences; differ('Licence', licence, ours, 'ours', licence === 'No licence specified' ? 'the publisher licenses its open data as a whole' : 'our record has another'); }
  }

  // Links the row's own description does not already give.
  const further = (f('further').match(/https?:\/\/[^\s,]+(?:\([^)]*\))?[^\s,]*/g) || []).filter((u) => !own.links.some((l) => sameAddress(l, u)));
  if (further.length) details.further = further;

  const name = f('name');
  if (name && plainDays(name) !== plainDays(own.name)) differ('Layer list/details page/tab name', name, own.name, 'ours', 'the site\'s name');
  const date = f('date');
  const day = dayText(own.date, months);
  if (date && date !== NONE && plainDays(date) !== plainDays(day || '')) differ('Date/month/year', date, day || 'none', 'ours', 'our record');
  const section = f('section').replace(/\s*->\s*/g, ' › ');
  if (section && own.section && !own.section.startsWith(section) && !section.startsWith(own.section)) differ('Section', section, own.section, 'ours', 'where the map is on the site');
  const id = f('id');
  if (id && id !== own.id) differ('ID', id, own.id, 'ours', 'a public address does not change');
  return { details, differences };
}

/**
 * A category's own list against its row: only compared, as the row shows its years, place and links already.
 * @param {DetailList} list
 * @param {{ id: string, slug: string, years?: number[] | undefined, present: boolean, scope: string, by: string, links: string[] }} own
 * @returns {Difference[]}
 */
export function settleCategory(list, own) {
  const f = (/** @type {string} */ name) => wordsOf(list.fields[name]);
  /** @type {Difference[]} */
  const differences = [];
  const compare = (/** @type {string} */ field, /** @type {string} */ theirs, /** @type {string} */ ours) => {
    if (theirs && theirs !== ours) differences.push({ map: `row ${own.id}`, field, theirs, ours, shown: 'ours', why: 'the row' });
  };
  const [from, to] = own.years || [];
  compare('Date/month/year range', f('dates'), own.present ? `${from}-present` : from === to ? String(from) : `${from}-${to}`);
  compare('Geographical extent', f('extent'), { Ireland: 'All-island', 'Republic of Ireland': 'ROI', 'Northern Ireland': 'NI' }[own.scope] || own.scope);
  compare('ID', f('id'), own.slug);
  compare('Description', f('description'), own.by);
  for (const url of f('further').match(/https?:\/\/[^\s,]+(?:\([^)]*\))?[^\s,]*/g) || []) if (!own.links.some((l) => sameAddress(l, url))) differences.push({ map: `row ${own.id}`, field: 'Further information', theirs: url, ours: own.links.join(' '), shown: 'ours', why: 'the row does not give this link' });
  return differences;
}

/**
 * The short addresses of a row and its maps: the "ID" of each details list in Phelim Birch's document
 * (/maps/provinces-current; owner, 26 Dec 2026). A map keeps its own id everywhere else. Only what the
 * document gives is used: a map it gives none has none.
 * @param {{ row?: { details?: DetailList[] } | undefined, members: { id: string }[], headings: Record<string, { details?: DetailList[] } | undefined> }} from
 * @returns {{ row?: string, maps: Map<string, string> }}
 */
export function shortIds({ row, members, headings }) {
  /** @type {{ row?: string, maps: Map<string, string> }} */
  const out = { maps: new Map() };
  const held = new Set(members.map((m) => m.id));
  const give = (/** @type {string | undefined} */ map, /** @type {DetailList} */ list) => {
    const id = wordsOf(list.fields['id']);
    if (!map || !held.has(map) || unknown(id) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) return;
    out.maps.set(map, id);
  };
  for (const list of row?.details || []) {
    // A category's own list has the years it covers; any other is its one map's, or its version's.
    if (list.fields['dates'] && !list.map) { const id = wordsOf(list.fields['id']); if (!unknown(id)) out.row = id; } else give(list.map || members[0]?.id, list);
  }
  for (const m of members) for (const list of headings[m.id]?.details || []) give(list.map || m.id, list);
  return out;
}
