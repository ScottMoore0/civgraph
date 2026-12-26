// What people wrote in the 1901 and 1911 censuses (site/pages/census-answers.html). The fixture is a cut of the real tables:
// Leitrim's 130 most given answers on religion and six on occupation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseCsv } from '@civgraph/core/csv.mjs';
import { REPO_ROOT } from '@civgraph/config/node';
import { ANSWERS_TEXT, SUBJECTS, answerSearch, answersOf, findAnswers, peopleOfAnswers, readAnswerState } from '../../site/assets/pages/js/census-answers-model.js';

const fixture = (file) => readFileSync(new URL(`../fixtures/census-answers/${file}`, import.meta.url), 'utf8');
const { subjects } = JSON.parse(fixture('index.json'));
const religion = answersOf(parseCsv(fixture('leitrim-religion.csv')).rows, subjects.religion.classes);
const page = readFileSync(path.join(REPO_ROOT, 'site/pages/census-answers.html'), 'utf8');

test('an answer is as it was written, beside its class, its group today and its people', () => {
  assert.deepEqual({ ...religion[1], folded: undefined }, { answer: 'R Catholic', census: 'Roman Catholics', today: 'Roman Catholic', people: [7773, 4474], folded: undefined });
  assert.deepEqual(peopleOfAnswers(religion), [68501, 63123]);
});

test('an answer is found by its words or by its class', () => {
  assert.deepEqual(findAnswers(religion, 'wesleyan').map(({ answer }) => answer).slice(0, 1), ['Wesleyan Methodist']);
  assert.ok(findAnswers(religion, 'protestant episcopalians').some(({ answer }) => answer === 'Church of Ireland'));
  assert.equal(findAnswers(religion, 'zzz').length, 0);
  assert.equal(findAnswers(religion, ' ').length, religion.length);
});

test('the address keeps the county, the subject and the words', () => {
  assert.deepEqual(readAnswerState('?county=Leitrim&subject=religion&q=wes'), { county: 'leitrim', subject: 'religion', q: 'wes' });
  assert.deepEqual(readAnswerState('?county=../x&subject=names'), { county: '', subject: 'occupation', q: '' });
  for (const state of [{ county: 'cork-city', subject: 'birthplace', q: 'co cork' }, { county: '', subject: 'occupation', q: '' }]) assert.deepEqual(readAnswerState(answerSearch(state)), state);
});

test('the page offers every subject, and its keyed words are the strings file\'s', () => {
  assert.deepEqual([...page.matchAll(/<option value="([a-z-]+)">/g)].map(([, value]) => value), SUBJECTS);
  const strings = readFileSync(path.join(REPO_ROOT, 'data/i18n/strings/pages.txt'), 'utf8');
  for (const [key, text] of [['count', ANSWERS_TEXT.count], ['count_one', ANSWERS_TEXT.countOne], ['none', ANSWERS_TEXT.none], ['failed', ANSWERS_TEXT.failed]]) assert.ok(strings.includes(`@pages.census_answers.${key} ${text} ¦`), key);
  for (const key of ['title', 'lead', 'as_copied', 'archive_link']) assert.ok(page.includes(strings.split(`@pages.census_answers.${key} `)[1].split(' ¦')[0]), key);
});
