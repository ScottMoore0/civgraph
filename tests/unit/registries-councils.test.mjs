/**
 * The councils registry (data/registries/councils.json) is valid, its callers read it, and it
 * says exactly what the lists it replaces still say. Each parity half is skipped once its literal
 * is gone (packages/registries/src/legacy-sources.mjs returns null for it). Since r2-pipeline the registry file
 * itself is the source: the council seed went with the manifest builder's, election-names' and
 * the grouped build's literals; since reg-app (8 Nov 2026) the map app's (src/ni-local-groups.mjs,
 * src/catalogue/search.js) are gone too, and their tests hold what those modules export to the
 * registry's views.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuilderSource } from '../../scripts/lib/builder-source.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { councilSources } from '@civgraph/registries/legacy-sources.mjs';
import {
  boundaryChanges, catalogueBodyAliases, catalogueCouncilNames, councilNameOn, councilsById, manifestCouncilSets,
  niCouncils1923to67BodySlugs, niLocalGroupSlugs, normalizeCouncilName
} from '@civgraph/registries/councils.mjs';
import { NI_COUNCIL_SLUGS, NI_LOCAL_TIERS, councilTier } from '@civgraph/map/ni-local-groups.mjs';
import { electionAliases } from '@civgraph/map/catalogue/search.js';
import { canonicalElectionTitle } from '../../scripts/lib/election-names.mjs';
import { authorityStems, councilTypeOf } from '../../scripts/build/build-ni-local-grouped.mjs';

const registry = loadRegistry('councils');
const src = councilSources();
const sorted = (x) => [...x].sort();
const clone = () => structuredClone(registry);
const read = (rel) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

test('councils: the registry passes its schema and checks', () => {
  assert.deepEqual(registryErrors('councils', registry), []);
  assert.equal(registry.councils.length, 168);
});

test('councils: the manifest builder and election-names read the registry', () => {
  const manifest = readBuilderSource('scripts/build/build-test2-election-manifest.mjs');
  assert.match(manifest, /manifestCouncilSets\(loadRegistry\('councils'\)\)/);
  assert.ok(!manifest.includes("'aghalee-rural-district-council'"), 'no council slug literal left in the manifest builder');
  const names = read('scripts/lib/election-names.mjs');
  for (const view of ['eraTitles(COUNCILS)', 'plainTitleBodies(COUNCILS)', 'pre1973CouncilBodyNames(COUNCILS)']) assert.ok(names.includes(view), view);
  // The sets as they were when the literals went (7 Nov 2026), by size.
  const sets = manifestCouncilSets(registry);
  const n1923 = niCouncils1923to67BodySlugs(registry).size;
  assert.equal(sets.resultsOnly1923to67.size, n1923 + 1);
  assert.equal(sets.pre1973.size, n1923 + 17);
  assert.deepEqual([...sets.pr1920Only], ['londonderry-county-borough-council']);
  assert.equal(sets.armaghPilot.size, 13);
  assert.equal(sets.localGovernmentBodies.size, 36);
});

test('councils: the grouped build\'s council type is councilTier for every council body', () => {
  const slugs = new Set([
    ...registry.councils.map((c) => c.bodySlug).filter(Boolean),
    ...src.electionsIndex.bodies.map((b) => b.slug)
  ]);
  for (const slug of slugs) assert.equal(councilTypeOf(slug), councilTier(slug), slug);
});

test('councils: the grouped build\'s former district names (formerStems)', () => {
  // AUTHORITY_STEM_ALIASES as it was when it moved into the registry (7 Nov 2026).
  const before = {
    'east-down-rural-district-council': ['east down', 'downpatrick'],
    'south-down-rural-district-council': ['south down', 'kilkeel'],
    'north-down-rural-district-council': ['north down', 'newtownards'],
    'trillick-rural-district-council': ['trillick', 'irvinestown no 2'],
    'belleek-rural-district-council': ['belleek', 'ballyshannon no 2']
  };
  for (const [slug, stems] of Object.entries(before)) assert.deepEqual(authorityStems(slug), stems, slug);
  assert.equal(registry.councils.filter((c) => c.formerStems).length, 5);
});

test('councils: src/ni-local-groups.mjs reads NI_COUNCIL_SLUGS and NI_LOCAL_TIERS from the registry', () => {
  assert.deepEqual(sorted(NI_COUNCIL_SLUGS), sorted(niLocalGroupSlugs(registry)));
  assert.equal(NI_COUNCIL_SLUGS.size, 84);
  const withLevels = Object.entries(registry.types).filter(([, type]) => type.levels);
  assert.deepEqual(Object.keys(NI_LOCAL_TIERS), withLevels.map(([id]) => id));
  for (const [type, { label, levels }] of withLevels) assert.deepEqual(NI_LOCAL_TIERS[type], { label, levels }, type);
  for (const c of registry.councils.filter((x) => x.generation === 'pre-1973')) {
    assert.equal(councilTier(c.bodySlug), c.type, c.id);
  }
});

test('councils: a council\'s name on each poll date is the one canonicalElectionTitle uses', () => {
  const byId = councilsById(registry);
  let checked = 0;
  for (const body of src.electionsIndex.bodies) {
    const c = byId.get(body.slug);
    if (!c?.names) continue;
    for (const { date } of body.dates) {
      const year = String(date).slice(0, 4);
      assert.equal(canonicalElectionTitle({ body: body.name, date, bodySlug: body.slug }), `${year} ${councilNameOn(c, date)} election`, `${c.id} ${date}`);
      checked += 1;
    }
  }
  assert.ok(checked > 200, `checked ${checked} polls`);
});

test('councils: src/catalogue/search.js names the councils and their aliases from the registry', () => {
  const joined = (names) => names.join(' ');
  const local = (date) => electionAliases({ bodySlug: 'local-government', date });
  assert.ok(local('1973-05-30').endsWith(joined(catalogueCouncilNames(registry, { generation: '1973' }))));
  assert.ok(local('2014-05-22').endsWith(joined(catalogueCouncilNames(registry, { generation: '2014' }))));
  assert.ok(electionAliases({ bodySlug: 'ireland-local', date: '2019-05-24' })
    .endsWith(joined(catalogueCouncilNames(registry, { generation: '2014', jurisdiction: 'ireland' }))));
  assert.equal(catalogueCouncilNames(registry, { generation: '1973' }).length, 26);
  assert.equal(catalogueCouncilNames(registry, { generation: '2014' }).length, 11);
  assert.equal(catalogueCouncilNames(registry, { generation: '2014', jurisdiction: 'ireland' }).length, 31);
  const aliases = catalogueBodyAliases(registry);
  assert.equal(Object.keys(aliases).length, 82);
  for (const [slug, words] of Object.entries(aliases)) {
    assert.ok(councilTier(slug), slug);
    assert.equal(electionAliases({ bodySlug: slug, date: '1950-05-01' }), words, slug);
  }
});

test('councils: counties, offices institutions and the scrapers\' lists', () => {
  for (const c of registry.councils) {
    if (c.generation === 'pre-1973') assert.deepEqual(c.counties, src.counties.pre1973Councils[c.id], c.id);
    if (c.generation === '1973') assert.deepEqual(c.counties, src.counties.districts1973[c.name], c.id);
  }
  const institutions = new Set(src.offices.institutions.map((i) => i.id));
  const linked = registry.councils.filter((c) => c.officesInstitution);
  for (const c of linked) assert.ok(institutions.has(c.officesInstitution), c.id);
  // One council per institution, but for Belfast's, which stands for its three councils in succession.
  const shared = linked.filter((c) => c.officesInstitution === 'council-belfast').map((c) => c.id);
  assert.deepEqual(shared, ['belfast-county-borough-council', 'ni-1973-belfast', 'ni-2014-belfast']);
  const single = linked.filter((c) => c.officesInstitution !== 'council-belfast');
  assert.equal(new Set(single.map((c) => c.officesInstitution)).size, single.length, 'one council per institution');

  const byWebKey = new Map(registry.councils.filter((c) => c.websites).map((c) => [c.websites.key, c.websites.hosts]));
  if (src.councilWebsites) assert.deepEqual(new Map(src.councilWebsites.map(([k, hosts]) => [k, hosts])), byWebKey);
  const wiki = (gen) => new Map(registry.councils.filter((c) => c.generation === gen && c.wikipedia).map((c) => [c.wikipedia.key, c.wikipedia.titleVariants]));
  if (src.wikipedia1973) assert.deepEqual(wiki('1973'), new Map(src.wikipedia1973.map((w) => [w.key, w.variants])));
  if (src.wikipedia2014) assert.deepEqual(wiki('2014'), new Map(src.wikipedia2014.map((w) => [w.key, w.variants])));
  // The comparison scraper's forms (compareTitleVariants, which it reads since 19 Nov 2026) are
  // title forms of the same council, fewer "District Council" forms and its comparison name first.
  for (const c of registry.councils.filter((x) => x.wikipedia?.compareTitleVariants)) {
    assert.equal(c.generation, '1973', c.id);
    for (const v of c.wikipedia.compareTitleVariants) assert.ok(c.wikipedia.titleVariants.includes(v), `${c.id}: ${v}`);
    assert.notDeepEqual(c.wikipedia.compareTitleVariants, c.wikipedia.titleVariants, `${c.id}: give compareTitleVariants only when they differ`);
  }
  for (const w of src.wikipedia1973Compare || []) {
    for (const v of w.variants) assert.ok(wiki('1973').get(w.key).includes(v), `${w.key}: ${v}`);
  }
  for (const [stem, [name, aliases]] of Object.entries(src.officesCouncils || {})) {
    const c = registry.councils.find((x) => x.officialName === name && x.officesInstitution === `council-${stem}`)
      || registry.councils.find((x) => x.officialName === name);
    if (['belfast', 'dublin', 'cork'].includes(stem)) continue; // one institution, several councils
    assert.ok(c, `ef_offices ${stem}`);
    assert.deepEqual(c.officialNameAliases, aliases);
  }
});

test('councils: every 1973 and 2014 council is accounted for with relations', () => {
  const ni1973 = registry.councils.filter((c) => c.generation === '1973');
  const ni2014 = registry.councils.filter((c) => c.generation === '2014' && c.jurisdiction === 'northern-ireland');
  assert.equal(ni1973.length, 26);
  assert.equal(ni2014.length, 11);
  // Every 1973 council has a 2014 successor and every 2014 one a predecessor (Belfast's by the
  // 2008 Act, cited: research of 7 Nov 2026).
  for (const c of ni1973) assert.ok(c.successors?.some((s) => s.id.startsWith('ni-2014-')), c.id);
  for (const c of ni2014) assert.ok(c.predecessors?.length, c.id);
});

test('councils: the checks reject what the schema cannot', () => {
  const dup = clone();
  dup.councils.push({ ...dup.councils[0] });
  assert.ok(registryErrors('councils', dup).some((e) => /duplicate id|also on/.test(e)));

  const oneSided = clone();
  const c = oneSided.councils.find((x) => x.successors);
  c.successors.push({ id: 'ni-2014-belfast', basis: [{ type: 'overlap', source: 'data/x.json' }] });
  assert.ok(registryErrors('councils', oneSided).some((e) => /does not list it/.test(e)));

  const badType = clone();
  badType.councils[0].type = 'parish';
  assert.ok(registryErrors('councils', badType).some((e) => /not declared/.test(e)));

  const badRef = clone();
  badRef.councils.find((x) => x.aldermenOf).aldermenOf = 'nowhere-council';
  assert.ok(registryErrors('councils', badRef).some((e) => /aldermenOf/.test(e)));

  const badSchema = clone();
  badSchema.councils[0].generation = '1898';
  assert.ok(registryErrors('councils', badSchema).some((e) => /generation/.test(e)));
});

test('councils: councilNameOn picks the era a date falls in', () => {
  const byId = councilsById(registry);
  const kilkeel = byId.get('kilkeel-urban-district-council');
  assert.equal(councilNameOn(kilkeel, '1936-05-15'), 'Kilkeel Town Commissioners');
  assert.equal(councilNameOn(kilkeel, '1937-04-01'), 'Kilkeel Urban District Council');
  assert.equal(councilNameOn(kilkeel, '1920-01-15'), 'Kilkeel Urban District Council');
  const strabane = byId.get('strabane-urban-district-council');
  assert.equal(councilNameOn(strabane, '1899'), 'Strabane Town Commissioners');
  assert.equal(councilNameOn(strabane, '1902-01-15'), 'Strabane Urban District Council');
  assert.equal(councilNameOn(byId.get('ni-1973-derry'), '1990'), 'Derry');
  assert.equal(normalizeCouncilName('Newry No. 2 Rural District Council'), 'newry no 2 rural district council');
});

test('councils: the researched councils are named, related and cited', () => {
  const byId = councilsById(registry);
  const names = {
    'belleek-rural-district-council': 'Belleek Rural District Council',
    'clones-no-2-rural-district-council': 'Clones No. 2 Rural District Council',
    'trillick-rural-district-council': 'Trillick Rural District Council',
    'craigavon-urban-district-council': 'Urban District of Craigavon',
    'londonderry-urban-district-council': 'Urban District of Londonderry'
  };
  for (const [id, name] of Object.entries(names)) {
    assert.equal(byId.get(id).name, name, id);
    assert.ok(byId.get(id).findings?.some((f) => f.about === 'name' && f.sources.every((s) => s.startsWith('cite:'))), id);
  }
  assert.equal(registry.councils.filter((c) => c.name === null).length, 0, 'every council is named');
  const successor = (from, to) => byId.get(from).successors?.find((s) => s.id === to);
  assert.ok(successor('belleek-rural-district-council', 'irvinestown-rural-district-council'));
  assert.ok(successor('clones-no-2-rural-district-council', 'lisnaskea-rural-district-council'));
  assert.ok(successor('trillick-rural-district-council', 'omagh-rural-district-council'));
  assert.ok(successor('lurgan-rural-district-council', 'craigavon-urban-district-council'));
  assert.ok(successor('ni-1973-belfast', 'ni-2014-belfast'));
  assert.ok(successor('belfast-county-borough-council', 'ni-1973-belfast'));
  for (const c of Object.values(registry.citations)) assert.match(c.url, /^https:\/\//);
});

test('election findings: the orders of the Belfast Gazette on how and when councils were elected', () => {
  const byId = new Map(registry.councils.map((c) => [c.id, c]));
  const el = (id) => (byId.get(id).findings || []).filter((f) => f.about === 'elections');
  const all = registry.councils.flatMap((c) => el(c.id));
  assert.equal(all.length, 49);
  for (const f of all) assert.ok(f.sources.every((s) => /^cite:belfast-gazette-\d{4}-\d\d-\d\d-p\d+$/.test(s)), f.text);
  // ten urban districts went back to yearly elections in 1923; Newcastle asked for its order to be revoked
  assert.equal(all.filter((f) => /^By an order of \d+ November 1922 one third/.test(f.text)).length, 10);
  assert.match(el('newcastle-urban-district-council')[0].text, /revoked on 18 April 1923/);
  assert.match(el('fermanagh-county-council')[0].text, /a new council of 20 was elected on 28 May 1924/);
});

test('councils: the census boundary-change register (w40, census reports 1926-71)', () => {
  const changes = boundaryChanges(registry);
  assert.equal(changes.length, 61);
  assert.deepEqual(changes.map((c) => c.date), [...changes.map((c) => c.date)].sort(), 'in date order');
  for (const c of changes) {
    assert.match(c.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(c.sources.length && c.sources.every((s) => /^cite:census-19(26|37|51|61|66|71)-/.test(s)), c.text);
  }
  const belfastRd = changes.find((c) => c.date === '1958-04-01');
  assert.deepEqual(sorted(belfastRd.councils), sorted([
    'antrim-rural-district-council', 'belfast-rural-district-council', 'larne-rural-district-council',
    'lisburn-rural-district-council', 'newtownabbey-urban-district-council'
  ]));
  const donaghadee = councilsById(registry).get('donaghadee-urban-district-council');
  assert.deepEqual(donaghadee.findings.filter((f) => f.about === 'boundary').map((f) => f.date), ['1937-05-15']);
  // A change recorded on two councils is one entry; different texts on one day stay apart.
  const fake = clone();
  const f = { about: 'boundary', date: '1930-01-01', text: 'x', sources: ['cite:census-1926-down-report'] };
  fake.councils.find((c) => c.id === 'bangor-borough-council').findings.push(f);
  fake.councils.find((c) => c.id === 'newry-urban-district-council').findings.push({ ...f });
  assert.equal(boundaryChanges(fake).filter((c) => c.date === '1930-01-01').length, 1);
  fake.councils.find((c) => c.id === 'warrenpoint-urban-district-council').findings.push({ ...f, text: 'y' });
  assert.equal(boundaryChanges(fake).filter((c) => c.date === '1930-01-01').length, 2);
});

test('councils: a finding carries a date exactly when it is about a boundary', () => {
  const undated = clone();
  delete undated.councils.find((c) => c.id === 'donaghadee-urban-district-council').findings[0].date;
  assert.ok(registryErrors('councils', undated).some((e) => /boundary finding needs its date/.test(e)));
  const dated = clone();
  dated.councils.find((c) => c.findings?.some((f) => f.about === 'abolished')).findings.find((f) => f.about === 'abolished').date = '1959-05-29';
  assert.ok(registryErrors('councils', dated).some((e) => /only a boundary finding carries a date/.test(e)));
});

test('councils: the checks reject an unknown or unused citation and a split offices institution', () => {
  const unknown = clone();
  unknown.councils.find((c) => c.id === 'ni-2014-belfast').findings[0].sources.push('cite:no-such-source');
  assert.ok(registryErrors('councils', unknown).some((e) => /cites unknown source no-such-source/.test(e)));
  const unused = clone();
  unused.citations['spare-source'] = { title: 'A source', cites: 'p. 1' };
  assert.ok(registryErrors('councils', unused).some((e) => /citation spare-source is not cited/.test(e)));
  const split = clone();
  split.councils.find((c) => c.id === 'armagh-county-council').officesInstitution = 'council-belfast';
  assert.ok(registryErrors('councils', split).some((e) => /council-belfast: linked to .* not one succession/.test(e)));
});
