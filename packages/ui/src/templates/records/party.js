/**
 * The server-rendered party page: /browse/parties/<slug> (Browse review phase 2, C.4), from
 * party_cards.detail (the details/parties/<slug>.json item, now a D1 row): the party's or label's
 * facts, the elections it contested and the names and spellings it was printed under. Facts
 * only: label: value rows and tables.
 */
import { html } from '@civgraph/core/html.js';
import { dateText, numberText, percentText, slugify, yearSpan } from '@civgraph/core/format.js';
import { backlinks, dataTable, infobox, link, partyChip, recordHeader, recordLayout, recordSection } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';

/**
 * The party_cards.detail fields this page reads (details/parties/<slug>.json `item`; every one
 * may be absent).
 * @typedef {object} PartyElection  one of record.relatedElections
 * @property {string} [key]
 * @property {string} [title]
 * @property {string} [date]
 * @property {number} [year]
 * @property {number} [stood]
 * @property {number} [seats]
 * @property {number} [votes]
 * @property {number} [share]
 * @property {number} [candidates]  older builds' name for stood
 * @property {number} [elected]     older builds' name for seats
 * @typedef {object} PartyRecord
 * @property {string} [title]
 * @property {string} [canonicalName]
 * @property {string} [slug]
 * @property {string} [shortName]
 * @property {string} [colour]
 * @property {string} [interactiveUrl]
 * @property {string[]} [observedNames]  the spellings printed on ballot papers
 * @property {string[]} [knownAliases]
 * @property {number} [occurrenceCount]
 * @property {number} [firstYear]
 * @property {number} [lastYear]
 * @property {{ stood?: number, seats?: number, votes?: number, candidates?: number, elected?: number }} [totals]
 * @property {PartyElection[]} [relatedElections]
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 */

/** The elections the page lists at most (the card holds them all; the largest party has 160). */
export const PARTY_ELECTIONS_SHOWN = 400;

/** A number that may be absent, as the table shows it. @param {unknown} n */
const count = (n) => (n === undefined || n === null || n === '' ? '' : numberText(/** @type {number} */ (n)));

/**
 * @param {PartyRecord} record  a party_cards.detail record
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function partyBody(record, { canonical, links } = {}) {
  const title = record.title || record.canonicalName || record.slug || '';
  const totals = record.totals || {};
  const observed = [...new Set((record.observedNames || []).map(String))].filter(Boolean);
  const aliases = [...new Set((record.knownAliases || []).map(String))].filter((n) => n && n !== title);
  const elections = [...(record.relatedElections || [])]
    .sort((a, b) => String(b.date || b.year || '').localeCompare(String(a.date || a.year || '')))
    .slice(0, PARTY_ELECTIONS_SHOWN);
  const stood = totals.stood ?? totals.candidates ?? record.occurrenceCount;
  const seats = totals.seats ?? totals.elected;

  const header = recordHeader({
    kicker: 'Party',
    title,
    titleHtml: partyChip(title, record.colour) || null,
    aliases: [...new Set([...aliases, ...observed.filter((n) => n !== title)])],
    actions: record.interactiveUrl ? [{ href: record.interactiveUrl, label: 'Open on the map', primary: true }] : [],
  });

  const box = infobox({
    title: 'Party',
    rows: [
      { label: 'Short name', value: record.shortName || '' },
      { label: 'Years', value: yearSpan(record.firstYear, record.lastYear) },
      { label: 'Candidacies', value: count(stood) },
      { label: 'Elected', value: count(seats) },
      { label: 'Votes', value: count(totals.votes) },
      { label: 'Elections', value: record.relatedElections?.length ? numberText(record.relatedElections.length) : '' },
      { label: 'Colour', value: /^#[0-9a-f]{3,8}$/i.test(String(record.colour || '')) ? partyChip(String(record.colour), record.colour) : '' },
    ],
  });

  const contested = recordSection({
    id: 'elections',
    title: 'Elections contested',
    count: record.relatedElections?.length || null,
    note: (record.relatedElections?.length || 0) > elections.length ? `${numberText(elections.length)} of ${numberText(record.relatedElections?.length || 0)}` : '',
    body: dataTable({
      label: 'Elections contested',
      cards: true,
      columns: [
        { label: 'Date' }, { label: 'Election', rowHeader: true }, { label: 'Candidates', num: true }, { label: 'Seats', num: true },
        { label: 'Votes', num: true }, { label: 'Share', num: true },
      ],
      rows: elections.map((e) => [
        e.date ? dateText(e.date) : e.year || '',
        e.key ? link(recordPagePath('elections', slugify(e.key)), e.title || e.key) : e.title || '',
        count(e.stood ?? e.candidates),
        count(e.seats ?? e.elected),
        count(e.votes),
        percentText(e.share),
      ]),
    }),
  });

  const spellings = recordSection({
    id: 'labels',
    title: 'Labels and spellings',
    count: observed.length + aliases.length || null,
    body: dataTable({
      label: 'Labels and spellings',
      cards: true,
      columns: [{ label: 'Name', rowHeader: true }, { label: 'Kind' }],
      rows: [
        ...observed.map((n) => [n, 'On ballot papers']),
        ...aliases.filter((n) => !observed.includes(n)).map((n) => [n, 'Also known as']),
      ],
    }),
  });

  const body = html`${recordLayout({
    header,
    infobox: box,
    main: [contested, spellings],
    after: [backlinks({ groups: backlinkGroups(links) })],
  })}`;

  const alternateName = [...new Set([record.shortName, ...aliases].filter(Boolean))];
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'PoliticalParty',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(alternateName.length ? { alternateName } : {}),
  };
  return { body, jsonLd };
}
