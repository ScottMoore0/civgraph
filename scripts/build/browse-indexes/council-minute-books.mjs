/**
 * The council minute books (data/database/council-minute-books.json) as Browse source records: one
 * a volume, and one that lists them all by council. Facts only: the council, the dates, the
 * archive's reference, the publisher's own page, and the volume's files on the Internet Archive
 * with their sizes. No description. A blank licence or permission stays blank (the owner is to
 * give the wording, 22 Dec 2026): the page leaves its row out.
 */
import { dateText } from '@civgraph/core/format.js';

/**
 * @typedef {{ name: string, pages: number, bytes: number, md5: string, verified: string }} MinuteBookFile
 * @typedef {{
 *   id: string, council: string, body: string, kind: string, reference: string, start: string, end: string,
 *   publisher: string, publisherPage: string, internetArchiveItem: string, licence: string, permission: string,
 *   rightsState?: string, rightsAsked?: string, secondAddress?: { reason: string, owner: string }, files: MinuteBookFile[]
 * }} MinuteBook  a volume of the registry
 */

export const MINUTE_BOOKS_CATEGORY = 'Council minute books';
export const MINUTE_BOOKS_LIST_SLUG = 'council-minute-books';

/** "22 April 1899 to 11 March 1903", or one date. @param {Pick<MinuteBook, 'start' | 'end'>} book */
export const minuteBookDates = ({ start, end }) => (start === end ? dateText(start) : `${dateText(start)} to ${dateText(end)}`);

/** "Limerick County Council minute book LK/MIN/1, 22 April 1899 to 11 March 1903". @param {MinuteBook} book */
export const minuteBookTitle = (book) => `${book.council} ${[book.kind, book.reference].filter(Boolean).join(' ')}, ${minuteBookDates(book)}`;

/** @param {MinuteBook} book */
const slugOf = (book) => `council-minutes-${book.id}`;

/** @param {MinuteBook} book */
function volumeSource(book) {
  const item = `https://archive.org/details/${book.internetArchiveItem}`;
  const title = minuteBookTitle(book);
  const pages = book.files.reduce((sum, file) => sum + file.pages, 0);
  return {
    id: `council-minutes:${book.id}`,
    slug: slugOf(book),
    type: 'council-minute-book',
    title,
    subtitle: minuteBookDates(book),
    category: MINUTE_BOOKS_CATEGORY,
    date: book.start,
    dateDisplay: minuteBookDates(book),
    temporalCoverage: `${book.start}/${book.end}`,
    provider: [book.publisher],
    url: book.publisherPage,
    archiveItemUrl: item,
    facts: [
      { label: 'Council', value: book.council },
      ...(book.reference ? [{ label: 'Archive reference', value: book.reference }] : []),
      { label: 'Pages in the scan', value: String(pages) },
    ],
    downloads: book.files.map((file, i) => ({
      label: book.files.length === 1 ? 'Whole volume' : `Part ${i + 1} of ${book.files.length}`,
      url: `https://archive.org/download/${book.internetArchiveItem}/${file.name}`,
      type: 'PDF',
      size: file.bytes,
    })),
    shortCitation: `${title}. ${book.publisher}.`,
    keywords: [book.council, 'Council minutes'],
    license: book.licence.trim() || null,
    permission: book.permission.trim() || null,
    parentTitle: MINUTE_BOOKS_CATEGORY,
    parentSlug: MINUTE_BOOKS_LIST_SLUG,
  };
}

/**
 * Every volume as a source record, after the list of them by council; none for an empty registry.
 * @param {{ volumes?: MinuteBook[] }} registry
 */
export function councilMinuteBookSources(registry) {
  const books = [...(registry.volumes || [])].sort((a, b) => a.council.localeCompare(b.council, 'en') || a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
  if (!books.length) return [];
  const list = {
    id: 'council-minutes:list',
    slug: MINUTE_BOOKS_LIST_SLUG,
    type: 'council-minute-book-list',
    title: MINUTE_BOOKS_CATEGORY,
    category: MINUTE_BOOKS_CATEGORY,
    provider: [...new Set(books.map((book) => book.publisher))].sort((a, b) => a.localeCompare(b, 'en')),
    facts: [
      { label: 'Volumes', value: String(books.length) },
      { label: 'Councils', value: String(new Set(books.map((book) => book.council)).size) },
    ],
    keywords: ['Council minutes'],
    relatedRecords: books.map((book) => ({
      kind: 'browse-source',
      id: slugOf(book),
      title: `${[book.kind, book.reference].filter(Boolean).join(' ').replace(/^./, (c) => c.toUpperCase())}, ${minuteBookDates(book)}`,
      group: book.council,
    })),
  };
  return [list, ...books.map(volumeSource)];
}
