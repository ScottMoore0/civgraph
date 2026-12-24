/**
 * Links out (Elections benchmark improvement 9, approved 29 Nov 2026): an election's official result
 * volume (the election-context registry: data/registries/election-context.json), and the election
 * literature an archive holds (Irish Election Literature): a contest's items with the candidates each
 * is for, and an election's items about the election as a whole, read with the contest's or election's
 * citations (view=citations, field literature; w40-leaflets, 4 Dec 2026). Links only, never copies.
 * And the sections of books the site itself gives in full (sourceTexts of the same registry, 23 Dec 2026).
 * Pure: unit test elections-app-improve.test.mjs.
 */
import { esc, fmtDate } from './format.js';

/** The words of the links (each a line of data/i18n/strings/elections.txt). */
export const LINKS_TEXT = Object.freeze({
  volume: 'Official result volume',
  volumeNote: 'The official printed results, at the publisher\'s site.',
  literatureHeading: 'Election literature',
  literatureLead: 'Links to Irish Election Literature (irishelectionliterature.com), which holds these items. Civgraph keeps no copy.',
  posted: 'posted',
  sourceTexts: 'Read in full',
  sourceTextPages: 'pages {pages}',
  articlesHeading: 'Academic articles whose figures agree with these',
});

/**
 * @typedef {import('../../../pkg/registries/src/browser/election-context-facts.mjs').ResultVolume} ResultVolume
 * @typedef {import('../../../packages/types/index.js').ApiV1.ElectionsCitationsContestAnswer} CitationsAnswer
 * @typedef {NonNullable<CitationsAnswer['literature']>[number]} LiteratureItem  one item, with the candidates it is for
 */

/**
 * The academic articles whose figures for the whole election agree with these results: one folded
 * list with its count, each article linked, with the pages and which figures agree
 * (packages/core/src/article-agreements.mjs). '' where there are none.
 * @param {readonly { label: string, url: string, note?: string }[] | null | undefined} articles
 */
export function agreeingArticlesHtml(articles) {
  const list = (articles || []).filter((a) => /^https:\/\//i.test(String(a.url || '')) && a.label);
  if (!list.length) return '';
  return `<details class="cg-details el-articles"><summary>${esc(LINKS_TEXT.articlesHeading)} (${list.length})</summary><ul class="cg-citations">`
    + `${list.map((a) => `<li><a href="${esc(a.url)}" rel="noopener">${esc(a.label)}</a>${a.note ? ` <span class="el-muted">${esc(a.note)}</span>` : ''}</li>`).join('')}</ul></details>`;
}

/** @param {Record<string, ResultVolume>} volumes @param {string} electionKey */
export const volumeFor = (volumes, electionKey) => volumes[electionKey] || null;

/**
 * The election literature as a heading, the credit line and a list: each item's candidates (where it
 * names any), its title linked to the archive and the day posted. '' for none. Every text is escaped.
 * @param {ReadonlyArray<LiteratureItem> | null | undefined} items
 * @returns {string}
 */
export function literatureHtml(items) {
  const list = (items || []).filter((i) => /^https:\/\//i.test(String(i.url || '')) && String(i.title || '').trim());
  if (!list.length) return '';
  const row = (/** @type {LiteratureItem} */ i) => {
    const who = (i.candidates || []).map((c) => c.name).filter(Boolean).join(', ');
    const posted = i.published ? ` <span class="el-muted">${esc(LINKS_TEXT.posted)} ${esc(fmtDate(i.published))}</span>` : '';
    return `<li>${who ? `${esc(who)}: ` : ''}<a href="${esc(i.url)}" rel="noopener">${esc(i.title)}</a>${posted}</li>`;
  };
  return `<h3>${esc(LINKS_TEXT.literatureHeading)}</h3><p class="el-muted">${esc(LINKS_TEXT.literatureLead)}</p>`
    + `<ul class="el-literature">${list.map(row).join('')}</ul>`;
}

/**
 * The book sections the site gives in full that describe a body at this time, each linked, with its
 * pages. '' for none.
 * @param {ReadonlyArray<import('../../../pkg/registries/src/browser/election-context-facts.mjs').SourceText>} texts
 * @returns {string}
 */
export function sourceTextsHtml(texts) {
  if (!texts.length) return '';
  return `<div data-source-texts><h3>${esc(LINKS_TEXT.sourceTexts)}</h3><ul class="cg-citations">`
    + `${texts.map((t) => `<li><a href="${esc(t.path)}">${esc(t.title)}</a> <span class="el-muted">${esc(LINKS_TEXT.sourceTextPages.replace('{pages}', t.pages))}</span></li>`).join('')}</ul></div>`;
}
