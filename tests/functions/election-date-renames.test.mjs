/**
 * An election whose polling date was corrected (packages/core/src/election-date-renames.mjs) keeps
 * answering at its old key and slug: the elections API, the election documents under
 * /render/metadata/, the detail files under /data/browse/, the Elections app's addresses, the
 * Browse pages and the open data files. The map's links are in url-compat.test.mjs.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RENAMED_ELECTION_DATES, currentElectionKey } from '@civgraph/core/election-date-renames.mjs';
import { resolveElectionSlugAlias, resolveElectionSourceSlugAlias } from '@civgraph/core/election-slug-aliases.js';
import { parseElectionsRoute } from '@civgraph/core/elections-app-routes.mjs';
import { onRequestGet as electionsApi, retiredSlugRedirect } from '@civgraph/api/handlers/elections/index.js';
import { renamedElectionUrl } from '@civgraph/api/handlers/render-metadata.js';
import { movedPath } from '@civgraph/api/handlers/data-browse.js';
import { OLD_FILE_KEYS } from '../../scripts/build/elections-app/open-data.mjs';
import { graphEntityAliases } from '../../scripts/lib/graph-id-ledger.mjs';
import { makeEntityId } from '../../scripts/lib/graph-entity-id.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SOURCE = path.join(ROOT, 'data', 'elections-source', 'data', 'elections');
const OLD = 'ireland-local__1999-06-10';
const NOW = 'ireland-local__1999-06-11';
// Filed under the same dates, and not moved.
const OTHERS = ['european-parliament__1999-06-10', 'ireland-european__1999-06-11'];
// The referendum held with the local elections, moved the same way.
const REFERENDUM_OLD = 'ireland-referendum__1999-06-10-recognition-for-local-government';
const REFERENDUM = 'ireland-referendum__1999-06-11-recognition-for-local-government';

test('only an old key or slug, whole, has a current one', () => {
  for (const [body, from, to] of RENAMED_ELECTION_DATES) {
    assert.equal(currentElectionKey(`${body}__${from}`), `${body}__${to}`);
    assert.equal(currentElectionKey(`${body}-${from}`), `${body}-${to}`);
    assert.equal(currentElectionKey(`${body}__${to}`), `${body}__${to}`);
  }
  for (const key of [...OTHERS, 'ireland-local-1999-06-10-ardee', 'belfast-county-borough-council__1961-06-29', '']) assert.equal(currentElectionKey(key), key);
});

test('Cookstown\'s by-election of 28 November 1973 is part of the day\'s one election of the district councils', () => {
  assert.equal(currentElectionKey('local-government-cookstown__1973-11-28'), 'local-government-local-government-districts__1973-11-28');
  assert.equal(currentElectionKey('local-government-cookstown-1973-11-28'), 'local-government-local-government-districts-1973-11-28');
  assert.equal(currentElectionKey('local-government-cookstown__1977-05-18'), 'local-government-cookstown__1977-05-18');
});

test('the 1999 local elections are filed under 11 June, every area of them; the other elections of those days stay', () => {
  assert.equal(existsSync(path.join(SOURCE, 'ireland-local', '1999-06-10')), false);
  assert.equal(readdirSync(path.join(SOURCE, 'ireland-local', '1999-06-11')).filter((f) => f !== '_index.json').length, 180);
  const dates = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections-source', 'data', 'elections_index.json'), 'utf8')).bodies
    .filter((/** @type {any} */ b) => b.slug === 'ireland-local' || b.name === 'Local Authorities of Ireland').flatMap((/** @type {any} */ b) => b.dates.map((/** @type {any} */ d) => d.date));
  assert.ok(dates.includes('1999-06-11'));
  assert.ok(!dates.includes('1999-06-10'));
  assert.ok(existsSync(path.join(SOURCE, 'european-parliament', '1999-06-10')));
  assert.ok(existsSync(path.join(SOURCE, 'ireland-european', '1999-06-11')));
});

test('the elections API answers an old key with a 301, keeping the rest of the request', async () => {
  for (const query of ['', '&constituency=3', '&contest=ardee', '&format=bundle&lite=1', '&view=detail', '&view=citations&constituencyName=Ardee', '&view=open-data']) {
    const res = await electionsApi(/** @type {any} */ ({ request: new Request(`https://civgraph.net/_api/elections?key=${OLD}${query}`), env: {} }));
    assert.equal(res.status, 301, query);
    assert.equal(res.headers.get('Location'), `https://civgraph.net/_api/elections?key=${NOW}${query}`);
  }
  assert.equal(retiredSlugRedirect(new URL('https://civgraph.net/_api/elections?view=contests&key=ireland-local-1999-06-10'))?.headers.get('Location'),
    'https://civgraph.net/_api/elections?view=contests&key=ireland-local-1999-06-11');
  for (const key of [NOW, ...OTHERS]) assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${key}`)), null, key);
});

test('the old election documents and detail files answer with the current ones', () => {
  for (const dir of ['elections-test2', 'election-provenance', 'elections-test2-summaries']) {
    assert.equal(renamedElectionUrl([dir, `${OLD}.json`]), `/render/metadata/${dir}/${NOW}.json`);
    for (const key of [NOW, ...OTHERS]) assert.equal(renamedElectionUrl([dir, `${key}.json`]), null, key);
  }
  assert.equal(renamedElectionUrl(['elections-test2.json']), null);
  for (const dir of ['elections', 'election-contests']) {
    assert.equal(movedPath(['details', dir, 'ireland-local-1999-06-10.json']), `/data/browse/details/${dir}/ireland-local-1999-06-11.json`);
    assert.equal(movedPath(['details', dir, 'ireland-local-1999-06-11.json']), null);
  }
});

test('the Elections app opens an old address, and a tool an old election, on the current one', () => {
  assert.equal(parseElectionsRoute('/elections/ireland-local-1999-06-10/').election, 'ireland-local-1999-06-11');
  const contest = parseElectionsRoute('/elections/ireland-local-1999-06-10/ardee/');
  assert.deepEqual([contest.view, contest.election, contest.contest], ['contest', 'ireland-local-1999-06-11', 'ardee']);
  const compare = parseElectionsRoute('/elections/compare/', '?a=ireland-local-1991-06-27&b=ireland-local-1999-06-10').query;
  assert.deepEqual([compare.get('a'), compare.get('b')], ['ireland-local-1991-06-27', 'ireland-local-1999-06-11']);
  assert.equal(parseElectionsRoute('/elections/data/', `?key=${OLD}`).query.get('key'), NOW);
  assert.equal(parseElectionsRoute('/elections/european-parliament-1999-06-10/').election, 'european-parliament-1999-06-10');
});

test('the Browse addresses of the round, its contests and its source, and the graph, follow by slug', () => {
  assert.equal(resolveElectionSlugAlias('ireland-local-1999-06-10'), 'ireland-local-1999-06-11');
  assert.equal(resolveElectionSourceSlugAlias('election-source-ireland-local-1999-06-10'), 'election-source-ireland-local-1999-06-11');
  const ledger = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections', 'published-graph-ids.json'), 'utf8')).ids;
  const areas = new Set(JSON.parse(readFileSync(path.join(SOURCE, 'ireland-local', '1999-06-11', '_index.json'), 'utf8')).map((/** @type {any} */ a) => a.file.replace(/\.json$/, '')));
  // An area since renamed (Muinebeag, Skibbereen) is known by its address of now.
  for (const area of [...areas]) areas.add(resolveElectionSlugAlias(`ireland-local-1999-06-11-${area}`).slice('ireland-local-1999-06-11-'.length));
  // Every published slug of the round is the round, its overall results or one of its areas now.
  const slugs = Object.entries({ ...ledger.contest, ...ledger.election }).map(([id, slug]) => String(slug === '=' ? id : slug)).filter((slug) => slug.startsWith('ireland-local-1999-06-10'));
  assert.ok(slugs.length > 180, `${slugs.length} published slugs`);
  for (const slug of slugs) {
    const rest = /^ireland-local-1999-06-11(?:-(.+))?$/.exec(resolveElectionSlugAlias(slug));
    assert.ok(rest && (!rest[1] || rest[1] === 'overall-results' || areas.has(rest[1])), slug);
  }
});

test('the open data release keeps the download names it published', () => {
  for (const [key, old] of Object.entries(OLD_FILE_KEYS)) for (const name of old) assert.equal(currentElectionKey(name), key);
  assert.deepEqual(OLD_FILE_KEYS[NOW], [OLD]);
});

test('the local government referendum of 1999 is filed under 11 June, and every old address of it answers', () => {
  const [oldSlug, slug] = [REFERENDUM_OLD.replace('__', '-'), REFERENDUM.replace('__', '-')];
  const root = path.join(SOURCE, 'ireland-referendum');
  assert.deepEqual(readdirSync(root).filter((d) => d.startsWith('1999-')).sort(), ['1999-06-11', '1999-06-11-recognition-for-local-government']);
  assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${REFERENDUM_OLD}&contest=county-cavan`))?.headers.get('Location'),
    `https://civgraph.net/_api/elections?key=${REFERENDUM}&contest=county-cavan`);
  assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${REFERENDUM}`)), null);
  assert.equal(renamedElectionUrl(['elections-test2', `${REFERENDUM_OLD}.json`]), `/render/metadata/elections-test2/${REFERENDUM}.json`);
  assert.equal(movedPath(['details', 'elections', `${oldSlug}.json`]), `/data/browse/details/elections/${slug}.json`);
  assert.equal(parseElectionsRoute(`/elections/${oldSlug}/county-cavan/`).election, slug);
  assert.equal(resolveElectionSourceSlugAlias(`election-source-${oldSlug}`), `election-source-${slug}`);
  const areas = new Set(readdirSync(path.join(root, '1999-06-11-recognition-for-local-government')).map((f) => f.replace(/.json$/, '')));
  const ledger = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections', 'published-graph-ids.json'), 'utf8')).ids;
  const slugs = Object.entries({ ...ledger.contest, ...ledger.election }).map(([id, s]) => String(s === '=' ? id : s)).filter((s) => s.startsWith(oldSlug));
  assert.ok(slugs.length >= 38, `${slugs.length} published slugs`);
  for (const old of slugs) {
    const now = resolveElectionSlugAlias(old);
    const area = now.slice(slug.length + 1);
    assert.ok(now.startsWith(slug) && (!area || area === 'overall-results' || areas.has(area)), old);
  }
});

test('the 2018 North Antrim recall petition is filed under 19 September, and every old address of it answers', () => {
  const [oldKey, key] = ['house-of-commons-of-the-united-kingdom__2018-08-29', 'house-of-commons-of-the-united-kingdom__2018-09-19'];
  const [oldSlug, slug] = [oldKey.replace('__', '-'), key.replace('__', '-')];
  const root = path.join(SOURCE, 'house-of-commons-of-the-united-kingdom');
  assert.deepEqual(readdirSync(root).filter((d) => /^2018-0[89]/.test(d)), ['2018-09-19']);
  // The API, the election documents and the detail files.
  for (const query of ['', '&contest=north-antrim', '&constituency=1', '&format=bundle&lite=1']) {
    assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${oldKey}${query}`))?.headers.get('Location'), `https://civgraph.net/_api/elections?key=${key}${query}`);
  }
  assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${key}`)), null);
  for (const dir of ['elections-test2', 'election-provenance', 'elections-test2-summaries']) assert.equal(renamedElectionUrl([dir, `${oldKey}.json`]), `/render/metadata/${dir}/${key}.json`);
  for (const dir of ['elections', 'election-contests']) assert.equal(movedPath(['details', dir, `${oldSlug}.json`]), `/data/browse/details/${dir}/${slug}.json`);
  // The Elections app's page and contest, Browse's election, contest and source pages.
  const contest = parseElectionsRoute(`/elections/${oldSlug}/north-antrim/`);
  assert.deepEqual([contest.view, contest.election, contest.contest], ['contest', slug, 'north-antrim']);
  assert.equal(parseElectionsRoute(`/elections/${oldSlug}/`).election, slug);
  assert.equal(resolveElectionSourceSlugAlias(`election-source-${oldSlug}`), `election-source-${slug}`);
  const ledger = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections', 'published-graph-ids.json'), 'utf8')).ids;
  const slugs = Object.entries({ ...ledger.contest, ...ledger.election }).map(([id, s]) => String(s === '=' ? id : s)).filter((s) => s.startsWith(oldSlug));
  assert.ok(slugs.length >= 3, `${slugs.length} published slugs`);
  for (const old of slugs) assert.ok(['', '-north-antrim', '-overall-results'].includes(resolveElectionSlugAlias(old).slice(slug.length)) && resolveElectionSlugAlias(old).startsWith(slug), old);
});

test('the Seanad by-election of 2001 is filed under its poll, 18 December, and every old address of it answers', () => {
  const [oldKey, key] = ['seanad-eireann__2001-12-20', 'seanad-eireann__2001-12-18'];
  const [oldSlug, slug] = [oldKey.replace('__', '-'), key.replace('__', '-')];
  assert.deepEqual(readdirSync(path.join(SOURCE, 'seanad-eireann')).filter((d) => d.startsWith('2001-12')), ['2001-12-18']);
  for (const query of ['', '&contest=agricultural-panel']) {
    assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${oldKey}${query}`))?.headers.get('Location'), `https://civgraph.net/_api/elections?key=${key}${query}`);
  }
  for (const dir of ['elections-test2', 'election-provenance', 'elections-test2-summaries']) assert.equal(renamedElectionUrl([dir, `${oldKey}.json`]), `/render/metadata/${dir}/${key}.json`);
  const contest = parseElectionsRoute(`/elections/${oldSlug}/agricultural-panel/`);
  assert.deepEqual([contest.view, contest.election, contest.contest], ['contest', slug, 'agricultural-panel']);
  assert.equal(resolveElectionSourceSlugAlias(`election-source-${oldSlug}`), `election-source-${slug}`);
  const ledger = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections', 'published-graph-ids.json'), 'utf8')).ids;
  const slugs = Object.entries({ ...ledger.contest, ...ledger.election }).map(([id, s]) => String(s === '=' ? id : s)).filter((s) => s.startsWith(oldSlug));
  assert.ok(slugs.length >= 3, `${slugs.length} published slugs`);
  for (const old of slugs) assert.ok(['', '-agricultural-panel', '-overall-results'].includes(resolveElectionSlugAlias(old).slice(slug.length)) && resolveElectionSlugAlias(old).startsWith(slug), old);
});

test('the two Seanad by-elections of 27 April 2018 are two contests, and the old contest address leads to the day that lists both', () => {
  const dir = path.join(SOURCE, 'seanad-eireann', '2018-04-27');
  const files = JSON.parse(readFileSync(path.join(dir, '_index.json'), 'utf8'));
  assert.deepEqual(files.map((/** @type {any} */ f) => [f.name, f.seats]), [['Agricultural Panel (Nominating Bodies Sub-Panel)', 1], ['Agricultural Panel (Oireachtas Sub-Panel)', 1]]);
  const winners = files.map((/** @type {any} */ f) => JSON.parse(readFileSync(path.join(dir, f.file), 'utf8')).Constituency);
  assert.deepEqual(winners.map((/** @type {any} */ c) => c.countGroup.map((/** @type {any} */ r) => [r.candidateName, r.Candidate_First_Pref_Votes])), [[['Ian Marshall', '']], [['Anthony Lawlor', '']]]);
  assert.ok(winners.every((/** @type {any} */ c) => c.countInfo.Candidates_Recorded === 'winners'));
  const slug = 'seanad-eireann-2018-04-27';
  assert.equal(resolveElectionSlugAlias(`${slug}-agricultural-panel`), slug);
  for (const now of ['', '-overall-results', '-agricultural-panel-nominating-bodies-sub-panel', '-agricultural-panel-oireachtas-sub-panel']) assert.equal(resolveElectionSlugAlias(slug + now), slug + now);
});

test('Coleraine and Limavady polled on 16 October 1946, and every old address of those elections, their contests, candidatures and members answers', async () => {
  const ledger = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections', 'published-graph-ids.json'), 'utf8')).ids;
  const index = JSON.parse(readFileSync(path.join(ROOT, 'data', 'elections-source', 'data', 'elections_index.json'), 'utf8')).bodies;
  const rounds = JSON.parse(readFileSync(path.join(ROOT, 'packages', 'registries', 'src', 'browser', 'election-groups.json'), 'utf8'));
  for (const [body, contests] of /** @type {[string, string[]][]} */ ([['coleraine-borough-council', ['aldermen', 'coleraine']], ['limavady-urban-district-council', ['limavady']]])) {
    const [oldKey, key, oldSlug, slug] = [`${body}__1946-09-18`, `${body}__1946-10-16`, `${body}-1946-09-18`, `${body}-1946-10-16`];
    assert.deepEqual(readdirSync(path.join(SOURCE, body)).filter((d) => d.startsWith('1946')), ['1946-10-16']);
    assert.deepEqual(readdirSync(path.join(SOURCE, body, '1946-10-16')).map((f) => f.replace('.json', '')).sort(), contests);
    const dates = index.find((/** @type {any} */ b) => b.slug === body).dates.map((/** @type {any} */ d) => d.date);
    assert.ok(dates.includes('1946-10-16') && !dates.includes('1946-09-18'), body);
    assert.ok(!JSON.stringify(rounds).includes(oldKey));
    // The API, the election documents, the detail files and the open data files.
    for (const query of ['', ...contests.map((c) => `&contest=${c}`), '&constituency=0', '&format=bundle&lite=1', '&view=detail']) {
      const res = await electionsApi(/** @type {any} */ ({ request: new Request(`https://civgraph.net/_api/elections?key=${oldKey}${query}`), env: {} }));
      assert.deepEqual([res.status, res.headers.get('Location')], [301, `https://civgraph.net/_api/elections?key=${key}${query}`]);
    }
    assert.equal(retiredSlugRedirect(new URL(`https://civgraph.net/_api/elections?key=${key}`)), null);
    for (const dir of ['elections-test2', 'election-provenance', 'elections-test2-summaries']) assert.equal(renamedElectionUrl([dir, `${oldKey}.json`]), `/render/metadata/${dir}/${key}.json`);
    for (const dir of ['elections', 'election-contests']) assert.equal(movedPath(['details', dir, `${oldSlug}.json`]), `/data/browse/details/${dir}/${slug}.json`);
    assert.deepEqual(OLD_FILE_KEYS[key], [oldKey]);
    // The Elections app's pages, and Browse's election, contest, overall-results and source pages.
    assert.equal(parseElectionsRoute(`/elections/${oldSlug}/`).election, slug);
    for (const c of contests) {
      const page = parseElectionsRoute(`/elections/${oldSlug}/${c}/`);
      assert.deepEqual([page.view, page.election, page.contest], ['contest', slug, c]);
    }
    for (const rest of ['', '-overall-results', ...contests.map((c) => `-${c}`)]) assert.equal(resolveElectionSlugAlias(oldSlug + rest), slug + rest);
    assert.equal(resolveElectionSourceSlugAlias(`election-source-${oldSlug}`), `election-source-${slug}`);

    // The graph: every id the ledger holds for the old date, and the candidatures under it, lead to
    // the entity of the new date. Built here as the graph builds them, with one person a contest.
    const pages = ['', 'overall-results', ...contests].map((c) => (c ? `${slug}-${c}` : slug));
    const person = 'cg:person:hugh-clements-139363';
    const entities = [
      { id: person, browseSlug: 'hugh-clements-139363' },
      ...pages.map((p) => ({ id: makeEntityId('election', p), browseSlug: p })),
      ...pages.slice(1).map((p) => ({ id: makeEntityId('contest', `${key}::${p}`), browseSlug: p, electionKey: key })),
      ...contests.flatMap((c) => [['cg:party:ni-labour', '', 'Elected'], ['', 'Ex-Servicemen', 'Not Elected'], ['', '', 'Elected']].map(([partyId, party, status]) => {
        const contestId = makeEntityId('contest', `${key}::${slug}-${c}`);
        return { id: makeEntityId('candidature', `${person}|${contestId}|${partyId || party}|${status}`), candidature: { personId: person, contestId, partyId, status, description: ['1946 election', party, status].filter(Boolean).join(' / ') } };
      })),
    ];
    const aliases = graphEntityAliases({ schemaVersion: 1, ids: {
      person: {},
      contest: Object.fromEntries(Object.entries(ledger.contest).filter(([id]) => id.startsWith(oldSlug))),
      election: Object.fromEntries(Object.entries(ledger.election).filter(([id]) => id.startsWith(oldSlug))),
    } }, entities, { keepOf: new Map() });
    assert.deepEqual(aliases.unresolved, []);
    const published = Object.entries({ ...ledger.contest, ...ledger.election }).filter(([id]) => id.startsWith(oldSlug));
    assert.equal(published.length, contests.length * 2 + 3, 'the round, its overall results twice and each contest twice');
    for (const type of ['contest', 'election']) {
      for (const [id, s] of Object.entries(ledger[type]).filter(([i]) => i.startsWith(oldSlug))) {
        const target = entities.find((e) => e.id === aliases.ids[`cg:${type}:${id}`]);
        assert.equal(target?.browseSlug, resolveElectionSlugAlias(String(s === '=' ? id : s)), id);
      }
    }
    for (const e of entities) {
      if (!('candidature' in e) || !e.candidature) continue;
      const { contestId, partyId, status, description } = e.candidature;
      const oldContest = Object.keys(aliases.ids).find((id) => id.startsWith('cg:contest:') && aliases.ids[id] === contestId);
      const party = partyId || (description.split(' / ').length > 2 ? description.split(' / ')[1] : '');
      assert.equal(aliases.ids[makeEntityId('candidature', `${person}|${oldContest}|${party}|${status}`)], e.id);
    }
  }
  // An id as the site published it: A. D. Sutherland's candidature for the Coleraine aldermen.
  const at = (/** @type {string} */ date) => makeEntityId('candidature', `cg:person:a-d-sutherland-138929|cg:contest:coleraine-borough-council-${date}-coleraine-borough-council-${date}-aldermen||Elected`);
  assert.equal(at('1946-09-18'), 'cg:candidature:cg-person-a-d-sutherland-138929-cg-contest-coleraine-borough-council-194-3fb79bc38eff');
});
