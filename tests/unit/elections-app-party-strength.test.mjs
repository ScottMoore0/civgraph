/**
 * The party strength between elections on the Elections app's body and council pages (owner's yes of
 * 18 Dec 2026, w59-seats): the browser slice of data/elections/parties/party-strength.json, which
 * snapshots each page shows, each table's rows, title, notes and source, and each party's Browse page.
 * Pure: no network, no records build.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browserPartyStrength, sitePartyName } from '@civgraph/registries/party-strength.mjs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { strengthParties, strengthSnapshots } from '../../site/pkg/registries/src/browser/party-strength-facts.mjs';
import { STRENGTH_TEXT, citationPlace, strengthNames, strengthOf, strengthSlugs, strengthTable } from '../../site/apps/elections/lib/party-strength.js';
import { partyStrengthHtml } from '../../site/apps/elections/views/party-strength.js';
import { loadLanguageStrings } from '../../scripts/i18n/bundles.mjs';

const facts = JSON.parse(readFileSync(new URL('../../data/elections/parties/party-strength.json', import.meta.url), 'utf8'));
const registry = JSON.parse(readFileSync(new URL('../../data/elections/parties/party_registry.json', import.meta.url), 'utf8'));
// The site's party resolver: the one name every place a party is counted shows it by.
const site = createPartyResolver(loadRegistry('parties'));
const nameOf = strengthNames(strengthParties);
const en = new Set(Object.values(loadLanguageStrings('en').strings));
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
    [{ body: 'northern-ireland', name: 'Northern Ireland' }, { name: 'Ireland' }],
    { resolve: (label) => ({ id: label === 'Official Unionist' ? 'uup' : label }), nameOf: (id) => (id === 'uup' ? 'Ulster Unionists' : null) });
  assert.deepEqual(view, {
    snapshots: [{ id: 'b:northern-ireland:2002-12-31', body: 'b', area: 'northern-ireland', areaName: 'Northern Ireland', date: '2002-12-31', precision: 'day', total: 2,
      seats: [{ printedAs: 'UUP', kind: 'party', partyId: 'uup', seats: 2 }], citations: [{ title: 'An article', page: '3', url: 'https://doi.org/10.1/x', note: 'Table 1' }] }],
    parties: [{ id: 'uup', name: 'Ulster Unionist Party', siteName: 'Ulster Unionists', shortName: 'UUP', aliases: ['UUP', 'Official Unionist'] }],
  });
  // The site's name: the party's own, else by its registry names and aliases (labour-party-ireland is
  // Irish Labour on the site), else none; a party only the results have (WUAG) by its id.
  assert.equal(sitePartyName(site, 'fianna-fail', undefined), 'Fianna Fáil');
  assert.equal(sitePartyName(site, 'labour-party-ireland', registry.entities.find((/** @type {{ id: string }} */ e) => e.id === 'labour-party-ireland')), 'Irish Labour');
  assert.equal(sitePartyName(site, 'workers-and-unemployed-action-group', undefined), 'Workers and Unemployed Action Group');
  assert.equal(sitePartyName(site, 'no-such-party', { id: 'no-such-party', name: 'No Such Party' }), null);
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
  const t2010 = strengthTable(byId('dail-eireann:2010-12-31'), slugOf, nameOf);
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
  const t2003 = strengthTable(byId('dail-eireann:2003-09'), slugOf, nameOf);
  assert.equal(t2003.title, 'Party strength in Sep 2003');
  assert.equal(t2003.area, null);
  assert.equal(t2003.rows.at(-1)?.label, 'Others');
  // Ards 2005 prints Others (0) before the SDLP (1): the parties come first, by their registry names.
  const ards = strengthTable(byId('local-government:ni-1973-ards:2005-12-31'), slugOf, nameOf);
  assert.deepEqual(ards.rows.map((r) => r.label), ['Democratic Unionist Party', 'Ulster Unionist Party', 'Alliance Party of Northern Ireland', 'Social Democratic and Labour Party', 'Sinn Féin', 'Others']);
  assert.equal(ards.printed, 'The source prints “DUP” for Democratic Unionist Party; “UUP” for Ulster Unionist Party; “Alliance” for Alliance Party of Northern Ireland; “SDLP” for Social Democratic and Labour Party.');
  const commons = strengthTable(byId('house-of-commons-of-the-united-kingdom:northern-ireland:2019-12-31'), slugOf, nameOf);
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

// The groupings the tables print that the site has no party for: they keep the source's wording
// (and no link). Giving one a party on the site fails this test until the importer maps it.
/** @type {string[]} */
const UNREGISTERED = []; // the last, the Human Dignity Alliance, is a party since 20 Dec 2026
// Each party the tables name, by the name the site shows it by (the results, the council control
// tables, its Browse page): the owner's decision of 18 Dec 2026, Fianna Fáil with its accent.
const SITE_NAMES = {
  'alliance': 'Alliance Party of Northern Ireland', 'aontu': 'Aontú', 'dup': 'Democratic Unionist Party', 'fianna-fail': 'Fianna Fáil',
  'fine-gael': 'Fine Gael', 'green-ie': 'Green', 'green-party-ni': 'Green', 'human-dignity-alliance': 'Human Dignity Alliance', 'independents-4-change': 'Independents 4 Change',
  'labour-party-ireland': 'Irish Labour', 'ni21': 'NI21', 'pbp': 'People Before Profit', 'progressive-democrats': 'Progressive Democrats',
  'right-to-change': 'Right to Change', 'sdlp': 'Social Democratic and Labour Party', 'sinn-fein': 'Sinn Féin', 'social-democrats': 'Social Democrats',
  'socialist-party': 'Socialist Party', 'solidarity-pbp': 'Solidarity–People Before Profit', 'tuv': 'Traditional Unionist Voice', 'ukip': 'UKIP',
  'united-left': 'United Left',
  'uup': 'Ulster Unionist Party', 'workers-and-unemployed-action-group': 'Workers and Unemployed Action Group',
};

test('every party in the 81 tables is named as the site names it, never a source\'s spelling (owner, 18 Dec 2026)', () => {
  const slugOf = () => null;
  const tables = strengthSnapshots.map((s) => strengthTable(s, slugOf, nameOf));
  assert.equal(tables.length, 81);
  const entities = new Map(registry.entities.map((/** @type {{ id: string }} */ e) => [e.id, e]));
  assert.deepEqual(strengthParties.map((p) => p.id), Object.keys(SITE_NAMES));
  const unregistered = new Set();
  for (const t of tables) {
    for (const r of t.rows) {
      if (r.kind !== 'party') continue;
      if (r.partyId) {
        assert.equal(r.label, SITE_NAMES[/** @type {keyof typeof SITE_NAMES} */ (r.partyId)], `${t.id}: ${r.printedAs} shows as "${r.label}"`);
        assert.equal(r.label, sitePartyName(site, r.partyId, entities.get(r.partyId)), `${t.id}: ${r.partyId}`);
      } else {
        assert.equal(site.nameOf(site.resolve(r.label).id), null, `${t.id}: "${r.label}" is a party on the site but has no party id`);
        unregistered.add(r.label);
      }
    }
    // The source's own wording is kept in the note under the table, for each party it spells otherwise.
    const renamed = t.rows.filter((r) => r.label !== r.printedAs);
    assert.equal(t.printed !== null, renamed.length > 0, t.id);
    for (const r of renamed) assert.ok(t.printed?.includes(`“${r.printedAs}” for ${r.label}`), `${t.id}: ${r.printedAs}`);
  }
  assert.deepEqual([...unregistered].sort(), UNREGISTERED);
  // Drawn: each table's cells are those names (and Vacant), and none prints an unaccented
  // Fianna Fail; the source's wording is only in the note under the table.
  const html = partyStrengthHtml(tables);
  const drawn = [...html.matchAll(/<table[\s\S]*?<\/table>/g)].map((m) => m[0]);
  assert.equal(drawn.length, 81);
  const text = (/** @type {string} */ h) => h.replace(/<[^>]*>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
  drawn.forEach((table, i) => {
    const t = /** @type {import('../../site/apps/elections/lib/party-strength.js').StrengthTable} */ (tables[i]);
    const body = table.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] || '';
    const cells = [...body.matchAll(/<th scope="row">([\s\S]*?)<\/th>/g)].map((m) => text(m[1] || ''));
    assert.deepEqual(cells, [...t.rows.map((r) => r.label), ...(t.vacant ? [STRENGTH_TEXT.vacant] : [])], t.id);
    assert.doesNotMatch(text(table), /Fianna Fail\b/, t.id);
  });
  assert.match(html, /Fianna Fáil/);
  // Six tables (Dáil, Seanad, European Parliament) print Fianna Fail: each shows Fianna Fáil, with the source's spelling in the note.
  const ff = tables.filter((t) => t.rows.some((r) => r.printedAs === 'Fianna Fail'));
  assert.equal(ff.length, 6);
  for (const t of ff) assert.ok(t.rows.some((r) => r.label === 'Fianna Fáil') && t.printed?.includes('“Fianna Fail” for Fianna Fáil'), t.id);
  // The Workers and Unemployed Action Group, printed in full in 2013 and without "Group" in 2017: the site's party, linked.
  const wuag = tables.flatMap((t) => t.rows.filter((r) => r.partyId === 'workers-and-unemployed-action-group').map((r) => ({ t, r })));
  assert.deepEqual(wuag.map(({ t }) => t.id), ['dail-eireann:2013-12-31', 'dail-eireann:2017-12-31', 'seanad-eireann:2013-12-31']);
  assert.ok(wuag.every(({ r }) => r.label === 'Workers and Unemployed Action Group'));
  assert.match(wuag[1]?.t.printed || '', /“Workers and Unemployed Action” for Workers and Unemployed Action Group/);
  // The United Left of Joan Collins and Clare Daly (2013-15): the site's party of its 2014 local candidates, linked.
  const ul = tables.flatMap((t) => t.rows.filter((r) => r.printedAs === 'United Left').map((r) => ({ t, r })));
  assert.deepEqual(ul.map(({ t }) => t.id), ['dail-eireann:2013-12-31', 'seanad-eireann:2013-12-31']);
  assert.ok(ul.every(({ r }) => r.partyId === 'united-left' && r.label === 'United Left'));
  // The Human Dignity Alliance (one seat in the Seanad of 2020): in the registry since 20 Dec 2026, linked.
  const hda = tables.flatMap((t) => t.rows.filter((r) => r.printedAs === 'Human Dignity Alliance').map((r) => ({ t, r })));
  assert.deepEqual(hda.map(({ t, r }) => [t.id, r.partyId]), [['seanad-eireann:2020-12-31', 'human-dignity-alliance']]);
  assert.equal(strengthSlugs(strengthParties, { 'human dignity alliance': 'human-dignity-alliance' })('human-dignity-alliance'), 'human-dignity-alliance');
  assert.equal(strengthSlugs(strengthParties, { 'united left': 'united-left' })('united-left'), 'united-left');
  assert.equal(strengthSlugs(strengthParties, { 'workers and unemployed action group': 'workers-and-unemployed-action-group' })('workers-and-unemployed-action-group'), 'workers-and-unemployed-action-group');
});

test('every word of the tables is keyed for translation (R10)', () => {
  for (const [k, v] of Object.entries(STRENGTH_TEXT)) assert.ok(en.has(v), `STRENGTH_TEXT.${k}: ${v}`);
});
