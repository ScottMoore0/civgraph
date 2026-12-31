// Browse's person and office panels: notes, offices held, honours, affiliations, an office's holders;
// moved verbatim from browse.js (refactor R8c, 5 Dec 2026).
import { escapeHtml } from '../pkg/core/src/html.js';
import { citationLinks, citationList, electionRecordLink, partyRecordLink } from './party.js';
import { renderCollapsiblePanel, renderSimpleTable } from './tables.js';
import { countText, escapeAttr, formatDate, normalizeArray } from './util.js';
/**
 * @typedef {import('./browse-types.js').BrowseItem} BrowseItem
 * @typedef {import('./browse-types.js').Json} Json
 */

/**
 * The headings of the notes a person record may hold on that person alone, by kind: the words of
 * the server-rendered person page (packages/ui/src/templates/records/person.js
 * PERSON_NOTE_TITLES), keyed for translation in data/i18n/strings/browse.txt.
 * @type {Readonly<Record<string, string>>}
 */
const PERSON_NOTE_HEADINGS = Object.freeze({ identity: 'About this record', dates: 'About the dates' });

/**
 * A person's own notes (who the record is; why a date differs from another source's), each shown
 * where the record holds one: never a blanket disclaimer.
 * @param {BrowseItem} item
 */
export function renderPersonNotes(item) {
  return normalizeArray(item['notes'])
    .filter((/** @type {BrowseItem} */ note) => note && note['text'] && PERSON_NOTE_HEADINGS[note['kind']])
    .map((/** @type {BrowseItem} */ note) => `<p class="browse-note" data-person-note="${escapeAttr(note['kind'])}"><strong>${escapeHtml(PERSON_NOTE_HEADINGS[note['kind']])}</strong><br><span>${escapeHtml(note['text'])}</span></p>`)
    .join('');
}

// ---- The facts model: offices, tenures, affiliations (docs/facts-model.md) ----

/** @type {Record<string, string>} */
const TENURE_BEGAN_LABELS = { elected: 'elected', appointed: 'appointed', 'co-opted': 'co-opted', acting: 'acting', 'by-succession': 'by succession' };
/** @type {Record<string, string>} */
const TENURE_ENDED_LABELS = { resigned: 'resigned', dismissed: 'dismissed', died: 'died in office', 'term-ended': 'term ended', defeated: 'defeated', 'office-abolished': 'office abolished' };
/** @type {Record<string, string>} */
const AFFILIATION_KIND_LABELS = { party: 'party', independent: 'independent', group: 'group', whip: 'party whip' };
/** @type {Record<string, string>} */
const AFFILIATION_START_LABELS = { joined: 'joined', 'founding-member': 'founding member', 'elected-as': 'elected as', 'left-party': 'after leaving a party', 'whip-restored': 'whip restored', 'defected-from': 'defected' };
/** @type {Record<string, string>} */
const AFFILIATION_END_LABELS = { left: 'left', 'defected-to': 'left for another party', 'joined-party': 'joined a party', expelled: 'expelled', 'whip-withdrawn': 'whip withdrawn', died: 'died', 'party-dissolved': 'party dissolved' };

/**
 * @param {Json} citations
 */
export function factCitations(citations) {
  return citationLinks(normalizeArray(citations).map((citation) => ({ title: citation.title, url: citation.url })));
}

// How a tenure began and ended, where the source says: "elected (contest); resigned".
/**
 * @param {BrowseItem} row
 */
export function tenureHowHtml(row) {
  const parts = [];
  const began = TENURE_BEGAN_LABELS[row['began']] || row['began'];
  if (began) parts.push(row['contestKey'] ? `${escapeHtml(began)} (${electionRecordLink(row['contestKey'], 'contest')})` : escapeHtml(began));
  const ended = TENURE_ENDED_LABELS[row['ended']] || row['ended'];
  if (ended) parts.push(escapeHtml(ended));
  return parts.join('; ');
}

/**
 * @param {BrowseItem} row
 */
export function heldHtml(row) {
  const shared = normalizeArray(row['sharedWith']).map((p) => personRecordLink(p.personSlug, p.name)).join(', ');
  return `${escapeHtml(row['held'] || '')}${shared ? `<br><small class="browse-muted">Shared with: ${shared}</small>` : ''}${row['note'] ? `<br><small class="browse-muted">${escapeHtml(row['note'])}</small>` : ''}`;
}

/**
 * @param {string | null | undefined} slug
 * @param {string | null | undefined} title
 */
export function officeRecordLink(slug, title) {
  return slug ? `<a href="#/offices/${encodeURIComponent(slug)}" data-browse-link>${escapeHtml(title || slug)}</a>` : escapeHtml(title || '');
}

/**
 * @param {string | null | undefined} slug
 * @param {string | null | undefined} name
 */
export function personRecordLink(slug, name) {
  return slug ? `<a href="#/persons/${encodeURIComponent(slug)}" data-browse-link>${escapeHtml(name || slug)}</a>` : escapeHtml(name || '');
}

/**
 * @param {BrowseItem} item
 */
export function renderPersonOfficesPanel(item) {
  return renderSimpleTable('Offices', ['Office', 'Held', 'Began / ended', 'Source'], normalizeArray(item['offices']), (row) => [
    `${officeRecordLink(row['officeSlug'], row['office'])}${row['institution'] ? `<br><small class="browse-muted">${escapeHtml(row['institution'])}</small>` : ''}`,
    heldHtml(row),
    tenureHowHtml(row),
    factCitations(row['citations'])
  ], { before: '<p class="browse-panel-note browse-detail__body">Offices and tenures from published sources, each cited; a date the source does not give is left out, and a date given only to the year or month is shown that way.</p>' });
}

/** @type {Record<string, string>} */
const HONOUR_KIND_LABELS = { peerage: 'Peerage', knighthood: 'Knighthood', 'privy-council': 'Privy Council', lieutenancy: 'Lieutenancy', 'other-honour': 'Honour', membership: 'Membership', appointment: 'Appointment' };
/** @type {Record<string, string>} */
const HONOUR_ENDED_LABELS = { died: 'died', resigned: 'resigned', 'term-ended': 'term ended', 'body-abolished': 'body abolished', disqualified: 'disqualified' };

// Peerages, honours and seats in appointed or indirectly chosen bodies, each dated and cited.
/**
 * @param {BrowseItem} item
 */
export function renderPersonHonoursPanel(item) {
  return renderSimpleTable('Honours and memberships', ['Honour or seat', 'Held', 'Kind', 'Source'], normalizeArray(item['honours']), (row) => [
    `${escapeHtml(row['title'] || '')}${row['body'] ? `<br><small class="browse-muted">${escapeHtml(row['body'])}</small>` : ''}`,
    `${escapeHtml(row['held'] || '')}${row['ended'] && HONOUR_ENDED_LABELS[row['ended']] ? ` <small class="browse-muted">(${escapeHtml(HONOUR_ENDED_LABELS[row['ended']])})</small>` : ''}${row['note'] ? `<br><small class="browse-muted">${escapeHtml(row['note'])}</small>` : ''}`,
    escapeHtml(HONOUR_KIND_LABELS[row['kind']] || row['kind'] || ''),
    factCitations(row['citations'])
  ], { before: '<p class="browse-panel-note browse-detail__body">Peerages, honours and seats in appointed or indirectly chosen bodies, from published sources, each cited; a date the sources do not give is left out.</p>' });
}

/**
 * @param {BrowseItem} row
 */
function affiliationEventsText(row) {
  const start = row['start']
    ? `from ${formatDate(row['start'])}${AFFILIATION_START_LABELS[row['startEvent']] ? ` (${AFFILIATION_START_LABELS[row['startEvent']]})` : ''}`
    : 'start not recorded';
  const end = row['end']
    ? `until ${formatDate(row['end'])}${AFFILIATION_END_LABELS[row['endEvent']] ? ` (${AFFILIATION_END_LABELS[row['endEvent']]})` : ''}`
    : 'no end recorded';
  return `${start}; ${end}`;
}

/**
 * @param {BrowseItem} item
 */
export function renderAffiliationTimelinePanel(item) {
  const rows = normalizeArray(item['affiliationTimeline']);
  if (!rows.length) return '';
  const list = rows.map((row) => {
    const name = row.partySlug ? partyRecordLink(row.partySlug, row.party) : escapeHtml(row.party || '');
    const others = normalizeArray(row.otherLabels);
    return `
      <li class="browse-party-timeline__item browse-affiliation-timeline__item--${escapeAttr(row.kind || 'party')}">
        <time datetime="${escapeAttr(row.start || row.end || '')}">${escapeHtml(formatDate(row.start || row.end))}</time>
        <div>
          <p><strong>${name}</strong> <small class="browse-muted">${escapeHtml(AFFILIATION_KIND_LABELS[row.kind] || '')}</small>: ${escapeHtml(affiliationEventsText(row))}${factCitations(row.citations)}</p>
          ${others.length ? `<p class="browse-party-timeline__basis">Stood under another label in this period: ${others.map((other) => `${electionRecordLink(other.key, other.title)} (${escapeHtml(other.label)})`).join('; ')}</p>` : ''}
        </div>
      </li>`;
  }).join('');
  return `
    <section class="browse-detail__panel">
      <h2>Affiliation timeline</h2>
      <div class="browse-detail__body">
        <p class="browse-panel-note">Party membership, independence and whips over time, from published sources, each cited. The label each candidacy carried is in Contests above and is not changed by this; where the two differ, both are shown.</p>
        <ol class="browse-party-timeline browse-affiliation-timeline">${list}</ol>
      </div>
    </section>`;
}

/**
 * Who took the place of a dissolved council: the commissioners a source names, or that it names none.
 * @param {BrowseItem} row  a dissolution of an office page
 */
function replacedByHtml(row) {
  if (row['replacedBy'] === 'county-council') return escapeHtml('County council');
  const names = normalizeArray(row['commissioners']);
  if (!names.length) return escapeHtml('Commissioner, not named in the source');
  return `${escapeHtml('Commissioner')}: ${names.map((c) => personRecordLink(c['personSlug'], c['name'])).join(', ')}`;
}

/**
 * @param {BrowseItem} item
 */
export function renderOfficeHoldersPanel(item) {
  const names = normalizeArray(item['nameHistory']);
  const sources = normalizeArray(item['sources']);
  return renderSimpleTable('Holders', ['Holder', 'Held', 'Began / ended', 'Source'], normalizeArray(item['holders']), (row) => [
    `${personRecordLink(row['personSlug'], row['name'])}${row['role'] ? ` <small class="browse-muted">(${escapeHtml(String(row['role']).toLowerCase())})</small>` : ''}`,
    heldHtml(row),
    tenureHowHtml(row),
    factCitations(row['citations'])
  ], { before: '<p class="browse-panel-note browse-detail__body">The holders Civgraph\'s loaded sources record, each cited. The list can be incomplete; a blank end is a tenure the source leaves open.</p>' })
    + renderSimpleTable('Dissolutions', ['Dissolved', 'Until', 'Replaced by', 'Source'], normalizeArray(item['dissolutions']), (row) => [
      escapeHtml(formatDate(row['dissolved'])),
      `${escapeHtml(formatDate(row['until']))}${row['abolished'] ? ' <small class="browse-muted">(abolished)</small>' : ''}`,
      replacedByHtml(row),
      factCitations(row['citations'])
    ])
    + renderSimpleTable('Other names', ['Name', 'Note'], names, (row) => [escapeHtml(row['name'] || ''), escapeHtml(row['note'] || '')])
    + (sources.length ? renderCollapsiblePanel('Sources for this office', citationList(sources), countText(sources.length, 'source'), { className: 'browse-detail__panel--supporting' }) : '');
}
