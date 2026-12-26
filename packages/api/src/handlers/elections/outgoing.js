/**
 * The sitting members who lost their seats at a general election, and those who did not stand
 * (owner's approval C15, 7 Dec 2026):
 *
 *   GET /_api/elections?view=outgoing&key=<key|slug>
 *
 * Worked out at request time by packages/core/src/outgoing-members.mjs from the records: the members
 * of the previous general election of the body, the by-elections since, and the departures of the
 * election-context registry (sittingMembers). For the Northern Ireland Assembly, whose members are
 * replaced without by-elections, the registry says who left and who came in (replacements). Only for the bodies and dates that registry names;
 * anything else answers held false with empty lists, never a partial list.
 */
import { outgoingMembers } from '@civgraph/core/outgoing-members.mjs';
import sittingMembers from '@civgraph/registries/browser/sitting-members.mjs';
import { parseJson } from '../_records.js';
import { ELECTIONS_API } from '../../queries/elections.js';

/**
 * @typedef {import('@civgraph/storage/store.js').RecordStore} RecordStore
 * @typedef {import('@civgraph/core/outgoing-members.mjs').Poll} Poll
 * @typedef {import('@civgraph/core/outgoing-members.mjs').Member} Member
 * @typedef {{ key: string, date: string, kind: string | null }} ElectionRow
 * @typedef {{ electionKey: string, seq: number, name: string, slug: string, seats: number | null, notes: string | null, area: string | null }} ContestRow
 * @typedef {{ electionKey: string, seq: number, name: string, personId: string | null, personSlug: string | null, party: string | null, partyId: string | null, colour: string | null,
 *   elected: number | null, unopposed: number | null, status: string | null, sourceId: string | null, officialIds: string | null }} CandidateRow
 * @typedef {{ body: string, from: string, except?: readonly string[], membership?: string }} Given
 * @typedef {{ asOf: string, left: string[], joined: Array<{ officialId: string, personId?: string, name: string, party: string, seat: string }> }} Replacements
 */

/** A seat with no poll has its member marked unopposed, not always elected. @param {CandidateRow} c */
const returned = (c) => c.elected === 1 || c.unopposed === 1 || /unopposed/i.test(c.status || '');

/**
 * Each election's contests and candidates, as outgoingMembers reads them.
 * @param {readonly ElectionRow[]} elections @param {readonly ContestRow[]} contests @param {readonly CandidateRow[]} candidates
 * @returns {Poll[]}
 */
export function polls(elections, contests, candidates) {
  /** @type {Map<string, CandidateRow[]>} */
  const byContest = new Map();
  for (const c of candidates) {
    const id = `${c.electionKey}#${c.seq}`;
    const rows = byContest.get(id);
    if (rows) rows.push(c); else byContest.set(id, [c]);
  }
  return elections.map((e) => ({
    date: e.date,
    contests: contests.filter((k) => k.electionKey === e.key).map((k) => ({
      name: k.name, slug: k.slug, seats: k.seats,
      keys: [`slug:${k.slug}`, ...(k.area ? [k.area] : [])],
      cause: /** @type {Array<{ label?: string, text?: string }>} */ (parseJson(k.notes, []) || []).find((n) => n.label === 'Cause')?.text || null,
      candidates: (byContest.get(`${k.electionKey}#${k.seq}`) || []).map((c) => ({
        personId: c.personId, slug: c.personSlug, name: c.name, party: c.party, partyId: c.partyId, colour: c.colour, elected: returned(c),
        ids: [...(c.sourceId ? [c.sourceId] : []), .../** @type {string[]} */ (parseJson(c.officialIds, []) || [])],
      })),
    })),
  }));
}

/** @param {Member} m */
const member = (m) => ({
  name: m.name, personId: m.personId, personSlug: m.personSlug, party: m.party, partyId: m.partyId || null, colour: m.colour, contest: m.seat, contestSlug: m.seatSlug, byElection: m.byElection, replacement: m.replacement === true,
});

/**
 * @param {RecordStore} db @param {string | null} key
 * @returns the answer, or null for no such election
 */
export async function outgoingAnswer(db, key) {
  const election = /** @type {(ElectionRow & { bodySlug: string }) | null} */ (key ? await db.first(ELECTIONS_API.outgoingElection, [key]) : null);
  if (!election) return null;
  const none = { key: election.key, held: false, previous: null, membershipOn: null, sitting: 0, lost: [], notStanding: [], unknown: [], unsure: [] };
  const given = /** @type {readonly Given[]} */ (sittingMembers.bodies).find((b) => b.body === election.bodySlug);
  if (!given || election.kind !== 'general' || election.date < given.from || given.except?.includes(election.key)) return none;
  const changes = /** @type {Record<string, Replacements>} */ (sittingMembers.replacements)[election.key];
  if (given.membership === 'official' && !changes) return none;
  const before = /** @type {ElectionRow[]} */ (await db.all(ELECTIONS_API.outgoingBefore, [election.bodySlug, election.date]));
  const previous = before.filter((e) => e.kind === 'general').at(-1);
  if (!previous) return none;
  const between = before.filter((e) => e.kind === 'by-election' && e.date > previous.date);
  const list = [previous, ...between, election];
  const keys = JSON.stringify(list.map((e) => e.key));
  const joined = (changes?.joined || []);
  const [contests, candidates, slugs] = await Promise.all([
    db.all(ELECTIONS_API.outgoingContests, [keys]), db.all(ELECTIONS_API.outgoingCandidates, [keys]),
    joined.length ? db.all(ELECTIONS_API.outgoingPersons, [JSON.stringify(joined.flatMap((j) => j.personId || []))]) : [],
  ]);
  const slugOf = new Map(/** @type {Array<{ id: string, slug: string }>} */ (slugs).map((p) => [String(p.id), p.slug]));
  const partyOf = new Map(/** @type {CandidateRow[]} */ (candidates).map((c) => [c.party, c]));
  const read = polls(list, /** @type {ContestRow[]} */ (contests), /** @type {CandidateRow[]} */ (candidates));
  const departures = /** @type {Record<string, string[][]>} */ (sittingMembers.departures)[election.bodySlug] || [];
  const out = outgoingMembers({
    previous: /** @type {Poll} */ (read[0]), between: read.slice(1, -1), current: /** @type {Poll} */ (read.at(-1)),
    departures: departures.map(([personId, left]) => ({ personId: String(personId), left: String(left) })),
    replaced: changes && {
      left: changes.left,
      joined: joined.map((j) => ({ ...j, personId: j.personId || null, slug: slugOf.get(j.personId || '') || null, partyId: partyOf.get(j.party)?.partyId || null, colour: partyOf.get(j.party)?.colour || null, ids: [`niassembly:${j.officialId}`] })),
    },
  });
  return {
    key: election.key, held: true, previous: previous.key, membershipOn: changes?.asOf || null, sitting: out.sitting,
    lost: out.lost.map((m) => ({ ...member(m), stoodIn: { contest: m.stoodIn, slug: m.stoodInSlug } })),
    notStanding: out.notStanding.map(member),
    unknown: out.unknown.map((contest) => ({ contest })), unsure: out.unsure,
  };
}
