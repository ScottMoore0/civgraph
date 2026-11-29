/**
 * The open data page (/elections/data/, owner decision O-A, 29 Nov 2026): Civgraph's election
 * results under CC BY 4.0, the bulk files and each election's CSV and JSON, the credits and
 * licence statements, what is left out and why, and the API. Reads the release's index through
 * the API (/_api/elections?view=open-data); the files themselves are on the public bucket.
 * ?key= opens the page on one election's files (the Browse election pages link here).
 */
import { DATA_ORIGIN, OPEN_DATA_PREFIX } from '../config.js';
import { esc, fmtInt } from '../lib/format.js';
import { openDataIndex } from '../lib/api.js';

/** The page's fixed words (keys of data/i18n/strings/elections.txt). */
export const DATA_PAGE = Object.freeze({
  title: 'Data and API',
  lead: 'Civgraph\'s election results, free to reuse under the Creative Commons Attribution 4.0 licence: every election as CSV and JSON, the whole set in bulk, and the same records from the API.',
  crumb: 'Elections',
  licence: 'Licence',
  credit: 'Credit',
  creditsHead: 'Sources used with credit',
  statementsHead: 'Licence statements',
  bulk: 'Bulk files',
  file: 'File',
  rows: 'Rows',
  size: 'Size',
  readme: 'Columns and notes: README.txt and datapackage.json.',
  each: 'Each election',
  body: 'Body',
  date: 'Date',
  election: 'Election',
  contests: 'Contests',
  withheld: 'Left out',
  files: 'Files',
  counts: 'counts',
  excludedHead: 'What is left out',
  excludedLead: 'Figures that rest only on these sources are used to cross-check only, and are not in the downloads. Every row names the source it rests on.',
  withheldTotal: '{n} contests are left out for this reason; the withheld list names them, with no figures.',
  apiHead: 'API',
  apiLead: 'The same records as JSON, free and without a key. Answers change only by addition.',
  apiIndex: 'every route and its parameters',
  apiOpenapi: 'the OpenAPI description of every answer',
  apiElections: 'every election',
  apiContest: 'one contest with its candidates and counts',
  apiRelease: 'the release: licence, files, every election',
  apiElection: 'one election of the release',
  apiLookup: 'a place\'s contests and winners',
  apiFair: 'At most 150 requests in 10 seconds from one address. For whole datasets use the files above.',
  missing: 'The downloads are not published yet.',
  allBodies: 'Every body',
  pick: 'Show',
});

/** @param {string} pattern @param {Record<string, string>} values */
const fill = (pattern, values) => pattern.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
/** @param {number} bytes */
const size = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * The API examples: a path and what it answers.
 * @param {string | null} key  an election to show in the examples
 */
export function apiExamples(key) {
  const k = encodeURIComponent(key || 'dail-eireann__2024-11-29');
  return [
    ['/api/v1/', DATA_PAGE.apiIndex],
    // arch-ok R5: a link for readers to the OpenAPI document, not an answer this page reads
    ['/api/v1/openapi.json', DATA_PAGE.apiOpenapi],
    ['/api/v1/elections', DATA_PAGE.apiElections],
    [`/api/v1/elections?key=${k}&constituency=0`, DATA_PAGE.apiContest],
    ['/api/v1/elections?view=open-data', DATA_PAGE.apiRelease],
    [`/api/v1/elections?view=open-data&key=${k}`, DATA_PAGE.apiElection],
    ['/api/v1/elections?view=lookup&q=BT9', DATA_PAGE.apiLookup],
  ];
}

/** @param {HTMLElement} root @param {import('../lib/route.js').Route} route @param {import('../app.js').ViewContext} ctx */
export async function render(root, route, ctx) {
  const head = `<nav class="el-crumbs" aria-label="Breadcrumb"><a href="/elections/">${esc(DATA_PAGE.crumb)}</a> › ${esc(DATA_PAGE.title)}</nav>
    <header class="el-head"><h1>${esc(DATA_PAGE.title)}</h1><p class="el-lead">${esc(DATA_PAGE.lead)}</p></header>`;
  const wantKey = route.query.get('key') || '';
  const api = `<section aria-labelledby="el-data-api"><h2 id="el-data-api">${esc(DATA_PAGE.apiHead)}</h2><p>${esc(DATA_PAGE.apiLead)}</p>
    <ul class="el-list">${apiExamples(wantKey || null).map(([path, what]) => `<li><a href="${esc(path)}"><code>${esc(path)}</code></a>: ${esc(what)}</li>`).join('')}</ul>
    <p class="el-muted">${esc(DATA_PAGE.apiFair)}</p></section>`;
  /** @type {import('../lib/api.js').OpenDataIndex | null} */
  let index = null;
  try {
    index = await openDataIndex();
  } catch (err) {
    // Not uploaded (404) or no bucket bound (503): the page says the downloads are not out.
    const status = /** @type {{ status?: number }} */ (err)?.status;
    if (status !== 404 && status !== 503) throw err;
  }
  if (ctx.stale()) return DATA_PAGE.title;
  if (!index) {
    root.innerHTML = `${head}<p class="cg-notice">${esc(DATA_PAGE.missing)}</p>${api}`;
    return DATA_PAGE.title;
  }
  const base = index.baseUrl || `${DATA_ORIGIN}/${OPEN_DATA_PREFIX}`;
  const href = (/** @type {string} */ rel) => esc(base + rel);
  const totals = index.totals || {};
  const bodies = [...new Map(index.elections.map((e) => [e.bodySlug || '', e.body || ''])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const wanted = wantKey ? index.elections.find((e) => e.key === wantKey || e.slug === wantKey) : null;
  const pickBody = route.query.get('body') || wanted?.bodySlug || '';
  const rows = index.elections.filter((e) => (wanted ? e.key === wanted.key : !pickBody || e.bodySlug === pickBody));
  root.innerHTML = `${head}
    <section aria-labelledby="el-data-licence"><h2 id="el-data-licence">${esc(DATA_PAGE.licence)}</h2>
      <p><a href="${esc(index.licence.url)}" rel="license">${esc(index.licence.name)}</a>. ${esc(DATA_PAGE.credit)}: ${esc(index.licence.credit)}.</p>
      ${index.attribution.credits.length ? `<h3>${esc(DATA_PAGE.creditsHead)}</h3><ul class="el-list">${index.attribution.credits.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
      ${index.attribution.statements.length ? `<h3>${esc(DATA_PAGE.statementsHead)}</h3><ul class="el-list">${index.attribution.statements.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
    </section>
    <section aria-labelledby="el-data-bulk"><h2 id="el-data-bulk">${esc(DATA_PAGE.bulk)}</h2>
      <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-data-bulk"><table class="cg-table cg-table--compact">
        <thead><tr><th scope="col">${esc(DATA_PAGE.file)}</th><th scope="col" class="num">${esc(DATA_PAGE.rows)}</th><th scope="col" class="num">${esc(DATA_PAGE.size)}</th></tr></thead>
        <tbody>${index.bulk.map((f) => `<tr><th scope="row"><a href="${href(f.path)}">${esc(f.path)}</a></th><td class="num">${f.rows === undefined ? '' : fmtInt(f.rows)}</td><td class="num">${esc(size(f.bytes))}</td></tr>`).join('')}</tbody>
      </table></div>
      <p class="el-muted">${esc(DATA_PAGE.readme)}</p>
    </section>
    <section aria-labelledby="el-data-each"><h2 id="el-data-each">${esc(DATA_PAGE.each)}</h2>
      <form class="el-data-filter" method="get" action="/elections/data/"><label for="el-data-body">${esc(DATA_PAGE.body)}</label>
        <select id="el-data-body" name="body"><option value="">${esc(DATA_PAGE.allBodies)}</option>${bodies.map(([slug, name]) => `<option value="${esc(slug)}"${slug === pickBody ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select>
        <button type="submit" class="cg-button">${esc(DATA_PAGE.pick)}</button></form>
      <div class="cg-table-wrap" tabindex="0" role="region" aria-labelledby="el-data-each"><table class="cg-table cg-table--compact" data-open-data-elections>
        <thead><tr><th scope="col">${esc(DATA_PAGE.date)}</th><th scope="col">${esc(DATA_PAGE.election)}</th><th scope="col" class="num">${esc(DATA_PAGE.contests)}</th><th scope="col" class="num">${esc(DATA_PAGE.withheld)}</th><th scope="col">${esc(DATA_PAGE.files)}</th></tr></thead>
        <tbody>${rows.map((e) => `<tr data-key="${esc(e.key)}"><td>${esc(e.date)}</td><th scope="row">${e.slug ? `<a href="/elections/${esc(e.slug)}/">${esc(e.title)}</a>` : esc(e.title)}</th><td class="num">${fmtInt(e.contests)}</td><td class="num">${e.withheld ? fmtInt(e.withheld) : ''}</td>
          <td>${[e.files['csv'] ? `<a href="${href(e.files['csv'])}">CSV</a>` : '', `<a href="${href(e.files['json'] || '')}">JSON</a>`, e.files['counts'] ? `<a href="${href(e.files['counts'])}">${esc(DATA_PAGE.counts)}</a>` : ''].filter(Boolean).join(' · ')}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>
    <section aria-labelledby="el-data-excluded"><h2 id="el-data-excluded">${esc(DATA_PAGE.excludedHead)}</h2><p>${esc(DATA_PAGE.excludedLead)}</p>
      <ul class="el-list">${index.excludedSources.map((x) => `<li>${esc(x.name)}${x.licence ? ` (${esc(x.licence)})` : ''}</li>`).join('')}</ul>
      <p class="el-muted">${esc(fill(DATA_PAGE.withheldTotal, { n: fmtInt(totals['contestsWithheld'] || 0) }))} <a href="${href('bulk/civgraph-elections-withheld.csv')}">civgraph-elections-withheld.csv</a></p>
    </section>
    ${api}`;
  const select = /** @type {HTMLSelectElement | null} */ (root.querySelector('#el-data-body'));
  const filter = root.querySelector('form.el-data-filter');
  filter?.addEventListener('submit', (event) => {
    event.preventDefault();
    const href2 = select?.value ? `/elections/data/?${new URLSearchParams({ body: select.value })}` : '/elections/data/';
    ctx.navigate(href2, { keepScroll: true });
  }, { signal: ctx.signal });
  return DATA_PAGE.title;
}
