/**
 * The offices registry (data/offices) validates against its own schemas in data/schemas through
 * the registry checker exactly where scripts/lib/facts-model.mjs (ajv) does, and links to the
 * councils and parties registries.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import {
  allTenures, councilForInstitution, councilsForInstitution, institutionsById, jurisdictionFits, officesOfInstitution, tenuresOfOffice
} from '@civgraph/registries/offices.mjs';
import { compareDatePrefix } from '@civgraph/registries/dates.mjs';
import { partiesById } from '@civgraph/registries/parties.mjs';
import { loadFactsModel, schemaErrors } from '../../scripts/lib/facts-model.mjs';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';

const registry = loadRegistry('offices');
const clone = () => structuredClone(registry);

test('offices: valid, and the same files facts-model loads', () => {
  assert.deepEqual(registryErrors('offices', registry), []);
  const model = loadFactsModel(REPO_ROOT);
  assert.deepEqual(registry.offices, model.officesDoc);
  assert.deepEqual(registry.tenures, model.tenureDocs);
  assert.equal(allTenures(registry).length, model.tenures.length);
});

test('offices: the registry checker and ajv agree on broken documents', async () => {
  const cases = [
    (r) => { r.offices.offices[0].kind = 'emperor'; },
    (r) => { r.offices.offices[0].start = '1999-13-01'; },
    (r) => { delete r.offices.institutions[0].jurisdiction; },
    (r) => { const doc = Object.values(r.tenures)[0]; doc.tenures[0].citations = [{}]; },
    (r) => { const doc = Object.values(r.tenures)[0]; doc.tenures[0].personId = 'x'; }
  ];
  for (const [i, mutate] of cases.entries()) {
    const broken = clone();
    mutate(broken);
    const ours = registryErrors('offices', broken);
    const theirs = await schemaErrors({ ...loadFactsModel(REPO_ROOT), officesDoc: broken.offices, tenureDocs: broken.tenures }, REPO_ROOT);
    assert.equal(ours.length > 0, theirs.length > 0, `case ${i}: ours ${ours.slice(0, 2)} / ajv ${theirs.slice(0, 2)}`);
    assert.ok(ours.length > 0, `case ${i} should fail`);
  }
});

test('offices: checks beyond the schema', () => {
  const badInst = clone();
  badInst.offices.offices[0].institution = 'nowhere';
  assert.ok(registryErrors('offices', badInst).some((e) => /unknown institution/.test(e)));
  const badOffice = clone();
  Object.values(badOffice.tenures)[0].tenures[0].officeId = 'nowhere';
  assert.ok(registryErrors('offices', badOffice).some((e) => /unknown office/.test(e)));
});

test('offices: dated jurisdictions: a tenure must fall within a period of its office jurisdiction', () => {
  const sf = institutionsById(registry).get('party-sinn-fein');
  assert.ok(sf?.jurisdictions);
  // the 1917 president (de Valera) and a 2013 Dáil spokesperson both fall within Ireland 1905-
  assert.equal(jurisdictionFits(sf, 'ireland', ['1917-10']), true);
  assert.equal(jurisdictionFits(sf, 'ireland', ['2013', '2016']), true);
  // a Northern Ireland office held in 1917 falls in no period: Northern Ireland begins at partition
  assert.equal(jurisdictionFits(sf, 'northern-ireland', ['1917-10']), false);
  assert.equal(jurisdictionFits(sf, 'northern-ireland', ['1998', '2007']), true);
  assert.equal(jurisdictionFits(sf, 'united-kingdom', null), false);
  // an undated institution keeps the one-jurisdiction rule
  const uup = institutionsById(registry).get('party-uup');
  assert.equal(uup?.jurisdictions, undefined);
  assert.equal(jurisdictionFits(uup, 'northern-ireland', ['1921']), true);
  assert.equal(jurisdictionFits(uup, 'ireland', ['1921']), false);
  // a period with an end: Democratic Left to 23 January 1999
  const dl = institutionsById(registry).get('party-democratic-left');
  assert.equal(jurisdictionFits(dl, 'ireland', ['1992', '1999']), true);
  assert.equal(jurisdictionFits(dl, 'ireland', ['1999-02']), false);
  assert.equal(compareDatePrefix('1970', '1970-01-11'), 0);
  assert.ok(compareDatePrefix('1969-12', '1970-01-11') < 0);

  const president = registry.offices.offices.find((o) => o.id === 'sinn-fein-president');
  assert.equal(president?.institution, 'party-sinn-fein');
  assert.ok(tenuresOfOffice(registry, 'sinn-fein-president').some((t) => (t.start || '').startsWith('1917')));
  const spokes = registry.offices.offices.filter((o) => o.id.startsWith('sinn-fein-spokesperson-'));
  assert.equal(spokes.length, 49);   // 35, Taoiseach and Whip from the yearbooks (w59-academic), Brexit from the 2018 front bench (w60-data), and 11 from the 2002 list (w65-nealon)
  assert.ok(spokes.every((o) => o.institution === 'party-sinn-fein' && o.jurisdiction === 'ireland'));
  // 46, 12 from the 2013 front bench a second source settled (w58-facts) and 35 yearbook tenures (w59-academic), one of them the same term as a 2013 one, and two more confirmed on the page images (w60-data: Brexit 2018, transport 2011), and 14 of June 2002 (w65-nealon)
  assert.equal(spokes.reduce((n, o) => n + tenuresOfOffice(registry, o.id).length, 0), 108);
  assert.ok(spokes.some((o) => tenuresOfOffice(registry, o.id).some((t) => t.startBy === '2012-12-31')));
  // a 2013 Dáil spokesperson tenure passes the checker
  const in2013 = clone();
  const doc = in2013.tenures['journal-stage5.json'];
  const held = doc.tenures.find((t) => t.officeId.startsWith('sinn-fein-spokesperson-'));
  doc.tenures.push({ ...structuredClone(held), id: `${held.officeId}:${held.personId}:2013-03`, start: '2013-03', startPrecision: 'month', startBy: undefined, end: '2013-12', endPrecision: 'month' });
  delete doc.tenures.at(-1).startBy;
  assert.deepEqual(registryErrors('offices', in2013), []);
  assert.equal(institutionsById(registry).has('party-sinn-fein-oireachtas'), false);
  assert.deepEqual(registry.offices.institutions.filter((i) => i.partyId === 'sinn-fein').map((i) => i.id), ['party-sinn-fein']);

  // the checker fails: the 1917 president as a Northern Ireland office; a period before partition; a period with no evidence
  const asNi = clone();
  asNi.offices.offices.find((o) => o.id === 'sinn-fein-president').jurisdiction = 'northern-ireland';
  assert.ok(registryErrors('offices', asNi).some((e) => /sinn-fein-president:112666.*falls in no northern-ireland period of party-sinn-fein/.test(e)));
  const early = clone();
  early.offices.institutions.find((i) => i.id === 'party-sinn-fein').jurisdictions[1].from = '1918';
  assert.ok(registryErrors('offices', early).some((e) => /begins before partition \(1921-05-03\)/.test(e)));
  const bare = clone();
  const period = bare.offices.institutions.find((i) => i.id === 'party-sinn-fein').jurisdictions[1];
  delete period.note;
  assert.ok(registryErrors('offices', bare).some((e) => /neither a citation nor a note/.test(e)));
  const outside = clone();
  outside.offices.institutions.find((i) => i.id === 'party-sinn-fein').jurisdiction = 'united-kingdom';
  assert.ok(registryErrors('offices', outside).some((e) => /none of its jurisdictions is/.test(e)));
});

test('offices: Fianna Fáil and the Green Party cover both jurisdictions, open, from cited dates (owner, 15 Dec 2026)', () => {
  const byId = institutionsById(registry);
  const periods = (/** @type {string} */ id) => byId.get(id)?.jurisdictions?.map((p) => [p.jurisdiction, p.from, p.until ?? null]);
  assert.deepEqual(periods('party-fianna-fail'), [['ireland', '1926-05-16', null], ['northern-ireland', '2007-12-10', null]]);
  assert.deepEqual(periods('party-green-ie'), [['ireland', '1981-12', null], ['northern-ireland', '1990-02-12', '2006'], ['northern-ireland', '2006', null]]);
  for (const id of ['party-fianna-fail', 'party-green-ie']) assert.ok(byId.get(id)?.jurisdictions?.every((p) => p.citations?.length), `${id}: every period is cited`);
  assert.match(byId.get('party-fianna-fail')?.jurisdictions?.[1].note ?? '', /no candidates there since/);
  // The Green Party in Northern Ireland keeps its own entity; no second institution stands for it.
  assert.ok(partiesById(loadRegistry('parties')).has('green-party-ni'));
  assert.equal(registry.offices.institutions.some((i) => i.partyId === 'green-party-ni'), false);
});

test('offices: links to the councils and parties registries', () => {
  const councils = loadRegistry('councils');
  const parties = partiesById(loadRegistry('parties'));
  const unlinked = [];
  for (const inst of registry.offices.institutions.filter((i) => i.kind === 'council')) {
    if (!councilForInstitution(councils, inst.id)) unlinked.push(inst.id);
  }
  // Belfast's institution stands for a succession of three councils (councilsForInstitution);
  // the Republic's stand for councils of before 2014, outside the registry's dated councils (Dublin and Cork at first,
  // the others with the Irish Almanacs' heads of councils, w64-yearbooks).
  assert.ok(['council-cork', 'council-dublin', 'council-carlow'].every((id) => unlinked.includes(id)));
  const south = new Set(registry.offices.institutions.filter((i) => i.jurisdiction === 'ireland').map((i) => i.id));
  assert.deepEqual(unlinked.filter((id) => !south.has(id)), ['council-belfast']);
  assert.deepEqual(councilsForInstitution(councils, 'council-belfast').map((c) => c.id),
    ['belfast-county-borough-council', 'ni-1973-belfast', 'ni-2014-belfast']);
  assert.deepEqual(councilsForInstitution(councils, 'council-dublin'), []);
  for (const id of [...registry.offices.institutions, ...registry.offices.offices].map((x) => x.partyId).filter(Boolean)) {
    assert.ok(parties.has(id), `partyId ${id} is a parties-registry entity`);
  }
  const derry = institutionsById(registry).get('council-derry');
  assert.equal(councilForInstitution(councils, derry.id).id, 'ni-1973-derry');
  const office = officesOfInstitution(registry, 'council-derry')[0];
  assert.ok(office);
  assert.ok(Array.isArray(tenuresOfOffice(registry, office.id)));
});
