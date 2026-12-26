/**
 * What people wrote in the 1901 and 1911 censuses (site/pages/census-answers.html), its lists and its address: pure, no DOM.
 *
 * A county's answers on a subject are one table, <county>-<subject>.csv: the answer as the archive copied it, its class (a
 * number of index.json's list for the subject: the census office's class and today's group), and the people who gave it in each
 * census. The most given come first (scripts/ingest/census/returns_answers.py).
 */

/** @typedef {{ answer: string, census: string, today: string, people: (number | null)[], folded: string }} Answer */
/** @typedef {{ counties: Record<string, string>, subjects: Record<string, { classes: [string, string][] }> }} AnswerIndex */
/** @typedef {{ county: string, subject: string, q: string }} AnswerState */

/** Dated: a file on the data origin is never overwritten, so corrected tables take a new folder. */
export const ANSWERS_FOLDER = 'data/census/derived/census-answers-2026-12-26';
export const SUBJECTS = ['occupation', 'birthplace', 'religion', 'reading-and-writing', 'irish-language'];
export const PAGE_SIZE = 100;

/**
 * The page's words that its script writes. `different` is pages.census_answers.different of data/i18n/strings/pages.txt; the
 * others are lines the site already has (Year, People, "Nothing found." and "The census figures could not be loaded.").
 */
export const ANSWERS_TEXT = Object.freeze({
  year: 'Year',
  people: 'People',
  different: 'Different answers',
  none: 'Nothing found.',
  failed: 'The census figures could not be loaded.',
});

/** Text folded for matching. @param {string} text */
export const foldAnswer = (text) => text.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The page's state from its address; a subject it does not know is the first. @param {string} search @returns {AnswerState} */
export function readAnswerState(search) {
  const params = new URLSearchParams(search);
  const county = String(params.get('county') || '').toLowerCase();
  const subject = String(params.get('subject') || '');
  return { county: /^[a-z-]+$/.test(county) ? county : '', subject: SUBJECTS.includes(subject) ? subject : String(SUBJECTS[0]), q: String(params.get('q') || '').slice(0, 60) };
}

/** @param {AnswerState} state */
export function answerSearch({ county, subject, q }) {
  const params = new URLSearchParams();
  if (county) params.set('county', county);
  if (subject !== SUBJECTS[0]) params.set('subject', subject);
  if (q) params.set('q', q);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** A county table's rows as answers. @param {Record<string, string>[]} rows @param {[string, string][]} classes @returns {Answer[]} */
export const answersOf = (rows, classes) => rows.map((row) => {
  const answer = row['Answer'] || '';
  const [census = '', today = ''] = classes[Number(row['Class'])] || [];
  return { answer, census, today, people: [row['1901'], row['1911']].map((n) => (n ? Number(n) : null)), folded: foldAnswer(`${answer} ${census} ${today}`) };
});

/** The answers that hold every word typed, in their answer or their class. @param {Answer[]} answers @param {string} q */
export function findAnswers(answers, q) {
  const words = foldAnswer(q).split(' ').filter(Boolean);
  return words.length ? answers.filter(({ folded }) => words.every((word) => folded.includes(word))) : answers;
}

/** The people who gave these answers in 1901 and in 1911, and how many different answers they gave. @param {Answer[]} answers */
export const answerCounts = (answers) => [1901, 1911].map((year, at) => ({
  year, people: answers.reduce((sum, { people }) => sum + (people[at] || 0), 0), different: answers.filter(({ people }) => people[at]).length,
}));
