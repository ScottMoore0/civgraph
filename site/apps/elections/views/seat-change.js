/**
 * Seat change on the election and contest pages (Elections benchmark improvement 1, approved
 * 29 Nov 2026): the ± seats bar, the designation blocks, the seats that changed hands, and a
 * contest's shares against the previous election. The derivations are lib/seat-change.js (pure,
 * tested); this module writes HTML and reads what each part needs. Words: SEAT_CHANGE_TEXT
 * (data/i18n/strings/elections.txt).
 */
import { appFile, contestResult, electionBundle, electionDetail, electionSummary } from '../lib/api.js';
import { changeBars } from '../lib/charts.js';
import { countSheet } from '../lib/count.js';
import { esc, fmtDelta, fmtInt, fmtPct } from '../lib/format.js';
import { partyChip } from '../lib/party.js';
import { fill } from '../lib/stv.js';
import { CHART_TEXT, chartData } from '../lib/chart-data.js';
import { PAIR_MAPS, boundaryMapOf, foldArea, pairFor, wholeCountryVotes } from '../lib/notional.js';
import {
  SEAT_CHANGE_TEXT as T, changeSentence, comparedByName, designationBlocks, designationFor, notionalWinners, seatChangeBars, seatChanges, seatsByContest,
  shareChanges, votesByParty, wonRow,
} from '../lib/seat-change.js';
import { designations, sameNameComparison } from '../../../pkg/registries/src/browser/election-context-facts.mjs';

/**
 * @typedef {import('../lib/api.js').ElectionDetail} ElectionDetail
 * @typedef {import('../lib/api.js').SummaryRow} SummaryRow
 * @typedef {import('../lib/seat-change.js').PartyChangeRow} PartyChangeRow
 */

const deltaClass = (/** @type {number | null} */ v) => (v === null ? '' : (v > 0 ? 'cg-delta--positive' : v < 0 ? 'cg-delta--negative' : ''));

/**
 * The ± seats bar under the seat chart, with its table.
 * @param {PartyChangeRow[]} rows @param {{ title: string, file: string }} previous
 */
export function seatChangeFigure(rows, previous) {
  const bars = seatChangeBars(rows);
  if (!bars.length) return '';
  const title = fill(T.barTitle, { previous: previous.title });
  return `<figure class="cg-chart el-changechart" data-seat-change>${changeBars(bars, { title })}<figcaption>${esc(T.barCaption)}</figcaption>${chartData({
    id: 'seat-change', caption: title, file: `${previous.file}-seat-change`,
    columns: [{ label: CHART_TEXT.party }, { label: T.seatsChange, num: true, format: (v) => fmtDelta(Number(v)) }],
    rows: bars.map((b) => [b.label, b.value]),
  })}</figure>`;
}

/**
 * The designation blocks of a body whose members designate (none before the rules' first
 * election), with the change since the previous election under the same rules.
 * @param {ElectionDetail} detail @param {ElectionDetail | null} prevDetail
 */
export function designationHtml(detail, prevDetail) {
  const rules = designationFor(designations, detail.bodySlug, detail.date);
  if (!rules) return '';
  const prevRules = prevDetail ? designationFor(designations, prevDetail.bodySlug, prevDetail.date) : null;
  const parties = (detail.partySummary || []).map((p) => ({ party: p.party, partyId: p.partyId ?? null, seats: p.seats }));
  const previous = prevRules === rules && prevDetail ? (prevDetail.partySummary || []).map((p) => ({ party: p.party, partyId: p.partyId ?? null, seats: p.seats })) : null;
  const { blocks, unassigned } = designationBlocks(rules, parties, previous);
  const cites = rules.citations.map((c) => (c.url ? `<a href="${esc(c.url)}" rel="noopener">${esc(c.title)}</a>` : esc(c.title))).join('; ');
  return `<section aria-labelledby="el-designations" data-designations><h2 id="el-designations">${esc(T.designationHeading)}</h2>
    <p class="el-muted">${esc(T.designationLead)}</p>
    <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-designations">
      <caption class="el-sr">${esc(T.designationCaption)}</caption>
      <thead><tr><th scope="col">${esc(T.designationHeading)}</th><th scope="col" class="num">${esc(CHART_TEXT.seats)}</th>${previous ? `<th scope="col" class="num">±</th>` : ''}<th scope="col">${esc(CHART_TEXT.party)}</th></tr></thead>
      <tbody>${blocks.map((b) => `<tr data-block="${esc(b.id)}"><th scope="row">${esc(b.label)}</th><td class="num">${fmtInt(b.seats)}</td>${previous ? `<td class="num ${deltaClass(b.previous === null ? null : b.seats - b.previous)}">${b.previous === null ? '' : fmtDelta(b.seats - b.previous)}</td>` : ''}<td>${esc(b.parties.join(', '))}</td></tr>`).join('')}
      ${unassigned.length ? `<tr data-block="none"><th scope="row">${esc(T.designationNotKnown)}</th><td class="num">${fmtInt(unassigned.reduce((s, u) => s + u.seats, 0))}</td>${previous ? '<td></td>' : ''}<td>${esc(unassigned.map((u) => u.party).join(', '))}</td></tr>` : ''}</tbody>
    </table></div>
    <p class="el-muted el-basis">${esc(T.basis)}: ${esc(rules.basis)} ${cites}</p>
  </section>`;
}

/**
 * Why two elections on different boundaries are not compared: the boundaries changed at this
 * election, or the one before it was to another body (the 1996 Forum after the 1982 Assembly).
 * @param {ElectionDetail} detail @param {ElectionDetail} prevDetail @param {string} changed
 */
const boundariesText = (detail, prevDetail, changed) => (detail.bodySlug === prevDetail.bodySlug ? changed : fill(T.otherBody, { previous: prevDetail.title }));

/** The "seats changing hands" frame, filled by mountSeatChanges. */
export function seatChangesFrame() {
  return `<section aria-labelledby="el-hands" data-seat-hands hidden><h2 id="el-hands">${esc(T.handsHeading)}</h2><div class="el-hands-body" aria-live="polite"></div></section>`;
}

/**
 * A label -> party-name resolver from both elections' party summaries (a summary row names a party
 * by its label as printed; both elections' labels fold to the merged party).
 * @param {Array<ElectionDetail | null>} details
 */
export function partyResolver(details) {
  /** @type {Map<string, string>} */
  const of = new Map();
  for (const d of details) for (const p of d?.partySummary || []) for (const l of p.labels || []) if (!of.has(l)) of.set(l, p.party);
  return (/** @type {string} */ label) => of.get(label) || label;
}

/**
 * The votes by area and party of an election bundle's contests (the first preferences).
 * @param {{ results?: Array<Record<string, unknown>> }} bundle
 * @returns {Array<{ area: string, party: string, votes: number }>}
 */
export function bundleVotes(bundle) {
  return (bundle.results || []).flatMap((r) => (/** @type {Array<Record<string, unknown>>} */ (r['candidates'] || [])).map((c) => ({
    area: String(r['constituency'] || ''), party: String(c['partyName'] || c['party'] || ''), votes: Number(c['firstPrefs']) || 0,
  })));
}

/** A held pair's weights (site/apps/elections/notional/<pair>.json), once a page (lib/api.js appFile). @param {string} pair */
const pairWeights = (pair) => /** @type {Promise<{ weights: Record<string, Array<[string, string, number]>> }>} */ (appFile(`/apps/elections/notional/${pair}.json`));

/**
 * Fill "seats changing hands": against the previous general election on the same boundaries,
 * else its notional result where a held pair covers the change (one seat a contest), else (the
 * Dáil) the constituencies of the same name, labelled as such, else a note.
 * @param {HTMLElement} root
 * @param {{ detail: ElectionDetail, prevDetail: ElectionDetail, results: SummaryRow[], slugsByName: Map<string, string[]>, contestUrl: (slug: string) => string }} o
 * @param {{ signal: AbortSignal, stale: () => boolean }} ctx
 */
export async function mountSeatChanges(root, o, ctx) {
  const section = /** @type {HTMLElement | null} */ (root.querySelector('[data-seat-hands]'));
  const body = section?.querySelector('.el-hands-body');
  if (!section || !body || wholeCountryVotes(o.detail, o.prevDetail)) return;
  const party = partyResolver([o.detail, o.prevDetail]);
  const now = boundaryMapOf(o.detail);
  const then = boundaryMapOf(o.prevDetail);
  /** @type {{ previous: Map<string, Map<string, number>>, notional: boolean, names?: string[] } | null} */
  let basis = null;
  try {
    if (now && then && now === then) {
      const prev = await electionSummary(o.prevDetail.key);
      basis = { previous: seatsByContest(prev.results || []), notional: false };
    } else {
      const pair = pairFor([...PAIR_MAPS], then, now);
      const single = o.results.every((r) => (Number(r.seatsTotal) || 1) === 1);
      if (pair && single) {
        const [w, bundle] = await Promise.all([pairWeights(pair), electionBundle(o.prevDetail.key)]);
        const weights = w.weights['population'] || [];
        basis = { previous: notionalWinners(bundleVotes(/** @type {{ results?: Array<Record<string, unknown>> }} */ (bundle)), weights).seats, notional: true };
      } else if (now && then && comparedByName(o.detail, o.prevDetail, sameNameComparison)) {
        const prev = (await electionSummary(o.prevDetail.key)).results || [];
        basis = { previous: seatsByContest(prev), notional: false, names: prev.map((r) => r.constituency) };
      }
    }
  } catch {
    // A failed read shows nothing rather than a wrong reason.
    return;
  }
  if (ctx.stale()) return;
  section.hidden = false;
  const previous = o.prevDetail.title;
  if (!basis) { body.innerHTML = `<p class="el-muted">${esc(now && then ? boundariesText(o.detail, o.prevDetail, T.handsBoundaries) : T.handsUnknown)}</p>`; return; }
  const byName = Boolean(basis.names);
  const ch = seatChanges(o.results, basis.previous, party, basis.names);
  const names = new Map([...o.slugsByName].map(([n, s]) => [n, [...s]]));
  const list = ch.changes.map((c) => {
    const slug = names.get(c.name)?.shift();
    const name = slug ? `<a href="${esc(o.contestUrl(slug))}">${esc(c.name)}</a>` : esc(c.name);
    return `<li data-changed="${esc(c.name)}">${name}: ${byName ? `${esc(fill(c.seats === c.seatsBefore ? T.handsSameSeats : T.handsSeats, { before: c.seatsBefore, now: c.seats }))}. ` : ''}${esc(changeSentence(c, { fill, notional: basis?.notional }))}</li>`;
  }).join('');
  body.innerHTML = `<p class="el-muted">${esc(fill(byName ? T.handsLeadSameName : basis.notional ? T.handsLeadNotional : T.handsLead, { previous }))}${byName ? ` ${esc(fill(T.handsCompared, { n: ch.compared, total: ch.compared + ch.unmatched.length }))}` : ''}</p>`
    + (ch.changes.length ? `<ul class="el-hands">${list}</ul>` : `<p>${esc(fill(byName ? T.handsNoneSameName : T.handsNone, { previous }))}</p>`)
    + (ch.unmatched.length ? `<p class="el-muted">${esc(fill(T.handsUnmatched, { names: ch.unmatched.join(', ') }))}</p>` : '')
    + (ch.gone.length ? `<p class="el-muted">${esc(fill(T.handsGone, { previous, names: ch.gone.join(', ') }))}</p>` : '');
}

/**
 * "5 seats, where there were 4. Seats won: Fianna Fáil +1." for a constituency and the one of its
 * name before; '' where either election's winners are not recorded.
 * @param {import('../lib/seat-change.js').SummaryRow} now @param {import('../lib/seat-change.js').SummaryRow} before
 */
export function seatsSentence(now, before) {
  const count = (/** @type {import('../lib/seat-change.js').SummaryRow} */ r) => Object.values(r.seatsByParty || {}).reduce((/** @type {number} */ s, n) => s + Number(n), 0);
  const n = { now: count(now), before: count(before) };
  if (!n.now || !n.before) return '';
  const change = seatChanges([now], seatsByContest([before])).changes[0];
  return `${fill(n.now === n.before ? T.contestSeatsSame : T.contestSeatsChanged, n)} ${change ? fill(T.contestSeatsParties, { changes: changeSentence(change, { fill }) }) : T.contestSeatsNoChange}`;
}

/** The contest page's frame, filled by mountContestChange. */
export function contestChangeFrame() {
  return `<section aria-labelledby="el-change" data-contest-change hidden><h2 id="el-change">${esc(T.contestHeading)}</h2><div class="el-change-body" aria-live="polite"></div></section>`;
}

/**
 * Fill a contest's change since the previous general election: the same contest's shares on the
 * same boundaries, or the notional shares where a held pair covers the change (an estimate), or
 * (the Dáil) the constituency of the same name on its older boundaries, with its seats.
 * @param {HTMLElement} root
 * @param {{ detail: ElectionDetail, name: string, rows: Array<{ party: string, colour?: string, firstPrefs: number | null, elected?: boolean }>, stv: boolean }} o
 * @param {{ signal: AbortSignal, stale: () => boolean }} ctx
 */
export async function mountContestChange(root, o, ctx) {
  const section = /** @type {HTMLElement | null} */ (root.querySelector('[data-contest-change]'));
  const body = section?.querySelector('.el-change-body');
  if (!section || !body || !o.detail.previousKey || o.detail.kind === 'by-election') return;
  const now = votesByParty(o.rows);
  if (!now.size) return;
  /** @type {string} */
  let html = '';
  try {
    const prevDetail = await electionDetail(o.detail.previousKey);
    if (ctx.stale() || prevDetail.kind === 'by-election' || wholeCountryVotes(o.detail, prevDetail)) return;
    const previous = prevDetail.title;
    const mapNow = boundaryMapOf(o.detail);
    const mapThen = boundaryMapOf(prevDetail);
    /** @type {Map<string, { votes: number, colour?: string | undefined }> | null} */
    let before = null;
    let notional = false;
    /** The seats line of a comparison by name. */
    let seats = '';
    const pair = pairFor([...PAIR_MAPS], mapThen, mapNow);
    const byName = Boolean(mapNow && mapThen && mapNow !== mapThen && !pair && comparedByName(o.detail, prevDetail, sameNameComparison));
    if (mapNow && mapThen && (mapNow === mapThen || byName)) {
      const entry = (prevDetail.resultEntries || []).find((e) => (!e.resultKind || e.resultKind === 'constituency-result') && foldArea(e.resultName) === foldArea(o.name));
      const slug = entry ? String(entry.key || '').split('::')[1] : '';
      if (!slug) html = `<p class="el-muted">${esc(fill(T.contestNoPrevious, { previous }))}</p>`;
      else {
        const res = await contestResult(prevDetail.key, slug);
        const sheet = countSheet(/** @type {Array<Record<string, unknown>>} */ (res.candidates || []), { bodySlug: prevDetail.bodySlug, votingSystem: prevDetail.votingSystem, validPoll: res.constituency?.['validPoll'] });
        before = votesByParty(sheet.rows);
        if (byName) seats = seatsSentence(wonRow(o.name, o.rows), wonRow(o.name, sheet.rows));
      }
    } else {
      if (pair) {
        const [w, bundle] = await Promise.all([pairWeights(pair), electionBundle(prevDetail.key)]);
        const { votes } = notionalWinners(bundleVotes(/** @type {{ results?: Array<Record<string, unknown>> }} */ (bundle)), w.weights['population'] || []);
        const area = votes.get(foldArea(o.name));
        if (area) { before = new Map([...area].map(([p, v]) => [p, { votes: v }])); notional = true; }
      }
      if (!before) html = `<p class="el-muted">${esc(mapNow && mapThen ? boundariesText(o.detail, prevDetail, T.contestBoundaries) : T.contestUnknown)}</p>`;
    }
    if (before) {
      const rows = shareChanges(now, before);
      if (!rows.length) html = `<p class="el-muted">${esc(T.contestNoVotes)}</p>`;
      else {
        const colourOf = new Map([...now].map(([p, v]) => [p, v.colour || '']));
        html = `<p class="el-muted">${esc(fill(byName ? T.contestSameName : notional ? T.contestNotional : (o.stv ? T.contestLead : T.contestLeadVotes), { previous, name: o.name }))}</p>${seats ? `<p data-seats-by-name>${esc(seats)}</p>` : ''}
        <div class="cg-table-wrap"><table class="cg-table cg-table--compact el-share-change"${notional ? ' data-notional' : ''}>
          <thead><tr><th scope="col">${esc(T.party)}</th><th scope="col" class="num">${esc(T.share)}</th><th scope="col" class="num">${esc(T.previousShare)}</th><th scope="col" class="num">${esc(T.change)}</th></tr></thead>
          <tbody>${rows.map((r) => `<tr><th scope="row">${partyChip(r.party, colourOf.get(r.party) || r.colour)}</th><td class="num">${r.share === null ? '—' : fmtPct(r.share)}</td><td class="num">${r.previous === null ? '—' : fmtPct(r.previous)}</td><td class="num ${deltaClass(r.change)}">${fmtDelta(r.change, 1)}</td></tr>`).join('')}</tbody>
        </table></div>`;
      }
    }
  } catch { return; }
  if (ctx.stale()) return;
  body.innerHTML = html;
  section.hidden = false;
}
