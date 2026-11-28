/**
 * The Independent QUB Library Search's config (architecture rule R6: one config.js per app): its
 * API, limits, links and the fields of its address. The behaviour is the search apps' shared
 * module (packages/ui/search-app/); this file, the views (views.js), the API adapter (api.js)
 * and the stylesheet's palette are what make it the QUB app. The server's own limits are
 * packages/api/src/handlers/qub/_query.js LIMITS. No DOM: the unit tests import it.
 */
import { QUB_FORMAT_IDS } from '../../pkg/core/src/qub-formats.mjs';

export const API = Object.freeze({ search: '/_api/qub/search', record: '/_api/qub/record', export: '/_api/qub/export' });

/** Rows per page of results, and the export cap the page tells the reader about. */
export const PAGE_SIZE = 25;
export const EXPORT_CAP = 50000;

/** The app's name, as the header, the titles and the Apps page give it. */
export const APP_NAME = 'Independent QUB Library Search';

/**
 * What the catalogue is: a snapshot harvested in November 2026, never live availability. Every
 * "held" line and the holdings section say so.
 */
export const SNAPSHOT = 'Nov 2026 snapshot';

/**
 * The two catalogues every page points to: the whole QUB catalogue harvest on the Internet Archive (this app holds
 * only the records within Civgraph's scope; owner, 27 Nov 2026) and QUB Library's own catalogue.
 */
export const LINKS = Object.freeze({
  archive: 'https://archive.org/details/civgraph-qub-library-catalogue-csv',
  qub: 'https://qublibsearch.qub.ac.uk/',
});

/** The base path of the app's own addresses (/qub, /qub/<mms_id>). */
export const BASE = '/qub';

/** Civgraph's scope topics, A to H (the server's list, _query.js QUB_TAGS; the names come with the figures). */
export const TAG_LETTERS = Object.freeze(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);

/** The orders a search can take. */
export const SORTS = Object.freeze(['relevance', 'year', 'title']);

/**
 * The advanced search's fields: each searches one field of the record, as `field:"words"` in the
 * free text the API reads (_query.js buildMatch). Its key is the address's parameter.
 */
export const ADVANCED = Object.freeze([
  { key: 'title', label: 'Title', field: 'title' },
  { key: 'author', label: 'Author', field: 'author' },
  { key: 'subject', label: 'Subject', field: 'subject' },
  { key: 'notes', label: 'Notes', field: 'notes' },
]);

/**
 * The address's fields, for the shared URL codec (packages/ui/search-app/url-state.js):
 * /qub?q=…&title=…&tag=A,B&format=book,map&from=…&to=…&sort=…&dir=…. Defaults are left out.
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
  from: { kind: 'year', param: 'from' },
  to: { kind: 'year', param: 'to' },
  sort: { kind: 'enum', param: 'sort', values: SORTS, default: 'relevance' },
  dir: { kind: 'enum', param: 'dir', values: ['asc', 'desc'], default: 'asc' },
});
