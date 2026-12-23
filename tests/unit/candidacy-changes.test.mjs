// Everyone whose record gains or loses a candidacy at a publish (scripts/publish/candidacy-changes.mjs;
// owner's rule of 23 Dec 2026), and publish.sh's use of it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { candidacyChanges, main, report, toCsv } from '../../scripts/publish/candidacy-changes.mjs';

const row = (person, election, contest, name, party = '') => ({ person, election, contest, name, party });
const side = (candidacies, { names = {}, merges = {} } = {}) => ({ candidacies, names: new Map(Object.entries(names)), merges: new Map(Object.entries(merges)) });
const short = (changes) => changes.map((c) => `${c.kind} ${c.person} ${c.contest}${c.other ? ` < ${c.other}` : ''}`);

const CAVAN = row('156572', 'ireland-local__1955-06-23', 'Ballyjamesduff', 'Patrick Reilly', 'Fianna Fáil');
const ERNE = row('106529', 'local-government__1985-05-15', 'Erne West', 'Patrick Reilly', 'Sinn Féin');

test('CC-01 the two Patrick Reillys: a candidacy that passes to another man is shown as moved, with both people', () => {
  const live = side([CAVAN, ERNE], { names: { 156572: 'Patrick Reilly', 106529: 'Patrick Reilly' } });
  const next = side([{ ...CAVAN, person: '106529' }, ERNE], { names: { 106529: 'Patrick Reilly' } });
  const out = candidacyChanges(live, next);
  assert.deepEqual(short(out), ['moved 106529 Ballyjamesduff < 156572']);
  assert.match(report(out)[1], /moved +106529 Patrick Reilly: Ballyjamesduff, ireland-local__1955-06-23 \(Fianna Fáil\) from 156572 Patrick Reilly/);
});

test('CC-02 a person merged whole, with a redirect, is joined, not moved', () => {
  const next = side([{ ...CAVAN, person: '106529' }, ERNE], { merges: { 156572: '106529' } });
  assert.deepEqual(short(candidacyChanges(side([CAVAN, ERNE]), next)), ['joined 106529 Ballyjamesduff < 156572']);
});

test('CC-03 a new row is gained by a person on the site and new for one who is not; a row that goes is lost', () => {
  const byElection = row('1', 'council__1964-08-04', 'Derrysteaton', 'A. Smith');
  const stranger = row('2', 'council__1964-08-04', 'Derrysteaton', 'B. Jones');
  const old = row('1', 'council__1964-06-03', 'Derrysteaton', 'A. Smith');
  const gone = row('1', 'council__1961-06-03', 'Derrysteaton', 'A. Smith');
  assert.deepEqual(short(candidacyChanges(side([old, gone]), side([old, byElection, stranger]))), ['lost 1 Derrysteaton', 'gained 1 Derrysteaton', 'new 2 Derrysteaton']);
});

test('CC-04 a corrected name and a renamed contest are no change', () => {
  const a = row('1', 'e__1', 'Boa', 'P. W. Hart');
  assert.deepEqual(candidacyChanges(side([a]), side([{ ...a, name: 'F. W. Hart' }])), []);
  assert.deepEqual(candidacyChanges(side([a]), side([{ ...a, contest: 'Boa Island' }])), []);
});

test('CC-05 two people of one name who change places in one election are both shown', () => {
  const x = row('1', 'e__1', 'Cavan', 'John Smith');
  const y = row('2', 'e__1', 'Galway', 'John Smith');
  assert.deepEqual(short(candidacyChanges(side([x, y]), side([{ ...x, person: '2' }, { ...y, person: '1' }]))), ['moved 1 Galway < 2', 'moved 2 Cavan < 1']);
});

test('CC-06 a row whose name was corrected as it changed hands is still traced to the person who held it', () => {
  const x = row('1', 'e__1', 'Boa', 'P. W. Hart');
  assert.deepEqual(short(candidacyChanges(side([x]), side([{ ...x, person: '9', name: 'F. W. Hart' }]))), ['moved 9 Boa < 1']);
});

test('CC-07 the list is CSV with one line a candidacy, and no copy of the live records is said, not failed', () => {
  assert.equal(toCsv([{ kind: 'lost', person: '1', personName: 'A "B", C', other: '', otherName: '', election: 'e', contest: 'c', name: 'n', party: '' }]).split('\n')[1], 'lost,1,"A ""B"", C",,,e,c,n,');
  const said = [];
  assert.equal(main(['--live', 'no-such-file.sqlite'], (l) => said.push(l)), 0);
  assert.match(said[0], /SKIPPED: no copy of the live records/);
});

test('CC-08 publish.sh writes the list on the dry run and the real one, after the build and before the load, and stops without it', () => {
  const sh = readFileSync(new URL('../../scripts/publish/publish.sh', import.meta.url), 'utf8');
  const at = sh.indexOf('node scripts/publish/candidacy-changes.mjs --out');
  assert.ok(at > sh.indexOf('npm run -s records:build') && at < sh.indexOf('stage to built') && at < sh.indexOf('records:deploy -- --remote'));
  assert.match(sh.slice(at, at + 900), /ABORT: no list of the people[\s\S]*aborted aborted-before-load; exit 1/);
});
