/**
 * The response contracts of /api/v1 (packages/api/src/v1/contracts/v1.js; REFACTOR-PLAN.md API-2,
 * API-3): the frozen surface of v1, held three ways.
 *
 * - Shape: every route has a contract; every variant's `when` names only parameters the route
 *   reads; every schema uses only keywords the checker knows.
 * - Compatibility: the contracts against tests/functions/api-v1-contracts.baseline.json. A
 *   dropped required field, a widened type or a removed variant fails; additions pass. To take
 *   additions into the baseline: API_CONTRACT_BASELINE=write node --test <this file>.
 * - Real answers: every route's error answers with no bindings; search and spatial over a KV
 *   stub, data-index over an R2 stub, the PRONI routes over an in-memory FTS5 fixture; every
 *   records variant over the records fixture (tests/records/fixtures/records-mini.jsonl, a
 *   slice of a real build, always) and, when a records build exists (CIVGRAPH_RECORDS_DB),
 *   over the build too. Each answer is validated against its contract and against the
 *   committed JSON Schema file of its route (packages/api/schemas/v1/<route>.schema.json).
 *
 * And /api/v1/openapi.json is built from the same table and contracts; the committed copy
 * packages/api/schemas/v1/openapi.json must equal it (scripts/build/api-v1-documents.mjs).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as apiRoute from '@civgraph/api/v1/route.js';
import { PREFIX, ROUTES, indexDocument, openApi, publishedRoutes } from '@civgraph/api/v1/v1.js';
import { CONTRACTS, variantFor } from '@civgraph/api/v1/contracts/v1.js';
import { incompatibilities, validate } from '@civgraph/api/v1/json-schema.js';
import { ELECTION_DATA, REPO_ROOT, loadConfig } from '@civgraph/config/node';
import { shardFile, shardOf } from '@civgraph/core/place-lookup.mjs';
import { recordsMini, recordsMiniHeader } from '../records/fixtures/records-mini.mjs';
import { fileText, schemaFileName, schemaFiles } from '@civgraph/api/v1/schema-files.js';

const ORIGIN = 'https://civgraph.net';
const BASELINE = path.join(REPO_ROOT, 'tests', 'functions', 'api-v1-contracts.baseline.json');
const SCHEMA_DIR = path.join(REPO_ROOT, 'packages', 'api', 'schemas', 'v1');

/** A route's committed JSON Schema file (scripts/build/api-v1-documents.mjs writes them). */
const schemaCache = new Map();
function committedSchema(route) {
  if (!schemaCache.has(route)) schemaCache.set(route, JSON.parse(readFileSync(path.join(SCHEMA_DIR, schemaFileName(route)), 'utf8')));
  return schemaCache.get(route);
}

/** Call /api/v1 as the Pages router would. */
async function call(url, env = {}, method = 'GET') {
  const full = new URL(url, ORIGIN);
  const segs = full.pathname.slice('/api/'.length).split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  const res = await apiRoute.onRequest({
    request: new Request(full.toString(), { method }), env, params: { path: segs },
    waitUntil() {}, passThroughOnException() {}, next: async () => new Response('static'), data: {},
  });
  return res;
}

/** The route key and subpath of a /api/v1 URL. */
function routeOf(url) {
  const segs = new URL(url, ORIGIN).pathname.slice(`${PREFIX}/`.length).split('/').filter(Boolean);
  for (let n = segs.length; n > 0; n -= 1) {
    const key = segs.slice(0, n).join('/');
    if (ROUTES[key]) return { key, rest: segs.slice(n).map((s) => decodeURIComponent(s)) };
  }
  throw new Error(`no route for ${url}`);
}

/**
 * Check one answer against its contract: a 2xx against the variant `expect` names (and that
 * variantFor picks that variant), anything else against the route's errors.
 */
async function conforms(url, env, expect) {
  const { key, rest } = routeOf(url);
  const res = await call(url, env);
  const variant = variantFor(key, new URL(url, ORIGIN), rest);
  const text = await res.text();
  if (res.status === 200) {
    if (expect) assert.equal(variant?.name, expect, `${url}: picked ${variant?.name}`);
    assert.ok(variant, `${url}: no variant`);
    if (variant.contentType) {
      assert.match(res.headers.get('Content-Type') || '', new RegExp(`^${variant.contentType}`), url);
      return { status: 200, variant: variant.name };
    }
    const errors = validate(variant.schema, JSON.parse(text));
    assert.deepEqual(errors, [], `${url} (${variant.name})`);
    // ...and against the committed JSON Schema file (packages/api/schemas/v1/).
    assert.deepEqual(validate(committedSchema(key).$defs[variant.name], JSON.parse(text)), [], `${url} (${variant.name}, ${schemaFileName(key)})`);
    return { status: 200, variant: variant.name };
  }
  if (res.status >= 400) {
    const errorsSchema = CONTRACTS[key].errors;
    if (errorsSchema) {
      assert.deepEqual(validate(errorsSchema, JSON.parse(text)), [], `${url} -> ${res.status}`);
      assert.deepEqual(validate(committedSchema(key).$defs.error, JSON.parse(text)), [], `${url} -> ${res.status} (${schemaFileName(key)})`);
    }
  }
  return { status: res.status, variant: null };
}

// ------------------------------------------------------------------ the table

const KEYWORDS = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const', 'anyOf', 'minimum', 'pattern', 'minItems', 'title', 'description', 'examples']);
function keywordsKnown(schema, at = '$') {
  if (!schema || typeof schema !== 'object') return;
  for (const [k, v] of Object.entries(schema)) {
    assert.ok(KEYWORDS.has(k), `${at}: ${k} is not a keyword the checker knows`);
    if (k === 'properties') for (const [p, s] of Object.entries(v)) keywordsKnown(s, `${at}.${p}`);
    else if (k === 'items' || k === 'additionalProperties') keywordsKnown(v, `${at}[]`);
    else if (k === 'anyOf') v.forEach((s, i) => keywordsKnown(s, `${at}|${i}`));
  }
  for (const r of schema.required || []) assert.ok(schema.properties && r in schema.properties, `${at}: required ${r} has no schema`);
}

test('every v1 route has a contract, and every variant is selected by parameters the route reads', () => {
  assert.deepEqual(Object.keys(CONTRACTS).sort(), Object.keys(ROUTES).sort());
  for (const [key, contract] of Object.entries(CONTRACTS)) {
    const route = ROUTES[key];
    const names = contract.variants.map((v) => v.name);
    assert.equal(new Set(names).size, names.length, `${key}: duplicate variant names`);
    assert.ok(contract.variants.length > 0, key);
    for (const variant of contract.variants) {
      assert.ok(variant.summary, `${key}.${variant.name}: no summary`);
      assert.ok(Boolean(variant.schema) !== Boolean(variant.contentType), `${key}.${variant.name}: a schema or a content type, not both`);
      for (const param of Object.keys(variant.when)) {
        if (param === 'path') assert.ok(route.catchAll, `${key}.${variant.name}: path on a route without subpaths`);
        else assert.ok(route.parameters.includes(param), `${key}.${variant.name}: ${param} is not among the route's parameters`);
      }
      keywordsKnown(variant.schema, `${key}.${variant.name}`);
    }
    if (contract.errors) keywordsKnown(contract.errors, `${key}.errors`);
  }
});

test('variantFor() picks the first matching variant in table order', () => {
  const pick = (url, rest) => variantFor(routeOf(url).key, new URL(url, ORIGIN), rest ?? routeOf(url).rest)?.name;
  assert.equal(pick('/api/v1/elections'), 'index');
  assert.equal(pick('/api/v1/elections?view=list&body=x'), 'list');
  assert.equal(pick('/api/v1/elections?key=k'), 'election');
  assert.equal(pick('/api/v1/elections?key=k&format=bundle'), 'bundle');
  assert.equal(pick('/api/v1/elections?key=k&constituency=2&format=bundle'), 'contest', 'the handler answers a contest before a bundle');
  assert.equal(pick('/api/v1/elections?key=k&contest=s&constituency=2'), 'contest-by-slug');
  assert.equal(pick('/api/v1/elections?body=x'), 'index-of-body');
  assert.equal(pick('/api/v1/elections?view=citations&key=k&constituency=2'), 'citations-contest', 'a citations view, not the contest');
  assert.equal(pick('/api/v1/elections?view=citations&key=k&constituencyName=X'), 'citations-contest-by-name');
  assert.equal(pick('/api/v1/elections?view=citations&key=k'), 'citations');
  assert.equal(pick('/api/v1/elections?view=citations&person=1'), 'citations-person');
  assert.equal(pick('/api/v1/persons?slug=a&view=candidacies'), 'candidacies');
  assert.equal(pick('/api/v1/persons?slug=%20'), 'list', 'a blank parameter is an absent one');
  assert.equal(pick('/api/v1/layers'), 'document');
  assert.equal(pick('/api/v1/layers?view=index'), 'index');
  assert.equal(pick('/api/v1/layers/x-vector'), 'layer');
  assert.equal(pick('/api/v1/layers/x-vector/duplicates'), 'duplicates');
  assert.equal(pick('/api/v1/layers/x-vector/other'), undefined);
  assert.equal(pick('/api/v1/proni/node?ref=D/1'), 'node');
  assert.equal(variantFor('nothing', ORIGIN), null);
});

// ------------------------------------------------------------------ the checker

test('validate() reports what is wrong and where; unnamed fields are allowed', () => {
  const schema = { type: 'object', properties: { a: { type: 'integer' }, b: { type: 'array', items: { type: 'object', properties: { c: { type: ['string', 'null'] } }, required: ['c'] } }, k: { const: true }, e: { enum: ['x', 'y'] } }, required: ['a', 'b'] };
  assert.deepEqual(validate(schema, { a: 1, b: [{ c: null }, { c: 's', extra: 1 }], more: 'ok' }), []);
  assert.deepEqual(validate(schema, { a: 1.5, b: [{}, { c: 2 }], k: false, e: 'z' }), [
    '$.a: expected integer, got number',
    '$.b[0]: missing c',
    '$.b[1].c: expected string or null, got number',
    '$.k: expected true',
    '$.e: "z" is not one of "x", "y"',
  ]);
  assert.deepEqual(validate(schema, []), ['$: expected object, got array']);
  assert.deepEqual(validate({ anyOf: [{ type: 'string' }, { type: 'null' }] }, 3), ['$: matches none of 2 alternatives']);
  assert.deepEqual(validate({ type: 'object', additionalProperties: { type: 'string' } }, { a: 'x', b: 1 }), ['$.b: expected string, got number']);
  assert.deepEqual(validate({ type: 'number' }, Number.NaN), ['$: expected number, got number']);
  assert.throws(() => validate({ oneOf: [] }, 1), /unsupported keyword oneOf/);
});

test('incompatibilities() passes additions and fails removals, widenings and new enum values', () => {
  const old = { type: 'object', properties: { a: { type: 'string' }, b: { type: 'array', items: { type: 'object', properties: { c: { type: 'number' } }, required: ['c'] } }, s: { enum: ['x'] } }, required: ['a', 'b', 's'] };
  const added = structuredClone(old);
  added.properties.d = { type: 'string' };
  added.required.push('d');
  added.properties.b.items.properties.e = { type: 'boolean' };
  assert.deepEqual(incompatibilities(old, added), []);
  const dropped = structuredClone(old);
  dropped.required = ['b', 's'];
  assert.deepEqual(incompatibilities(old, dropped), ['$.a: no longer required']);
  const widened = structuredClone(old);
  widened.properties.b.items.properties.c = { type: ['number', 'null'] };
  widened.properties.s = { enum: ['x', 'y'] };
  assert.deepEqual(incompatibilities(old, widened), ['$.b[].c: may now be null', '$.s: new enum value "y"']);
  assert.deepEqual(incompatibilities({ type: 'number' }, { type: 'integer' }), [], 'narrowing is compatible');
});

// ------------------------------------------------------------------ the baseline

/** The contracts as the baseline stores them. */
function snapshot() {
  return Object.fromEntries(Object.entries(CONTRACTS).map(([key, c]) => [key, {
    errors: c.errors,
    variants: Object.fromEntries(c.variants.map((v) => [v.name, v.schema ? { when: v.when, schema: v.schema } : { when: v.when, contentType: v.contentType }])),
  }]));
}

test('the v1 contracts are compatible with the committed baseline', () => {
  const now = JSON.parse(JSON.stringify(snapshot()));
  if (process.env.API_CONTRACT_BASELINE === 'write') {
    writeFileSync(BASELINE, `${JSON.stringify(now, null, 2)}\n`);
  }
  assert.ok(existsSync(BASELINE), `${BASELINE} is missing: run with API_CONTRACT_BASELINE=write`);
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  const problems = [];
  for (const [key, was] of Object.entries(base)) {
    const is = now[key];
    if (!is) { problems.push(`${key}: the route is gone`); continue; }
    if (was.errors) problems.push(...incompatibilities(was.errors, is.errors).map((p) => `${key} errors ${p}`));
    for (const [name, v] of Object.entries(was.variants)) {
      const w = is.variants[name];
      if (!w) { problems.push(`${key}.${name}: the variant is gone`); continue; }
      if (JSON.stringify(w.when) !== JSON.stringify(v.when)) problems.push(`${key}.${name}: selected differently (${JSON.stringify(v.when)} -> ${JSON.stringify(w.when)})`);
      if (v.contentType !== w.contentType) problems.push(`${key}.${name}: content type changed`);
      if (v.schema) problems.push(...incompatibilities(v.schema, w.schema).map((p) => `${key}.${name} ${p}`));
    }
  }
  assert.deepEqual(problems, [], 'an incompatible change to v1 belongs in a v2 (functions/README.md)');
});

// ------------------------------------------------------------------ answers without the records build

/** fetch() answering 404 for everything: the static-file fallbacks of search and spatial. */
async function withNoFetch(fn) {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('missing', { status: 404 });
  try { return await fn(); } finally { globalThis.fetch = real; }
}

test('with no bindings, every route\'s answer fits its contract', async () => {
  const { installCaches } = await import('../records/d1-shim.mjs');
  installCaches();
  await withNoFetch(async () => {
    for (const key of Object.keys(ROUTES)) {
      const { status } = await conforms(`${PREFIX}/${key}`, {});
      assert.ok(status === 200 || status >= 400, `${key}: ${status}`);
    }
    // the errors of parameters, not of bindings
    assert.equal((await conforms(`${PREFIX}/spatial`, {})).status, 400);
  });
});

test('search and spatial over a KV index fit their contracts', async () => {
  const names = [{ name: 'Belfast', mapId: 'lgd-2012', bbox: [-6, 54.5, -5.8, 54.7] }, { name: 'Bellaghy', mapId: 'lgd-2012' }];
  const kv = { async get(key) { return key === 'names' ? names : key === 'map:lgd-2012' ? names : null; } };
  await withNoFetch(async () => {
    assert.deepEqual(await conforms(`${PREFIX}/search?q=bel`, { SPATIAL_INDEX: kv }, 'results'), { status: 200, variant: 'results' });
    const res = await call(`${PREFIX}/search?q=bel`, { SPATIAL_INDEX: kv });
    assert.equal((await res.json()).results.length, 2);
    await conforms(`${PREFIX}/spatial?mapId=lgd-2012&bbox=-6.1,54.4,-5.7,54.8`, { SPATIAL_INDEX: kv }, 'features');
    await conforms(`${PREFIX}/spatial?mapId=nothing`, { SPATIAL_INDEX: kv }, 'features');
  });
});

test('data-index over an R2 listing fits its contract', async () => {
  const bucket = {
    async list({ prefix }) {
      return {
        objects: [{ key: `${prefix}a.json`, size: 10, uploaded: new Date(0), httpEtag: '"e"' }],
        delimitedPrefixes: [`${prefix}sub/`],
        truncated: false,
      };
    },
  };
  await conforms(`${PREFIX}/data-index`, { MAPS_BUCKET: bucket }, 'listing');
  await conforms(`${PREFIX}/data-index?prefix=data/books/`, { MAPS_BUCKET: bucket }, 'listing');
  assert.equal((await conforms(`${PREFIX}/data-index?prefix=private/`, { MAPS_BUCKET: bucket })).status, 404);
});

/** A PRONI catalogue in memory, in the shape scripts/records/proni/build-proni-d1.py loads. */
async function proniFixture() {
  const { d1 } = await import('../records/d1-shim.mjs');
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE proni (ref TEXT NOT NULL, title TEXT, dates TEXT, slug TEXT, level TEXT, parent TEXT, parent_slug TEXT,
             has_children INTEGER, fond TEXT, description TEXT, access TEXT, digital_record TEXT);
           CREATE VIRTUAL TABLE proni_fts USING fts5(ref, title, dates, content='proni', content_rowid='rowid', prefix='2 3', tokenize='unicode61 remove_diacritics 2');
           CREATE TABLE ext (ref TEXT PRIMARY KEY, ext_start_date TEXT, ext_end_date TEXT, ext_start_year INTEGER, ext_end_year INTEGER,
             ext_circa INTEGER, ext_estimated INTEGER, ext_bound TEXT, ext_undated INTEGER, ext_display TEXT);`);
  const add = db.prepare('INSERT INTO proni VALUES (?,?,?,?,?,?,?,?,?,?,?,?)');
  add.run('D1', 'Downshire papers', '1600-1900', 'D1', 'Fonds', '', '', 1, 'D1', 'Estate papers of the Downshire family', 'Open', '');
  add.run('D1/1', 'Rentals of Hillsborough', '1700-1750', 'D1~1', 'Series', 'D1', 'D1', 0, 'D1', 'Rent rolls', 'Open', '');
  db.exec("INSERT INTO ext VALUES ('D1/1', '1700', '1750', 1700, 1750, 0, 0, '', 0, '1700-1750')");
  db.exec("INSERT INTO proni_fts(proni_fts) VALUES('rebuild')");
  return { PRONI_DB: d1(db) };
}

test('the speech-search routes over a Seanad fixture fit their contracts', async () => {
  const { installCaches, d1 } = await import('../records/d1-shim.mjs');
  const { speechesDb } = await import('./speeches-fixture.mjs');
  installCaches();
  const env = { SPEECHES_SEANAD_DB: d1(speechesDb(), { readOnly: false }) };
  await conforms(`${PREFIX}/speeches/search?body=seanad&q=neutrality`, env, 'results');
  await conforms(`${PREFIX}/speeches/search?body=seanad&speaker=p108630&sort=relevance`, env, 'results');
  await conforms(`${PREFIX}/speeches/search?body=seanad`, env, 'results');
  await conforms(`${PREFIX}/speeches/speech?body=seanad&id=${encodeURIComponent('seanad/2019-05-02/spk_5')}`, env, 'speech');
  await conforms(`${PREFIX}/speeches/meta?body=seanad`, env, 'meta');
  await conforms(`${PREFIX}/speeches/meta`, env, 'bodies');
  assert.equal((await conforms(`${PREFIX}/speeches/speech?body=seanad&id=seanad/2019-05-02/spk_99`, env)).status, 404);
  assert.equal((await conforms(`${PREFIX}/speeches/search?body=dail&q=x`, env)).status, 503);
});

test('the PRONI routes over a catalogue fixture fit their contracts', async () => {
  const { installCaches } = await import('../records/d1-shim.mjs');
  installCaches();
  const env = await proniFixture();
  await conforms(`${PREFIX}/proni/node`, env, 'roots');
  await conforms(`${PREFIX}/proni/node?ref=D1/1`, env, 'node');
  assert.equal((await conforms(`${PREFIX}/proni/node?ref=Z9`, env)).status, 404);
  await conforms(`${PREFIX}/proni/search?q=rentals`, env, 'results');
  await conforms(`${PREFIX}/proni/search?q=`, env, 'results');
  await conforms(`${PREFIX}/proni/count?q=papers`, env, 'count');
  await conforms(`${PREFIX}/proni/export?q=rentals`, env, 'csv');
});

test('a PRONI count with a year range joins the Extracted Dates and counts', async () => {
  const { installCaches } = await import('../records/d1-shim.mjs');
  installCaches();
  const env = await proniFixture();
  // Before the fix the year range named ext without joining it: count null and an SQL error.
  const inRange = await (await call(`${PREFIX}/proni/count?q=rentals&from=1690&to=1760`, env)).json();
  assert.deepEqual([inRange.count, inRange.exact, inRange.error], [1, true, undefined]);
  const outOfRange = await (await call(`${PREFIX}/proni/count?q=rentals&from=1800`, env)).json();
  assert.deepEqual([outOfRange.count, outOfRange.error], [0, undefined]);
  const levels = await (await call(`${PREFIX}/proni/count?letter=D&to=1760&breakdown=1`, env)).json();
  assert.equal(levels.error, undefined);
  assert.deepEqual(levels.levels, [{ level: 'Series', n: 1 }]);
});

// ------------------------------------------------------------------ the OpenAPI document

test('/api/v1/openapi.json describes every route with its variants and errors', async () => {
  const res = await call(`${PREFIX}/openapi.json`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('API-Version'), null, 'a document, not a delegated answer');
  const doc = await res.json();
  assert.deepEqual(doc, JSON.parse(JSON.stringify(openApi())));
  assert.equal(doc.openapi, '3.1.0');
  assert.equal(doc.info.version, 'v1');
  // The routes the site serves; one whose database is not bound is not described (publishedRoutes).
  const served = publishedRoutes({});
  assert.equal(Object.keys(doc.paths).length, Object.keys(served).length);
  for (const [key, route] of Object.entries(served)) {
    const op = doc.paths[`${PREFIX}/${key}${route.catchAll ? '/{path}' : ''}`]?.get;
    assert.ok(op, key);
    const ok = op.responses['200'].content;
    const jsonVariants = CONTRACTS[key].variants.filter((v) => v.schema);
    if (jsonVariants.length) assert.equal(ok['application/json'].schema.anyOf.length, jsonVariants.length, key);
    for (const name of route.parameters) assert.ok(op.parameters.some((p) => p.name === name), `${key}: ${name}`);
  }
  assert.equal(indexDocument().openapi, `${PREFIX}/openapi.json`);
  const head = await call(`${PREFIX}/openapi.json`, {}, 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal((await call(`${PREFIX}/openapi.json`, {}, 'POST')).status, 405);
});

// ------------------------------------------------------------------ the committed schema files

test('packages/api/schemas/v1 holds what the contracts build (node scripts/build/api-v1-documents.mjs)', () => {
  const want = schemaFiles({ prefix: PREFIX, routes: ROUTES, contracts: CONTRACTS, openApi });
  const stale = Object.entries(want).filter(([rel, doc]) => {
    const file = path.join(SCHEMA_DIR, rel);
    return !existsSync(file) || readFileSync(file, 'utf8') !== fileText(doc);
  }).map(([rel]) => rel);
  assert.deepEqual(stale, [], 'run node scripts/build/api-v1-documents.mjs and commit packages/api/schemas/v1');
});

test('each schema file is a JSON Schema 2020-12 document whose variants are the contract variants', () => {
  for (const [key, contract] of Object.entries(CONTRACTS)) {
    const doc = committedSchema(key);
    assert.equal(doc.$schema, 'https://json-schema.org/draft/2020-12/schema', key);
    assert.deepEqual(doc['x-civgraph-variants'].map((v) => v.name), contract.variants.map((v) => v.name), key);
    const json = contract.variants.filter((v) => v.schema).map((v) => v.name);
    assert.deepEqual((doc.anyOf || []).map((r) => r.$ref), json.map((n) => `#/$defs/${n}`), key);
    for (const name of json) keywordsKnown(doc.$defs[name], `${key}.${name} (file)`);
    assert.equal(Boolean(doc.$defs.error), Boolean(contract.errors), `${key}: error schema`);
  }
});

test('the committed openapi.json is the document /api/v1/openapi.json serves, and agrees with the schema files', async () => {
  const committed = JSON.parse(readFileSync(path.join(SCHEMA_DIR, 'openapi.json'), 'utf8'));
  const served = await (await call(`${PREFIX}/openapi.json`)).json();
  assert.deepEqual(committed, served);
  // With every database bound, each route is described from the same contract as its schema file.
  const all = /** @type {typeof committed} */ (JSON.parse(JSON.stringify(openApi({ LIBRARY_DB: {} }))));
  for (const [key, route] of Object.entries(ROUTES)) {
    const doc = committedSchema(key);
    const op = all.paths[`${PREFIX}/${key}${route.catchAll ? '/{path}' : ''}`].get;
    const variants = op.responses['200'].content['application/json']?.schema.anyOf || [];
    const fromFile = (doc.anyOf || []).map((r) => doc.$defs[r.$ref.split('/').pop()]);
    assert.equal(variants.length, fromFile.length, key);
    // The same schema, give or take the title and description each side adds.
    const bare = ({ title: _t, description: _d, ...rest }) => rest;
    variants.forEach((v, i) => assert.deepEqual(bare(v), bare(fromFile[i]), `${key} variant ${i}`));
    const errors = op.responses['4XX'].content['application/json']?.schema;
    if (doc.$defs.error) assert.deepEqual(bare(errors), bare(doc.$defs.error), `${key} errors`);
  }
});

// ------------------------------------------------------------------ over the records build

/**
 * Every records variant over one records database, with the variant each URL must pick, then
 * the error answers of each envelope. The ids come from the database itself, so the same cases
 * run over the full build and over the fixture slice. Returns the variants that answered 200.
 */
async function recordsCases(env) {
  const { installCaches } = await import('../records/d1-shim.mjs');
  const { resetDatasetMemo } = await import('@civgraph/api/handlers/_records.js');
  const db = env.ELECTIONS_DB;
  const one = (sql) => db.prepare(sql).first();
  const answered = new Set();
  {
    const contest = await one('SELECT election_key AS k, seq, slug, name FROM contests ORDER BY election_key, seq LIMIT 1');
    const summary = await one('SELECT election_key AS k FROM election_summaries ORDER BY election_key LIMIT 1');
    const election = await one("SELECT slug FROM election_cards ORDER BY slug LIMIT 1");
    const person = await one('SELECT slug FROM person_cards ORDER BY ord LIMIT 1');
    const party = await one('SELECT slug FROM party_cards ORDER BY ord LIMIT 1');
    const profiled = await one("SELECT slug FROM party_cards WHERE slug IN ('dup', 'sinn-fein', 'fianna-fail') ORDER BY slug LIMIT 1");
    const source = await one('SELECT slug FROM sources ORDER BY slug LIMIT 1');
    const entry = await one('SELECT slug FROM register_entries ORDER BY slug LIMIT 1');
    const map = await one('SELECT map_id AS id, slug, category FROM maps ORDER BY ord LIMIT 1');
    const entity = await one('SELECT entity_id AS id, slug FROM graph_entities ORDER BY shard, ord LIMIT 1');
    const division = await one('SELECT division_id AS id, shard, body, substr(date, 1, 4) AS year FROM divisions ORDER BY shard, ord LIMIT 1');
    const voter = await one('SELECT person_id AS id FROM vote_persons ORDER BY person_id LIMIT 1');
    const voteParty = await one('SELECT slug FROM vote_parties ORDER BY slug LIMIT 1');
    const layer = await one('SELECT layer_id AS id FROM layers ORDER BY layer_id LIMIT 1');
    const candidate = await one("SELECT person_id AS id FROM candidacies WHERE person_id IS NOT NULL AND person_id <> '' ORDER BY election_key, contest_seq LIMIT 1");
    const k = encodeURIComponent(contest.k);
    const cases = [
      ['elections', '', 'index'], ['elections', '?body=northern-ireland-assembly', 'index-of-body'],
      ['elections', `?view=citations&key=${k}`, 'citations'], ['elections', `?view=citations&key=${k}&constituency=${contest.seq}`, 'citations-contest'],
      ['elections', `?view=citations&key=${k}&constituencyName=${encodeURIComponent(contest.name)}`, 'citations-contest-by-name'],
      ['elections', '?view=citations&key=no-such-election', 'citations'],
      ['elections', `?key=${k}`, 'election'], ['elections', `?key=${k}&format=bundle`, 'bundle'], ['elections', `?key=${k}&format=bundle&lite=1`, 'bundle'],
      ['elections', `?key=${k}&constituency=${contest.seq}`, 'contest'], ['elections', `?key=${k}&contest=${encodeURIComponent(contest.slug)}`, 'contest-by-slug'],
      ['elections', `?key=${k}&constituencyName=${encodeURIComponent(contest.name)}`, 'contest-by-name'],
      ['elections', '?view=manifest', 'manifest'], ['elections', `?view=summary&key=${encodeURIComponent(summary.k)}`, 'summary'],
      ['elections', `?view=provenance&key=${k}`, 'provenance'], ['elections', '?view=list&limit=5', 'list'],
      ['elections', `?view=detail&key=${k}`, 'detail'], ['elections', `?view=contests&key=${k}`, 'contests'],
      ['elections', `?view=record&slug=${election.slug}`, 'record'],
      ['elections', `?view=areas&key=${k}`, 'areas'], ['elections', `?view=outgoing&key=${k}`, 'outgoing'], ['elections', `?view=elected-gender&key=${k}`, 'elected-gender'],
      ['elections', '?view=area-index', 'area-index'], ['elections', `?view=area-history&slug=${encodeURIComponent(contest.slug)}`, 'area-history'],
      ['persons', '?limit=5', 'list'], ['persons', '?q=moore&limit=3', 'list'], ['persons', '?facets=1', 'facets'],
      ['persons', `?slug=${person.slug}`, 'record'], ['persons', `?slug=${person.slug}&view=candidacies`, 'candidacies'],
      ['parties', '', 'list'], ['parties', `?slug=${party.slug}`, 'record'], ['parties', '?view=names', 'names'], ['parties', '?view=folds', 'folds'],
      ['parties', `?slug=${party.slug}&view=members&limit=5`, 'members'],
      ['sources', '?limit=3', 'list'], ['sources', `?slug=${source.slug}`, 'record'], ['sources', `?slug=${source.slug}&view=detail`, 'detail'],
      ['register-interests', '?limit=3', 'list'], ['register-interests', `?slug=${entry.slug}`, 'record'],
      // Each paged list as CSV (Browse review phase 1, 28 Nov 2026).
      ['persons', '?format=csv&q=a', 'csv'], ['sources', '?format=csv', 'csv'], ['register-interests', '?format=csv', 'csv'],
      ['graph', '?view=manifest', 'manifest'], ['graph', '?q=belfast&limit=3', 'search'],
      ['graph', `?entity=${encodeURIComponent(entity.id)}&related=1`, 'entity'], ['graph', `?slug=${entity.slug}`, 'slug'],
      ['graph', `?browse=person:${person.slug}`, 'browse'],
      ['stats', '', 'counts'],
      // Browse's search and lists (28 Nov 2026): the fixture's tables answer, empty or not.
      ['find', '?q=belfast', 'results'], ['find', '?q=belfast&type=persons&limit=5', 'results'], ['find', '?q=b', 'results'],
      ['find', '?q=belfast&view=suggest', 'suggest'],
      ['find', '?view=sections', 'sections'], ['find', '?q=belfast&section=elections', 'results'], ['find', '?q=belfast&type=sources&kind=books', 'results'],
      ['lists', '?type=elections&limit=3', 'page'], ['lists', '?type=elections&limit=3&facets=1&scope=Northern%20Ireland&from=1900&to=2000', 'page'],
      ['lists', '?type=maps&limit=3&facets=1&sort=date', 'page'], ['lists', '?type=maps&format=csv', 'csv'],
      ['catalogue', '', 'document'], ['catalogue', '?visible=1', 'document'], ['catalogue', `?id=${map.id}`, 'record-by-id'],
      ['catalogue', `?slug=${map.slug}`, 'record-by-slug'], ['catalogue', `?category=${map.category}`, 'category'],
      ['catalogue', '?view=pane', 'pane'], ['catalogue', '?view=pane-core', 'pane-core'], ['catalogue', '?view=contests', 'contests'], ['catalogue', '?view=map-notes', 'map-notes'], ['catalogue', '?view=map-about', 'map-about'], ['catalogue', '?view=places', 'places'], ['catalogue', '?view=people', 'people'], ['catalogue', '?view=agent', 'agent'],
      ['layers', '', 'document'], ['layers', '?view=index', 'index'], ['layers', `/${layer.id}`, 'layer'],
    ];
    if (profiled) cases.push(['parties', `?slug=${profiled.slug}&view=profile`, 'profile']);
    if (candidate) cases.push(['elections', `?view=citations&person=${encodeURIComponent(candidate.id)}`, 'citations-person']);
    // An election with results by area (the full build has them; the fixture's answers areas []).
    const byArea = await one("SELECT key FROM r_elections WHERE key = 'ireland-president__2011-10-27'");
    // A general election whose sitting members can be worked out (the full build; the fixture answers held false).
    const outgoing = await one("SELECT key FROM r_elections WHERE key = 'dail-eireann__2024-11-29'");
    if (outgoing) for (const view of ['outgoing', 'elected-gender']) cases.push(['elections', `?view=${view}&key=${encodeURIComponent(outgoing.key)}`, view]);
    if (byArea) cases.push(['elections', `?view=areas&key=${encodeURIComponent(byArea.key)}`, 'areas']);
    if (division) {
      cases.push(['votes', '?view=index', 'index'], ['votes', `?division=${encodeURIComponent(division.id)}`, 'division'],
        ['votes', `?shard=${String(division.shard).padStart(3, '0')}`, 'shard'], ['votes', `?person=${voter.id}`, 'person'],
        ['votes', `?party=${voteParty.slug}`, 'party'], ['persons', `?slug=${person.slug}&view=votes`, null],
        ['votes', `?view=list&body=${division.body}`, 'list'], ['votes', `?view=list&body=${division.body}&year=${division.year}&limit=5`, 'list'],
        ['votes', '?view=terms&body=dail', 'terms']);
      const votingPerson = await one('SELECT slug FROM person_cards WHERE id IN (SELECT person_id FROM vote_persons) ORDER BY ord LIMIT 1');
      if (votingPerson) cases.push(['persons', `?slug=${votingPerson.slug}&view=votes`, 'votes']);
    }
    const dup = await one("SELECT layer_id AS id FROM layers WHERE duplicates IS NOT NULL AND duplicates <> '' ORDER BY layer_id LIMIT 1");
    if (dup) cases.push(['layers', `/${dup.id}/duplicates`, 'duplicates']);
    for (const [key, query, expect] of cases) {
      installCaches();
      resetDatasetMemo();
      const { status, variant } = await conforms(`${PREFIX}/${key}${query}`, env, expect);
      if (expect) assert.equal(status, 200, `${key}${query} -> ${status}`);
      if (variant) answered.add(`${key}.${variant}`);
    }
    // The open data release and the place lookup read the public bucket (owner O-A and O-B, 29 Nov 2026).
    const feature = await one('SELECT layer_id AS layer, feature_id AS fid FROM contest_features WHERE matched = 1 ORDER BY election_key, contest_seq LIMIT 1');
    const bucketEnv = { ...env, MAPS_BUCKET: r2Stub(electionDataFiles(contest.k, feature)) };
    for (const [query, expect] of [['?view=open-data', 'open-data'], [`?view=open-data&key=${k}`, 'open-data-election'], ['?view=lookup&q=BT9%205AB', 'lookup'], ['?view=lookup&q=Ballymacward', 'lookup'], ['?view=lookup', 'lookup'], ['?view=lookup&place=pc-BT9-5', 'lookup-place']]) {
      installCaches();
      resetDatasetMemo();
      const { status, variant } = await conforms(`${PREFIX}/elections${query}`, bucketEnv, expect);
      assert.equal(status, 200, `elections${query} -> ${status}`);
      if (variant) answered.add(`elections.${variant}`);
    }
    // error answers of each envelope
    for (const url of ['/elections?key=no-such-election', '/elections?view=nonsense', '/elections?view=areas&key=no-such-election', '/elections?view=area-history&slug=no-such-place', '/elections?view=area-history','/persons?slug=no-such-person', '/catalogue?id=no-such-map',
      '/catalogue?view=nonsense', '/layers/no-such-layer-vector', '/graph', '/votes', '/sources?slug=no-such-source', '/lists?type=nonsense']) {
      installCaches();
      resetDatasetMemo();
      const { status } = await conforms(`${PREFIX}${url}`, env);
      assert.ok(status >= 400, `${url}: ${status}`);
    }
  }
  return answered;
}

/** An R2 binding over files in memory (get, text, json: what the blob store calls). @param {Record<string, string>} files */
function r2Stub(files) {
  return {
    async get(key) {
      const v = files[key];
      return v === undefined ? null : { body: v, size: v.length, httpEtag: '"e"', httpMetadata: {}, text: async () => v, json: async () => JSON.parse(v) };
    },
    async put() {},
    async list() { return { objects: [], delimitedPrefixes: [], truncated: false }; },
  };
}

/**
 * The open data release and the place lookup's files for one election and one boundary feature,
 * in the shapes scripts/build/elections-app/open-data.mjs and place_lookup.py write.
 * @param {string} key @param {{ layer: string, fid: string } | null} feature
 */
function electionDataFiles(key, feature) {
  const O = ELECTION_DATA.openData;
  const L = ELECTION_DATA.lookup;
  const json = `elections/${key}.json`;
  const sector = 'pc-BT9-5';
  return {
    [`${O}index.json`]: JSON.stringify({
      schemaVersion: 1, title: 'x', licence: { id: 'CC-BY-4.0', name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: 'Civgraph' },
      attribution: { credits: [], statements: [] }, excludedSources: [], baseUrl: 'https://data.civgraph.net/x/', api: '/api/v1/elections?view=open-data',
      totals: { elections: 1 }, bulk: [{ path: 'README.txt', bytes: 1, sha256: 'a', licence: 'CC-BY-4.0' }],
      shareAlike: {
        licence: { id: 'CC-BY-SA-4.0', name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/', credit: 'Civgraph' },
        attribution: { credits: ['Wikipedia contributors'], statements: [] }, sources: [{ name: 'Wikipedia', licence: 'CC BY-SA 4.0' }],
        bulk: [{ path: 'bulk/civgraph-elections-share-alike-contests.csv.gz', bytes: 1, sha256: 'a', licence: 'CC-BY-SA-4.0', rows: 0 }],
      },
      elections: [{ key, slug: null, title: 'An election', body: 'A body', bodySlug: 'a-body', date: '2000-01-01', contests: 1, shareAlike: 0, withheld: 0, candidacies: 1, files: { json } }],
      files: [{ path: json, bytes: 1, sha256: 'a', licence: 'CC-BY-4.0' }],
    }),
    [`${O}${json}`]: JSON.stringify({
      schemaVersion: 1, licence: { id: 'CC-BY-4.0', url: 'https://creativecommons.org/licenses/by/4.0/', credit: 'Civgraph' },
      election: { key, title: 'An election', body: 'A body', date: '2000-01-01' }, withheld: [],
      contests: [{ contest: 'An area', contest_seq: 0, sources: [], candidates: [{ candidate: 'A Candidate', counts: [] }] }],
    }),
    [`${L}index.json`]: JSON.stringify({ schemaVersion: 1, shards: 256, layers: [{ layerIds: [feature?.layer || 'no-layer'] }], credits: {} }),
    [`${L}places/${shardFile(shardOf(sector, 256))}`]: JSON.stringify({ places: { [sector]: { name: 'BT9 5', kind: 'postcode-sector', county: '', ed: '', district: 'BT9', parts: [[0, String(feature?.fid ?? '0'), 1000]] } } }),
    [`${L}names/ba.json`]: JSON.stringify({ entries: [['tl-a-1', 'Ballymacward', 'townland', 'Cork', '', ''], ['tl-b-2', 'Ballymacward', 'townland', 'Galway', '', '']] }),
  };
}

/** The records routes: every route whose answers come from ELECTIONS_DB. */
const RECORDS_ROUTES = ['elections', 'persons', 'parties', 'sources', 'register-interests', 'votes', 'graph', 'stats', 'find', 'lists', 'catalogue', 'layers'];

test('over the records fixture, every records variant and its errors fit the contracts', async () => {
  const env = { ELECTIONS_DB: recordsMini() };
  try {
    const answered = await recordsCases(env);
    // The fixture is cut so that every variant of every records route answers.
    const want = RECORDS_ROUTES.flatMap((key) => CONTRACTS[key].variants.map((v) => `${key}.${v.name}`));
    assert.deepEqual(want.filter((v) => !answered.has(v)), [], `the fixture (${recordsMiniHeader().election}) leaves variants unanswered: re-cut it`);
  } finally {
    env.ELECTIONS_DB._db.close();
  }
});

const RECORDS_DB = loadConfig().recordsDb;
test('over the records build, every records variant and its errors fit the contracts', { skip: !existsSync(RECORDS_DB) && `no records build at ${RECORDS_DB}` }, async () => {
  const { d1 } = await import('../records/d1-shim.mjs');
  const env = { ELECTIONS_DB: d1(RECORDS_DB) };
  try {
    await recordsCases(env);
  } finally {
    env.ELECTIONS_DB._db.close();
  }
});

test('the stats contract names every figure the stats handler answers, and no other', async () => {
  // The handler answers one field per named query in STATS, plus version (handlers/stats/index.js);
  // a figure added there must be added to the v1 contract (by addition only), and the reverse.
  const { STATS } = await import('@civgraph/api/queries/stats.js');
  const counts = CONTRACTS.stats.variants.find((variant) => variant.name === 'counts');
  assert.ok(counts, 'stats has a counts variant');
  const answered = [...Object.keys(STATS), 'version'].sort();
  assert.deepEqual(Object.keys(counts.schema.properties).sort(), answered);
  assert.deepEqual([...counts.schema.required].sort(), answered);
  const handler = readFileSync(path.join(REPO_ROOT, 'packages', 'api', 'src', 'handlers', 'stats', 'index.js'), 'utf8');
  assert.match(handler, /Object\.entries\(STATS\)/, 'the handler answers one field per STATS query');
});
