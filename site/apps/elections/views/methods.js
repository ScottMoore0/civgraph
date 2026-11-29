/**
 * The methods page (/elections/methods/): how each figure the app works out, rather than reads
 * from a source, is made (lib/methods.js holds the words). Every worked-out figure in the app
 * links to its section here. The page reads nothing from the API; the transfer model's test
 * results come from the extracts' transfer table (lib/tables.js).
 */
import { esc, fmtInt } from '../lib/format.js';
import { METHODS, SEAT_TEST_TEXT, seatTestRows } from '../lib/methods.js';


/** The page's fixed words (keys of data/i18n/strings/elections.txt). */
export const METHODS_PAGE = Object.freeze({
  title: 'How the figures are worked out',
  lead: 'Most figures in this app are read from the sources each contest cites. These are the ones Civgraph works out, and exactly how. Each such figure links here from where it is shown.',
  contents: 'On this page',
  crumb: 'Elections',
});

/**
 * The transfer model's test table, into its holder on the seat-estimates section.
 * @param {HTMLElement} root @param {() => boolean} stale
 */
async function seatTest(root, stale) {
  const holder = root.querySelector('[data-seat-test]');
  if (!holder) return;
  // Loaded here, not at the top: the extracts' modules read the page's address when they load.
  const [{ transfersTable }, { extractsIndex }] = await Promise.all([import('../lib/tables.js'), import('../lib/duck.js')]);
  const [table, index] = await Promise.all([transfersTable().catch(() => null), extractsIndex().catch(() => null)]);
  if (stale()) return;
  const names = new Map((index?.bodies || []).map((b) => [b.slug, b.body]));
  const rows = seatTestRows(table, (slug) => names.get(slug) || slug);
  holder.innerHTML = rows.length ? `<div class="cg-table-wrap" tabindex="0" role="region" aria-label="${esc(SEAT_TEST_TEXT.caption)}"><table class="cg-table cg-table--compact el-seat-test">
    <caption>${esc(SEAT_TEST_TEXT.caption)}</caption>
    <thead><tr><th scope="col">${esc(SEAT_TEST_TEXT.body)}</th><th scope="col" class="num">${esc(SEAT_TEST_TEXT.contests)}</th><th scope="col" class="num">${esc(SEAT_TEST_TEXT.seats)}</th><th scope="col" class="num">${esc(SEAT_TEST_TEXT.model)}</th><th scope="col" class="num">${esc(SEAT_TEST_TEXT.quotas)}</th><th scope="col">${esc(SEAT_TEST_TEXT.used)}</th></tr></thead>
    <tbody>${rows.map((r) => `<tr data-body="${esc(r.slug)}"><th scope="row">${esc(r.name)}</th><td class="num">${fmtInt(r.contests)}</td><td class="num">${fmtInt(r.seats)}</td><td class="num">${fmtInt(r.model)}</td><td class="num">${fmtInt(r.quotas)}</td><td>${esc(r.used ? SEAT_TEST_TEXT.yes : SEAT_TEST_TEXT.no)}</td></tr>`).join('')}</tbody></table></div>`
    : `<p class="el-muted">${esc(SEAT_TEST_TEXT.none)}</p>`;
}

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} route @param {import('../app.js').ViewContext} [ctx] */
export async function render(root, route, ctx) {
  root.innerHTML = `
    <nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">${esc(METHODS_PAGE.crumb)}</a> › ${esc(METHODS_PAGE.title)}</nav>
    <header class="el-head"><h1>${esc(METHODS_PAGE.title)}</h1><p class="el-lead">${esc(METHODS_PAGE.lead)}</p></header>
    <nav class="el-methods-toc" aria-labelledby="el-methods-toc"><h2 id="el-methods-toc">${esc(METHODS_PAGE.contents)}</h2>
      <ul class="el-list">${METHODS.map((m) => `<li><a href="#${m.id}">${esc(m.title)}</a></li>`).join('')}</ul></nav>
    ${METHODS.map((m) => `<section class="el-method-section" aria-labelledby="${m.id}"><h2 id="${m.id}" tabindex="-1">${esc(m.title)}</h2>${m.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}${m.id === 'seat-estimates' ? '<div data-seat-test></div>' : ''}</section>`).join('')}`;
  // A link from a figure names a section (#swing): the router draws the page, then the browser
  // has nothing left to scroll to, so go to it here.
  const want = decodeURIComponent(location.hash.slice(1));
  const target = want ? root.querySelector(`[id="${CSS.escape(want)}"]`) : null;
  if (target instanceof HTMLElement && route.view === 'methods') {
    target.scrollIntoView();
    target.focus({ preventScroll: true });
  }
  // The test table loads after the page is drawn; a later view stops it changing this one.
  await seatTest(root, ctx ? ctx.stale : () => false);
  return METHODS_PAGE.title;
}
