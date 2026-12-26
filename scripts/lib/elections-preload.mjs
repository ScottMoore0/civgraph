/**
 * Which modules each view of the Elections app needs at once, so its page can ask for them all
 * together instead of finding them one import at a time (w47-elections-ux, 6 Dec 2026).
 *
 * The page (site/apps/elections/index.template.html) carries the lists between its
 * elections:modules comments, as JSON its first inline script reads: the shell's modules, then each
 * view's own, as positions in the page's import map (which holds each module's versioned address).
 * scripts/build/stamp-import-maps.mjs writes them after the import map; elections-app-ux.test.mjs
 * holds the page to them.
 */
import { SITE } from '@civgraph/config';
import { ROI_LOCAL_BODY_SLUG, ROI_STAGGERED_LOCAL_YEARS } from '@civgraph/core/roi-local-years.mjs';
import { expectedImports, readServed, staticGraph } from './import-map.mjs';

export const ELECTIONS_PAGE = 'apps/elections/index.html';
const APP = '/apps/elections/';

/** The block of the page that holds the lists. */
export const MODULES_BLOCK = /(<!-- elections:modules -->)[\s\S]*?(<!-- \/elections:modules -->)/;

/** Modules a view always loads with import(), which its static imports do not show. @type {Readonly<Record<string, readonly string[]>>} */
const ALWAYS = Object.freeze({
  home: ['lib/duck.js'], body: ['lib/duck.js'], map: ['lib/duck.js'], methods: ['lib/duck.js', 'lib/tables.js'],
  swing: ['lib/duck.js', 'lib/tables.js'], notional: ['lib/tables.js'],
});

/** The app's views and their modules, from app.js's VIEWS table. @param {string} source */
export function viewModules(source) {
  return Object.fromEntries([...source.matchAll(/^\s{2}'?([\w-]+)'?: \(\) => import\('\.\/(views\/[\w-]+\.js)'\)/gm)].map((m) => [String(m[1]), String(m[2])]));
}

/**
 * The lists: `shell` and one per view (without the shell's), as positions in the sorted import map.
 * `lateSummary`: the election slugs whose summary the page does not ask for early (a pattern), the
 * polling days of the Republic's staggered local years, as one may be council statistics only, with
 * no summary (w52-local-stat-dates-2): the view asks for it once the detail says it has contests.
 * @returns {{ data: string, views: Record<string, number[]>, lateSummary: string }}
 */
export function preloadLists() {
  const order = new Map(Object.keys(expectedImports(`${APP}app.js`)).map((file, i) => [file, i]));
  const at = (/** @type {Iterable<string>} */ files) => [...files].map((f) => {
    const i = order.get(f);
    if (i === undefined) throw new Error(`${f} is not in the Elections page's import map`);
    return i;
  }).sort((a, b) => a - b);
  const shell = staticGraph(`${APP}app.js`);
  /** @type {Record<string, number[]>} */
  const views = { shell: at(shell) };
  for (const [view, file] of Object.entries(viewModules(readServed(`${APP}app.js`.slice(1)).toString('utf8')))) {
    const all = new Set([file, ...(ALWAYS[view] || [])].flatMap((f) => [APP + f, ...staticGraph(APP + f)]));
    views[view] = at([...all].filter((f) => !shell.has(f)));
  }
  return { data: SITE.dataOrigin, views, lateSummary: `^${ROI_LOCAL_BODY_SLUG}-(${ROI_STAGGERED_LOCAL_YEARS.join('|')})-` };
}

/** The page's block with its lists written in. @param {string} html */
export const withPreloadLists = (html) => html.replace(MODULES_BLOCK, (_, open, close) => `${open}<script type="application/json" id="el-modules">${JSON.stringify(preloadLists())}</script>${close}`);
