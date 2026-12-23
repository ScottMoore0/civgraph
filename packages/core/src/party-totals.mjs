// @ts-check
/**
 * Elections held as party totals only (owner, 22 Dec 2026, w62-1901-cork): who won the seats by
 * party, with each party's candidates and first preferences, and no candidates or contests on
 * file. The first are the Cork Corporation's polls of 1929-1967, from the totals of the 1973
 * Journal of the Cork Historical and Archaeological Society article
 * (data/elections/party-totals/cork-corporation.json).
 *
 * The counting rule they come under (owner, 22 Dec 2026): an election is counted when Civgraph
 * holds who won its seats, by candidate or by party. So each such poll is one election, except one
 * that fell on a polling day of the Irish local elections Civgraph already holds (sameDayRound),
 * which is counted with that day. The statistics-only days hold no winners and stay out.
 *
 * Pure: no DOM, no Node APIs. The callers read the file, the party registry's resolver and the
 * election files. Unit test party-totals.test.mjs.
 */

/** The bodies whose elections are held as party totals, each a file of its own. */
export const PARTY_TOTALS_BODIES = Object.freeze(['cork-corporation']);

/** @param {string} body  a body slug: its party totals file, from the repository root */
export const partyTotalsFile = (body) => `data/elections/party-totals/${body}.json`;

/**
 * @typedef {{ label: string, partyId?: string, resolveAs?: string, localGroup?: boolean, candidates: number, firstPreferences: number, elected: number }} PartyTotalRow
 * @typedef {{ check: string, validPoll: number, partySum: number }} PartyTotalsException
 * @typedef {{
 *   key: string, date: string, dateStatus: 'settled' | 'probable', dateSources: string[],
 *   dateInSource?: { source: string, date: string }, sameDayRound?: string, kind: string,
 *   seats: number, electorate: number, validPoll: number, page?: number,
 *   partyTotals: PartyTotalRow[], exceptions?: PartyTotalsException[],
 *   department?: { electorate?: number, poll?: number, validPoll?: number }
 * }} PartyTotalsRound
 * @typedef {{ id: string, cite: string, url?: string, says?: string, via?: string, use?: string }} PartyTotalsSource
 * @typedef {{
 *   schemaVersion: number, about?: string,
 *   body: { slug: string, name: string, jurisdiction: string, votingSystem?: string },
 *   sources: PartyTotalsSource[], rounds: PartyTotalsRound[]
 * }} PartyTotalsDocument
 * @typedef {{ id: string, name: string }} Resolved
 */

/** Is this election key (or slug) a party-totals round? @param {unknown} key */
export function isPartyTotalsKey(key) {
  const text = String(key || '');
  return PARTY_TOTALS_BODIES.some((body) => text.startsWith(`${body}__`) || text.startsWith(`${body}-`));
}

const sum = (/** @type {PartyTotalRow[]} */ rows, /** @type {'firstPreferences' | 'elected' | 'candidates'} */ field) => rows.reduce((s, r) => s + (Number(r[field]) || 0), 0);

/**
 * What is wrong with a party-totals file, as sentences for the test to print (none when it is
 * right). The figures must add up as printed, or the poll be listed with both figures as an
 * exception; a label must be a party the registry names (its id as the resolver gives it) or be
 * marked a local group; a date is settled by two sources or marked probable; a poll on a polling
 * day of the Irish local elections names that round, which must exist.
 * @param {PartyTotalsDocument} doc
 * @param {{ resolve: (label: string, context: { body: string, date: string }) => Resolved, isRegistered: (id: string) => boolean, bundleKeys: Set<string> }} deps
 * @returns {string[]}
 */
export function partyTotalsErrors(doc, { resolve, isRegistered, bundleKeys }) {
  /** @type {string[]} */
  const errors = [];
  const body = doc.body?.slug || '';
  if (!PARTY_TOTALS_BODIES.includes(body)) errors.push(`body ${body} is not in PARTY_TOTALS_BODIES`);
  const sourceIds = new Set((doc.sources || []).map((s) => s.id));
  const keys = new Set();
  for (const round of doc.rounds || []) {
    const at = round.key || '(no key)';
    if (round.key !== `${body}__${round.date}`) errors.push(`${at}: the key is not ${body}__<date>`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(round.date || '')) errors.push(`${at}: the date is not a day`);
    if (keys.has(round.key)) errors.push(`${at}: a second round with this key`);
    keys.add(round.key);
    if (bundleKeys.has(round.key)) errors.push(`${at}: an election file already has this key`);
    if (round.kind !== 'general') errors.push(`${at}: kind ${round.kind}, not general`);
    for (const id of round.dateSources || []) if (!sourceIds.has(id)) errors.push(`${at}: date source ${id} is not in sources`);
    const distinct = new Set(round.dateSources || []);
    if (round.dateStatus === 'settled' && distinct.size < 2) errors.push(`${at}: a settled date needs two sources`);
    if (round.dateStatus !== 'settled' && round.dateStatus !== 'probable') errors.push(`${at}: dateStatus ${round.dateStatus}`);
    if (distinct.has('same-day-round') && !round.sameDayRound) errors.push(`${at}: dated by a same-day round it does not name`);
    if (round.sameDayRound) {
      if (!bundleKeys.has(round.sameDayRound)) errors.push(`${at}: sameDayRound ${round.sameDayRound} has no election file`);
      else if (!round.sameDayRound.endsWith(`__${round.date}`)) errors.push(`${at}: sameDayRound ${round.sameDayRound} is another day`);
    }
    const rows = round.partyTotals || [];
    if (!rows.length) errors.push(`${at}: no party totals`);
    const elected = sum(rows, 'elected');
    if (elected !== round.seats) errors.push(`${at}: ${elected} seats won, ${round.seats} seats`);
    if (!(round.validPoll <= round.electorate)) errors.push(`${at}: valid poll ${round.validPoll} over the electorate ${round.electorate}`);
    const fp = sum(rows, 'firstPreferences');
    const listed = (round.exceptions || []).filter((e) => e.check === 'first-preferences');
    if (fp !== round.validPoll && !listed.some((e) => e.validPoll === round.validPoll && e.partySum === fp)) {
      errors.push(`${at}: first preferences add to ${fp}, the valid poll is ${round.validPoll}, and no exception lists both`);
    }
    for (const e of listed) if (e.validPoll !== round.validPoll || e.partySum !== fp || fp === round.validPoll) errors.push(`${at}: an exception (${e.validPoll}, ${e.partySum}) the figures do not show`);
    for (const row of rows) {
      if (!(row.candidates >= row.elected)) errors.push(`${at} ${row.label}: ${row.elected} elected from ${row.candidates} candidates`);
      if (row.localGroup && row.partyId) errors.push(`${at} ${row.label}: both a local group and a party`);
      if (!row.localGroup) {
        const resolved = resolve(row.resolveAs || row.label, { body, date: round.date });
        if (!row.partyId) errors.push(`${at} ${row.label}: neither a party id nor a local group`);
        else if (resolved.id !== row.partyId) errors.push(`${at} ${row.label}: the resolver gives ${resolved.id}, the file ${row.partyId}`);
        else if (!isRegistered(row.partyId)) errors.push(`${at} ${row.label}: ${row.partyId} is not a party the registry names`);
      }
    }
  }
  return errors;
}

/**
 * The polls the elections figure counts: those on no polling day Civgraph already counts. Each is
 * a general election of its body.
 * @param {PartyTotalsDocument} doc
 * @returns {Array<{ key: string, bodySlug: string, date: string, kind: string, contestType: string }>}
 */
export function countedPartyTotalsRounds(doc) {
  return (doc.rounds || []).filter((round) => !round.sameDayRound)
    .map((round) => ({ key: round.key, bodySlug: doc.body.slug, date: round.date, kind: 'general', contestType: 'election' }));
}

/**
 * A round's party rows as the elections page's party table reads them (partySummary): merged
 * name, id, the label as printed, seats, candidates, first preferences and share of the valid
 * poll as the parties add up. A local group keeps its label as its name and has no id.
 * @param {PartyTotalsRound} round
 * @param {string} body
 * @param {{ resolve: (label: string, context: { body: string, date: string }) => Resolved, colourOf: (id: string, context: { body: string, date: string }) => string }} deps
 */
export function partyTotalsSummary(round, body, { resolve, colourOf }) {
  const rows = round.partyTotals || [];
  const total = sum(rows, 'firstPreferences');
  const context = { body, date: round.date };
  return rows.map((row) => {
    const resolved = row.partyId ? resolve(row.resolveAs || row.label, context) : null;
    const name = resolved && resolved.id === row.partyId ? resolved.name : row.label;
    return {
      party: name,
      ...(row.partyId ? { partyId: row.partyId } : {}),
      labels: [row.label],
      ...(row.localGroup ? { localGroup: true } : {}),
      seats: row.elected,
      stood: row.candidates,
      votes: row.firstPreferences,
      share: total ? Math.round((1000 * row.firstPreferences) / total) / 10 : null,
      colour: (row.partyId && colourOf(row.partyId, context)) || '',
    };
  }).sort((a, b) => b.seats - a.seats || b.votes - a.votes);
}

/** @param {string} date  YYYY-MM-DD */
const yearOf = (date) => Number(date.slice(0, 4));

/**
 * The rounds as Browse election records (list and detail): no contests, no candidates; the party
 * rows, the figures as printed, the exceptions and the sources; the round before and after.
 * @param {PartyTotalsDocument} doc
 * @param {{
 *   resolve: (label: string, context: { body: string, date: string }) => Resolved,
 *   colourOf: (id: string, context: { body: string, date: string }) => string,
 *   title: (year: number) => string, subtitle: (seats: number) => string, description: (year: number) => string
 * }} deps
 */
export function partyTotalsRecords(doc, deps) {
  const body = doc.body.slug;
  const sources = new Map((doc.sources || []).map((s) => [s.id, s]));
  const rounds = [...(doc.rounds || [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return rounds.map((round, i) => {
    const year = yearOf(round.date);
    const partySummary = partyTotalsSummary(round, body, deps);
    // The sources a reader can look up: the same-day round dates a poll but is Civgraph's own
    // record, shown by the note that links it (partyTotals.sameDayRound), not as a source.
    const used = [...new Set(['moran-1973', ...round.dateSources])].filter((id) => id !== 'same-day-round').map((id) => sources.get(id)).filter((s) => !!s);
    return {
      id: round.key,
      key: round.key,
      type: 'election',
      entryKind: 'election',
      title: deps.title(year),
      body: doc.body.name,
      bodySlug: body,
      date: round.date,
      year,
      decade: `${Math.floor(year / 10) * 10}s`,
      subtitle: deps.subtitle(round.seats),
      description: deps.description(year),
      provider: doc.body.name,
      category: 'Elections',
      geography: 'Ireland',
      contestType: 'election',
      kind: 'general',
      votingSystem: doc.body.votingSystem || null,
      partyTotalsOnly: true,
      constituencies: [],
      totalConstituencies: 0,
      matchedCount: 0,
      unmatchedCount: 0,
      loadable: false,
      placeholder: false,
      status: 'metadata only',
      resultEntryCount: 0,
      partySummary,
      totals: { seats: round.seats, validPoll: round.validPoll },
      partyTotals: {
        electorate: round.electorate,
        validPoll: round.validPoll,
        partySum: sum(round.partyTotals, 'firstPreferences'),
        seats: round.seats,
        dateStatus: round.dateStatus,
        ...(round.dateInSource ? { dateInSource: round.dateInSource.date } : {}),
        ...(round.sameDayRound ? { sameDayRound: round.sameDayRound } : {}),
        ...(round.department ? { department: round.department } : {}),
        ...(round.page ? { page: round.page } : {}),
      },
      ...(i > 0 ? { previousKey: /** @type {PartyTotalsRound} */ (rounds[i - 1]).key } : {}),
      ...(i < rounds.length - 1 ? { nextKey: /** @type {PartyTotalsRound} */ (rounds[i + 1]).key } : {}),
      references: used.map((s) => ({ label: s.cite, ...(s.url ? { url: s.url } : {}) })),
      browseUrl: `/browse/elections/${encodeURIComponent(round.key)}`,
    };
  });
}
