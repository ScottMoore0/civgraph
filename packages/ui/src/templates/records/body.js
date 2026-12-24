/**
 * The server-rendered page of an election body (the Dáil, Westminster's Northern Ireland seats,
 * Stormont, the Assembly, a council): /browse/bodies/<slug>, from browse_entities.detail
 * (packages/loader/src/ingest-browse-entities.mjs). Its terms run from one general election to the
 * next. Facts only: tables, lists and label: value rows, no sentences.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, numberText, yearSpan } from '@civgraph/core/format.js';
import { spellByeElection } from '@civgraph/core/bye-election.mjs';
import electionTypes from '@civgraph/registries/browser/election-types.mjs';
import { backlinks, createRefs, dataTable, infobox, link, recordHeader, recordLayout, recordSection, refList } from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';
import { sourceTextsSection } from './source-texts.js';

/**
 * The browse_entities.detail fields this page reads (every one may be absent).
 * @typedef {{ electionSlug?: string, title?: string, date?: string }} ByElection
 * @typedef {{ electionKey?: string, electionSlug?: string, title?: string, from?: string | null, to?: string | null,
 *   contests?: number, seats?: number, elected?: number, byElections?: ByElection[], parties?: { name?: string, seats?: number }[] }} BodyTerm
 * @typedef {object} BodyRecord
 * @property {string} [slug]
 * @property {string} [title]
 * @property {string | null} [officialName]
 * @property {string | null} [jurisdiction]   as the catalogue and Browse name it (Northern Ireland, Republic of Ireland, Ireland)
 * @property {string | null} [typeLabel]
 * @property {string | null} [councilType]
 * @property {string[] | null} [counties]
 * @property {string | null} [votingSystem]   an election-types registry voting system id
 * @property {number | null} [firstYear]
 * @property {number | null} [lastYear]
 * @property {number} [electionCount]
 * @property {number} [generalCount]
 * @property {number} [byElectionCount]
 * @property {number} [constituencyCount]
 * @property {BodyTerm[]} [terms]
 * @property {{ slug?: string, title?: string, firstYear?: number | null, lastYear?: number | null }[]} [constituencies]
 * @property {string[]} [sources]             the election-bodies registry's source strings
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 * @typedef {import('../components/parts.js').Citation} Citation
 */

/** How many of a term's parties the Terms table names. */
export const TERM_PARTIES = 5;

/**
 * A voting system's name from the election-types registry, else its id as given.
 * @param {string | null | undefined} id
 * @returns {string}
 */
export function votingSystemLabel(id) {
  if (!id) return '';
  const names = /** @type {Record<string, string | undefined>} */ (electionTypes.votingSystemNames || {});
  return names[id] || id;
}

/**
 * A registry source string as a citation: its last http(s) URL is the link, the rest the label.
 * @param {unknown} text
 * @returns {Citation | null}
 */
export function sourceCitation(text) {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!value) return null;
  const urls = value.match(/https?:\/\/[^\s,;]+/g) || [];
  const url = urls[urls.length - 1];
  if (!url) return { label: value };
  const label = value.replace(url, '').replace(/[\s,;:–-]+$/, '').replace(/^[\s,;:–-]+/, '').trim();
  return { label: label || url, url };
}

/**
 * "Fianna Fáil: 48, Sinn Féin: 39" for a term's largest parties.
 * @param {BodyTerm['parties']} parties
 * @returns {string}
 */
export function largestParties(parties) {
  return (parties || []).filter((p) => p.name).slice(0, TERM_PARTIES).map((p) => `${p.name}: ${numberText(p.seats)}`).join(', ');
}

/**
 * @param {BodyRecord} record  a browse_entities detail of type bodies
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function bodyBody(record, { canonical, links } = {}) {
  const title = record.title || record.slug || '';
  const refs = createRefs();
  const sourceRefs = (record.sources || []).map((s) => refs.cite(sourceCitation(s)));
  const terms = record.terms || [];
  const constituencies = (record.constituencies || []).filter((c) => c.slug);
  const constituencyTotal = Number(record.constituencyCount) || constituencies.length;

  const header = recordHeader({
    kicker: 'Body',
    title,
    aliases: record.officialName && record.officialName !== title ? [record.officialName] : [],
  });

  const byElections = spellByeElection('Bye-elections', record.title || record.slug);
  const box = infobox({
    label: 'Body',
    rows: [
      { label: 'Official name', value: record.officialName || '', refs: sourceRefs },
      { label: 'Jurisdiction', value: record.jurisdiction || '' },
      { label: 'Type', value: record.typeLabel || record.councilType || '' },
      { label: 'Counties', value: (record.counties || []).join(', ') },
      { label: 'Voting system', value: votingSystemLabel(record.votingSystem) },
      { label: 'Elections', value: numberText(record.electionCount || null) },
      { label: 'General elections', value: numberText(record.generalCount || null) },
      { label: byElections, value: numberText(record.byElectionCount || null) },
      { label: 'Years', value: yearSpan(record.firstYear, record.lastYear) },
      { label: 'Constituencies', value: numberText(constituencyTotal || null) },
    ],
  });

  const termTable = dataTable({
    label: 'Terms',
    cards: true,
    columns: [{ label: 'From', className: 'cg-table__nowrap' }, { label: 'To' }, { label: 'Election', rowHeader: true }, { label: 'Seats', num: true }, { label: 'Elected', num: true }, { label: byElections }, { label: 'Largest parties' }],
    rows: terms.map((t) => {
      const bys = (t.byElections || []).filter((b) => b.electionSlug);
      return [
        dateText(t.from),
        dateText(t.to),
        t.electionSlug ? link(recordPagePath('elections', t.electionSlug), t.title || t.electionSlug) : t.title || '',
        numberText(t.seats || null),
        numberText(t.elected || null),
        bys.length ? html`${numberText(bys.length)}: ${join(bys.map((b) => link(recordPagePath('elections', /** @type {string} */ (b.electionSlug)), dateText(b.date) || b.title || '')), ', ')}` : '',
        largestParties(t.parties),
      ];
    }),
  });

  const constituencyTable = dataTable({
    label: 'Constituencies',
    cards: true,
    columns: [{ label: 'Constituency', rowHeader: true }, { label: 'In use' }],
    rows: constituencies.map((c) => [link(recordPagePath('constituencies', /** @type {string} */ (c.slug)), c.title || c.slug || ''), yearSpan(c.firstYear, c.lastYear)]),
  });

  const main = [
    recordSection({ id: 'terms', title: 'Terms', count: terms.length || null, body: termTable }),
    recordSection({
      id: 'constituencies',
      title: 'Constituencies',
      count: constituencyTotal || null,
      note: constituencyTotal > constituencies.length ? `${numberText(constituencies.length)} of ${numberText(constituencyTotal)}` : '',
      body: constituencyTable,
    }),
    sourceTextsSection({ bodySlug: record.slug, from: record.firstYear, to: record.lastYear }),
  ];

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'GovernmentOrganization',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(record.officialName && record.officialName !== title ? { alternateName: record.officialName } : {}),
  };
  return {
    body: recordLayout({ header, infobox: box, main, after: [backlinks({ groups: backlinkGroups(links) }), refList(refs, { title: 'Sources' })] }),
    jsonLd,
  };
}
