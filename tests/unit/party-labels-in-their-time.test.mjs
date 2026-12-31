/**
 * A label is counted under a party that existed when it was printed (w82-missing-elections, 29 Dec 2026).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyColours, createPartyResolver } from '@civgraph/registries/party-resolver.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const registry = /** @type {any} */ (loadRegistry('parties'));
const resolver = createPartyResolver(registry);
const colourOf = createPartyColours(registry);
const council = (/** @type {string} */ date) => ({ body: 'local-government', bodyGroup: null, date });

test('United Unionist at the council elections of 1973 is a label of its own, not the coalition of 1998', () => {
  const then = resolver.resolve('United Unionist', council('1973-05-30'));
  assert.deepEqual([then.id, then.name], ['united-unionist-1973', 'United Unionist']);
  for (const date of ['2001-06-07', '2005-05-05']) assert.equal(resolver.resolve('United Unionist', council(date)).id, 'united-unionist-coalition', date);
  assert.equal(resolver.nameOf('united-unionist-coalition'), 'United Unionist Coalition');
  // The colour the owner chose for the ticket of 1973 goes with it.
  assert.equal(colourOf('united-unionist-1973', council('1973-05-30')), '#7078ec');
  assert.equal(colourOf('united-unionist-coalition', council('2001-06-07')), '#888888');
});

test('the nine candidates of 1973 are still printed United Un.', () => {
  const sheets = JSON.parse(readFileSync(new URL('../../data/elections/ni-local/declaration-sheet-wording.json', import.meta.url), 'utf8')).contests;
  const nine = Object.entries(sheets).filter(([file]) => file.includes('/1973-05-30/')).flatMap(([, contest]) => Object.values(/** @type {any} */ (contest).candidates)).filter((text) => text === 'United Un.');
  assert.equal(nine.length, 9);
});

test('no council candidate before 3 March 1905 stands for the Ulster Unionist Party, founded that day', () => {
  const interpreter = createPartyLabelInterpreter(registry.labelInterpretations);
  const root = new URL('../../data/elections-source/data/elections/', import.meta.url);
  /** @type {Record<string, number>} */
  const seen = {};
  for (const body of readdirSync(root).filter((name) => name.endsWith('-council'))) {
    for (const date of readdirSync(new URL(`${body}/`, root)).filter((name) => /^\d{4}/.test(name) && name.slice(0, 4) <= '1905')) {
      for (const file of readdirSync(new URL(`${body}/${date}/`, root)).filter((name) => name.endsWith('.json') && !name.startsWith('_'))) {
        const raw = JSON.parse(readFileSync(new URL(`${body}/${date}/${file}`, root), 'utf8'));
        const before = structuredClone(raw);
        interpreter.apply({ body, date }, raw);
        (raw.Constituency?.countGroup || []).forEach((/** @type {any} */ row, /** @type {number} */ i) => {
          if (!['UUP', 'Irish Unionist'].includes(row.Party_Name)) return;
          assert.equal(row.Party_Name, date < '1905-03-03' ? 'Irish Unionist' : 'UUP', `${body} ${date} ${file}`);
          assert.equal(row.Party_As_Printed, before.Constituency.countGroup[i].Party_As_Printed);
          if (String(row.Count_Number || '1') === '1') seen[row.Party_Name] = (seen[row.Party_Name] || 0) + 1;
        });
      }
    }
  }
  assert.deepEqual(seen, { 'Irish Unionist': 213, UUP: 62 });
  const alliance = resolver.resolve('Irish Unionist', { body: 'house-of-commons-of-the-united-kingdom', date: '1900-09-26' }).id;
  assert.equal(resolver.resolve('Irish Unionist', { body: 'armagh-county-council', date: '1902-05-28' }).id, alliance);
});
