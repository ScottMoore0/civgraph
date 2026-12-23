// @ts-check
/**
 * The academic articles whose figures for a whole election agree with the sum of its contests on
 * Civgraph (data/elections/article-agreements.json, written by
 * scripts/ingest/facts/import_papers_agreements.py; owner approval of 23 Dec 2026). A general
 * election is discussed in up to nineteen of them, so each is listed once for the election, in a
 * folded list on the election's page, and not on every contest. References only.
 * Pure. Unit test article-agreements.test.mjs.
 */

/** The list's heading, on the election's record page and in the Elections app. */
export const AGREEING_ARTICLES_HEADING = 'Academic articles whose figures agree with these';

/**
 * @typedef {'candidates' | 'electorate' | 'figures' | 'seats' | 'turnout' | 'valid poll' | 'vote shares' | 'votes'} AgreedFigure
 * @typedef {{ doi: string, agrees: AgreedFigure[], pages?: string }} Agreement
 * @typedef {{ works: Record<string, string>, elections: Record<string, Agreement[]> }} AgreementsDocument
 * @typedef {{ label: string, url: string, note: string }} AgreeingArticle  the article, its link, and its pages with which figures agree
 */

/**
 * Each election's articles as references, in the order of their titles.
 * @param {AgreementsDocument} doc
 * @returns {Map<string, AgreeingArticle[]>}
 */
export function articlesByElection(doc) {
  /** @type {Map<string, AgreeingArticle[]>} */
  const out = new Map();
  for (const [key, list] of Object.entries(doc.elections || {})) {
    const articles = list.map((a) => ({
      label: doc.works[a.doi] || a.doi,
      url: `https://doi.org/${a.doi}`,
      note: `${a.pages ? `${a.pages}: ` : ''}${a.agrees.join(', ')}`,
    }));
    articles.sort((a, b) => a.label.localeCompare(b.label, 'en'));
    if (articles.length) out.set(key, articles);
  }
  return out;
}
