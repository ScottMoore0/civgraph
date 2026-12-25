// Which citation each figure of a contest came from: the statement's rules
// (packages/core/src/figure-sources.mjs), what an older record proves (scripts/lib/figure-claims.mjs),
// and the count of contests without one, which may only fall (scripts/check/rules/figure-sources.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FIGURES, contestStatementErrors, figuresHeld, operationFigures, ownCitations, statementErrors, statementOf } from '@civgraph/core/figure-sources.mjs';
import { BASELINE, grown, lowered, withoutEveryFigure } from '../../scripts/check/rules/figure-sources.mjs';
import { citationAt, countClaims, fileClaims, fixClaims, overlayClaims } from '../../scripts/lib/figure-claims.mjs';

const ROOT = new URL('../../', import.meta.url);
const GAZETTE = { title: 'Belfast Gazette, 5 January 1923, p. 9' };
const WHIG = { title: 'Northern Whig, 6 January 1923, p. 5', publisher: 'Northern Whig' };
const ROWS = [
  { candidateName: 'Ann Moore', Party_Name: 'Unionist', Total_Votes: '210', Count_Number: '1', Status: 'Elected' },
  { candidateName: 'John Bell', Party_Name: 'Labour', Total_Votes: '180', Count_Number: '1', Status: 'Not elected' },
];
const contest = (extra = {}) => ({ Constituency: { countInfo: { Total_Electorate: '900', Valid_Poll: '390', Number_Of_Seats: '1', Quota: '' }, countGroup: ROWS }, source: GAZETTE, sources: [WHIG], ...extra });
const HELD = ['electorate', 'validPoll', 'candidates', 'party', 'votes', 'elected'];
const none = { walker1801: null, reviewedVotes: new Set() };

test('the figures a contest holds, from either shape of file, and from a referendum', () => {
  assert.deepEqual([...figuresHeld(contest())].sort(), [...HELD, 'seats'].sort());
  assert.deepEqual([...figuresHeld({ meta: { quota: 12 }, candidates: [{ name: 'A B', first_pref: 5, counts: [5, 7] }] })].sort(), ['candidates', 'counts', 'quota', 'votes']);
  assert.deepEqual([...figuresHeld({ yes: 10, no: 4, outcome: 'approved' })].sort(), ['elected', 'votes']);
  assert.deepEqual([...figuresHeld(null)], []);
});

test('a file counts its own citations: source, sources, then the address it was imported from', () => {
  assert.deepEqual(ownCitations(contest({ sources: [GAZETTE, WHIG], source_url: 'https://example.org/1' })).map((s) => s.title ?? s.url), [GAZETTE.title, WHIG.title, 'https://example.org/1']);
});

test('a contest that says where its figures came from is accepted', () => {
  for (const figureSources of [{ all: 1 }, { all: 1, electorate: 2 }, { all: 1, 'party@Ann Moore': 2 }, Object.fromEntries(HELD.map((f) => [f, 2]))]) {
    assert.deepEqual(contestStatementErrors(contest({ figureSources })), [], JSON.stringify(figureSources));
  }
});

test('every forbidden statement is refused, and the message says why', () => {
  const refused = [
    [undefined, /does not say which source each figure came from: add "figureSources": \{ "all": 1 \}, with the figures taken from the other 1 named/],
    [[1], /is not an object of figure to citation/],
    [{ all: 3 }, /says all is from citation 3, but there are 2 citations, counted from 1/],
    [{ all: 0 }, /citation 0/],
    [{ all: '1' }, /citation "1"/],
    [{ all: 1.5 }, /citation 1\.5/],
    [{ all: 1, turnout: 2 }, /names "turnout", which is not a figure/],
    [{ all: 1, 'electorate@Ann Moore': 2 }, /the electorate belongs to the contest, not to a candidate/],
    [{ all: 1, 'party@Nobody': 2 }, /no candidate here has that name/],
    [{ electorate: 1 }, /does not say where the valid poll, who stood, the candidates' parties, the votes, who was elected, or the outcome came from/],
  ];
  for (const [figureSources, message] of refused) assert.match(contestStatementErrors(contest({ figureSources })).join('\n'), message, JSON.stringify(figureSources));
  assert.match(contestStatementErrors({ candidates: [] }).join(), /names no source/);
  assert.match(statementErrors({ electorate: 1 }, { citations: 1, held: ['electorate', 'party@Ann Moore'] }).join(), /the candidates' parties \(Ann Moore\)/);
});

test('a later layer wins; one that names no source takes away what was known; a fill only fills', () => {
  const all = { figures: ['all'], citation: 1 };
  assert.deepEqual(statementOf([all], HELD), { all: 1 });
  assert.deepEqual(statementOf([all, { figures: ['electorate'], citation: 2 }], HELD), { all: 1, electorate: 2 });
  assert.deepEqual(statementOf([all, { figures: ['party@Ann Moore'], citation: 2 }], HELD), { all: 1, 'party@Ann Moore': 2 });
  assert.deepEqual(statementOf([{ figures: ['electorate'], citation: 3 }, { figures: ['electorate'], citation: 2, fill: true }], HELD), { electorate: 3 });
  assert.equal(statementOf([], HELD), null);
  const lost = statementOf([all, { figures: ['votes'], citation: null }], HELD);
  assert.equal(lost?.['all'], undefined);
  assert.equal(lost?.['votes'], undefined);
  assert.equal(lost?.['electorate'], 1);
  assert.equal('all' in (statementOf([all, { figures: ['votes@Ann Moore'], citation: null }], HELD) ?? {}), false, 'one unknown vote leaves the votes unproved');
});

test('`all` is said only when every figure is known, and says nothing of the seats', () => {
  assert.deepEqual(statementOf(HELD.map((f) => ({ figures: [f], citation: f === 'electorate' ? 2 : 1 })), HELD), { all: 1, electorate: 2 });
  assert.deepEqual(statementOf([{ figures: ['all'], citation: 1 }], [...HELD, 'seats']), { all: 1 });
  assert.deepEqual(statementOf([{ figures: ['all', 'seats'], citation: 1 }], HELD), { all: 1, seats: 1 });
});

test('an older file proves only what it says: one source, and what was read from it', () => {
  const file = (check, extra = {}) => fileClaims(contest({ sources: [], source: { ...GAZETTE, check }, ...extra }), none);
  assert.equal(file('every figure read from the page image').why, 'one source');
  assert.deepEqual(file('names and votes read from the page').claims[1], { figures: ['party'], from: null }, 'no label was read');
  for (const [unproved, why] of [
    [file(''), /does not say what was read/],
    [file('votes and labels from the page; full names from the Northern Whig'), /name another source/],
    [file('votes and labels as printed on 9 January'), /name another source/],
    [file('every first preference agrees with the figures filed here'), /read against figures already held/],
    [fileClaims(contest({ source: { ...GAZETTE, check: 'every figure read' } }), none), /several sources/],
    [fileClaims({ source_url: 'https://example.org/1', candidates: ROWS }, none), /only an address/],
    [fileClaims({ candidates: ROWS }, none), /names no source/],
  ]) {
    assert.deepEqual(unproved.claims, []);
    assert.match(unproved.why, why);
  }
});

test('a correction with one source proves what it sets; one with several only what it quotes', () => {
  const same = (a, b) => a === b;
  const fix = (extra) => ({ sourceFile: 'data/elections-source/data/elections/x/1923-01-05/a.json', source: GAZETTE, operations: [{ op: 'set', path: 'Constituency.countInfo.Valid_Poll', value: '391' }], ...extra });
  assert.deepEqual(fixClaims(fix({}), {}, same).rows, [{ figures: ['validPoll'], from: GAZETTE }]);
  assert.deepEqual(fixClaims(fix({ reason: 'The Northern Whig prints 391.' }), {}, same).rows, [{ figures: ['validPoll'], from: null }]);
  assert.deepEqual(fixClaims(fix({ additionalSources: [WHIG] }), {}, same).rows, [{ figures: ['validPoll'], from: null }], 'neither source is quoted');
  const quoted = { title: 'Notice of result (valid poll 391)' };
  assert.deepEqual(fixClaims(fix({ additionalSources: [quoted] }), {}, same).rows.at(-1), { figures: ['validPoll'], from: quoted });
  assert.deepEqual(fixClaims(fix({ additionalSources: [WHIG], figureSources: { all: 2 } }), {}, same).rows.at(-1), { figures: ['all'], from: WHIG });
  assert.deepEqual(fixClaims(fix({ operations: [{ op: 'candidateById', candidateId: '7', set: { Party_Name: 'Labour' } }] }), {}, same).rows, [{ figures: ['party'], from: null }], 'an id does not say whose party it is');
});

test('the figures each operation of a correction sets', () => {
  assert.deepEqual(operationFigures({ op: 'set', path: 'meta.electorate' }), ['electorate']);
  assert.deepEqual(operationFigures({ op: 'set', path: 'dateNote' }), []);
  assert.deepEqual(operationFigures({ op: 'candidate', name: 'Ann Moore', set: { Party_Name: 'Labour', Party_Colour: '#f00' } }), ['party@Ann Moore']);
  assert.deepEqual(operationFigures({ op: 'candidateById', candidateId: '1', set: { Candidate_Id: '2' } }), []);
  assert.deepEqual(operationFigures({ op: 'addCandidate', row: { name: 'C D', first_pref: 5, party: '' } }), ['candidates@C D', 'votes@C D']);
  assert.deepEqual(operationFigures({ op: 'replaceCandidates', candidates: [{ name: 'C D', first_pref: 5 }] }).sort(), ['candidates', 'votes']);
});

test('overlays: an applied figure replaces, a fill fills, a held one is not used; a count file names its page', () => {
  const claims = overlayClaims((name) => ({
    'walker-electorate-review.json': { records: [{ sourceFile: 'a.json', status: 'applied', source: WHIG }, { sourceFile: 'b.json', status: 'held', source: WHIG }] },
    'dail-electorates-1948-89.json': { records: [{ sourceFile: 'c.json', status: 'fill', volume: 'v' }, { sourceFile: 'd.json', status: 'kept', volume: 'v', totalPoll: 5, spoilt: 1 }] },
  })[name] ?? null, () => GAZETTE);
  assert.deepEqual(Object.fromEntries(claims), { 'a.json': [{ figures: ['electorate'], from: WHIG }], 'c.json': [{ figures: ['electorate'], from: GAZETTE, fill: true }] });
  assert.deepEqual(countClaims({ numCounts: 1, candidates: [{}] }), [], 'one count is not laid over the contest');
  assert.deepEqual(countClaims({ numCounts: 3, candidates: [{ electedAt: 2 }], meta: { quota: 5 }, pageTitle: 'P', pageUrl: 'u', source: 'S' })[0].figures, ['votes', 'counts', 'elected', 'quota']);
});

test('a citation is found by its address, then its title, then its book', () => {
  const sources = [{ title: 'A', url: 'https://x.ie/book.pdf#page=3' }, { title: 'B', url: null }, { title: 'A', url: 'https://x.ie/other' }];
  assert.equal(citationAt(sources, { title: 'A', url: 'https://x.ie/other' }), 3);
  assert.equal(citationAt(sources, { title: 'B' }), 2);
  assert.equal(citationAt(sources, { title: 'Z', url: 'https://x.ie/book.pdf' }), 1);
  assert.equal(citationAt(sources, { title: 'Z' }), null);
  assert.equal(citationAt(sources, null), null);
});

test('the count of contests without a statement may fall and never rise', () => {
  const now = withoutEveryFigure([{ body: 'a', figures: { all: 1 } }, { body: 'a', figures: { electorate: 1 } }, { body: 'b' }]);
  assert.deepEqual(now, { a: 1, b: 1 });
  assert.deepEqual(grown({ a: 1, b: 1 }, now), []);
  assert.deepEqual(grown({ a: 1 }, now), [{ body: 'b', now: 1, was: 0 }], 'a new body may not join');
  assert.deepEqual(grown({ a: 0, b: 2 }, now), [{ body: 'a', now: 1, was: 0 }]);
  assert.deepEqual(lowered({ a: 3, b: 1, c: 2 }, now), { a: 1, b: 1 });
  assert.deepEqual(lowered({ a: 0 }, now), {}, 'writing the baseline never raises it');
});

test('the committed baseline is no higher than the one on main', (t) => {
  const baseline = JSON.parse(readFileSync(new URL(BASELINE, ROOT), 'utf8')).without;
  assert.ok(Object.values(baseline).every((n) => Number.isInteger(n) && n > 0));
  for (const ref of ['main', 'origin/main']) {
    let committed;
    try { committed = JSON.parse(execFileSync('git', ['show', `${ref}:${BASELINE}`], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).without; } catch { continue; }
    assert.deepEqual(grown(committed, baseline), [], `${BASELINE} rose against ${ref}: say the new contests' sources in their files`);
    return;
  }
  t.diagnostic(`no committed ${BASELINE} on main: nothing to compare with yet`);
});

test('the published schema names exactly the figures there are', () => {
  const schema = JSON.parse(readFileSync(new URL('data/database/election-provenance.schema.json', ROOT), 'utf8'));
  const pattern = new RegExp(schema.definitions.contest.properties.figures.propertyNames.pattern);
  for (const f of ['all', ...Object.keys(FIGURES), 'party@Ann Moore']) assert.match(f, pattern);
  for (const f of ['turnout', 'all@Ann Moore', 'electorate@Ann Moore', 'party@']) assert.doesNotMatch(f, pattern);
});
