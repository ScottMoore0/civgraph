/**
 * The server-rendered party page: /browse/parties/<slug> (Browse review phase 2, C.4), from
 * party_cards.detail (the details/parties/<slug>.json item, now a D1 row) and the party's profile
 * (party_cards.profile, which the page loader adds as record.profile): the party's or label's
 * facts, its history, leaders, splits and mergers, seats and votes by body, notable members, the
 * elections it contested and the names and spellings it was printed under. Facts only: label:
 * value rows and tables; an event is its date, label, name and links (no text), with its sources
 * numbered at the foot. Civgraph's own records and registry are never a reference.
 */
import { html, join } from '@civgraph/core/html.js';
import { dateText, numberText, percentText, slugify, yearSpan } from '@civgraph/core/format.js';
import {
  backlinks, createRefs, dataTable, infobox, link, partyChip, recordHeader, recordLayout, recordSection, refList, refMarks,
  statements,
} from '../components/index.js';
import { recordPagePath } from '../../page-types.mjs';
import { backlinkGroups } from './links.js';
import { leadingYear, partyDateQualifier, partyDateValue, partyPeriodText, partyTimelineFacts } from './page-facts.js';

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
 * @typedef {{ title?: string, url?: string }} ProfileCitation
 * @typedef {{ date?: string, precision?: string, kind?: string, name?: string, citations?: ProfileCitation[] }} ProfileDate
 * @typedef {{ date?: string, precision?: string, kind?: string, name?: string, text?: string, electionKey?: string, electionTitle?: string, related?: { slug?: string, title?: string, relation?: string }[], citations?: ProfileCitation[] }} ProfileEvent
 * @typedef {{ relation?: string, slug?: string, title?: string, label?: string, qid?: string }} ProfileRelation
 * @typedef {{ partyId?: string, slug?: string, title?: string, from?: string, until?: string, citations?: ProfileCitation[] }} ProfileSubsidiary
 * @typedef {{ office?: string, officeSlug?: string, personSlug?: string, name?: string, start?: string, end?: string,
 *   held?: string, citations?: ProfileCitation[] }} ProfileOfficer
 * @typedef {{ name?: string, qid?: string, personSlug?: string, start?: string, end?: string, office?: string }} ProfileLeader
 * @typedef {{ date?: string, seats?: number, candidates?: number, votes?: number, share?: number }} ProfileSeries
 * @typedef {{ id?: string, label?: string, totals?: { elections?: number, candidates?: number, seats?: number, votes?: number }, series?: ProfileSeries[] }} ProfileBody
 * @typedef {{ slug?: string, name?: string, elected?: number, contests?: number, firstYear?: number, lastYear?: number, bodies?: string[] }} ProfileMember
 * @typedef {object} PartyProfile  party_cards.profile
 * @property {ProfileDate} [founded]
 * @property {ProfileDate} [dissolved]
 * @property {ProfileDate} [registered]
 * @property {string} [status]
 * @property {ProfileSubsidiary[]} [subsidiaryOf]  the parties it is or was a subsidiary of
 * @property {ProfileSubsidiary[]} [subsidiaries]  the inverse
 * @property {{ label?: string, qid?: string }[]} [ideologies]
 * @property {{ label?: string, qid?: string }[]} [alignment]
 * @property {{ qid?: string, retrieved?: string }} [wikidata]
 * @property {ProfileEvent[]} [timeline]
 * @property {ProfileRelation[]} [relations]
 * @property {ProfileOfficer[]} [officers]
 * @property {ProfileLeader[]} [leaders]
 * @property {{ qid?: string, retrieved?: string }} [leadersSource]
 * @property {ProfileBody[]} [bodies]
 * @property {ProfileMember[]} [notableMembers]
 * @property {ProfileCitation[]} [sources]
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
 * @property {PartyProfile | null} [profile]  the loader's (party_cards.profile)
 * @typedef {import('./links.js').RecordLinks} RecordLinks
 * @typedef {ReturnType<typeof createRefs>} Refs
 */

/** The elections the page lists at most (the card holds them all; the largest party has 160). */
export const PARTY_ELECTIONS_SHOWN = 400;

/** A number that may be absent, as the table shows it. @param {unknown} n */
const count = (n) => (n === undefined || n === null || n === '' ? '' : numberText(/** @type {number} */ (n)));

/**
 * Civgraph's own records cited as a source (its election records, facts model, party registry):
 * where a fact was compiled, never a reference.
 * @param {ProfileCitation} c
 */
const ownRecords = (c) => /^Civgraph\b/i.test(String(c.title || '').trim());

/**
 * A profile fact's citations, numbered on the page (Civgraph's own records left out).
 * @param {Refs} refs
 * @param {readonly ProfileCitation[] | null | undefined} list
 */
const citeAll = (refs, list) => (list || []).filter((c) => !ownRecords(c)).map((c) => refs.cite({ label: c.title, url: c.url }));

/**
 * A founding or dissolution date as far as its precision goes: a year-precise "1977-01-01" is
 * "1977", never "1 January 1977".
 * @param {ProfileDate | null | undefined} d
 */
export const profileDateText = (d) => (d?.date ? dateText(partyDateValue(d)) : '');

/**
 * A founding or end date with what its source records, when that is more than a founding or a
 * dissolution: "7 December 2007 (launched)", "1978 (as Independent Unionist Group)".
 * @param {ProfileDate | null | undefined} d
 */
export const profileDateWithEvent = (d) => {
  const date = profileDateText(d);
  const what = date ? partyDateQualifier(d) : '';
  return what ? html`${date} <small>(${what})</small>` : date;
};

/** A Wikidata item's address. @param {string | null | undefined} qid */
const wikidataUrl = (qid) => (qid && /^Q\d+$/.test(qid) ? `https://www.wikidata.org/wiki/${qid}` : '');

/**
 * The party's leaders: its officers (from published sources, each cited) and the leaders Wikidata
 * records, one row a person and start year; a holder both give is one row, its sources both.
 * @param {PartyProfile | null | undefined} profile
 * @returns {{ name: string, personSlug: string, office: string, officeSlug: string, start: string, end: string,
 *   citations: ProfileCitation[], wikidata: boolean }[]}
 */
export function partyLeaders(profile) {
  /** @type {Map<string, ReturnType<typeof partyLeaders>[number]>} */
  const rows = new Map();
  const key = (/** @type {{ personSlug?: string, name?: string, start?: string }} */ r) => `${r.personSlug || slugify(r.name || '')}|${leadingYear(r.start) ?? ''}`;
  for (const o of profile?.officers || []) {
    const id = key(o);
    if (!rows.has(id)) {
      rows.set(id, { name: o.name || '', personSlug: o.personSlug || '', office: o.office || '', officeSlug: o.officeSlug || '', start: o.start || '', end: o.end || '', citations: o.citations || [], wikidata: false });
    }
  }
  for (const l of profile?.leaders || []) {
    const id = key(l);
    const known = rows.get(id);
    if (known) { known.wikidata = true; if (!known.end && l.end) known.end = l.end; continue; }
    rows.set(id, { name: l.name || '', personSlug: l.personSlug || '', office: l.office || '', officeSlug: '', start: l.start || '', end: l.end || '', citations: [], wikidata: true });
  }
  return [...rows.values()].sort((a, b) => String(a.start || '9999').localeCompare(String(b.start || '9999')));
}

/**
 * @param {PartyRecord} record  a party_cards.detail record, with its profile
 * @param {{ canonical?: string, links?: RecordLinks | null }} [options]
 */
export function partyBody(record, { canonical, links } = {}) {
  const title = record.title || record.canonicalName || record.slug || '';
  const profile = record.profile || null;
  const refs = createRefs();
  const totals = record.totals || {};
  const observed = [...new Set((record.observedNames || []).map(String))].filter(Boolean);
  const aliases = [...new Set((record.knownAliases || []).map(String))].filter((n) => n && n !== title);
  const elections = [...(record.relatedElections || [])]
    .sort((a, b) => String(b.date || b.year || '').localeCompare(String(a.date || a.year || '')))
    .slice(0, PARTY_ELECTIONS_SHOWN);
  const stood = totals.stood ?? totals.candidates ?? record.occurrenceCount;
  const seats = totals.seats ?? totals.elected;
  const qid = profile?.wikidata?.qid || '';
  // Wikidata, cited once for the facts it gives (leaders, ideology, alignment).
  const wikidataRef = () => (qid ? refs.cite({ label: `Wikidata ${qid}${profile?.wikidata?.retrieved ? `, retrieved ${dateText(profile.wikidata.retrieved)}` : ''}`, url: wikidataUrl(qid), licence: 'CC0' }) : null);

  const foundedRefs = citeAll(refs, profile?.founded?.citations);
  const dissolvedRefs = citeAll(refs, profile?.dissolved?.citations);
  const registeredRefs = citeAll(refs, profile?.registered?.citations);
  // The party it is a subsidiary of and its own subsidiaries, one property each way.
  const ownership = [
    { label: 'Subsidiary of', id: 'p-subsidiary-of', list: profile?.subsidiaryOf || [] },
    { label: 'Subsidiaries', id: 'p-subsidiaries', list: profile?.subsidiaries || [] },
  ].map((o) => ({ ...o, list: o.list.map((p) => ({ ...p, name: p.slug ? link(recordPagePath('parties', p.slug), p.title || p.slug) : p.title || '', refs: citeAll(refs, p.citations) })) }));
  const ideologies = (profile?.ideologies || []).filter((i) => i.label);
  const alignment = (profile?.alignment || []).filter((i) => i.label);
  const wdRefs = ideologies.length || alignment.length ? [wikidataRef()] : [];
  const leaders = partyLeaders(profile);
  const leaderRefs = leaders.map((l) => [...citeAll(refs, l.citations), ...(l.wikidata ? [wikidataRef()] : [])]);

  const header = recordHeader({
    kicker: 'Party',
    title,
    titleHtml: partyChip(title, record.colour) || null,
    aliases: [...new Set([...aliases, ...observed.filter((n) => n !== title)])],
    ids: qid ? [{ label: 'Wikidata', value: qid, href: wikidataUrl(qid) }] : [],
    actions: record.interactiveUrl ? [{ href: record.interactiveUrl, label: 'Open on the map', primary: true }] : [],
  });

  const box = infobox({
    label: 'Party',
    rows: [
      { label: 'Short name', value: record.shortName || '' },
      { label: 'Founded', value: profileDateWithEvent(profile?.founded), refs: foundedRefs, key: true },
      { label: 'Registered', value: profileDateText(profile?.registered), refs: registeredRefs },
      { label: 'Dissolved', value: profileDateWithEvent(profile?.dissolved), refs: dissolvedRefs, key: true },
      { label: 'Status', value: profile?.status || '' },
      ...ownership.map((o) => ({ label: o.label, value: join(o.list.map((p) => html`${p.name} <small>${partyPeriodText(p, dateText)}</small>${refMarks(p.refs)}`), ', ') })),
      { label: 'Ideology', value: ideologies.map((i) => i.label).join(', '), refs: wdRefs },
      { label: 'Alignment', value: alignment.map((i) => i.label).join(', '), refs: wdRefs },
      { label: 'Years', value: yearSpan(record.firstYear, record.lastYear) },
      { label: 'Candidacies', value: count(stood) },
      { label: 'Elected', value: count(seats) },
      { label: 'Votes', value: count(totals.votes) },
      { label: 'Elections', value: record.relatedElections?.length ? numberText(record.relatedElections.length) : '' },
      { label: 'Colour', value: /^#[0-9a-f]{3,8}$/i.test(String(record.colour || '')) ? partyChip(String(record.colour), record.colour) : '' },
      { label: 'Wikidata', value: qid ? link(wikidataUrl(qid), qid) : '' },
    ],
  });

  // Dated facts only (owner, 29 Nov 2026): the date, the event's label, what it links to and its
  // references; no event's text, and an event that is only text is left out (partyTimelineFacts).
  const timeline = partyTimelineFacts(profile?.timeline);
  const history = recordSection({
    id: 'history',
    title: 'History',
    count: timeline.length || null,
    body: dataTable({
      label: 'History',
      cards: true,
      columns: [{ label: 'Date', rowHeader: true }, { label: 'Event' }, { label: 'Election or party' }, { label: 'Source' }],
      rows: timeline.map(({ event: e, fact }) => [
        e.date ? dateText(partyDateValue(e)) : '',
        fact.label,
        join([
          // A rename's names: the party keeps its id, so they are names, not links.
          ...(fact.name ? [fact.name.from ? `${fact.name.from} → ${fact.name.to}` : fact.name.to] : []),
          ...(fact.election ? [link(recordPagePath('elections', slugify(fact.election.key)), fact.election.title)] : []),
          ...fact.related.map((r) => (r.slug ? link(recordPagePath('parties', r.slug), r.title) : r.title)),
        ], ' · '),
        refMarks(citeAll(refs, e.citations)),
      ]),
    }),
  });

  const person = (/** @type {{ personSlug?: string, name?: string }} */ r) => (r.personSlug ? link(recordPagePath('persons', r.personSlug), r.name || r.personSlug) : r.name || '');
  const leaderSection = recordSection({
    id: 'leaders',
    title: 'Leaders and officers',
    count: leaders.length || null,
    body: dataTable({
      label: 'Leaders and officers',
      cards: true,
      columns: [{ label: 'Person', rowHeader: true }, { label: 'Office' }, { label: 'From', className: 'cg-table__nowrap' }, { label: 'To' }, { label: 'Source' }],
      rows: leaders.map((l, i) => [
        person(l),
        l.officeSlug ? link(recordPagePath('offices', l.officeSlug), l.office || l.officeSlug) : l.office,
        l.start ? dateText(l.start) : '',
        l.end ? dateText(l.end) : '',
        html`${l.wikidata ? 'Wikidata' : ''}${refMarks(leaderRefs[i])}`,
      ]),
    }),
  });

  const relations = (profile?.relations || []).filter((r) => r.slug || r.title);
  const lineage = recordSection({
    id: 'lineage',
    title: 'Splits and mergers',
    count: relations.length || null,
    body: dataTable({
      label: 'Splits and mergers',
      cards: true,
      columns: [{ label: 'Relation', rowHeader: true }, { label: 'Party' }],
      rows: relations.map((r) => [
        r.label || r.relation || '',
        r.slug ? link(recordPagePath('parties', r.slug), r.title || r.slug) : r.qid ? link(wikidataUrl(r.qid), r.title || r.qid) : r.title || '',
      ]),
    }),
  });

  const bodies = (profile?.bodies || []).filter((b) => b.label || b.id);
  const byBody = recordSection({
    id: 'bodies',
    title: 'Seats and votes by body',
    count: bodies.length || null,
    body: dataTable({
      label: 'Seats and votes by body',
      cards: true,
      columns: [{ label: 'Body', rowHeader: true }, { label: 'Elections', num: true }, { label: 'Candidates', num: true }, { label: 'Seats', num: true }, { label: 'Votes', num: true }],
      rows: bodies.map((b) => [b.label || b.id || '', count(b.totals?.elections), count(b.totals?.candidates), count(b.totals?.seats), count(b.totals?.votes)]),
    }),
  });
  const series = recordSection({
    id: 'results-by-election',
    title: 'Results by election',
    count: bodies.reduce((n, b) => n + (b.series?.length || 0), 0) || null,
    open: false,
    body: join(bodies.filter((b) => b.series?.length).map((b) => dataTable({
      label: b.label || b.id || '',
      caption: b.label || b.id || '',
      cards: true,
      columns: [{ label: 'Date', rowHeader: true }, { label: 'Candidates', num: true }, { label: 'Seats', num: true }, { label: 'Votes', num: true }, { label: 'Share', num: true }],
      rows: (b.series || []).map((s) => [s.date ? dateText(s.date) : '', count(s.candidates), count(s.seats), count(s.votes), percentText(s.share)]),
    }))),
  });

  const members = (profile?.notableMembers || []).filter((m) => m.name || m.slug);
  const notable = recordSection({
    id: 'members',
    title: 'Notable members',
    count: members.length || null,
    body: dataTable({
      label: 'Notable members',
      cards: true,
      columns: [{ label: 'Person', rowHeader: true }, { label: 'Elected', num: true }, { label: 'Contests', num: true }, { label: 'Years', className: 'cg-table__nowrap' }, { label: 'Bodies' }],
      rows: members.map((m) => [
        m.slug ? link(recordPagePath('persons', m.slug), m.name || m.slug) : m.name || '',
        count(m.elected), count(m.contests), yearSpan(m.firstYear, m.lastYear), (m.bodies || []).join(', '),
      ]),
    }),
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

  // The profile's sources: those not yet numbered by a fact are numbered here, at the end.
  for (const s of profile?.sources || []) if (!ownRecords(s)) refs.cite({ label: s.title, url: s.url });

  const facts = statements({
    groups: [
      { property: 'inception', id: 'p-founded', values: profile?.founded?.date ? [{ value: profileDateText(profile.founded), refs: foundedRefs }] : [] },
      { property: 'dissolved', id: 'p-dissolved', values: profile?.dissolved?.date ? [{ value: profileDateText(profile.dissolved), refs: dissolvedRefs }] : [] },
      ...ownership.map((o) => ({
        property: o.label.toLowerCase(),
        id: o.id,
        values: o.list.map((p) => ({ value: p.name, qualifiers: [{ label: 'start time', value: p.from ? dateText(p.from) : '' }, { label: 'end time', value: p.until ? dateText(p.until) : '' }], refs: p.refs })),
      })),
      { property: 'political ideology', id: 'p-ideology', values: ideologies.map((i) => ({ value: i.qid ? link(wikidataUrl(i.qid), i.label || i.qid) : i.label || '', refs: wdRefs })) },
      { property: 'political alignment', id: 'p-alignment', values: alignment.map((i) => ({ value: i.qid ? link(wikidataUrl(i.qid), i.label || i.qid) : i.label || '', refs: wdRefs })) },
      {
        property: 'leader',
        id: 'p-leader',
        values: leaders.map((l, i) => ({
          value: person(l),
          qualifiers: [
            { label: 'office', value: l.office },
            { label: 'start time', value: l.start ? dateText(l.start) : '' },
            { label: 'end time', value: l.end ? dateText(l.end) : '' },
          ],
          refs: leaderRefs[i],
        })),
      },
    ],
  });

  const body = html`${recordLayout({
    header,
    infobox: box,
    // In one column: the dates it was founded and dissolved, the elections, then the other facts.
    narrowLead: contested ? 'elections' : null,
    main: [history, leaderSection, lineage, byBody, series, notable, contested, spellings],
    after: [facts, backlinks({ groups: backlinkGroups(links) }), refList(refs)],
  })}`;

  const alternateName = [...new Set([record.shortName, ...aliases].filter(Boolean))];
  const sameAs = wikidataUrl(qid);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'PoliticalParty',
    name: title,
    ...(canonical ? { url: canonical } : {}),
    ...(alternateName.length ? { alternateName } : {}),
    ...(profile?.founded?.date ? { foundingDate: profile.founded.date } : {}),
    ...(profile?.dissolved?.date ? { dissolutionDate: profile.dissolved.date } : {}),
    ...(sameAs ? { sameAs: [sameAs] } : {}),
  };
  return { body, jsonLd };
}
