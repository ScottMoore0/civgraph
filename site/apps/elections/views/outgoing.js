/**
 * "Sitting members who lost or did not stand" on a general election's page (owner's approval C15,
 * 7 Dec 2026). Which elections have it, and the words: lib/outgoing.js.
 */
import { electionOutgoing } from '../lib/api.js';
import { fill } from '../lib/chart-data.js';
import { appUrl, esc, fmtDate, fmtInt } from '../lib/format.js';
import { OUTGOING_TEXT as T, outgoingFor } from '../lib/outgoing.js';
import { partyChip } from '../lib/party.js';
import { personAppUrl } from '../lib/place-urls.js';
import { spellByeElection } from '../../../pkg/core/src/bye-election.mjs';
import { sittingMembers } from '../../../pkg/registries/src/browser/election-context-facts.mjs';

/**
 * @typedef {import('../lib/api.js').ElectionDetail} ElectionDetail
 * @typedef {import('../lib/api.js').OutgoingAnswer} OutgoingAnswer
 * @typedef {OutgoingAnswer['notStanding'][number] & { stoodIn?: { contest: string, slug: string } }} OutgoingMember
 */

/** The section's frame, filled by mountOutgoing; one line where the lists cannot be given; else ''. @param {ElectionDetail} detail */
export function outgoingFrame(detail) {
  const what = outgoingFor(detail, sittingMembers);
  if (!what) return '';
  return `<section aria-labelledby="el-outgoing" data-outgoing><h2 id="el-outgoing">${esc(T.heading)}</h2>`
    + ('why' in what ? `<p class="el-muted">${esc(what.why)}</p>` : '<div class="el-outgoing-body" aria-live="polite"></div>') + '</section>';
}

/** One member: the name, the party, the seat, and what else is on record. @param {string} key @param {OutgoingMember} m */
function memberHtml(key, m) {
  const url = personAppUrl(m);
  const at = m.stoodIn;
  const seat = !at ? esc(m.contest)
    : `<a href="${esc(appUrl.contest(key, at.slug))}">${esc(at.contest)}</a>`;
  const more = [
    at && at.contest !== m.contest ? fill(T.stoodIn, { seat: m.contest, contest: at.contest }) : '',
    m.byElection ? fill(spellByeElection(T.byElection, key), { date: fmtDate(m.byElection) }) : '',
    m.replacement ? T.replacement : '',
  ].filter(Boolean).join('; ');
  return `<li>${url ? `<a href="${esc(url)}">${esc(m.name)}</a>` : esc(m.name)} ${partyChip(m.party || '', m.colour, m.partyId)}, ${seat}${more ? ` <span class="el-muted">(${esc(more)})</span>` : ''}</li>`;
}

/**
 * Read the members and write the two lists.
 * @param {HTMLElement} root @param {ElectionDetail} detail @param {import('../app.js').ViewContext} ctx
 */
export async function mountOutgoing(root, detail, ctx) {
  const section = /** @type {HTMLElement | null} */ (root.querySelector('[data-outgoing]'));
  const body = section?.querySelector('.el-outgoing-body');
  const what = outgoingFor(detail, sittingMembers);
  if (!section || !body || !what || 'why' in what) return;
  const data = await electionOutgoing(detail.key).catch(() => null);
  if (ctx.stale()) return;
  if (!data) { body.innerHTML = `<p class="el-muted">${esc(T.failed)}</p>`; return; }
  if (!data.held) { section.hidden = true; return; }
  const list = (/** @type {string} */ id, /** @type {string} */ title, /** @type {string} */ none, /** @type {OutgoingMember[]} */ members) => `<h3 id="el-outgoing-${id}">${esc(fill(title, { n: fmtInt(members.length) }))}</h3>`
    + (members.length ? `<ul class="el-outgoing" aria-labelledby="el-outgoing-${id}" data-outgoing-list="${id}">${members.map((m) => memberHtml(detail.key, m)).join('')}</ul>` : none && `<p>${esc(none)}</p>`);
  // "Every sitting member stood" is said only where every seat is followed.
  const whole = !data.unknown.length && !data.unsure.length;
  const notes = [
    T.meaning, ...what.notes.map((note) => spellByeElection(note, detail.key)),
    data.unknown.length ? fill(T.unknown, { names: data.unknown.map((u) => u.contest).join(', ') }) : '',
    data.unsure.length ? fill(T.unsure, { names: data.unsure.join(', ') }) : '',
  ].filter(Boolean);
  body.innerHTML = `<p class="el-muted">${esc(fill(spellByeElection(data.membershipOn ? T.leadOfficial : T.lead, detail.key), { date: fmtDate(String(data.previous || '').split('__')[1]), on: fmtDate(data.membershipOn || '') }))}</p>`
    + list('lost', T.lost, whole ? T.lostNone : '', data.lost) + list('not-standing', T.notStanding, whole ? T.notStandingNone : '', data.notStanding)
    + notes.map((n) => `<p class="el-muted">${esc(n)}</p>`).join('');
}
