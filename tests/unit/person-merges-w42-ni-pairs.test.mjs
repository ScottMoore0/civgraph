// The NI councillor pairs settled by w42-ni-pairs (owner approval of 5 Dec 2026, items 5 and 6: research
// each pair and merge only where a confirming fact turns up beyond "same name, same seat, consecutive
// rounds"; keep the rest apart), as they stand in the committed person registry. Evidence and
// citations: the person_id_confirmed_merges.csv and person_id_kept_apart.csv rows themselves.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const at = (file) => new URL(`../../data/elections/persons/${file}`, import.meta.url);
const { entities } = JSON.parse(readFileSync(at('person_registry.json'), 'utf8'));
const byId = new Map(entities.map((e) => [e.personId, e]));
const confirmedLines = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
const redirect = new Map(confirmedLines.map((l) => l.split(',')).map(([keep, drop]) => [Number(drop), Number(keep)]));
const ours = confirmedLines.filter((l) => l.includes('(w42-ni-pairs, research rule approved by the owner 5 Dec 2026')).map((l) => l.split(',').slice(0, 2).map(Number));
const keptApart = readFileSync(at('person_id_kept_apart.csv'), 'utf8').split(/\r?\n/).filter((l) => l.includes('w42-ni-pairs, 5 Dec 2026'));

/** [keep, drop, first year, last year, candidacies] of the merged person. */
const MERGED = [
  [139560, 142080, 1961, 1967, 3], // R. Nicholl, Limavady UD: outgoing member in the 1964 nominations
  [140959, 143306, 1964, 1967, 2], // H. Golding, Newry UD West Ward: breadserver/bread salesman, the household's move
  [144203, 146402, 1930, 1949, 5], // Joseph Annett, South Down RD Ballymartin: 'outgoing member' in 1933 (1949 joined by w42b-research)
  [147733, 150756, 1933, 1936, 2] // D. M'Clure, Magherafelt RD Salterstown: a sitting member in 1935
];

test('W42NP-01 each confirmed pair is one person and the drop id redirects to the live keep', () => {
  assert.deepEqual(ours.map(([keep, drop]) => `${keep}<-${drop}`).sort(), MERGED.map(([keep, drop]) => `${keep}<-${drop}`).sort());
  for (const [keep, drop, first, last, candidacies] of MERGED) {
    const e = byId.get(keep);
    assert.ok(e, `${keep} is live`);
    assert.ok(!byId.has(drop), `${drop} is retired`);
    assert.equal(redirect.get(drop), keep, `${drop} redirects to ${keep}`);
    assert.equal(e.firstYear, first, `${keep} first year`);
    assert.equal(e.lastYear, last, `${keep} last year`);
    assert.equal(e.candidacies, candidacies, `${keep} candidacies`);
  }
});

test('W42NP-02 Joseph Fisher (Newry UD North Ward 1936, 1939) stays one person, merged by w41-ni-merges', () => {
  assert.ok(byId.has(141671));
  assert.ok(!byId.has(141672));
  assert.equal(redirect.get(141672), 141671);
});

test('W42NP-03 the pairs research did not tie stay two people, with kept-apart rows', () => {
  // Finegan: w42b-decisions (owner approval of 5 Dec 2026) joined the 1908 man 136460 to the 1905-11 member
  // 135765 on a later report (person-decisions-w42b.test.mjs); the 1899 member 136461 stays apart.
  for (const [a, b] of [[136461, 135765], [135586, 135871]]) {
    assert.ok(byId.has(a) && byId.has(b), `${a} and ${b} are both live`);
    assert.ok(!redirect.has(a) && !redirect.has(b), `${a} and ${b} redirect nowhere`);
  }
  assert.equal(keptApart.length, 2, 'Lockhart and Finegan rows');
  assert.ok(keptApart.some((l) => l.startsWith('James Lockhart|UUP,James Lockhart|,')));
  assert.ok(keptApart.some((l) => l.startsWith('Daniel Finegan|Nationalist Party,Daniel Finegan|,')));
});
