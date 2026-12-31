/**
 * The server-rendered office page: /browse/offices/<slug> (Browse review phase 2, C.4 "Office"),
 * from office_cards.detail (scripts/build/build-office-pages.mjs): the office's facts, the holders
 * Civgraph's loaded sources record (each linked to their person page and cited), its other names
 * and its sources, numbered at the foot. Facts only: label: value rows and tables.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, numberText, yearSpan } from '@civgraph/core/format.js';
import {
  backlinks, createRefs, dataTable, infobox, link, recordHeader, recordLayout, recordSection, refList, refMarks, statements,
} from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';
import { naiLinksSection } from './nai-links.js';

/**
 * The office_cards.detail fields this page reads (every one may be absent).
 * @typedef {{ title?: string, url?: string, page?: string, note?: string }} OfficeCitation
 * @typedef {{ relation?: 'from' | 'to', name?: string, officeSlug?: string, date?: string, citations?: OfficeCitation[] }} OfficeRename
 * @typedef {{ personSlug?: string, name?: string, role?: string, start?: string, startBy?: string, end?: string, held?: string,
 *   inPostBy?: string, stillInPost?: string, note?: string, sharedWith?: { personSlug?: string, name?: string }[], began?: string, ended?: string, contestKey?: string, citations?: OfficeCitation[] }} OfficeHolder
 * @typedef {{ dissolved?: string, until?: string, abolished?: boolean, replacedBy?: string, commissioners?: { name?: string, personSlug?: string }[], citations?: OfficeCitation[] }} OfficeDissolution
 * @typedef {object} OfficeRecord
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string} [institution]
 * @property {string} [jurisdiction]
 * @property {string} [kind]
 * @property {string} [party]
 * @property {string} [partySlug]
 * @property {string} [existed]
 * @property {string} [note]           the source's note on the office
 * @property {number} [holderCount]
 * @property {number} [firstYear]
 * @property {number} [lastYear]
 * @property {OfficeHolder[]} [holders]
 * @property {{ name?: string, note?: string }[]} [nameHistory]
 * @property {OfficeRename[]} [renames]   the department renames that join this title to the one before and after it
 * @property {{ name?: string, officeSlug?: string }[]} [sameSee]   the bishops of the same see in the other church
 * @property {OfficeDissolution[]} [dissolutions]   when the state dissolved the office's body, and who took its place
 * @property {OfficeCitation[]} [sources]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/** The words of a tenure's start and end, where the source says. */
const BEGAN = Object.freeze(/** @type {Record<string, string>} */ ({ elected: 'elected', appointed: 'appointed', 'co-opted': 'co-opted', acting: 'acting', 'by-succession': 'by succession' }));
const ENDED = Object.freeze(/** @type {Record<string, string>} */ ({ resigned: 'resigned', dismissed: 'dismissed', died: 'died in office', 'term-ended': 'term ended', defeated: 'defeated', 'office-abolished': 'office abolished' }));

/**
 * The holders oldest first (by start or the date in post by, else end), the undated last in their order.
 * @param {readonly OfficeHolder[] | null | undefined} holders
 * @returns {OfficeHolder[]}
 */
export function holdersByDate(holders) {
  const key = (/** @type {OfficeHolder} */ h) => String(h.start || h.startBy || h.end || '');
  return (holders || []).map((h, i) => ({ h, i }))
    .sort((a, b) => {
      const ka = key(a.h);
      const kb = key(b.h);
      return (ka && kb ? ka.localeCompare(kb) : ka ? -1 : kb ? 1 : 0) || a.i - b.i;
    })
    .map(({ h }) => h);
}

/**
 * @param {OfficeRecord} record  an office_cards.detail record
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function officeBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const refs = createRefs();
  const holders = holdersByDate(record.holders);
  const holderRefs = holders.map((h) => (h.citations || []).map((c) => refs.cite({ label: c.title, url: c.url, note: c.note })));
  const renames = record.renames || [];
  const renameRefs = renames.map((r) => (r.citations || []).map((c) => refs.cite({ label: c.title, url: c.url })));
  const dissolutions = record.dissolutions || [];
  const dissolutionRefs = dissolutions.map((d) => (d.citations || []).map((c) => refs.cite({ label: c.title, url: c.url })));
  for (const s of record.sources || []) refs.cite({ label: s.title, url: s.url });
  const person = (/** @type {OfficeHolder} */ h) => (h.personSlug ? link(recordPagePath('persons', h.personSlug), h.name || h.personSlug) : h.name || '');

  const header = recordHeader({ kicker: 'Office', title, aliases: (record.nameHistory || []).map((n) => n.name || '').filter((n) => n && n !== title) });

  const box = infobox({
    label: 'Office',
    rows: [
      { label: 'Institution', value: record.institution || '' },
      { label: 'Jurisdiction', value: record.jurisdiction || '' },
      { label: 'Kind', value: record.kind || '' },
      { label: 'Party', value: record.partySlug ? link(recordPagePath('parties', record.partySlug), record.party || record.partySlug) : record.party || '' },
      { label: 'Existed', value: record.existed || '' },
      { label: 'Holders', value: numberText(record.holderCount ?? (holders.length || null)) },
      { label: 'Coverage', value: yearSpan(record.firstYear, record.lastYear) },
      // Both churches had a bishop of the see: each page names the other's.
      {
        label: 'Same see',
        value: record.sameSee?.length
          ? html`${record.sameSee.map((o, i) => html`${i ? html`<br>` : ''}${o.officeSlug ? link(recordPagePath('offices', o.officeSlug), o.name || o.officeSlug) : o.name || ''}`)}` : '',
      },
      { label: 'Note', value: record.note || '' },
    ],
  });

  const holderTable = dataTable({
    label: 'Holders',
    cards: true,
    columns: [{ label: 'Holder', rowHeader: true }, { label: 'From', className: 'cg-table__nowrap' }, { label: 'To' }, { label: 'Began / ended' }, { label: 'Source' }],
    rows: holders.map((h, i) => [
      html`${person(h)}${h.role ? html` <span class="cg-muted">(${h.role.toLowerCase()})</span>` : ''}${h.sharedWith?.length ? html`<br><span class="cg-muted">Shared with: ${join(h.sharedWith.map(person), ', ')}</span>` : ''}`,
      // A source that shows only who was in post gives no start or end: "in post by 2002", "Still in post in 2007".
      h.start ? dateText(h.start) : h.inPostBy || '',
      html`${h.end ? dateText(h.end) : h.stillInPost || ''}${h.note ? html`<br><span class="cg-muted">${h.note}</span>` : ''}`,
      [BEGAN[h.began || ''] || h.began, ENDED[h.ended || ''] || h.ended].filter(Boolean).join('; '),
      refMarks(holderRefs[i], { max: 8 }),
    ]),
  });

  const names = dataTable({
    label: 'Other names',
    cards: true,
    columns: [{ label: 'Name', rowHeader: true }, { label: 'Note' }],
    rows: (record.nameHistory || []).map((n) => [n.name || '', n.note || '']),
  });

  // A rename joins this title to the one before ('from') or after ('to') it; the other title links to its page where it has one.
  const renameTable = dataTable({
    label: 'Renames',
    cards: true,
    columns: [{ label: 'Title', rowHeader: true }, { label: 'Relation' }, { label: 'Date' }, { label: 'Source' }],
    rows: renames.map((r, i) => [
      r.officeSlug ? link(recordPagePath('offices', r.officeSlug), r.name || r.officeSlug) : r.name || '',
      r.relation === 'from' ? 'earlier title' : r.relation === 'to' ? 'later title' : '',
      r.date ? dateText(r.date) : '',
      refMarks(renameRefs[i]),
    ]),
  });

  // Who took the place of a dissolved council: the commissioners a source names, or that it names none.
  const replacedBy = (/** @type {OfficeDissolution} */ d) => {
    if (d.replacedBy === 'county-council') return 'County council';
    if (!d.commissioners?.length) return 'Commissioner, not named in the source';
    return html`Commissioner: ${d.commissioners.map((c, i) => html`${i ? ', ' : ''}${c.personSlug ? link(recordPagePath('persons', c.personSlug), c.name || c.personSlug) : c.name || ''}`)}`;
  };
  const dissolutionTable = dataTable({
    label: 'Dissolutions',
    cards: true,
    columns: [{ label: 'Dissolved', rowHeader: true }, { label: 'Until' }, { label: 'Replaced by' }, { label: 'Source' }],
    rows: dissolutions.map((d, i) => [
      dateText(d.dissolved),
      html`${d.until ? dateText(d.until) : ''}${d.abolished ? html` <span class="cg-muted">(abolished)</span>` : ''}`,
      replacedBy(d),
      refMarks(dissolutionRefs[i]),
    ]),
  });

  const facts = statements({
    groups: [{
      property: 'officeholder',
      id: 'p-holder',
      values: holders.map((h, i) => ({
        value: person(h),
        qualifiers: [{ label: 'start time', value: h.start ? dateText(h.start) : '' }, { label: 'end time', value: h.end ? dateText(h.end) : '' }],
        refs: holderRefs[i],
      })),
    }],
  });

  // The holders' own pages link here ('office-holder'), which the Holders table already lists.
  const elsewhere = links ? { ...links, incoming: links.incoming.filter((g) => g.relation !== 'office-holder') } : null;

  const body = html`${recordLayout({
    header,
    infobox: box,
    main: [
      recordSection({ id: 'holders', title: 'Holders', count: holders.length || null, body: holderTable }),
      recordSection({ id: 'dissolutions', title: 'Dissolutions', count: dissolutions.length || null, body: dissolutionTable }),
      recordSection({ id: 'names', title: 'Other names', count: record.nameHistory?.length || null, body: names }),
      recordSection({ id: 'renames', title: 'Renames', count: renames.length || null, body: renameTable }),
      naiLinksSection('offices', record.slug),
    ],
    after: [facts, backlinks({ groups: backlinkGroups(elsewhere) }), refList(refs)],
  })}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    about: {
      '@type': 'Role',
      roleName: title,
      ...(record.firstYear ? { startDate: String(record.firstYear) } : {}),
      ...(record.lastYear ? { endDate: String(record.lastYear) } : {}),
    },
    ...(record.institution ? { mentions: { '@type': 'Organization', name: record.institution } } : {}),
  };
  return { body, jsonLd };
}
