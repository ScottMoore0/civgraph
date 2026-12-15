/**
 * The server-rendered constituency page: /browse/constituencies/<slug>, from browse_entities.detail
 * (packages/loader/src/ingest-browse-entities.mjs). One page per election body and constituency
 * name, never merged across bodies (the owner's rule): its boundary versions, the maps its
 * contests were drawn on, are listed by date, and a same-named constituency of another body is a
 * link to its own page. Facts only: tables, lists and label: value rows, no sentences.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, numberText, percentText, yearSpan } from '@civgraph/core/format.js';
import { backlinks, dataTable, infobox, link, recordHeader, recordLayout, recordSection, timeline } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';

/**
 * The browse_entities.detail fields this page reads (every one may be absent).
 * @typedef {{ mapId?: string | null, layerId?: string | null, mapSlug?: string | null, mapTitle?: string | null,
 *   featureId?: string | null, featureName?: string | null, from?: string | null, to?: string | null, contestCount?: number | null }} BoundaryVersion
 * @typedef {{ name?: string | null, personSlug?: string | null, party?: string | null }} ContestWinner
 * @typedef {{ electionKey?: string, electionSlug?: string, slug?: string, title?: string, date?: string | null, kind?: string | null,
 *   seats?: number | null, electorate?: number | null, turnoutPct?: number | null, winners?: ContestWinner[] }} ConstituencyContest
 * @typedef {{ name?: string | null, personSlug?: string | null, party?: string | null, from?: string | null, to?: string | null, times?: number | null }} Representative
 * @typedef {object} ConstituencyRecord
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string[]} [names]                 the other spellings its contests were printed under
 * @property {{ slug?: string, name?: string } | null} [body]
 * @property {{ min?: number, max?: number } | null} [seats]
 * @property {number | null} [firstYear]
 * @property {number | null} [lastYear]
 * @property {number} [contestCount]
 * @property {BoundaryVersion[]} [versions]
 * @property {ConstituencyContest[]} [contests]  newest first, capped (contestCount is the total)
 * @property {number} [representativeCount]
 * @property {Representative[]} [representatives]
 * @property {{ slug?: string, title?: string, body?: string }[]} [sameName]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/**
 * "3" or "3–5" seats, or ''.
 * @param {{ min?: number, max?: number } | null | undefined} seats
 * @returns {string}
 */
export function seatRange(seats) {
  const min = Number(seats?.min);
  const max = Number(seats?.max);
  if (!Number.isFinite(min) && !Number.isFinite(max)) return '';
  if (!Number.isFinite(min) || !Number.isFinite(max) || min === max) return numberText(Number.isFinite(min) ? min : max);
  return `${numberText(min)}–${numberText(max)}`;
}

/**
 * The boundary versions in date order (first used, then last used), the build's order kept on a tie.
 * @param {readonly BoundaryVersion[] | null | undefined} versions
 * @returns {BoundaryVersion[]}
 */
export function versionsByDate(versions) {
  const key = (/** @type {string | null | undefined} */ d) => String(d || '9999');
  return (versions || []).map((v, i) => ({ v, i }))
    .sort((a, b) => key(a.v.from).localeCompare(key(b.v.from)) || key(a.v.to).localeCompare(key(b.v.to)) || a.i - b.i)
    .map(({ v }) => v);
}

/** @param {string | null | undefined} slug @param {string | null | undefined} label */
const personLink = (slug, label) => (slug ? link(recordPagePath('persons', slug), label || slug) : html`${label || ''}`);

/**
 * @param {ConstituencyRecord} record  a browse_entities detail of type constituencies
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function constituencyBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const body = record.body || null;
  const versions = versionsByDate(record.versions);
  const contests = record.contests || [];
  const reps = record.representatives || [];
  const contestTotal = Number(record.contestCount) || contests.length;
  const repTotal = Number(record.representativeCount) || reps.length;

  const header = recordHeader({
    kicker: 'Constituency',
    title,
    aliases: (record.names || []).filter((n) => n && n !== title),
    // The body is in the infobox, by name; its slug is not an identifier a reader uses.
  });

  const box = infobox({
    label: 'Constituency',
    rows: [
      { label: 'Body', value: body?.slug ? link(recordPagePath('bodies', body.slug), body.name || body.slug) : body?.name || '' },
      { label: 'Seats', value: seatRange(record.seats) },
      { label: 'In use', value: yearSpan(record.firstYear, record.lastYear) },
      { label: 'Contests', value: numberText(contestTotal || null) },
      { label: 'Boundary versions', value: versions.length ? numberText(versions.length) : '' },
      { label: 'Representatives', value: numberText(repTotal || null) },
    ],
  });

  const versionTable = dataTable({
    label: 'Boundary versions',
    cards: true,
    columns: [{ label: 'From', className: 'cg-table__nowrap' }, { label: 'To' }, { label: 'Map', rowHeader: true }, { label: 'Feature name' }, { label: 'Contests', num: true }],
    rows: versions.map((v) => [
      dateText(v.from),
      dateText(v.to),
      v.mapSlug ? link(recordPagePath('maps', v.mapSlug), v.mapTitle || v.mapSlug) : v.mapId || '',
      v.featureName || '',
      numberText(v.contestCount),
    ]),
  });

  const contestTable = dataTable({
    label: 'Elections held here',
    cards: true,
    columns: [{ label: 'Date' }, { label: 'Election', rowHeader: true }, { label: 'Seats', num: true }, { label: 'Electorate', num: true }, { label: 'Turnout', num: true }, { label: 'Elected' }],
    rows: contests.map((c) => [
      dateText(c.date),
      c.slug ? link(recordPagePath('elections', c.slug), c.title || c.slug) : c.title || '',
      numberText(c.seats),
      numberText(c.electorate),
      percentText(c.turnoutPct),
      join((c.winners || []).filter((w) => w.name).map((w) => personLink(w.personSlug, w.name)), ', '),
    ]),
  });

  const repTable = dataTable({
    label: 'Representatives',
    cards: true,
    columns: [{ label: 'Person', rowHeader: true }, { label: 'Party' }, { label: 'From' }, { label: 'To' }, { label: 'Times elected', num: true }],
    rows: reps.map((r) => [personLink(r.personSlug, r.name), r.party || '', dateText(r.from), dateText(r.to), numberText(r.times)]),
  });

  const sameName = (record.sameName || []).filter((o) => o.slug);
  const sameNameList = sameName.length
    ? html`<ul class="cg-columns-list">${sameName.map((o) => html`<li>${link(recordPagePath('constituencies', /** @type {string} */ (o.slug)), o.title || o.slug)}${o.body ? html` <span class="cg-muted">${o.body}</span>` : ''}</li>`)}</ul>`
    : '';

  const shownOf = (/** @type {number} */ shown, /** @type {number} */ total) => (total > shown ? `${numberText(shown)} of ${numberText(total)}` : '');

  const main = [
    recordSection({ id: 'versions', title: 'Boundary versions', count: versions.length || null, body: versionTable }),
    recordSection({
      id: 'contests',
      title: 'Elections held here',
      count: contestTotal || null,
      note: shownOf(contests.length, contestTotal),
      body: html`${timeline({
        label: 'Contests',
        points: contests.map((c) => ({ year: String(c.date || '').slice(0, 4), label: c.title || '', href: c.slug ? recordPagePath('elections', c.slug) : null, state: /** @type {const} */ ('event') })),
      })}${contestTable}`,
    }),
    recordSection({ id: 'representatives', title: 'Representatives', count: repTotal || null, note: shownOf(reps.length, repTotal), body: repTable }),
    recordSection({ id: 'same-name', title: 'Same name in other bodies', count: sameName.length || null, note: sameName.length ? 'Separate constituencies: not merged' : '', body: sameNameList }),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'AdministrativeArea',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...((record.names || []).length ? { alternateName: record.names } : {}),
  };
  return {
    body: recordLayout({ header, infobox: box, main, after: [backlinks({ groups: backlinkGroups(links) })] }),
    jsonLd,
  };
}
