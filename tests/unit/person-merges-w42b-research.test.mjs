// The two pairs w42b-research settled by research (owner, 5 Dec 2026 night: "Research them" / "Research him";
// merge only where a confirming fact turns up beyond name and seat, the research rule of 5 Dec 2026), as they
// stand in the committed person registry. Evidence and citations: the person_id_confirmed_merges.csv rows.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const at = (file) => new URL(`../../data/elections/persons/${file}`, import.meta.url);
const { entities } = JSON.parse(readFileSync(at('person_registry.json'), 'utf8'));
const byId = new Map(entities.map((e) => [e.personId, e]));
const confirmedLines = readFileSync(at('person_id_confirmed_merges.csv'), 'utf8').split(/\r?\n/).filter(Boolean).slice(1);
const redirect = new Map(confirmedLines.map((l) => l.split(',')).map(([keep, drop]) => [Number(drop), Number(keep)]));
const ours = confirmedLines.filter((l) => l.includes('(w42b-research, owner 5 Dec 2026 night')).map((l) => l.split(',').slice(0, 2).map(Number));

/** [keep, drop, first year, last year, candidacies] of the merged person. */
const MERGED = [
  [121970, 128022, 1987, 1991, 2], // Fred Leavy: panel beater of Greenfield, Maynooth, in 1987 and 1991
  [144203, 148184, 1930, 1949, 5] // Joseph Annett, Kilkeel RD Ballymartin: the retiring member in the 1949 nominations
];

test('W42BR-01 each researched pair is one person and the drop id redirects to the live keep', () => {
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
