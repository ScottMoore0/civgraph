/**
 * The server-rendered register-of-interests entry: /browse/register-interests/<slug> (Browse
 * review phase 2, C.4 "Register edition"), from the browse_register_interests record. Its full
 * record (register_entries.detail, which the loader reads) holds each declared interest's text
 * and sources; its card the summary only, and then the page lists the categories.
 *
 * The member links to their person page; the interests are listed one a category, in the
 * register's own category order, each text divided into the register's fields, with payers' and
 * donors' postal addresses taken out (packages/core/src/register-addresses.mjs); the sources are
 * listed once, numbered, at the foot (phase 0.10). Facts only: no sentence is made.
 */
import { html } from '@civgraph/core/html.js';
import { interestHasContent, withoutPayerAddresses } from '@civgraph/core/register-addresses.mjs';
import { dateText, numberText } from '@civgraph/core/format.js';
import { backlinks, createRefs, infobox, link, recordHeader, recordLayout, recordSection, refList, refMarks } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';
import { interestFields, orderedInterests, registerSourceList, repairedText } from './page-facts.js';

/**
 * The browse_register_interests record fields this page reads (every one may be absent).
 * @typedef {import('./page-facts.js').Interest} Interest
 * @typedef {object} RegisterInterestRecord
 * @property {string} [title]
 * @property {string} [slug]
 * @property {string} [memberName]
 * @property {string} [personSlug]
 * @property {number} [interestCount]
 * @property {number} [nonNilInterestCount]
 * @property {string} [memberType]
 * @property {string} [chamber]
 * @property {string} [electedBody]
 * @property {boolean} [isNone]
 * @property {string[]} [constituencies]
 * @property {string} [constituency]
 * @property {(string | { name?: string } | null)[]} [parties]
 * @property {string} [date]
 * @property {string} [dateStart]
 * @property {string} [dateEnd]
 * @property {string} [earliestDeclaration]
 * @property {string} [latestDeclaration]
 * @property {string[]} [categories]
 * @property {Interest[]} [interests]       the full record's (register_entries.detail)
 * @property {ReturnType<JSON['parse']>[]} [sourceRefs]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/** @param {RegisterInterestRecord} record */
function dateRange(record) {
  const start = record.dateStart || record.date;
  const end = record.dateEnd;
  if (!start) return '';
  return end && end !== start ? `${dateText(start)} – ${dateText(end)}` : dateText(start);
}

/** The key a source is numbered by: its link, else its title and date. @param {ReturnType<JSON['parse']>} ref */
const sourceKey = (ref) => {
  const url = /^https?:\/\//i.test(String(ref?.sourceUrl || '')) ? String(ref.sourceUrl) : '';
  return url || `${repairedText(ref?.sourceTitle || '').trim()}|${String(ref?.date || ref?.editionDate || '').trim()}`.toLowerCase();
};

/**
 * @param {RegisterInterestRecord} record  a browse_register_interests record, or its full record
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function registerInterestBody(record, { canonical, links } = {}) {
  const title = record.title || record.memberName || record.slug || '';
  const refs = createRefs();
  // The sources once, numbered in the order the entry lists them.
  /** @type {Map<string, number | null>} */
  const numbers = new Map();
  for (const s of registerSourceList(record)) {
    const n = refs.cite({ label: s.title, url: s.url || undefined, note: [s.format, s.date ? dateText(s.date) : ''].filter(Boolean).join(', ') || undefined });
    numbers.set(s.url || `${s.title}|${s.date}`.toLowerCase(), n);
  }
  const numbersOf = (/** @type {ReturnType<JSON['parse']>[] | undefined} */ list) => [...new Set((list || []).map((r) => numbers.get(sourceKey(r)) ?? null))];
  const marks = (/** @type {ReturnType<JSON['parse']>[] | undefined} */ list) => refMarks(numbersOf(list));

  const member = record.memberName
    ? (record.personSlug ? link(recordPagePath('persons', record.personSlug), record.memberName) : record.memberName)
    : '';
  const interests = orderedInterests(record.interests, record.categories).filter(interestHasContent);

  const header = recordHeader({ kicker: 'Register of interests', title });

  const box = infobox({
    label: 'Register entry',
    rows: [
      { label: 'Member', value: member },
      { label: 'Member type', value: record.memberType || '' },
      { label: 'Body', value: record.chamber || record.electedBody || '' },
      { label: 'Date', value: dateRange(record), refs: numbersOf(record.sourceRefs) },
      { label: 'Constituency', value: (record.constituencies || [record.constituency]).filter(Boolean).join(', ') },
      { label: 'Party', value: (record.parties || []).map((p) => (typeof p === 'string' ? p : p?.name)).filter(Boolean).join(', ') },
      { label: 'Interests', value: record.interestCount !== undefined ? numberText(record.interestCount) : '' },
      { label: 'Non-nil', value: record.nonNilInterestCount !== undefined ? numberText(record.nonNilInterestCount) : '' },
      { label: 'Return', value: record.isNone ? 'Nil' : '' },
      { label: 'Earliest declaration', value: record.earliestDeclaration ? dateText(record.earliestDeclaration) : '' },
      { label: 'Latest declaration', value: record.latestDeclaration ? dateText(record.latestDeclaration) : '' },
    ],
  });

  const entries = interests.length
    ? html`${interests.map((interest, i) => {
      // Payers' and donors' postal addresses are not shown (owner, 29 Nov 2026).
      const parsed = interestFields(withoutPayerAddresses(interest.interestText || '', interest.category));
      return html`<article id="interest-${i + 1}"><h3>${repairedText(interest.category || 'Registered interest')} <span class="cg-muted">${interest.isNone ? 'Nil' : 'Declared'}</span>${marks(interest.sourceRefs)}</h3>${parsed.leading ? html`<p>${parsed.leading}</p>` : ''}${parsed.fields.length ? html`<dl class="cg-facts">${parsed.fields.map(([label, value]) => html`<dt>${label}</dt><dd>${value}</dd>`)}</dl>` : ''}</article>`;
    })}`
    : (record.categories?.length ? html`<ul>${record.categories.map((c) => html`<li>${repairedText(c)}</li>`)}</ul>` : '');

  const body = html`${recordLayout({
    header,
    infobox: box,
    main: [recordSection({ id: 'interests', title: interests.length ? 'Registered interests' : 'Categories declared', count: (interests.length || record.categories?.length) || null, body: entries })],
    after: [backlinks({ groups: backlinkGroups(links) }), refList(refs, { title: 'Sources' })],
  })}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(record.date ? { dateCreated: record.date } : {}),
    ...(record.memberName ? { about: { '@type': 'Person', name: record.memberName, ...(record.personSlug && canonical ? { url: new URL(recordPagePath('persons', record.personSlug), canonical).href } : {}) } } : {}),
  };
  return { body, jsonLd };
}
