/**
 * The parties registry (data/registries/parties.json joined with the party files it names) is
 * valid, its abbreviations are exactly packages/core/src/party-names.mjs's, and the views read the files as
 * their current readers do.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import {
  abbreviationIndex, entityAliasStrings, labelFoldIndex, labelInterpretationRules, parentPartiesOf, partiesById, partyInfoFrom,
  partyLabelKey, retiredPartySlugs, subsidiariesOf
} from '@civgraph/registries/parties.mjs';
import { isNonParty, partyInfo } from '@civgraph/core/party-names.mjs';
import { createPartyLabelInterpreter } from '../../scripts/lib/party-label-interpretations.mjs';

const registry = loadRegistry('parties');
const councils = loadRegistry('councils');
const clone = () => structuredClone(registry);

test('parties: the registry passes its schema and cross-file checks', () => {
  assert.deepEqual(registryErrors('parties', registry), []);
  assert.equal(registry.entities.entities.length, 308); // 257 + the 16 labels of w41-party-labels + ITGWU of w42-merges-labels (owner approvals, 5 Dec 2026) + 2 of w48-councils-fix (7 Dec 2026) + 5 Browse labels the journal party facts date (w53-core-parties, 12 Dec 2026) + the National Democratic Party of 1923 (w55-parties, 15 Dec 2026) + the Labour Party (UK) of January 1910 (w57-records, 16 Dec 2026) + the Labour Representation Group of 1989 (w59-corrections, 18 Dec 2026) + the Human Dignity Alliance (w60-land, 20 Dec 2026) + Independent Loyalist and the five Labour names of the 1997 ballot papers, less the spare Republican Labour Party record (w61-facts, 22 Dec 2026) + Unionist Unity (w62-facts, 22 Dec 2026) + 9 labels of the council sheets (w62-labels) + Independent Unemployed Worker (w68-party-labels, 26 Dec 2026) + the ballot label Protestant Unionist after 1971 (w67-ballot-names, 26 Dec 2026) + Cumhacht and Gluaiseacht na Gaeltachta (w68-udaras, 26 Dec 2026) + East Antrim Loyalist Front (w71-council-by-elections, 27 Dec 2026) + United Unionist of 1973 (w82-missing-elections, 29 Dec 2026) + the New Ulster Political Research Group (w83-party-names, 29 Dec 2026)
});

test('parties: data/registries/parties.json names every party file, and party-names reads its abbreviations', () => {
  const file = JSON.parse(readFileSync(new URL('../../data/registries/parties.json', import.meta.url), 'utf8'));
  for (const rel of Object.values(file.parts)) assert.ok(readFileSync(new URL(`../../${rel}`, import.meta.url)), rel);
  // Since 8 Nov 2026 the file is the source: packages/core/src/party-names.mjs reads its slice
  // (registries/browser/parties.json) and keeps no table of its own.
  const code = readFileSync(new URL('../../packages/core/src/party-names.mjs', import.meta.url), 'utf8');
  assert.match(code, /const PARTIES = parties\.abbreviations;/);
  assert.match(code, /const NOT_PARTIES = parties\.notParties;/);
  assert.equal(file.abbreviations.length, 137); // R2C, 100R, WXIND added 18 Dec 2026 (owner)
});

test('parties: the abbreviation view answers every spelling as partyInfo does', () => {
  const index = abbreviationIndex(registry);
  const probes = registry.abbreviations.flatMap((r) => [r.abbreviation, r.fullName, ...(r.spellings || [])]);
  probes.push('Independent (Alan Chambers)', 'Nationalist Party (Northern Ireland)', 'Sinn Fein Lozenge', 'Fianna  Fáil',
    'Alliance–Party', 'Nobody Party', '', 'Non-transferable');
  for (const p of probes) assert.deepEqual(partyInfoFrom(index, p), partyInfo(p), p);
  for (const label of registry.notParties) assert.ok(isNonParty(label), label);
  assert.equal(partyLabelKey('Sinn Féin Lozenge'), 'sinn fein');
});

test('parties: the label interpretation rules are the document the interpreter takes', () => {
  const rules = labelInterpretationRules(registry);
  const interpreter = createPartyLabelInterpreter(rules);
  const rule = rules.rules.find((r) => r.printed && !r.bodies && !r.region && !r.from && !r.until && !r.candidates && !r.whenParty);
  assert.equal(interpreter.read(rule.printed[0], '', { body: 'any', date: '1950-01-01' }, '', null), rule.party);
});

test('parties: the "ni" interpretation region names every pre-1973 council with results', () => {
  const ni = new Set(registry.labelInterpretations.regions.ni.bodies);
  const withResults = councils.councils.filter((c) => c.generation === 'pre-1973' && c.indexName).map((c) => c.bodySlug);
  for (const slug of withResults) assert.ok(ni.has(slug), slug);
  const councilSlugs = new Set(councils.councils.map((c) => c.bodySlug));
  const nonCouncil = [...ni].filter((b) => !councilSlugs.has(b)).sort();
  assert.deepEqual(nonCouncil, ['european-parliament', 'northern-ireland-assembly', 'northern-ireland-constitutional-convention',
    'northern-ireland-forum-for-political-dialogue', 'northern-ireland-referendum', 'parliament-of-northern-ireland', 'uup-leadership']);
});

test('parties: folds, retired slugs and entities', () => {
  const folds = labelFoldIndex(registry);
  assert.equal(folds.size, Object.values(registry.labelFolds.folds).reduce((n, f) => n + f.labels.length, 0));
  assert.equal(retiredPartySlugs(registry).get('republican-clubs'), 'workers-party');
  const uup = partiesById(registry).get('uup');
  assert.equal(uup.name, 'Ulster Unionist Party');
  assert.ok(entityAliasStrings(uup).includes('UUP'));
});

test('parties: the checks reject cross-file contradictions', () => {
  const dup = clone();
  dup.entities.entities.push({ ...dup.entities.entities[0] });
  assert.ok(registryErrors('parties', dup).some((e) => /duplicate id/.test(e)));

  const lifespan = clone();
  lifespan.lifespans.parties[0].founded = '1800-01-01';
  assert.ok(registryErrors('parties', lifespan).some((e) => /lifespans: .*founded/.test(e)));

  const both = clone();
  both.labelFolds.neverFold.push(Object.values(both.labelFolds.folds)[0].labels[0]);
  assert.ok(registryErrors('parties', both).some((e) => /both folded and neverFold/.test(e)));

  const region = clone();
  region.labelInterpretations.rules[0].region = 'mars';
  assert.ok(registryErrors('parties', region).some((e) => /unknown region mars/.test(e)));

  const abbr = clone();
  abbr.abbreviations.push({ abbreviation: 'DUP', fullName: 'Duplicate' });
  assert.ok(registryErrors('parties', abbr).some((e) => /DUP is listed twice/.test(e)));

  const shape = clone();
  shape.entities.entities[0].colour = 'red';
  assert.ok(registryErrors('parties', shape).some((e) => /colour/.test(e)));
});

test('parties: a subsidiary is stored once, on the subsidiary, and its parent\'s subsidiaries are derived (owner, 15 Dec 2026)', () => {
  const stored = registry.entities.entities.filter((e) => e.subsidiaryOf).map((e) => e.id);
  assert.deepEqual(stored, [], 'used for no party until the owner says otherwise: the Green Party is one all-island party (16 Dec 2026)');
  const r = clone();
  const citations = [{ kind: 'web', title: 'A source', url: 'https://example.org/' }];
  partiesById(r).get('green-party-ni').subsidiaryOf = [{ party: 'green-ie', from: '2006', citations }];
  const [up] = parentPartiesOf(r, 'green-party-ni');
  assert.deepEqual([up.party, up.from, up.until], ['green-ie', '2006', undefined]);
  assert.deepEqual(up.citations, citations);
  assert.deepEqual(subsidiariesOf(r, 'green-ie'), [{ ...up, party: 'green-party-ni' }]);
  assert.deepEqual(subsidiariesOf(r, 'green-party-ni'), []);
  assert.deepEqual(parentPartiesOf(r, 'green-ie'), []);
});

test('parties: a subsidiary relation must name held parties, not itself, make no cycle, be dated sensibly and be cited', () => {
  const citations = [{ kind: 'web', title: 'A source', url: 'https://example.org/' }];
  const errorsWith = (/** @type {Record<string, unknown[]>} */ relations) => {
    const r = clone();
    for (const [id, subsidiaryOf] of Object.entries(relations)) partiesById(r).get(id).subsidiaryOf = subsidiaryOf;
    return registryErrors('parties', r);
  };
  const one = (/** @type {Record<string, unknown>} */ s) => ({ 'green-party-ni': [{ party: 'green-ie', from: '2006', citations, ...s }] });
  assert.deepEqual(errorsWith(one({})), []);
  assert.deepEqual(errorsWith(one({ until: '2010-05' })), []);
  // several subsidiaries of one party
  const several = clone();
  for (const id of ['green-party-ni', 'alliance', 'sdlp']) partiesById(several).get(id).subsidiaryOf = [{ party: 'green-ie', from: id === 'green-party-ni' ? '2006' : '2008', citations }];
  assert.deepEqual(subsidiariesOf(several, 'green-ie').map((s) => s.party), ['green-party-ni', 'alliance', 'sdlp']);
  for (const [relations, message] of /** @type {[Record<string, unknown[]>, RegExp][]} */ ([
    [one({ party: 'no-such-party' }), /unknown entity no-such-party/],
    [one({ party: 'green-party-ni' }), /not its own subsidiary/],
    [{ ...one({}), 'green-ie': [{ party: 'green-party-ni', from: '2007', citations }] }, /is a cycle/],
    [{ ...one({}), 'green-ie': [{ party: 'alliance', from: '2007', citations }], alliance: [{ party: 'green-party-ni', from: '2007', citations }] }, /alliance\.subsidiaryOf is a cycle/],
    [one({ until: '2005' }), /ends before it begins/],
    [one({ from: '1989' }), /begins before green-party-ni was founded \(1990-02-12\)/],
    [{ niup: [{ party: 'green-ie', from: '2006', until: '2009', citations }] }, /outlasts niup \(2008-03-10\)/],
    [one({ party: 'ind' }), /ind is of type independent-label/],
    [one({ from: 'about 2006' }), /subsidiaryOf/],
    [one({ citations: undefined }), /citations/],
    [one({ citations: [] }), /citation/],
    [{ 'green-party-ni': [{ party: 'green-ie', from: '2006', citations }, { party: 'green-ie', from: '2010', citations }] }, /overlaps the same relation from 2010/],
  ])) assert.ok(errorsWith(relations).some((e) => message.test(e)), `${message}: ${errorsWith(relations).join(' | ')}`);
});
