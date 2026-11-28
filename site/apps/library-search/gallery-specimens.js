/**
 * The Irish University Libraries Search's components for the component gallery (/design-system/,
 * packages/ui/src/gallery/route.js APP_SPECIMENS): the app's own renderers (views.js, on the library
 * apps' shared views) drawn with made-up records into the gallery's frame, which has the app's
 * stylesheets. Nothing on the app's pages loads this module.
 */
import { exportBarHtml, formatFilters, libraryFilters, recordPage, resultCard, setLibraries, setTagNames, statusLine, tagFilters } from './views.js';

/** @typedef {import('./api.js').ResultRow} ResultRow */
/** @typedef {import('./api.js').Library} Library */

const TAGS = [{ tag: 'B', name: 'Parliaments and government records', count: 9 }, { tag: 'C', name: 'Elections and representation', count: 4 }];

/** Made-up libraries. @type {Library[]} */
const LIBS = [
  { id: 'aa', name: 'A Sample University', short: 'ASU', library: 'A Sample University Library', catalogueUrl: '#libraries-results', snapshot: 'Nov 2026', credit: 'A made-up credit.', records: 120, catalogueTotal: 9000, works: 118 },
  { id: 'bb', name: 'Another Sample University', short: 'Another', library: 'Another Sample Library', catalogueUrl: '#libraries-results', snapshot: 'Nov 2026', credit: 'A made-up credit.', records: 80, catalogueTotal: 5000, works: 80 },
];

/** A made-up result row. @param {number} i @param {string} format @param {string[]} held @returns {ResultRow} */
const sampleRow = (i, format, held) => ({
  workKey: `oclc:${i}`, library: held[0] ?? 'aa', mmsId: `9900000${i}01234`, title: `A sample title ${i}: elections and representation in a made-up county`,
  author: `Author, Sample ${i}`, imprint: `Dublin : Sample Press, ${1950 + i}`, year: 1950 + i, format, tags: i % 2 ? ['B', 'C'] : ['C'],
  url: `/libraries/${held[0]}/9900000${i}01234`, holdingUrl: '#libraries-results',
  heldBy: held.map((l) => ({ library: l, mmsId: `9900000${i}01234`, url: `/libraries/${l}/9900000${i}01234`, holdingUrl: '#libraries-results' })),
});

/** A made-up record answer. @returns {import('./api.js').RecordAnswer} */
const sampleRecord = () => ({
  holdingUrl: '#libraries-record', credit: 'Catalogue record from a made-up library, for the gallery.', sharedSource: true,
  library: { id: 'bb', name: 'Another Sample University', short: 'Another', library: 'Another Sample Library', snapshot: 'Nov 2026', catalogueUrl: '#libraries-record' },
  heldBy: [
    { library: 'aa', short: 'ASU', name: 'A Sample University Library', mmsId: '990000001201234', title: 'A sample title', imprint: 'Dublin', url: '/libraries/aa/990000001201234', holdingUrl: '#libraries-record' },
    { library: 'bb', short: 'Another', name: 'Another Sample Library', mmsId: '990000001205678', title: 'A sample title', imprint: 'Dublin', url: '/libraries/bb/990000001205678', holdingUrl: '#libraries-record' },
  ],
  item: {
    mmsId: '990000001205678', title: 'A sample title: elections and representation in a made-up county', author: 'Author, Sample', imprint: 'Dublin : Sample Press, 1951',
    year: 1951, dateText: '1951', format: 'Book', language: 'English', shelfMark: 'JN 1', subjects: ['Elections -- Sample county', 'Representation'],
    inScope: true, tags: ['B', 'C'], scopeReason: 'A made-up reason', scopeMethod: 'rules', responsibility: 'by Sample Author', uniformTitle: '', variantTitles: [],
    edition: '', extent: '120 pages ; 22 cm', series: [], notes: ['A made-up note.'], contents: '', summary: '', contributors: [], isbn: ['9780000000000'], issn: [],
    oclc: [], catalogingSource: '', lcClass: 'JN1', dewey: '324.9', govDocNumber: '', places: [],
    holdings: [{ library: 'A sample library', location: 'Floor 1', callNumber: 'JN 1', availability: '' }], online: [],
  },
});

/** @type {Record<string, () => string>} */
const DRAW = {
  'libraries-results': () => `<div class="qs-layout"><aside class="qs-filters"><div class="qs-filters__panel"><h2 class="qs-filters__title">Refine results</h2>
      <fieldset class="qs-facet"><legend>Held by</legend><div class="qs-facet__list">${libraryFilters(LIBS, ['bb'], [{ library: 'aa', n: 12, capped: false }, { library: 'bb', n: 3, capped: false }])}</div></fieldset>
      <fieldset class="qs-facet"><legend>Topic</legend><div class="qs-facet__list">${tagFilters(TAGS, ['C'])}</div></fieldset>
      <fieldset class="qs-facet"><legend>Format</legend><div class="qs-facet__list">${formatFilters(['book'])}</div></fieldset></div></aside>
    <section class="qs-results" aria-label="Sample results"><div class="qs-toolbar"><p class="qs-status">${statusLine(2, false)}</p></div>${exportBarHtml()}
      <ol class="qs-list">${[sampleRow(1, 'Book', ['aa', 'bb']), sampleRow(2, 'Map', ['bb'])].map(resultCard).join('')}</ol></section></div>`,
  'libraries-record': () => `<div id="viewRecord">${recordPage(sampleRecord(), { back: '#libraries-record', nav: { prev: 'aa/990000001101234', next: 'bb/990000001305678', position: 2, total: 40 } })}</div>`,
};

export const SPECIMEN_NAMES = Object.freeze(Object.keys(DRAW));

/**
 * Draw one specimen into `root` (the #specimen element of the gallery's frame).
 * @param {string} name
 * @param {HTMLElement} root
 */
export function drawSpecimen(name, root) {
  const draw = DRAW[name];
  if (!draw) throw new Error(`no libraries specimen ${name}`);
  setTagNames(TAGS);
  setLibraries(LIBS);
  root.innerHTML = draw();
}
