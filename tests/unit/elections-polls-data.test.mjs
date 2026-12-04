/**
 * The polls page's data (scripts/build/elections-app/polls-data.mjs): every poll cited, figures
 * only under terms that allow them. The figures are private (owner, 4 Dec 2026), kept outside the
 * repository in CIVGRAPH_POLLS_DIR: the checks on them run when that folder is there and are
 * skipped, saying so, when it is not. The checks themselves are tested on a made-up sample.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { pollProblems, pollsDir, readPolls } from '../../scripts/build/elections-app/polls-data.mjs';

const dir = pollsDir();
const SKIP = dir ? false : 'CIVGRAPH_POLLS_DIR is not set (or has no polls.json): the private poll figures are not checked in this run';

/** A made-up sample: two pollsters, one whose terms allow figures and one citation-only. */
const sample = () => ({
  polls: {
    schemaVersion: 1,
    checked: '2026-01-01',
    jurisdictions: { 'x-body': { body: 'x', baseElection: 'x__2025-01-01', since: '2025-01-01', seats: 10, parties: ['a', 'b', '@others'] } },
    datasets: {},
    polls: [
      { id: 'x-body:open-co:2026-01-01', jurisdiction: 'x-body', pollster: 'open-co', client: null, fieldworkStart: null, fieldworkEnd: '2026-01-01', published: null, sample: 1000, method: null,
        figures: { a: 50, b: 40, '@others': 10 }, figuresFrom: 'pollster-report', citations: [{ url: 'https://example.org/1', host: 'example.org' }], foundVia: null, note: null },
      { id: 'x-body:closed-co:2026-01-02', jurisdiction: 'x-body', pollster: 'closed-co', client: null, fieldworkStart: null, fieldworkEnd: '2026-01-02', published: null, sample: null, method: null,
        figures: null, figuresFrom: null, citations: [{ url: 'https://example.org/2', host: 'example.org' }], foundVia: null, note: null },
    ],
  },
  sources: {
    schemaVersion: 1,
    checked: '2026-01-01',
    sources: [
      { id: 'open-co', name: 'Open Co', url: 'https://example.org/', covers: 'x-body', termsUrl: null, termsClass: 'open', termsQuote: null },
      { id: 'closed-co', name: 'Closed Co', url: 'https://example.org/', covers: 'x-body', termsUrl: null, termsClass: 'citation-only', termsQuote: null },
    ],
  },
});

test('the checks pass a sound sample and catch figures kept against the terms, an uncited poll and a stray party', () => {
  const ok = sample();
  assert.deepEqual(pollProblems(/** @type {any} */ (ok.polls), /** @type {any} */ (ok.sources)), []);
  const bad = sample();
  const closed = /** @type {any} */ (bad.polls.polls[1]);
  closed.figures = { a: 50, b: 40, '@others': 10 };
  closed.figuresFrom = 'pollster-report';
  bad.polls.polls[0].citations = [];
  bad.polls.polls[0].figures = { ...bad.polls.polls[0].figures, 'no-such-party': 0 };
  const problems = pollProblems(/** @type {any} */ (bad.polls), /** @type {any} */ (bad.sources)).join('\n');
  assert.match(problems, /closed-co's terms are citation-only/);
  assert.match(problems, /no citation/);
  assert.match(problems, /party no-such-party/);
});

test('the private polls pass their checks', { skip: SKIP }, () => {
  const { polls, sources } = readPolls(/** @type {string} */ (dir));
  assert.deepEqual(pollProblems(polls, sources), []);
  assert.ok(polls.polls.filter((p) => p.pollster === 'lucidtalk').every((p) => p.figures === null), 'LucidTalk: citations only');
});

test('no poll figures or pollster terms are in the repository', () => {
  for (const rel of ['data/elections/polls/polls.json', 'data/elections/polls/sources.json', 'packages/api/src/handlers/elections-preview/polls.data.js']) {
    assert.throws(() => readFileSync(new URL(`../../${rel}`, import.meta.url)), /ENOENT/, `${rel} must not exist (CIVGRAPH_POLLS_DIR holds the polls)`);
  }
});
