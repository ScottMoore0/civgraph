// @ts-check
/**
 * The Downloads page's body, as HTML: a table for each group, the maps and the statistics folded
 * by licence. Pure: scripts/build/downloads/page.mjs reads the files and writes the page. The words are keyed
 * lines (words.mjs); the names, sizes, licences and dates are the data's.
 */
import { ELECTION_DATA } from '@civgraph/config';
import { SITE } from '@civgraph/config/node';
import { dateText, megabytesText, numberText } from '@civgraph/core/format.js';
import { html, toHtmlString } from '@civgraph/core/html.js';
import { BUCKET, bucketKey } from './catalogue.mjs';
import { ARCHIVE_ITEMS, BUNDLE_PREFIX, LISTS } from './other.mjs';

/**
 * @typedef {import('./catalogue.mjs').LicenceName} LicenceName
 * @typedef {ReturnType<typeof import('./inputs.mjs').readCatalogue>} Catalogue
 * @typedef {import('./inputs.mjs').DownloadFiles} DownloadFiles
 * @typedef {import('./inputs.mjs').Bundle} Bundle
 * @typedef {import('./words.mjs').Words} Words
 * @typedef {{ name: string, href: string, holds?: string, format: string, bytes?: number, licences?: LicenceName[], licence?: string, date?: string, sha256?: string, file?: string }} Row
 *   one download. file: its name in the records manifest, which the page reads again when it opens
 * @typedef {{ catalogue: Catalogue, files: DownloadFiles, bundles: Bundle[], categories: ReadonlyMap<string, string>, w: Words }} PageData
 */

const CC_BY = { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' };
const OGL = { name: 'Open Government Licence v3.0', url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/' };
const CC_BY_SA = { name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/' };

/** @param {string} key */
const bucketUrl = (key) => `${BUCKET}${key.split('/').map(encodeURIComponent).join('/')}`;
/** @param {number | undefined} bytes */
const size = (bytes) => (bytes === undefined ? '' : megabytesText(bytes));

/** @param {LicenceName[]} licences */
const licenceLinks = (licences) => licences.map((l, i) => html`${i ? '; ' : ''}${l.url ? html`<a href="${l.url}">${l.name}</a>` : l.name}`);

/** @param {Row[]} rows @param {Words} w */
const table = (rows, w) => html`<div class="table-scroll"><table class="info-table downloads-table">
<thead><tr><th scope="col">${w('name')}</th><th scope="col">${w('holds')}</th><th scope="col">${w('format')}</th><th scope="col" class="num">${w('size')}</th><th scope="col">${w('licence')}</th><th scope="col">${w('date')}</th></tr></thead>
<tbody>
${rows.map((r) => html`<tr${r.file ? html` data-file="${r.file}"` : ''}><td><a href="${r.href}">${r.name}</a>${r.sha256 ? html`<small class="sha">SHA-256 ${r.sha256}</small>` : ''}</td><td>${r.holds || ''}</td><td>${r.format}</td><td class="num">${size(r.bytes)}</td><td>${r.licences ? licenceLinks(r.licences) : r.licence || ''}</td><td class="date">${r.date ? dateText(r.date) : ''}</td></tr>
`)}</tbody></table></div>
`;

/** @param {number} n @param {'maps' | 'files'} what @param {Words} w */
const count = (n, what, w) => w(n === 1 ? `n_${what}_one` : `n_${what}`, { n: numberText(n) });

/** A licence's fold: its name, how much is under it, and its list. @param {string} title @param {string[]} facts @param {import('@civgraph/core/html.js').SafeHtml} body */
const fold = (title, facts, body) => html`<details class="downloads-group"><summary><h3>${title}</h3> <span>${facts.join(' · ')}</span></summary>
${body}</details>
`;

/** @param {string[]} values @param {number} most @param {Words} w */
const some = (values, most, w) => (values.length > most ? [...values.slice(0, most), w('n_more', { n: numberText(values.length - most) })] : values).join('; ');

/** @param {PageData} data */
function mapGroups({ catalogue, files, categories, w }) {
  const facts = (/** @type {string} */ url) => files.files[bucketKey(url)];
  const groups = [...catalogue.maps.groups, ...(catalogue.maps.confirmed.length ? [{ key: w('no_licence'), licences: [], maps: catalogue.maps.confirmed }] : [])];
  return groups.map((g) => {
    const maps = g.maps.map((m) => ({ ...m, files: m.files.filter((f) => facts(f.url)) })).filter((m) => m.files.length);
    const keys = new Set(maps.flatMap((m) => m.files.map((f) => bucketKey(f.url))));
    const bytes = [...keys].reduce((sum, key) => sum + (files.files[key]?.[0] || 0), 0);
    return maps.length === 0 ? '' : fold(g.key, [count(maps.length, 'maps', w), count(keys.size, 'files', w), megabytesText(bytes)], html`${g.licences.some((l) => l.url) ? html`<p class="downloads-licence">${licenceLinks(g.licences)}</p>
` : ''}<div class="table-scroll"><table class="info-table downloads-table">
<thead><tr><th scope="col">${w('map')}</th><th scope="col">${w('files')}</th><th scope="col">${w('credit')}</th><th scope="col">${w('updated')}</th></tr></thead>
<tbody>
${maps.map((m) => {
    const updated = m.files.map((f) => facts(f.url)?.[1] || '').sort().at(-1) || '';
    return html`<tr><td><a href="${m.page}">${m.title}</a><small>${categories.get(m.id) || ''}</small></td><td>${m.files.map((f) => html`<div>${f.label ? html`${f.label}: ` : ''}<a href="${f.url}">${f.format}</a> ${size(facts(f.url)?.[0])}</div>`)}</td><td>${m.credit.join('; ')}</td><td class="date">${dateText(updated)}</td></tr>
`;
  })}</tbody></table></div>
`);
  });
}

/** @param {PageData} data */
function statisticGroups({ catalogue, files, w }) {
  return catalogue.statistics.map((g) => {
    const tables = g.tables.filter((t) => files.files[t.key]);
    const bytes = tables.reduce((sum, t) => sum + (files.files[t.key]?.[0] || 0), 0);
    const held = new Set(tables.flatMap((t) => t.statistics.map((s) => s.id))).size;
    return tables.length === 0 ? '' : fold(g.key, [w('n_statistics', { n: numberText(held) }), count(tables.length, 'files', w), megabytesText(bytes)], html`${g.licences.some((l) => l.url) ? html`<p class="downloads-licence">${licenceLinks(g.licences)}</p>
` : ''}<div class="table-scroll"><table class="info-table downloads-table">
<thead><tr><th scope="col">${w('table')}</th><th scope="col">${w('areas')}</th><th scope="col">${w('year')}</th><th scope="col">${w('credit')}</th><th scope="col" class="num">${w('size')}</th><th scope="col">${w('updated')}</th></tr></thead>
<tbody>
${tables.map((t) => html`<tr><td><a href="${t.url}">${some([...new Set(t.statistics.map((s) => s.topicLabel || s.name))], 3, w)}</a></td><td>${t.areas.join('; ')}</td><td>${t.years.join(', ')}</td><td>${(t.credit.length ? t.credit : t.sources).join('; ')}</td><td class="num">${size(files.files[t.key]?.[0])}</td><td class="date">${dateText(files.files[t.key]?.[1] || '')}</td></tr>
`)}</tbody></table></div>
`);
  });
}

/** What the election files hold, in the page's words. @param {Record<string, number>} totals @param {Words} w */
const electionTotals = (totals, w) => [
  w('n_elections', { n: numberText(totals['elections'] || 0) }),
  w('n_contests', { n: numberText((totals['contests'] || 0) + (totals['contestsShareAlike'] || 0)) }),
  w('n_candidacies', { n: numberText((totals['candidacies'] || 0) + (totals['candidaciesShareAlike'] || 0)) }),
].join(', ');

/** @param {PageData} data @returns {Row[]} */
function bundleRows({ files, bundles, w }) {
  /** @type {Record<string, (b: Bundle) => Partial<Row> & { name: string }>} */
  const about = {
    elections: () => ({ name: w('all_elections'), holds: electionTotals(files.elections.totals, w), format: 'ZIP (CSV, JSON)' }),
    statistics: (b) => ({ name: w('all_statistics'), holds: count(b.files, 'files', w), format: 'ZIP (CSV)' }),
    'maps-cc-by-sa': (b) => ({ name: w('all_maps', { licence: CC_BY_SA.name }), holds: count(b.files, 'files', w), format: 'ZIP (FlatGeobuf)' }),
  };
  const url = new Map([CC_BY, CC_BY_SA, OGL].map((l) => [l.name, l]));
  return bundles.flatMap((b) => {
    const row = about[b.kind]?.(b);
    const licences = [...new Set(b.licences.flatMap((l) => l.licence.split(' + ')))].map((name) => url.get(name) || { name });
    return row ? [{ format: 'ZIP', href: bucketUrl(`${BUNDLE_PREFIX}${b.name}`), bytes: b.bytes, licences, date: b.date, sha256: b.sha256, ...row }] : [];
  });
}

/** @param {PageData} data @returns {Row[]} */
function electionRows({ files, w }) {
  const release = files.elections;
  const names = /** @type {const} */ (['elections', 'contests', 'candidacies', 'counts']);
  const rows = names.flatMap((name) => release.files
    .filter((f) => new RegExp(`^bulk/civgraph-elections-(share-alike-)?${name}\\.csv`).test(f.path))
    .map((f) => ({
      name: w(`election_${name}`), href: bucketUrl(`${ELECTION_DATA.openData}${f.path}`), holds: w(`n_${name}`, { n: numberText(f.rows) }),
      format: f.path.endsWith('.gz') ? 'CSV (gzip)' : 'CSV', bytes: f.bytes, licences: [f.licence === 'CC-BY-SA-4.0' ? CC_BY_SA : CC_BY], date: release.modified,
    })));
  const file = (/** @type {string} */ name) => release.files.find((f) => f.path === name);
  const extra = /** @type {const} */ ([['election_datapackage', 'datapackage.json', 'JSON'], ['election_readme', 'README.txt', 'Text']]);
  return [
    ...rows,
    ...extra.flatMap(([key, name, format]) => { const f = file(name); return f ? [{ name: w(key), href: bucketUrl(`${ELECTION_DATA.openData}${name}`), format, bytes: f.bytes, licences: [CC_BY], date: release.modified }] : []; }),
    { name: w('each_election'), href: '/elections/data/', holds: w('n_elections', { n: numberText(release.totals['elections'] || 0) }), format: 'CSV, JSON', licences: [CC_BY, CC_BY_SA], date: release.modified },
    ...listRows('elections', files, w),
  ];
}

/** The lists the API makes as CSV when asked. @param {(typeof LISTS)[number]['group']} group @param {DownloadFiles} files @param {Words} w @returns {Row[]} */
function listRows(group, files, w) {
  const about = /** @type {const} */ ({ elections: ['elections_list', 'n_entries'], maps: ['map_catalogue', 'n_entries'] });
  return LISTS.filter((l) => l.group === group).flatMap((l) => {
    const facts = files.lists[l.id];
    const [name, holds] = about[/** @type {keyof typeof about} */ (l.id)];
    if (!facts) return [];
    return [{ name: w(name), href: l.path, holds: w(holds, { n: numberText(facts.rows) }), format: 'CSV', bytes: facts.bytes, licence: w('licence_records'), date: files.asOf }];
  });
}

/** The people and the registers of interests, each whole in one file. @param {PageData} data @returns {Row[]} */
function peopleRows({ bundles, w }) {
  const about = /** @type {const} */ ([['people', 'people_list', 'n_people'], ['interests', 'interests_list', 'n_entries']]);
  return about.flatMap(([kind, name, holds]) => {
    const b = bundles.find((x) => x.kind === kind);
    return b ? [{ name: w(name), href: bucketUrl(`${BUNDLE_PREFIX}${b.name}`), holds: w(holds, { n: numberText(b.rows || 0) }), format: 'CSV', bytes: b.bytes, licence: w('licence_records'), date: b.date, sha256: b.sha256 }] : [];
  });
}

/** Civgraph's items on the Internet Archive. @param {(typeof ARCHIVE_ITEMS)[number]['group']} group @param {DownloadFiles} files @param {Words} w @returns {Row[]} */
function archiveRows(group, files, w) {
  return ARCHIVE_ITEMS.filter((a) => a.group === group).flatMap((a) => {
    const item = files.archive[a.item];
    if (!item) return [];
    const known = item.licence.includes('open-government-licence') ? OGL : item.licence === CC_BY.url ? CC_BY : null;
    return [{
      name: w(a.id), href: `https://archive.org/details/${a.item}`, holds: count(item.files.length, 'files', w), format: 'CSV (gzip)',
      bytes: item.files.reduce((sum, f) => sum + f.bytes, 0), date: item.published, ...(known ? { licences: [known] } : { licence: w(`licence_${a.id}`) }),
    }];
  });
}

/** @param {PageData} data @returns {Row[]} */
function catalogueRows({ catalogue, files, w }) {
  // The newest snapshot, and the same under the name that never changes, with its version.
  const { version } = files.records;
  const about = /** @type {[string, string, string, string?][]} */ ([
    ['records', 'civgraph-records-latest.sqlite.gz', 'SQLite (gzip)'],
    ['records', `civgraph-records-${version}.sqlite.gz`, 'SQLite (gzip)', version],
    ['graph', 'civgraph-graph-shards.tar.gz', 'JSON-LD, RDF (tar, gzip)'],
  ]);
  const books = catalogue.minuteBooks;
  return [
    ...about.flatMap(([key, name, format, holds = '']) => {
      const f = files.records.files.find((x) => x.name === name);
      return f ? [{ name: w(key), href: bucketUrl(`data/downloads/${name}`), holds, format, date: files.records.modified, bytes: f.bytes, licence: w('licence_records'), sha256: f.sha256, file: name }] : [];
    }),
    { name: w('manifest'), href: bucketUrl('data/downloads/manifest.json'), format: 'JSON', date: files.records.modified },
    ...archiveRows('catalogues', files, w),
    {
      name: w('minute_books'), href: '/browse/sources/council-minute-books', holds: w('n_volumes', { n: numberText(books.length) }), format: 'PDF',
      bytes: books.flatMap((b) => b.files).reduce((sum, f) => sum + f.bytes, 0), licence: [...new Set(books.map((b) => b.permission))].join(' '),
    },
  ];
}

/** @param {PageData} data */
export function downloadsBody(data) {
  const { catalogue, files, bundles, w } = data;
  const mapList = bundles.find((b) => b.kind === 'map-files');
  const parts = [
    ['combined', table(bundleRows(data), w)],
    ['elections', table(electionRows(data), w)],
    ['people', table(peopleRows(data), w)],
    ['statistics', html`${table(archiveRows('statistics', files, w), w)}${statisticGroups(data)}`],
    ['maps', html`${table([
      ...(mapList ? [{ name: w('map_files'), href: bucketUrl(`${BUNDLE_PREFIX}${mapList.name}`), holds: count(mapList.files, 'files', w), format: 'CSV', bytes: mapList.bytes, licences: [CC_BY], date: mapList.date }] : []),
      ...listRows('maps', files, w),
    ], w)}${mapGroups(data)}`],
    ['catalogues', html`${table(catalogueRows({ ...data, catalogue }), w)}<p id="database-copy">The database is a copy of the one the site answers from, with one column added: one SQLite file holding every election, contest, candidacy and count, the people and parties linked to them, offices, parliamentary divisions and votes, registers of members' interests, the map catalogue, the source catalogue with its citations, and the linked-data graph.</p>
<p id="database-excluded-shown-at">The added column, <code>excluded_shown_at</code> in <code>candidacies</code>, is the stage or count the site shows for an excluded candidate. <code>excluded_at</code> is the one at whose end they were lowest.</p>`],
  ];
  return toHtmlString(html`<nav class="info-toc" aria-label="${w('contents')}">${parts.map(([id]) => html`<a href="#${id}">${w(/** @type {string} */ (id))}</a>
`)}</nav>
${parts.map(([id, body]) => html`<section id="${id}">
<h2>${w(/** @type {string} */ (id))}</h2>
${id === 'combined' ? html`<p>${w('collection')}</p>
` : ''}${body}</section>
`)}`).trim();
}

/** Every address the body links on the site's data origin, for the check that each is published. @param {string} body */
export const bucketLinks = (body) => [...new Set([...body.matchAll(/href="([^"]+)"/g)].map((m) => /** @type {string} */ (m[1])).filter((u) => u.startsWith(`${SITE.dataOrigin}/`)))];

