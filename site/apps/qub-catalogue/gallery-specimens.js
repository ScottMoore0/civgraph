/**
 * The Independent QUB Library Search's components for the component gallery (/design-system/,
 * packages/ui/src/gallery/route.js APP_SPECIMENS): the app's own renderers (views.js, on the search
 * apps' shared templates) drawn with made-up records into the gallery's frame, which has the app's
 * stylesheet. Nothing on the app's pages loads this module.
 */
import { exportBarHtml, formatFilters, recordPage, resultCard, setTagNames, statusLine, tagFilters } from './views.js';

/** @typedef {import('./api.js').ResultRow} ResultRow */

const TAGS = [{ tag: 'B', name: 'Parliaments and government records', count: 9 }, { tag: 'C', name: 'Elections and representation', count: 4 }];

/** A made-up result row. @param {number} i @param {string} format @returns {ResultRow} */
const sampleRow = (i, format) => ({
  mmsId: `9900000${i}08046`, title: `A sample title ${i}: elections and representation in a made-up county`, author: `Author, Sample ${i}`,
  imprint: `Belfast : Sample Press, ${1950 + i}`, year: 1950 + i, format, inScope: true, tags: i % 2 ? ['B', 'C'] : ['C'],
  url: `/qub/9900000${i}08046`, qubUrl: '#qub-results',
});

/** A made-up record answer. @returns {import('./api.js').RecordAnswer} */
const sampleRecord = () => ({
  qubUrl: '#qub-record', credit: 'Catalogue record from a made-up library, for the gallery.', sharedSource: true,
  item: {
    mmsId: '990000001208046', title: 'A sample title: elections and representation in a made-up county', author: 'Author, Sample', imprint: 'Belfast : Sample Press, 1951',
    year: 1951, dateText: '1951', format: 'Book', language: 'English', shelfMark: 'JN 1', subjects: ['Elections -- Sample county', 'Representation'],
    inScope: true, tags: ['B', 'C'], scopeReason: 'A made-up reason', scopeMethod: 'rules', responsibility: 'by Sample Author', uniformTitle: '', variantTitles: [],
    edition: '', extent: '120 pages ; 22 cm', series: [], notes: ['A made-up note.'], contents: '', summary: '', contributors: [], isbn: ['9780000000000'], issn: [],
    oclc: [], catalogingSource: '', lcClass: 'JN1', dewey: '324.9', govDocNumber: '', places: [],
    holdings: [{ library: 'A sample library', location: 'Floor 1', callNumber: 'JN 1', availability: '' }], online: [],
  },
});

/** @type {Record<string, () => string>} */
const DRAW = {
  'qub-results': () => `<div class="qs-layout"><aside class="qs-filters"><div class="qs-filters__panel"><h2 class="qs-filters__title">Refine results</h2>
      <fieldset class="qs-facet"><legend>Topic</legend><div class="qs-facet__list">${tagFilters(TAGS, ['C'])}</div></fieldset>
      <fieldset class="qs-facet"><legend>Format</legend><div class="qs-facet__list">${formatFilters(['book'])}</div></fieldset></div></aside>
    <section class="qs-results" aria-label="Sample results"><div class="qs-toolbar"><p class="qs-status">${statusLine(2, false)}</p></div>${exportBarHtml()}
      <ol class="qs-list">${[sampleRow(1, 'Book'), sampleRow(2, 'Map (online)')].map(resultCard).join('')}</ol></section></div>`,
  'qub-record': () => `<div id="viewRecord">${recordPage(sampleRecord(), { back: '#qub-record', nav: { prev: '990000001108046', next: '990000001308046', position: 2, total: 40 } })}</div>`,
};

export const SPECIMEN_NAMES = Object.freeze(Object.keys(DRAW));

/**
 * Draw one specimen into `root` (the #specimen element of the gallery's frame).
 * @param {string} name
 * @param {HTMLElement} root
 */
export function drawSpecimen(name, root) {
  const draw = DRAW[name];
  if (!draw) throw new Error(`no QUB specimen ${name}`);
  setTagNames(TAGS);
  root.innerHTML = draw();
}
