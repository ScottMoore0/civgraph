/**
 * The Lucide icons the catalogue draws inline (the section bar, the headings inside the contents box, the Books
 * categories): moved out of packages/map/src/ui-controller.js so its method modules share them.
 */

/**
 * Lucide icons used by the catalogue: the section bar, the headings inside the contents box,
 * and the Books categories, which previously relied on emoji from data/database/books.json.
 * Inline paths keep this a zero-dependency module; each string is the icon's Lucide markup.
 */
/** @type {Record<string, string>} */
export const LUCIDE_ICON_PATHS = {
    vote: '<path d="m9 12 2 2 4-4"/><path d="M5 7c0-1.1.9-2 2-2h10a2 2 0 0 1 2 2v12H5V7Z"/><path d="M22 19H2"/>',
    map: '<path d="M14.106 5.553a2 2 0 0 0 1.788 0l3.659-1.83A1 1 0 0 1 21 4.619v12.764a1 1 0 0 1-.553.894l-4.553 2.277a2 2 0 0 1-1.788 0l-4.212-2.106a2 2 0 0 0-1.788 0l-3.659 1.83A1 1 0 0 1 3 19.381V6.618a1 1 0 0 1 .553-.894l4.553-2.277a2 2 0 0 1 1.788 0z"/><path d="M15 5.764v15"/><path d="M9 3.236v15"/>',
    'book-open': '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
    table: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>',
    'clipboard-list': '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M12 11h4"/><path d="M12 16h4"/><path d="M8 11h.01"/><path d="M8 16h.01"/>',
    landmark: '<path d="M10 18v-7"/><path d="M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949z"/><path d="M14 18v-7"/><path d="M18 18v-7"/><path d="M3 22h18"/><path d="M6 18v-7"/>',
    'chart-column': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    scale: '<path d="m16 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1"/><path d="m2 16 3-8 3 8c-.87.65-1.92 1-3 1s-2.13-.35-3-1"/><path d="M7 21h10"/><path d="M12 3v18"/><path d="M3 7h2c2 0 5-1 7-2 2 1 5 2 7 2h2"/>',
    library: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>'
};

/** Book category id -> Lucide icon name. Anything unlisted gets an open book. */
/** @type {Record<string, string>} */
export const BOOK_CATEGORY_ICONS = {
    'boundary-reports': 'clipboard-list',
    'parliamentary-debates': 'landmark',
    'election-results': 'vote',
    'census-reports': 'chart-column',
    legislation: 'scale',
    other: 'library'
};

/** @param {string} name @param {string} [className] */
export function lucideIcon(name, className = 'catalogue-flat__section-icon') {
    const paths = LUCIDE_ICON_PATHS[name] || LUCIDE_ICON_PATHS['book-open'];
    return `<svg aria-hidden="true" class="${className}" data-icon="lucide" data-icon-name="${name}" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" viewBox="0 0 24 24">${paths}</svg>`;
}

/** @param {{ id?: string } | null | undefined} category */
export function bookCategoryIcon(category) {
    // No category (or none with an id) finds no icon: the open book.
    return lucideIcon(BOOK_CATEGORY_ICONS[/** @type {string} */ (category?.id)] || 'book-open');
}
