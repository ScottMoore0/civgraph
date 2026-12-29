// @ts-check
/**
 * The people and the registers of interests as whole tables, for the Downloads page: only what a
 * person's page and a register entry's page already show in public (packages/ui/src/templates/records/person.js
 * and register-interest.js), read from the same records. Relatives are left out, and so are the house
 * numbers and postcodes of members' declared property. Pure:
 * scripts/build/downloads/bundles.mjs reads the records database and writes the files.
 */
import { SITE } from '@civgraph/config/node';
import { circaText, genderLabel, yearSpan } from '@civgraph/core/format.js';
import { lifeDateNotes } from '@civgraph/core/life-dates.mjs';
import { publicNote } from '@civgraph/core/internal-notes.mjs';
import { interestHasContent, withoutPayerAddresses } from '@civgraph/core/register-addresses.mjs';
import { recordPagePath } from '@civgraph/ui/page-types.mjs';
import { interestFields, leadingYear, orderedInterests, registerSourceList, repairedText } from '@civgraph/ui/templates/records/page-facts.js';

/**
 * @typedef {{ name?: string, start?: string, end?: string, held?: string, office?: string }} Held
 * @typedef {{
 *   slug: string, name?: string, title?: string, wikidata?: string, knownAliases?: string[], formalNames?: { name?: string }[], alsoStoodAs?: string[],
 *   born?: string, bornApprox?: boolean, bornApproxTo?: string, died?: string, diedApprox?: boolean, diedApproxTo?: string,
 *   gender?: string, genderCitations?: { label: string }[], occupations?: { occupation?: string }[],
 *   parties?: { name?: string }[], constituencies?: { name?: string }[], bodies?: string[], offices?: Held[], officesHeld?: Held[],
 *   firstYear?: number, lastYear?: number, totals?: { stood?: number, elected?: number }, spanImplausible?: boolean, reviewNote?: string,
 * } & import('@civgraph/core/life-dates.mjs').LifeDateRecord} PersonCard
 * @typedef {import('@civgraph/ui/templates/records/page-facts.js').Interest} Interest
 * @typedef {{
 *   slug: string, memberName?: string, personSlug?: string, memberType?: string, chamber?: string, electedBody?: string,
 *   date?: string, dateStart?: string, dateEnd?: string, constituency?: string, constituencies?: string[],
 *   parties?: (string | { name?: string } | null)[], categories?: string[], isNone?: boolean, interests?: Interest[],
 *   sourceRefs?: { sourceTitle?: string, sourceUrl?: string, date?: string }[],
 * }} RegisterEntry
 */

const joined = (/** @type {readonly (string | null | undefined)[]} */ values) => [...new Set(values.filter(Boolean))].join('; ');
const pageUrl = (/** @type {'persons' | 'register-interests'} */ type, /** @type {string} */ slug) => `${SITE.origin}${recordPagePath(type, slug)}`;
/** "1978–1983" after an office, as the page gives it. @param {Held} row */
const office = (row) => { const held = row.held || yearSpan(leadingYear(row.start), leadingYear(row.end)); return row.office ? `${row.office}${held ? ` (${held})` : ''}` : ''; };

/** Where a date comes from, as the page says. @param {PersonCard} p @param {'born' | 'died'} field */
const dateSource = (p, field) => lifeDateNotes({ ...p, [field === 'born' ? 'died' : 'born']: undefined })[0]?.text || '';

/**
 * A declared property without its house number and postcode: the register and the entry's page have
 * them, a table of every member's property does not need them.
 * @param {string} text @param {string | undefined} category
 */
export const withoutHouseNumber = (text, category) => (/land|property|shareholding/i.test(category || '')
  ? text.replace(/\b(?:No\.? ?)?\d{1,4}[A-Za-z]?(?:-\d{1,4}[A-Za-z]?)?,? (?=(?:[A-Z][\w'’.]+ ){1,4}(?:Road|Rd|Street|St|Avenue|Ave|Park|Drive|Lane|Terrace|Gardens|Crescent|Close|Place|Square|Way|Court|Grove|Hill|Row|Mews|Quay|Heights|Manor|Green)\b)/g, '')
    .replace(/,? ?\b(?:BT\d{1,2} ?\d[A-Z]{2}|[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})\b/g, '')
  : text);

export const PEOPLE_COLUMNS = Object.freeze([
  'name', 'other_names', 'born', 'born_source', 'died', 'died_source', 'gender', 'gender_source', 'occupations', 'parties', 'constituencies', 'bodies',
  'offices', 'first_year', 'last_year', 'contests', 'elected', 'wikidata', 'note', 'page',
]);

/** One person's row. @param {PersonCard} p @returns {string[]} */
export function personRow(p) {
  const name = p.name || p.title || p.slug;
  const review = p.spanImplausible || p.reviewNote ? `This record may combine more than one person. ${p.reviewNote || 'Its candidacies span longer than a career.'}` : '';
  return [
    name, joined([...(p.knownAliases || []), ...(p.formalNames || []).map((f) => f.name), ...(p.alsoStoodAs || [])].filter((n) => n !== name)),
    circaText(p.born || '', p.bornApprox, p.bornApproxTo), dateSource(p, 'born'),
    circaText(p.died || '', p.diedApprox, p.diedApproxTo), dateSource(p, 'died'),
    genderLabel(p.gender), joined((p.genderCitations || []).map((g) => g.label)), joined((p.occupations || []).map((o) => o.occupation)),
    joined((p.parties || []).map((x) => x.name)), joined((p.constituencies || []).map((x) => x.name)), joined(p.bodies || []),
    joined([...(p.offices || []), ...(p.officesHeld || [])].map(office)), p.firstYear ?? '', p.lastYear ?? '', p.totals?.stood ?? '', p.totals?.elected ?? '',
    p.wikidata || '', review, pageUrl('persons', p.slug),
  ].map((cell) => publicNote(String(cell)));
}

export const INTEREST_COLUMNS = Object.freeze([
  'member', 'member_page', 'member_type', 'body', 'constituency', 'party', 'date_from', 'date_to', 'category', 'nil', 'interest', 'source', 'source_url', 'page',
]);

/**
 * A register entry's rows: one for each interest declared, its text as the entry's page gives it
 * (payers' and donors' postal addresses taken out); one for each category where no text is held.
 * @param {RegisterEntry} e
 * @returns {string[][]}
 */
export function interestRows(e) {
  const entry = [
    e.memberName || '', e.personSlug ? pageUrl('persons', e.personSlug) : '', e.memberType || '', e.chamber || e.electedBody || '',
    joined(e.constituencies || [e.constituency]), joined((e.parties || []).map((p) => (typeof p === 'string' ? p : p?.name))),
    e.dateStart || e.date || '', e.dateEnd || e.dateStart || e.date || '',
  ];
  const row = (/** @type {string} */ category, /** @type {boolean} */ nil, /** @type {string} */ text, /** @type {RegisterEntry['sourceRefs']} */ refs) => {
    const sources = registerSourceList({ sourceRefs: refs || [] });
    return [...entry, repairedText(category), nil ? 'yes' : 'no', text, joined(sources.map((s) => s.title)), joined(sources.map((s) => s.url)), pageUrl('register-interests', e.slug)];
  };
  const interests = orderedInterests(e.interests, e.categories).filter(interestHasContent);
  if (!interests.length) return (e.categories?.length ? e.categories : ['']).map((c) => row(c, Boolean(e.isNone), '', e.sourceRefs));
  return interests.map((i) => {
    const { leading, fields } = interestFields(withoutHouseNumber(withoutPayerAddresses(i.interestText || '', i.category), i.category));
    const text = [leading, ...fields.map(([label, value]) => `${label}: ${value}`)].filter(Boolean).join(' | ');
    return row(i.category || '', Boolean(i.isNone), text, i.sourceRefs?.length ? i.sourceRefs : e.sourceRefs);
  });
}
