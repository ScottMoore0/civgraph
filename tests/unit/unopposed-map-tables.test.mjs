// Unopposed returns in the map app's result tables (QA launch-readiness H4, 11 Nov 2026):
// packages/map/app/election-manager.js is bundled here with maplibre-gl stubbed out, and its
// table methods are called on a bare instance, as the pane calls them.
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function loadManager() {
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, 'packages/map/app/election-manager.js')],
    bundle: true, write: false, format: 'esm', platform: 'neutral', absWorkingDir: ROOT, logLevel: 'error',
    plugins: [{
      name: 'stub-maplibre',
      setup(build) {
        build.onResolve({ filter: /^maplibre-gl$/ }, () => ({ path: 'maplibre-gl', namespace: 'stub' }));
        build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {};', loader: 'js' }));
      },
    }],
  });
  const url = `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`;
  const { Test2ElectionManager } = await import(url);
  const manager = Object.create(Test2ElectionManager.prototype);
  Object.assign(manager, { app: {}, activeBundle: { results: [] }, activeEntry: {}, previousBundle: null, selectedResultKey: null });
  return manager;
}

const manager = await loadManager();
const textCells = (html) => [...html.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
const FALLS = [
  { name: 'Patrick B. Gregory', party: 'Nationalist Party', firstPrefs: null, finalVotes: null, elected: true, status: 'Elected unopposed' },
  { name: 'John P. Hayes', party: 'NI Labour', firstPrefs: null, finalVotes: null, elected: true, status: 'Elected unopposed' },
];

test('plurality contest with no poll: Unopposed, no share and no vote bars', () => {
  const html = manager.renderSingleSeatFptpResultsTable(FALLS, { constituency: 'Falls', seatsTotal: 2, votingSystem: 'block-vote', candidates: FALLS });
  const cells = textCells(html);
  assert.equal(cells.filter((c) => c === 'Unopposed').length, 2, cells.join('|'));
  assert.ok(cells.includes('Elected unopposed'));
  assert.doesNotMatch(html, /test2-fptp-vote-graphic/, 'no bar chart of zeros');
});

test('STV candidate table: an unopposed or automatically returned seat shows no 0 votes', () => {
  const candidates = [
    { name: 'CC', party: 'Ceann Comhairle', firstPrefs: null, elected: true, status: 'Elected (auto returned)', autoReturnedCeannComhairle: true },
    { name: 'A', party: 'FF', firstPrefs: 600, finalVotes: 600, elected: true, status: 'Elected' },
  ];
  const cells = textCells(manager.renderConstituencyCandidateTable(candidates, { constituency: 'Kildare South', validPoll: 600, votingSystem: 'stv', candidates }));
  assert.ok(cells.includes('Returned automatically'), cells.join('|'));
  assert.ok(cells.includes('600'));
  const unopposed = [{ name: 'U', party: 'SF', firstPrefs: 0, elected: true, status: 'Elected unopposed' }];
  const cellsU = textCells(manager.renderConstituencyCandidateTable(unopposed, { constituency: 'X', votingSystem: 'stv', candidates: unopposed }));
  assert.ok(cellsU.includes('Unopposed') && cellsU.includes('Elected unopposed') && !cellsU.includes('0'), cellsU.join('|'));
});

test('party table: an all-unopposed party shows dashes, and the table says unopposed seats add no votes', () => {
  const rows = [
    { party: 'UUP', stood: 2, seats: 1, votes: 6148, share: 75.45 },
    { party: 'Nationalist Party', stood: 2, seats: 2, votes: 0, share: null, unopposedSeats: 2 },
  ];
  const html = manager.renderMainParityPartyTable(rows, [], { ignoreMainLikeTotals: true, previousRows: [] });
  assert.match(html, /2 seats were returned unopposed\. Seats returned unopposed count as seats but add no votes/);
  const natRow = html.split('<tr>').find((part) => part.includes('Nationalist Party'));
  assert.ok(natRow && !/0\.00%/.test(natRow) && natRow.includes('–'), natRow);
  const uupRow = html.split('<tr>').find((part) => part.includes('UUP'));
  assert.match(uupRow, /6,148/);
});

// One rule for "unopposed" (Elections arch audit, owner-approved 11 Nov 2026): a contest without
// votes that was not returned unopposed has its votes missing, and says so.
test('plurality contest with missing votes: "Not recorded", never "Unopposed"', () => {
  const missing = [
    { name: 'A', party: 'UUP', firstPrefs: null, finalVotes: null, elected: true, status: 'Elected' },
    { name: 'B', party: 'Nationalist Party', firstPrefs: null, finalVotes: null, elected: false, status: 'Not elected' },
  ];
  const html = manager.renderSingleSeatFptpResultsTable(missing, { constituency: 'X', seatsTotal: 1, votingSystem: 'fptp', candidates: missing });
  const cells = textCells(html);
  assert.equal(cells.filter((c) => c === 'Not recorded').length, 2, cells.join('|'));
  assert.ok(!cells.includes('Unopposed') && !cells.includes('Elected unopposed'), cells.join('|'));
  assert.doesNotMatch(html, /test2-fptp-vote-graphic/, 'no bar chart of zeros');
});

test('NI councils view: a contest without printed votes is unopposed only with no more candidates than seats', async () => {
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, 'packages/map/app/ni-local-view.js')],
    bundle: true, write: false, format: 'esm', platform: 'neutral', absWorkingDir: ROOT, logLevel: 'error',
  });
  const { contestPoll } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`);
  const cand = (votes, elected) => ['N', 'P', '', votes, elected];
  assert.equal(contestPoll({ contested: true, seats: 1, cands: [cand(10, 1), cand(5, 0)] }), 'polled');
  assert.equal(contestPoll({ contested: false, seats: 2, cands: [cand(null, 1), cand(null, 1)] }), 'unopposed');
  assert.equal(contestPoll({ contested: false, seats: 2, cands: [cand(null, 1), cand(null, 1), cand(null, 0)] }), 'not-recorded');
});

test('the party table counts the candidates of a file without ids, and a winner only the candidate record names', () => {
  // The 1920 county council files leave Candidate_Id blank: the table was empty, "Winners not recorded".
  const row = (name, votes, status) => ({ Candidate_Id: '', candidateName: name, Count_Number: '1', Party_Name: '', Total_Votes: votes, Status: status });
  const candidate = (name, firstPrefs, elected) => ({ id: `${name}|`, name, party: 'No party recorded', firstPrefs, elected });
  const table = manager.buildMainStyleConstituencyPartyRows({
    countInfo: { Number_Of_Seats: '2', Valid_Poll: '900' },
    // The 2022 Assembly's count rows never call the last members elected; the candidate records do.
    countGroup: [row('Hugh Minford', 500, 'Elected'), row('John Adrain', 300, ''), row('Non transferable', 100, '')],
    candidates: [candidate('Hugh Minford', 500, true), candidate('John Adrain', 300, true)],
  });
  assert.deepEqual(table.rows.map((r) => [r.party, r.stood, r.seats, r.firstPrefs]), [['No label', 2, 2, 800]]);
});

test('a Seanad panel\'s party table gives votes, not the value of 1,000 each paper has', () => {
  const candidates = [{ id: '1', name: 'Tony Bromell', party: 'Fianna Fáil', firstPrefs: 113000, elected: true }];
  const table = manager.buildMainStyleConstituencyPartyRows.call(Object.assign(Object.create(manager), { activeBundle: { key: 'seanad-eireann__1988-12-19', results: [] } }), {
    votingSystem: 'stv-gregory', validPoll: 113000, countInfo: {}, candidates,
  }, candidates);
  assert.deepEqual([table.rows[0].firstPrefs, table.validPoll], [113, 113]);
});

test('a by-election is compared with its own area\'s contest last time, asked for by its place in that election', async () => {
  const before = { key: 'dail-eireann__2011-02-25', results: ['Carlow-Kilkenny', 'Dublin West', 'Wicklow'].map((constituency) => ({ constituency })) };
  const byElection = { key: 'dail-eireann__2011-10-27', isByElection: true, results: [{ constituency: 'Dublin West' }] };
  const asked = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => { asked.push(String(url)); return new Response('{}', { status: 404 }); };
  globalThis.location ??= new URL('https://civgraph.net/maps/');
  try {
    const kept = manager.previousBundleFor(byElection, before, byElection);
    assert.deepEqual(kept.results.map((row) => row.constituency), ['Dublin West']);
    await manager.ensureAnimationPayload(kept.results[0], kept);
  } finally { globalThis.fetch = original; }
  // Its place among the ones kept is 0, which is Carlow-Kilkenny's: every by-election's changes were counted from it.
  assert.deepEqual(asked.filter((url) => /[?&]constituency=/.test(url)), ['/_api/elections?key=dail-eireann__2011-02-25&constituency=1']);
});
