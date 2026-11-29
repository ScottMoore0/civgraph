/**
 * A member's vote in a parliamentary division, and the division's totals, in the words of the
 * chamber that recorded them (the votes tree of scripts/build/build_browse_votes.py, D1 divisions
 * and division_votes). The votes are stored as aye, no or abstain whatever the chamber; the Houses
 * of the Oireachtas record their lobbies in Irish (Tá, Níl, Staon), the Westminster and Northern
 * Ireland chambers in English (Aye, No; the Assembly also Abstained). A teller is marked as such.
 *
 * The person page's latest votes and a person's votes page (/browse/persons/<slug>/votes) read
 * the words through here. Pure.
 */

/** @typedef {'aye' | 'no' | 'abstain'} DivisionLobby  a vote as the votes tree stores it */

/** The bodies of the votes tree whose records give the lobbies in Irish: the Dáil and the Seanad. */
export const IRISH_LOBBY_BODIES = Object.freeze(['dail', 'seanad']);

/** A member's vote, by lobby, as the Oireachtas records it. */
const IRISH_VOTE = Object.freeze(/** @type {Record<DivisionLobby, string>} */ ({ aye: 'Tá', no: 'Níl', abstain: 'Staon' }));
/** A member's vote, by lobby, in English (and the gloss of the Irish word). */
const ENGLISH_VOTE = Object.freeze(/** @type {Record<DivisionLobby, string>} */ ({ aye: 'Aye', no: 'No', abstain: 'Abstained' }));
/** A division's totals, by lobby, in English. */
const ENGLISH_TOTAL = Object.freeze(/** @type {Record<DivisionLobby, string>} */ ({ aye: 'Ayes', no: 'Noes', abstain: 'Abstained' }));
const LOBBIES = /** @type {readonly DivisionLobby[]} */ (Object.freeze(['aye', 'no', 'abstain']));

/** @param {unknown} v @returns {v is DivisionLobby} */
const isLobby = (v) => typeof v === 'string' && /** @type {readonly string[]} */ (LOBBIES).includes(v);

/** @param {unknown} body */
export const recordsLobbiesInIrish = (body) => typeof body === 'string' && IRISH_LOBBY_BODIES.includes(body);

/**
 * A member's vote as the chamber words it.
 *   word     the vote as recorded ("Tá", "Aye"), or "Teller" for a teller whose lobby is not given;
 *   lang     'ga' where the word is Irish, else '';
 *   english  the English gloss of an Irish word ("Aye"), else '';
 *   teller   whether the member told the division.
 * An unknown vote is passed through as it was stored.
 * @param {unknown} body   the division's body (dail, seanad, commons, niassembly, stormont)
 * @param {unknown} vote   aye | no | abstain, or '' (a teller whose lobby is not recorded)
 * @param {unknown} [teller]
 * @returns {{ word: string, lang: '' | 'ga', english: string, teller: boolean }}
 */
export function divisionVoteText(body, vote, teller = false) {
  const told = teller === true || teller === 1 || teller === '1';
  if (!isLobby(vote)) {
    const raw = vote === null || vote === undefined ? '' : String(vote).trim();
    return { word: raw || (told ? 'Teller' : ''), lang: '', english: '', teller: told };
  }
  if (recordsLobbiesInIrish(body)) return { word: IRISH_VOTE[vote], lang: 'ga', english: ENGLISH_VOTE[vote], teller: told };
  return { word: ENGLISH_VOTE[vote], lang: '', english: '', teller: told };
}

/**
 * A division's totals as the chamber words them: [label, count] for the ayes, the noes and, where
 * any member abstained, the abstentions. Counts the record does not give are left out.
 * @param {unknown} body
 * @param {{ ayes?: unknown, noes?: unknown, abstain?: unknown }} totals  the division record's (strings as stored, or numbers)
 * @returns {{ label: string, lang: '' | 'ga', count: number }[]}
 */
export function divisionTotals(body, totals) {
  const irish = recordsLobbiesInIrish(body);
  /** @type {Record<DivisionLobby, unknown>} */
  const given = { aye: totals?.ayes, no: totals?.noes, abstain: totals?.abstain };
  /** @type {{ label: string, lang: '' | 'ga', count: number }[]} */
  const out = [];
  for (const lobby of LOBBIES) {
    const raw = given[lobby];
    if (raw === null || raw === undefined || String(raw).trim() === '') continue;
    const count = Number(raw);
    if (!Number.isFinite(count) || (lobby === 'abstain' && count <= 0)) continue;
    out.push({ label: irish ? IRISH_VOTE[lobby] : ENGLISH_TOTAL[lobby], lang: irish ? 'ga' : '', count });
  }
  return out;
}

/** Lead-ins the records give in place of a question ("Question put:", "The Dáil divided: Tá,"), trailing punctuation removed. */
const LEAD_IN = Object.freeze([/^(?:question|amendment|motion)(?: \p{L}+)? put$/iu, /^the [\p{L} ]+ divided(?:: *tá)?$/iu]);

/**
 * The question put, as recorded, where it says more than the division's title: '' when it is
 * blank, only a lead-in ("Question put:", "The Dáil divided: Tá,"), or the title again.
 * @param {unknown} title
 * @param {unknown} question
 */
export function divisionQuestionText(title, question) {
  const q = String(question ?? '').replace(/\s+/g, ' ').trim();
  const bare = q.replace(/[\s:;,.—–-]+$/u, '').trim();
  if (!bare || LEAD_IN.some((pattern) => pattern.test(bare))) return '';
  const t = String(title ?? '').replace(/\s+/g, ' ').trim();
  return bare.toLowerCase() === t.replace(/[\s:;,.—–-]+$/u, '').toLowerCase() ? '' : q;
}
