/**
 * The Books list's cards and the book viewer in the catalogue pane.
 *
 * Methods of the UI controller (UIController, packages/map/src/ui-controller.js), installed on its prototype by
 * installMethods: `this` is the controller.
 */

import dataService from '../data-service.js';
/** @typedef {import('../ui-controller.js').UIControllerThis} UIControllerThis */
/** @typedef {import('../ui-controller.js').UIControllerFields} UIControllerFields */
/** @typedef {import('../data-service.js').Book} Book */
/** @typedef {import('../ui-controller-types.d.ts').HtmlRoot} HtmlRoot */

export class BookViewerMethods {
    /** @param {boolean} isActive @this {UIControllerThis} */
    _applyCatalogueBookViewerChrome(isActive) {
        const statsEl = document.getElementById('filterStats');
        const categoryPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.category-pills-container');
        const providerPillsContainer = /** @type {HtmlRoot} */ (document).querySelector('.provider-pills-container');
        if (statsEl) statsEl.classList.toggle('hidden', !!isActive);
        if (categoryPillsContainer) categoryPillsContainer.classList.toggle('hidden', true);
        if (providerPillsContainer) providerPillsContainer.classList.toggle('hidden', true);
    }

    /** @param {Book} book @this {UIControllerThis} */
    _buildBookCardHtml(book) {
        const category = (this.booksData?.categories || []).find(cat => cat.id === book.category) || null;
        const fallbackLabel = this._getBookThumbnailFallbackLabel(book);
        const pdfViewButton = book.file
            ? `<button type="button" class="btn btn--sm btn--primary book-card__btn" data-book-view="${this.escapeHtml(book.id)}" data-book-format="pdf">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
                    </svg>
                    View
                </button>`
            : '';
        const markdownViewButton = book.markdownFile
            ? `<button type="button" class="btn btn--sm btn--outline book-card__btn" data-book-view="${this.escapeHtml(book.id)}" data-book-format="markdown"${book.transcriptionNotice ? ` title="${this.escapeHtml(book.transcriptionNotice)}"` : ''}>Markdown</button>`
            : '';
        return `
            ${this.renderBookThumbnail(book, category, fallbackLabel)}
            <div class="book-card__content">
                <h4 class="book-card__title">${this.escapeHtml(book.title)}</h4>
                <p class="book-card__meta"><span class="book-card__author">${this.escapeHtml((book.authors || []).join(', '))}</span><span class="book-card__date">${this.escapeHtml(book.dateDisplay || book.date || '')}</span></p>
                <div class="book-card__actions">
                    ${pdfViewButton}
                    ${markdownViewButton}
                    ${book.archiveUrl ? `<a href="${book.archiveUrl}" target="_blank" rel="noopener" class="btn btn--sm btn--outline book-card__btn">Archive.org</a>` : ''}
                </div>
            </div>
        `;
    }

    /** @param {Book} book @param {{ name?: string, description?: string } | null | undefined} category @param {string | undefined} query @this {UIControllerThis} */
    _bookMatchesSearch(book, category, query) {
        const q = String(query || '').trim().toLowerCase();
        if (!q) return true;
        const haystacks = [
            book?.title || '',
            (book?.authors || []).join(' '),
            (book?.keywords || []).join(' '),
            category?.name || '',
            category?.description || '',
            'books',
            'book',
            'documents',
            'document'
        ];
        return haystacks.some(value => String(value || '').toLowerCase().includes(q));
    }

    /** @param {Book} book @this {UIControllerThis} */
    _getBookThumbnailFallbackLabel(book) {
        const id = String(book?.id || '');
        if (id.startsWith('ni-acts-')) return 'Acts';
        if (id.startsWith('ni-sro-')) return 'SRO';
        return 'Book';
    }

    /** @param {Book} book @this {UIControllerThis} */
    async _getBookMarkdownText(book) {
        if (!book?.markdownFile) return '';
        if (this._bookMarkdownCache.has(book.markdownFile)) {
            return /** @type {string} */ (this._bookMarkdownCache.get(book.markdownFile));
        }
        const response = await fetch(/** @type {string} */ (book.markdownFile));
        if (!response.ok) throw new Error(`Failed to load Markdown (${response.status})`);
        const text = await response.text();
        this._bookMarkdownCache.set(book.markdownFile, text);
        return text;
    }

    /** @param {Book} book @param {string} format @param {string} [markdownText] @this {UIControllerThis} */
    _renderCatalogueBookViewer(book, format, markdownText = '') {
        const title = this.escapeHtml(book.title || '');
        const authorLine = this.escapeHtml((book.authors || []).join(', '));
        const dateLine = this.escapeHtml(book.dateDisplay || book.date || '');
        const safeNotice = this.escapeHtml(book.transcriptionNotice || 'Markdown version may contain inaccuracies and errors.');
        const isMarkdown = format === 'markdown';
        const pdfDisabled = !book.file ? ' disabled' : '';
        const mdDisabled = !book.markdownFile ? ' disabled' : '';
        const viewportHtml = isMarkdown
            ? `<div class="catalogue-book-viewer__markdown-viewport"><pre class="catalogue-book-viewer__markdown-text">${this.escapeHtml(markdownText || '')}</pre></div>`
            : `<iframe class="catalogue-book-viewer__frame" src="${this.escapeHtml(book.file || '')}" title="${title} PDF viewer"></iframe>`;

        return `
            <div class="catalogue-book-viewer">
                <div class="catalogue-book-viewer__header">
                    <div class="catalogue-book-viewer__meta">
                        <button type="button" class="btn btn--sm btn--outline catalogue-book-viewer__back" data-book-view-close="1">Back</button>
                        <div class="catalogue-book-viewer__titleblock">
                            <h3 class="catalogue-book-viewer__title">${title}</h3>
                            ${authorLine ? `<div class="catalogue-book-viewer__subtitle">${authorLine}</div>` : ''}
                            ${dateLine ? `<div class="catalogue-book-viewer__subtitle">${dateLine}</div>` : ''}
                        </div>
                    </div>
                    <div class="catalogue-book-viewer__toolbar">
                        <div class="catalogue-book-viewer__format-toggle" role="tablist" aria-label="Book format">
                            <button type="button" class="btn btn--sm ${!isMarkdown ? 'btn--primary' : 'btn--outline'}" data-book-view-format="pdf"${pdfDisabled}>PDF</button>
                            <button type="button" class="btn btn--sm ${isMarkdown ? 'btn--primary' : 'btn--outline'}" data-book-view-format="markdown"${mdDisabled}>Markdown</button>
                        </div>
                        <div class="catalogue-book-viewer__actions">
                            ${book.file ? `<a href="${book.file}" target="_blank" rel="noopener" class="btn btn--sm btn--outline">Open PDF</a>` : ''}
                            ${book.file ? `<a href="${book.file}" download class="btn btn--sm btn--outline">Download PDF</a>` : ''}
                            ${book.markdownFile ? `<a href="${book.markdownFile}" target="_blank" rel="noopener" class="btn btn--sm btn--outline">Open Markdown</a>` : ''}
                            ${book.markdownFile ? `<a href="${book.markdownFile}" download class="btn btn--sm btn--outline">Download Markdown</a>` : ''}
                            ${book.archiveUrl ? `<a href="${book.archiveUrl}" target="_blank" rel="noopener" class="btn btn--sm btn--outline">Archive.org</a>` : ''}
                        </div>
                    </div>
                    ${book.markdownFile ? `<p class="catalogue-book-viewer__notice">${safeNotice}</p>` : ''}
                </div>
                <div class="catalogue-book-viewer__viewport">
                    ${viewportHtml}
                </div>
            </div>
        `;
    }

    /** @param {string} bookId @param {string} [format] @param {boolean} [addToHistory] @this {UIControllerThis} */
    async openCatalogueBookViewer(bookId, format = 'pdf', addToHistory = true) {
        const book = dataService.getBookById(bookId);
        if (!book) return;
        const targetFormat = (format === 'markdown' && book.markdownFile) ? 'markdown' : 'pdf';
        /** @type {UIControllerFields['_catalogueBookView']} */ this._catalogueBookView = { bookId, format: targetFormat };
        /** @type {UIControllerFields['catalogueView']} */ this.catalogueView = 'list';

        const listView = document.getElementById('catalogueListView');
        const detailView = document.getElementById('catalogueDetailView');
        if (listView) listView.classList.remove('hidden');
        if (detailView) detailView.classList.add('hidden');

        if (addToHistory) {
            const current = this.catalogueHistory[this.catalogueHistoryIndex];
            if (!current || current.type !== 'book-viewer' || current.bookId !== bookId || current.format !== targetFormat) {
                this._pushCatalogueHistoryEntry({ type: 'book-viewer', bookId, format: targetFormat });
            }
        }

        await this.renderFlatView(this._lastMapListOptions || {});
        this.updateCatalogueNavButtons();
    }
}
