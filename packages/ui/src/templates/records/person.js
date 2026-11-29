/**
 * The server-rendered person page: /browse/persons/<slug>.
 *
 * Reads only the browse_persons record (the JSON the Browse app renders from), so this page
 * and the client show the same facts. Everything is in the HTML; nothing needs JavaScript.
 */
import { html } from '@civgraph/core/html.js';
import { dateText, numberText, percentText, slugify, yearSpan } from '@civgraph/core/format.js';
import { badges, citations, dataTable, facts, link, notice } from '../components/index.js';
import { candidateReturnWithoutPoll } from '@civgraph/core/unopposed.mjs';
import { lifeDateNotes } from '@civgraph/core/life-dates.mjs';
import { citationItem } from './election.js';

/**
 * The browse_persons record fields this page reads (scripts/build/build-browse-indexes.mjs
 * writes them; every one may be absent).
 * @typedef {{ name?: string, count: number }} NamedCount  a party, constituency, ... with its count
 * @typedef {object} PersonCandidacy  one of record.elections
 * @property {string} [key]            the election key
 * @property {string} [title]
 * @property {string} [date]
 * @property {number | null} [year]
 * @property {string} [constituency]
 * @property {string} [party]
 * @property {string} [partyAsPrinted]
 * @property {string} [candidateName]  the candidacy's own cleaned name (the pre-1973 NI councils)
 * @property {string} [nameAsPrinted]  the candidacy's name as the source printed it, where it differs
 * @property {string} [status]
 * @property {boolean} [elected]
 * @property {number | null} [firstPrefs]
 * @property {number | null} [share]
 * @typedef {{ kind?: string, text?: string }} PersonNote
 * @typedef {object} PersonRecord
 * @property {string} [name]
 * @property {string} [title]
 * @property {string} [slug]
 * @property {string} [id]            the person id (the card's id)
 * @property {string} [subtitle]
 * @property {{ stood?: number, elected?: number, firstPrefs?: number }} [totals]
 * @property {PersonCandidacy[]} [elections]
 * @property {string} [wikidata]
 * @property {boolean} [spanImplausible]
 * @property {string} [reviewNote]
 * @property {PersonNote[]} [notes]  notes held on this person alone (the Wikidata crosswalk's
 *   identityNote and dateNote): who the record is, why a date differs from another source's
 * @property {string} [born]
 * @property {string} [died]
 * @property {string} [bornSource]
 * @property {string} [diedSource]
 * @property {import('@civgraph/core/life-dates.mjs').LifeDateCitation} [bornCitation]  the reference Wikidata gives for a Wikidata date
 * @property {import('@civgraph/core/life-dates.mjs').LifeDateCitation} [diedCitation]
 * @property {NamedCount[]} [parties]
 * @property {NamedCount[]} [constituencies]
 * @property {string[]} [bodies]
 * @property {number | null} [firstYear]
 * @property {number | null} [lastYear]
 * @property {{ name?: string, source?: string, url?: string }[]} [formalNames]
 * @property {string[]} [knownAliases]
 * @property {string[]} [alsoStoodAs]
 * @property {string | null} [interactiveUrl]
 * @property {{ office?: string, start?: string, end?: string, source?: string }[]} [officesHeld]
 * @property {{ constituency?: string, dates?: string, source?: string }[]} [seatsHeld]
 * @property {{ relation?: string, slug?: string, name?: string, source?: string }[]} [relatives]
 * @property {{ label?: string, source?: string, url?: string, licence?: string }[]} [officialProfiles]
 * @property {{ title?: string, heading?: string, url?: string, edition?: string }[]} [historyOfParliament]
 * @property {Array<{ electionKey: string, constituency?: string, citations: Array<{ title?: string | null, publisher?: string | null, url?: string | null, host?: string | null }> }>} [contestSources]
 *   the citations of each contest the person stood in (QA H5; the page loader adds them)
 */

const counted = (/** @type {NamedCount[] | undefined} */ rows) => (rows || [])
  .filter((row) => row?.name)
  .map((row) => (row.count > 1 ? `${row.name} (${numberText(row.count)})` : row.name))
  .join(', ');

/**
 * The election page and the contest page a candidacy belongs to.
 * @param {Pick<PersonCandidacy, 'key' | 'constituency'> | null | undefined} row
 * @returns {{ election: string, contest: string }}
 */
export function candidacyLinks(row) {
  if (!row?.key) return { election: '', contest: '' };
  const election = `/browse/elections/${slugify(row.key)}`;
  let place = row.constituency ? slugify(row.constituency) : '';
  if (place === 'northern-ireland' && /^northern-ireland-forum/.test(row.key)) place = 'regional-list';
  return { election, contest: place ? `${election}-${place}` : '' };
}

/**
 * A candidacy's name as printed, where it differs from the name the person's page shows; '' else.
 * @param {Pick<PersonCandidacy, 'nameAsPrinted'> | null | undefined} row
 * @param {string | undefined} shown  the person's name on the page
 * @returns {string}
 */
export function candidacyPrintedName(row, shown) {
  const printed = String(row?.nameAsPrinted || '').trim();
  return printed && printed !== shown ? printed : '';
}

/** @param {PersonRecord} record */
function candidacyRows(record) {
  return (record.elections || []).map((row) => {
    const links = candidacyLinks(row);
    const party = row.partyAsPrinted && row.partyAsPrinted !== row.party
      ? html`${row.party || ''} <span class="cg-muted">(printed: ${row.partyAsPrinted})</span>`
      : row.party || '';
    // The name as printed, where it differs from the name the page shows (the pre-1973 NI
    // councils' returns: "Wm. Jas. M'Clenahan", "Mrs. J. Glasgow").
    const printed = candidacyPrintedName(row, record.name);
    const place = links.contest && row.constituency ? link(links.contest, row.constituency) : row.constituency || '';
    const noPoll = candidateReturnWithoutPoll(row);
    const result = row.elected
      ? html`<span class="cg-elected-mark" aria-hidden="true">&#10003;</span> ${row.status || 'Elected'}`
      : row.status || '';
    return {
      className: row.elected ? 'cg-elected' : null,
      cells: [
        row.date ? dateText(row.date) : row.year || '',
        links.election ? link(links.election, row.title || row.key) : row.title || '',
        printed ? html`${place} <span class="cg-muted">(as printed: ${printed})</span>` : place,
        party,
        // Returned without a poll: "Unopposed", never 0 votes and 0% (QA H4).
        noPoll ? (noPoll === 'unopposed' ? 'Unopposed' : 'Returned automatically') : numberText(row.firstPrefs),
        noPoll ? '' : percentText(row.share),
        result,
      ],
    };
  });
}

/**
 * The heading of each kind of person note (keyed for translation in data/i18n/strings/browse.txt,
 * as the Browse person page uses the same words).
 * @type {Readonly<Record<string, string>>}
 */
export const PERSON_NOTE_TITLES = Object.freeze({ identity: 'About this record', dates: 'About the dates' });

/** @param {PersonRecord} record */
function notesHtml(record) {
  return (record.notes || []).filter((n) => n.text && PERSON_NOTE_TITLES[n.kind || '']).map((n) => notice({ title: PERSON_NOTE_TITLES[n.kind || ''], body: n.text }));
}

/** @param {PersonRecord} record */
function sourceItems(record) {
  /** @type {import('../components/index.js').Citation[]} */
  const items = [];
  for (const p of record.officialProfiles || []) items.push({ label: p.label || p.source, url: p.url, licence: p.licence });
  for (const h of record.historyOfParliament || []) items.push({ label: [h.title, h.heading].filter(Boolean).join(': '), url: h.url, note: h.edition });
  for (const f of record.formalNames || []) if (f.source) items.push({ label: f.source, url: f.url, note: `formal name ${f.name}` });
  // Where the dates come from, a line for both when they share a source; a Wikidata date is cited
  // to the work Wikidata names (packages/core/src/life-dates.mjs).
  for (const note of lifeDateNotes(record)) {
    const works = note.citation?.works || [];
    const what = note.label.toLowerCase();
    if (works.length) for (const work of works) items.push({ label: `${work.title} (via Wikidata)`, url: work.url, note: what });
    else items.push({ label: note.text, url: note.citation?.importUrl || note.citation?.wikidata, note: what });
  }
  return items;
}

/**
 * The original sources of the person's results, contest by contest (QA H5): never Civgraph's
 * own index.
 * @param {PersonRecord} record
 */
function contestSourcesHtml(record) {
  const rows = record.contestSources || [];
  if (!rows.length) return '';
  const title = new Map((record.elections || []).map((e) => [e.key, e]));
  return html`<h3>The results</h3>
<ul class="cg-citation-groups">${rows.map((row) => {
    const election = title.get(row.electionKey);
    const links = candidacyLinks(row.constituency ? { key: row.electionKey, constituency: row.constituency } : { key: row.electionKey });
    const label = `${election?.title || row.electionKey}${row.constituency ? `: ${row.constituency}` : ''}`;
    return html`<li>${links.contest ? link(links.contest, label) : label}${citations(row.citations.map((c) => citationItem(c)))}</li>`;
  })}</ul>
<p class="cg-muted">Compiled in Civgraph\u2019s election records from the sources above.</p>`;
}

/**
 * @param {PersonRecord} record  a browse_persons record
 * @param {{ canonical?: string }} [options]
 * @returns {{ body: import('@civgraph/core/html.js').SafeHtml, jsonLd: object }}
 */
export function personBody(record, { canonical } = {}) {
  const name = record.name || record.title || record.slug;
  const totals = record.totals || {};
  const stood = Number(totals.stood) || (record.elections || []).length;
  const elected = Number(totals.elected) || 0;
  const wikidataUrl = record.wikidata ? `https://www.wikidata.org/wiki/${encodeURIComponent(record.wikidata)}` : '';

  const body = html`
<header class="cg-record-header">
<p class="cg-kicker">Person</p>
<h1>${name}</h1>
${record.subtitle ? html`<p class="cg-lede">${record.subtitle}</p>` : ''}
${badges([
    stood ? `${numberText(stood)} ${stood === 1 ? 'contest' : 'contests'}` : '',
    elected ? { label: `elected ${numberText(elected)} ${elected === 1 ? 'time' : 'times'}`, tone: 'success' } : '',
  ])}
</header>
${record.spanImplausible || record.reviewNote ? notice({ title: 'This record may combine more than one person', body: record.reviewNote || 'Its candidacies span longer than a career.', tone: 'warning' }) : ''}${notesHtml(record)}
${facts([
    { label: 'Born', value: record.born ? dateText(record.born) : '' },
    { label: 'Died', value: record.died ? dateText(record.died) : '' },
    { label: 'Parties', value: counted(record.parties) },
    { label: 'Constituencies', value: counted(record.constituencies) },
    { label: 'Bodies', value: (record.bodies || []).join(', ') },
    { label: 'Years', value: yearSpan(record.firstYear, record.lastYear) },
    { label: 'First preferences', value: totals.firstPrefs ? numberText(totals.firstPrefs) : '' },
    { label: 'Formal names', value: (record.formalNames || []).map((f) => f.name).filter(Boolean).join('; ') },
    { label: 'Also known as', value: (record.knownAliases || []).join('; ') },
    { label: 'Also stood as', value: (record.alsoStoodAs || []).join('; ') },
    { label: 'Wikidata', value: wikidataUrl ? link(wikidataUrl, record.wikidata) : '' },
  ])}
${record.interactiveUrl ? html`<p><a class="cg-button cg-button--primary" href="${record.interactiveUrl}">Open the latest election on the map</a></p>` : ''}
${record.elections?.length ? html`<h2 id="candidacies">Candidacies</h2>
${dataTable({
    label: 'Candidacies',
    className: 'cg-table--sticky-first',
    columns: [
      { label: 'Date', rowHeader: true }, { label: 'Election' }, { label: 'Constituency' }, { label: 'Party' },
      { label: 'First preferences', num: true }, { label: 'Share', num: true }, { label: 'Result' },
    ],
    rows: candidacyRows(record),
  })}` : ''}
${record.officesHeld?.length ? html`<h2 id="offices">Offices held</h2>
${dataTable({
    label: 'Offices held',
    columns: [{ label: 'Office', rowHeader: true }, { label: 'From' }, { label: 'To' }, { label: 'Source' }],
    rows: record.officesHeld.map((o) => [o.office, o.start ? dateText(o.start) : '', o.end ? dateText(o.end) : '', o.source || '']),
  })}` : ''}
${record.seatsHeld?.length ? html`<h2 id="seats">Seats held</h2>
${dataTable({
    label: 'Seats held',
    columns: [{ label: 'Constituency', rowHeader: true }, { label: 'Dates' }, { label: 'Source' }],
    rows: record.seatsHeld.map((s) => [s.constituency, s.dates || '', s.source ? link(s.source, 'History of Parliament') : '']),
  })}` : ''}
${record.relatives?.length ? html`<h2 id="relatives">Relatives</h2>
<ul>${record.relatives.map((r) => html`<li>${r.relation ? html`${r.relation}: ` : ''}${r.slug ? link(`/browse/persons/${encodeURIComponent(r.slug)}`, r.name || r.slug) : r.name}${r.source ? html` <span class="cg-muted">(${r.source})</span>` : ''}</li>`)}</ul>` : ''}
${sourceItems(record).length || record.contestSources?.length ? html`<h2 id="sources">Sources</h2>
${citations(sourceItems(record))}${contestSourcesHtml(record)}` : ''}
`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name,
    ...(canonical ? { url: canonical } : {}),
    ...(record.born ? { birthDate: record.born } : {}),
    ...(record.died ? { deathDate: record.died } : {}),
    ...(wikidataUrl ? { sameAs: [wikidataUrl] } : {}),
  };
  return { body, jsonLd };
}
