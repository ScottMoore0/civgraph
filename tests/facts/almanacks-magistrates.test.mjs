import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The lists of "Magistrates of Towns" in the Dublin almanacks (w85-gaps-1):
// scripts/ingest/facts/import_books_offices.py --set almanacks-magistrates, from the committed rows.
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
const OUT = 'almanacks-magistrates.json';
const { tenures } = readJson(`data/offices/tenures/${OUT}`);
const others = readdirSync(path.join(ROOT, 'data/offices/tenures')).filter((f) => f.endsWith('.json') && f !== OUT).flatMap((f) => readJson(`data/offices/tenures/${f}`).tenures);
const { persons } = readJson('data/elections/persons/non-candidate-persons.json');
const { offices } = readJson('data/offices/offices.json');
const LISTS = [1768, 1769, 1773, 1780, 1785, 1786, 1793, 1794, 1795, 1796, 1797, 1799, 1806];
const YEARLY = /^(sovereign|mayor|provost|portreeve|burgomaster|sheriff|bailiff-(?!receiver))/;
const own = (t) => +t.personId >= 967001 && +t.personId <= 967999;
const at = (office, year) => tenures.filter((t) => t.officeId === office && +t.startBy <= year && +(t.stillInPostOn ?? t.startBy) >= year).map((t) => t.personId);

test('every term is a man in post in the year of a list: no start or end is claimed, and each list is cited', () => {
  assert.equal(tenures.length, 658);
  for (const t of tenures) {
    assert.ok(!t.start && !t.end && /^\d{4}$/.test(t.startBy), t.id);
    // the sheriffs of Londonderry are printed for the 2 February after the list
    // the Cork almanack of 1778 heads its list with that year
    const year = (y) => LISTS.includes(+y) || (/-cork-corporation$/.test(t.officeId) && +y === 1778) || (t.officeId === 'sheriff-londonderry-city' && LISTS.includes(+y - 1));
    assert.ok(year(t.startBy) && (!t.stillInPostOn || (year(t.stillInPostOn) && t.stillInPostOn > t.startBy)), t.id);
    assert.ok(t.citations.some((c) => /Almanac|Merlin/.test(c.title) && c.page), t.id);
    if (YEARLY.test(t.officeId) && t.stillInPostOn) assert.ok(+t.stillInPostOn - +t.startBy <= t.citations.filter((c) => /Almanac|Merlin/.test(c.title)).length - 1, `${t.id}: a yearly office over years no list covers`);
  }
});

test('a term another step holds is not entered again', () => {
  for (const t of tenures) {
    for (const o of others.filter((x) => x.officeId === t.officeId && x.personId === t.personId)) {
      const [c, d] = [(o.start ?? o.startBy).slice(0, 4), (o.end ?? o.stillInPostOn ?? o.start ?? o.startBy).slice(0, 4)];
      assert.ok((t.stillInPostOn ?? t.startBy) < c || t.startBy > d, `${t.id} and ${o.id}`);
    }
  }
});

test('a person Civgraph already had is used only with the reason written; the others are registered here', () => {
  const ids = new Set(persons.map((p) => p.personId));
  for (const t of tenures) {
    if (own(t)) assert.ok(ids.has(t.personId) && t.matchedBy.startsWith('registered by this step'), t.id);
    else assert.ok(/^the person Civgraph holds: .{60}/.test(t.matchedBy), t.id);
  }
});

test('one man of several towns is one person, and men of one name are not joined on it', () => {
  assert.equal(new Set([...at('portreeve-bannow', 1768), ...at('portreeve-clonmines', 1773), ...at('portreeve-fethard-wexford', 1769)]).size, 1);
  assert.equal(new Set([...at('recorder-athy-corporation', 1780), ...at('recorder-harristown-corporation', 1780), ...at('recorder-kildare-corporation', 1780)]).size, 1);
  assert.deepEqual(at('recorder-youghal-corporation', 1773), ['966072']); // James Dennis, named as Lord Chief Baron in 1780
  assert.ok(!at('sovereign-athlone', 1780).includes('126091')); // William Handcock, born in 1761
  assert.notEqual(at('recorder-galway-corporation', 1785)[0], at('town-clerk-galway-corporation', 1785)[0]); // James O'Hara the Younger and the Elder
  assert.equal(at('recorder-boyle-corporation', 1806)[0], '900828'); // George King, 3rd Earl of Kingston
  assert.deepEqual(at('recorder-boyle-corporation', 1799), []); // the 2nd Earl died that year: the list may mean him or the 3rd
  assert.notEqual(at('provost-askeaton', 1806)[0], at('deputy-provost-askeaton', 1806)[0]); // Richard Taylor and Richard Taylor jun.
  assert.notEqual(at('sovereign-athlone', 1768)[0], at('sovereign-athlone', 1796)[0]); // Richard Handcock, 28 years apart
});

test('no two offices of the towns share a name', () => {
  const used = new Set(tenures.map((t) => t.officeId));
  const names = offices.filter((o) => [...used].some((u) => o.name === offices.find((x) => x.id === u).name)).map((o) => o.name);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), []);
});

test('the aldermen of Cork in 1778 are the men who had been its mayors, in the order of their years', () => {
  const aldermen = tenures.filter((t) => t.officeId === 'alderman-cork-corporation').map((t) => t.personId).sort();
  assert.equal(aldermen.length, 19);
  const mayors = new Set(others.filter((o) => o.officeId === 'mayor-cork-corporation').map((o) => o.personId));
  for (const id of aldermen) assert.ok(mayors.has(id), id);
  assert.notEqual(at('deputy-recorder-cork-corporation', 1778)[0], at('town-clerk-youghal-corporation', 1780)[0]); // two men named William Jenkins, as far as the lists say
});
