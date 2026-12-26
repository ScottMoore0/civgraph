// Names of the Irish council electoral areas as the Department's results books head them: the import's
// misspellings corrected (area-names-2026-12-26), and ElectionsIreland.org's asterisk left off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/config/node';
import { summarizeResult } from '@civgraph/core/election-domain.mjs';
import { resolveElectionSlugAlias } from '@civgraph/core/election-slug-aliases.js';
import { resolveEntitySlugAlias } from '@civgraph/core/entity-slug-aliases.js';
import { applySourceCheckedFixes } from '../../scripts/build/election-manifest/corrections.mjs';

const ROUND = 'data/elections-source/data/elections/ireland-local';
/** @param {string} file */
const shown = (file) => {
  const at = path.join(REPO_ROOT, ROUND, `${file}.json`);
  const raw = JSON.parse(readFileSync(at, 'utf8'));
  return summarizeResult(applySourceCheckedFixes(at, raw), raw.constituency).constituency;
};

test('a misspelt area takes the name its results book prints', () => {
  for (const round of ['1974-06-18', '1979-06-07', '1985-06-20', '1991-06-27', '1999-06-11']) {
    assert.equal(shown(`${round}/skibereen`), 'Skibbereen');
    assert.equal(shown(`${round}/muinebhheag`), round.startsWith('1974') ? 'Muinebheag' : 'Muinebeag');
  }
  for (const round of ['1960-06-23', '1967-06-28']) assert.equal(shown(`${round}/mhuinebeag`), 'Muinebeag');
});

test('no area is shown with an asterisk, and a spelling the book itself used stands', () => {
  assert.equal(shown('1991-06-27/castlerea'), 'Castlerea');
  assert.equal(shown('1991-06-27/athlone-roscommon'), 'Athlone (Roscommon)');
  assert.equal(shown('1979-06-07/ennistymon'), 'Ennistymon');
  assert.equal(shown('1979-06-07/castleblaney'), 'Castleblaney');
});

test('the old addresses lead to the new', () => {
  assert.equal(resolveElectionSlugAlias('ireland-local-1979-06-07-skibereen'), 'ireland-local-1979-06-07-skibbereen');
  assert.equal(resolveElectionSlugAlias('ireland-local-1999-06-10-muinebhheag'), 'ireland-local-1999-06-11-muinebeag');
  assert.equal(resolveEntitySlugAlias('constituencies', 'ireland-local-mhuinebeag'), 'ireland-local-muinebeag');
});
