/**
 * The party strength between elections on the Elections app's body and council pages (owner's yes of
 * 18 Dec 2026, w59-seats): the browser slice of data/elections/parties/party-strength.json, which
 * snapshots each page shows, each table's rows, title, notes and source, and each party's Browse page.
 * Pure: no network, no records build.
 *
 *   node --test tests/unit/elections-app-party-strength.test.mjs
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browserPartyStrength } from '@civgraph/registries/party-strength.mjs';
import { strengthParties, strengthSnapshots } from '../../site/pkg/registries/src/browser/party-strength-facts.mjs';
import { STRENGTH_TEXT, citationPlace, strengthOf, strengthSlugs, strengthTable } from '../../site/apps/elections/lib/party-strength.js';

const facts = JSON.parse(readFileSync(new URL('../../data/elections/parties/party-strength.json', import.meta.url), 'utf8'));
const en = new Set(Object.values(JSON.parse(readFileSync(new URL('../../site/assets/i18n/en.json', import.meta.url), 'utf8')).strings));
const byId = (/** @type {string} */ id) => {
  const s = strengthSnapshots.find((x) => x.id === id);
  assert.ok(s, id);
  return s;
};

test('the slice: every snapshot of the facts file, without the working, and the parties it names', () => {
  assert.equal(strengthSnapshots.length, facts.snapshots.length);
  assert.equal(strengthSnapshots.length, 81);
  // 527 facts: 516 rows of seats, and 11 that give the vacancies or the total.
  assert.equal(strengthSnapshots.reduce((n, s) => n + s.seats.length, 0), 516);
  for (const s of strengthSnapshots) {
    assert.ok(!('check' in s) && s.seats.every((r) => !('fact' in r)), s.id);
    assert.ok(s.citations.length > 0 && s.citations.every((c) => c.title), s.id);
    assert.equal(s.seats.reduce((n, r) => n + r.seats, 0) + (s.vacant || 0), s.total, s.id);
  }
  const named = new Set(strengthSnapshots.flatMap((s) => s.seats.map((r) => r.partyId).filter(Boolean)));
  assert.deepEqual(strengthParties.map((p) => p.id).sort(), [...named].sort());
  // The view itself, on a small document: the area's name from the jurisdictions, a corrupted alias left out.
  const view = browserPartyStrength(
    { schemaVersion: 1, description: '', snapshots: [{ id: 'b:northern-ireland:2002-12-31', body: 'b', area: 'northern-ireland', date: '2002-12-31', precision: 'day', total: 2,
      seats: [{ printedAs: 'UUP', kind: 'party', partyId: 'uup', seats: 2, fact: 'x#1' }], check: { against: ['wikipedia'], how: 'the same seats on the date' },
      citations: [{ kind: 'academic', title: 'An article', page: '3', url: 'https://doi.org/10.1/x', note: 'Table 1' }] }] },
    [{ id: 'uup', name: 'Ulster Unionist Party', shortName: 'UUP', aliases: ['UUP', { string: 'Shopkeeper, Ulster Unionist', corrupted: true }, { string: 'Official Unionist' }] }, { id: 'dup', name: 'DUP' }],
    [{ body: 'northern-ireland', name: 'Northern Ireland' }, { name: 'Ireland' }]);
  assert.deepEqual(view, {
    snapshots: [{ id: 'b:northern-ireland:2002-12-31', body: 'b', area: 'northern-ireland', areaName: 'Northern Ireland', date: '2002-12-31', precision: 'day', total: 2,
      seats: [{ printedAs: 'UUP', kind: 'party', partyId: 'uup', seats: 2 }], citations: [{ title: 'An article', page: '3', url: 'https://doi.org/10.1/x', note: 'Table 1' }] }],
    parties: [{ id: 'uup', name: 'Ulster Unionist Party', shortName: 'UUP', aliases: ['UUP', 'Official Unionist'] }],
  });
});

test('which snapshots a page shows: the body\'s own on its page, a council\'s on its control page (owner\'s decisions 2-4)', () => {
  const dail = strengthOf(strengthSnapshots, { body: 'dail-eireann' });
  assert.deepEqual(dail.map((s) => s.date), ['2003-09', '2009-12-31', '2010-12-31', '2013-12-31', '2017-12-31', '2020-12-31']);
  // Decision 3: no Dáil table of 2007 or 2008; decision 4: no Assembly table of 2005, no European Parliament of 2016 or 2017.
  assert.ok(!dail.some((s) => /^200[78]/.test(s.date)));
  assert.deepEqual(strengthOf(strengthSnapshots, { body: 'northern-ireland-assembly' }).map((s) => s.date.slice(0, 4)), ['2011', '2014', '2016']);
  assert.deepEqual(strengthOf(strengthSnapshots, { body: 'ireland-european' }).map((s) => s.date.slice(0, 4)), ['2013']);
  assert.deepEqual(strengthOf(strengthSnapshots, { body: 'seanad-eireann' }).map((s) => s.date.slice(0, 4)), ['2008', '2013', '2020']);
  const commons = strengthOf(strengthSnapshots, { body: 'house-of-commons-of-the-united-kingdom' });
  assert.equal(commons.length, 6);
  assert.ok(commons.every((s) => s.area === 'northern-ireland' && s.areaName === 'Northern Ireland'));
  // The councils' tables are on the councils' pages, not on the page of the body they are filed under.
  assert.deepEqual(strengthOf(strengthSnapshots, { body: 'local-government' }), []);
  assert.deepEqual(strengthOf(strengthSnapshots, { council: 'ni-1973-ards' }).map((s) => s.date), ['2002-12-31', '2005-12-31']);
  assert.deepEqual(strengthOf(strengthSnapshots, { council: 'ni-2014-mid-ulster' }).map((s) => s.date), ['2016-12-31', '2018-12-31']);
  assert.deepEqual(strengthOf(strengthSnapshots, { council: 'no-such-council' }), []);
  // Decision 2: the 2002 and 2005 council tables (300 facts) carry the note on their check; no other does.
  const noted = strengthSnapshots.filter((s) => s.note);
  assert.equal(noted.length, 50);
  assert.equal(noted.reduce((n, s) => n + s.seats.length, 0), 300);
  assert.ok(noted.every((s) => s.council?.startsWith('ni-1973-') && /^200[25]-12-31$/.test(s.date)));
  assert.equal(noted[0]?.note, 'Checked against Civgraph\'s own election results and by-elections only: no list of defections for this term was found.');
});

test('a table: parties by seats, then independents and others; vacancies, total, title, area, basis, source', () => {
  const slugOf = (/** @type {string | null | undefined} */ id) => (id === 'fianna-fail' ? 'fianna-fail' : null);
  const t2010 = strengthTable(byId('dail-eireann:2010-12-31'), slugOf);
  assert.equal(t2010.title, 'Party strength on 31 Dec 2010');
  assert.equal(t2010.vacant, 3);
  assert.equal(t2010.total, 166);
  assert.equal(t2010.basis, 'Fianna Fáil 74 includes the Ceann Comhairle and 3 TDs without the whip.');
  assert.equal(t2010.rows[0]?.label, 'Fianna Fáil');
  assert.equal(t2010.rows[0]?.href, '/browse/parties/fianna-fail');
  assert.equal(t2010.rows[1]?.href, null);
  const kinds = t2010.rows.map((r) => r.kind);
  assert.deepEqual(kinds, [...kinds].sort((a, b) => ['party', 'independents', 'others'].indexOf(a) - ['party', 'independents', 'others'].indexOf(b)));
  const partySeats = t2010.rows.filter((r) => r.kind === 'party').map((r) => r.seats);
  assert.deepEqual(partySeats, [...partySeats].sort((a, b) => b - a));
  // A month's table, and the printed order kept between parties of equal seats.
  const t2003 = strengthTable(byId('dail-eireann:2003-09'), slugOf);
  assert.equal(t2003.title, 'Party strength in Sep 2003');
  assert.equal(t2003.area, null);
  assert.equal(t2003.rows.at(-1)?.label, 'Others');
  // Ards 2005 prints Others (0) before the SDLP (1): the parties come first.
  assert.deepEqual(strengthTable(byId('local-government:ni-1973-ards:2005-12-31'), slugOf).rows.map((r) => r.label), ['DUP', 'UUP', 'Alliance', 'SDLP', 'Sinn Féin', 'Others']);
  const commons = strengthTable(byId('house-of-commons-of-the-united-kingdom:northern-ireland:2019-12-31'), slugOf);
  assert.equal(commons.area, 'The seats in Northern Ireland only.');
  assert.equal(citationPlace({ title: 'x', page: '26', note: 'Table 2.1' }), 'p. 26, Table 2.1');
  assert.equal(citationPlace({ title: 'x' }), '');
  assert.match(t2003.citations[0]?.url || '', /^https:\/\/doi\.org\//);
});

test('a party\'s Browse page: by its id where that is a page, else by its registry names and aliases', () => {
  const names = { 'fianna fail': 'fianna-fail', 'labour party ireland': 'irish-labour', 'green': 'green', 'dup': 'dup' };
  const slugOf = strengthSlugs(strengthParties, names);
  assert.equal(slugOf('fianna-fail'), 'fianna-fail');
  assert.equal(slugOf('labour-party-ireland'), 'irish-labour');
  assert.equal(slugOf('green-ie'), 'green');
  assert.equal(slugOf('dup'), 'dup');
  assert.equal(slugOf('sdlp'), null);
  assert.equal(slugOf(null), null);
  // Without the name list (the API not answering) nothing is linked.
  assert.equal(strengthSlugs(strengthParties, {})('fianna-fail'), null);
});

test('every word of the tables is keyed for translation (R10)', () => {
  for (const [k, v] of Object.entries(STRENGTH_TEXT)) assert.ok(en.has(v), `STRENGTH_TEXT.${k}: ${v}`);
});
