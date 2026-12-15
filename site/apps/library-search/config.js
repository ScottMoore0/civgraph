/**
 * The Irish University Libraries Search's config (architecture rule R6: one config.js per app):
 * its API, limits, base path and the fields of its address. The behaviour is the search apps'
 * shared module (packages/ui/search-app/), the markup the library apps' shared views
 * (packages/ui/search-app/catalogue-views.js) with this app's views.js; the libraries themselves
 * (their names, order and credits) are data, from the API. The search language (topics, formats,
 * the advanced fields, the orders) is the Independent QUB Library Search's, as the API's is: the
 * shared packages/ui/search-app/catalogue-search.js. The
 * server's limits are packages/api/src/handlers/libraries/_query.js (QUB's LIMITS). No DOM: the
 * unit tests import it.
 */
import { QUB_FORMAT_IDS } from '../../pkg/core/src/qub-formats.mjs';
import { ADVANCED, SORTS, TAG_LETTERS } from '../../pkg/ui/search-app/catalogue-search.js';

export { ADVANCED, SORTS, TAG_LETTERS };

export const API = Object.freeze({ search: '/_api/libraries/search', record: '/_api/libraries/record', export: '/_api/libraries/export' });

/** Rows per page of results, and the export cap the page tells the reader about. */
export const PAGE_SIZE = 25;
export const EXPORT_CAP = 50000;

/** The app's name, as the header and the titles give it. */
export const APP_NAME = 'Irish University Libraries Search';

/** The base path of the app's own addresses (/libraries, /libraries/sources, /libraries/<library>/<mms_id>). */
export const BASE = '/libraries';

/** A library id as the API gives them (lib_source.id). */
export const LIBRARY_ID = /^[a-z]{2,16}$/;

/**
 * The address's fields, for the shared URL codec (packages/ui/search-app/url-state.js):
 * /libraries?q=…&title=…&tag=A,B&format=book&lib=qub,ul&from=…&to=…&sort=…&dir=…. Defaults are left
 * out. The libraries are a text field the URL state splits into ids (url-state.js): which ids
 * exist is data, known only once the figures arrive.
 * @type {import('../../pkg/ui/search-app/url-state.js').UrlFields}
 */
export const FIELDS = Object.freeze({
  q: { kind: 'text', param: 'q', max: 300 },
  title: { kind: 'text', param: 'title', max: 200 },
  author: { kind: 'text', param: 'author', max: 200 },
  subject: { kind: 'text', param: 'subject', max: 200 },
  notes: { kind: 'text', param: 'notes', max: 200 },
  tags: { kind: 'list', param: 'tag', values: TAG_LETTERS, upper: true },
  formats: { kind: 'list', param: 'format', values: QUB_FORMAT_IDS },
  libs: { kind: 'text', param: 'lib', max: 100 },
  from: { kind: 'year', param: 'from' },
  to: { kind: 'year', param: 'to' },
  sort: { kind: 'enum', param: 'sort', values: SORTS, default: 'relevance' },
  dir: { kind: 'enum', param: 'dir', values: ['asc', 'desc'], default: 'asc' },
});
