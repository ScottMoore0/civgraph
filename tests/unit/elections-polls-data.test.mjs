/**
 * The polls page's data (data/elections/polls/, scripts/build/elections-app/polls-data.mjs): every
 * poll cited, figures only under terms that allow them, and the built module up to date.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MODULE_FILE, POLLS_FILE, SOURCES_FILE, pollProblems, pollsModule } from '../../scripts/build/elections-app/polls-data.mjs';

const read = (/** @type {string} */ rel) => JSON.parse(readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8'));
const polls = read(POLLS_FILE);
const sources = read(SOURCES_FILE);

test('the polls pass their checks', () => {
  assert.deepEqual(pollProblems(polls, sources), []);
});

test('the checks catch figures kept against the terms, an uncited poll and a stray party', () => {
  const bad = structuredClone(polls);
  const lucid = bad.polls.find((/** @type {any} */ p) => p.pollster === 'lucidtalk');
  lucid.figures = { 'sinn-fein': 30, dup: 25, alliance: 15, uup: 10, sdlp: 10, '@others': 10 };
  lucid.figuresFrom = 'pollster-report';
  bad.polls[0].citations = [];
  bad.polls[1].figures = { ...(bad.polls[1].figures || {}), 'no-such-party': 0 };
  const problems = pollProblems(bad, sources).join('\n');
  assert.match(problems, /lucidtalk's terms are citation-only/);
  assert.match(problems, /no citation/);
  assert.match(problems, /party no-such-party/);
});

test('the module the Function imports is built from the data (run scripts/build/elections-app/polls-data.mjs)', () => {
  assert.equal(readFileSync(new URL(`../../${MODULE_FILE}`, import.meta.url), 'utf8'), pollsModule(polls, sources));
});
