/**
 * A record page's Cite section (owner approval, 18 Dec 2026): the record cited in each style of
 * citation-styles.mjs, made from its own fields, each with a button that copies it. Folded until
 * opened; without JavaScript the texts can still be selected.
 */
import { html } from '@civgraph/core/html.js';
import { citations } from '@civgraph/core/citation-styles.mjs';
import { recordSection } from './record.js';

/**
 * @param {import('@civgraph/core/citation-styles.mjs').CitationFields} fields
 */
export function citeSection(fields) {
  const list = citations(fields);
  const body = html`<div class="cg-cite">${list.map((c) => html`<div class="cg-cite__style"><h3>${c.label}</h3><pre class="cg-cite__text" id="cite-${c.id}">${c.text}</pre><button type="button" class="cg-button" data-cite-copy="cite-${c.id}">Copy</button></div>`)}</div>`;
  return html`<div class="cg-cite-wrap">${recordSection({ id: 'cite', title: 'Cite', open: false, body })}</div>`;
}

/** Copies a citation when its button is pressed, and says so on the button for a moment. */
export const CITE_COPY = `<script>(function(){document.addEventListener('click',function(e){var b=e.target&&e.target.closest&&e.target.closest('[data-cite-copy]');if(!b)return;var t=document.getElementById(b.getAttribute('data-cite-copy'));if(!t||!navigator.clipboard)return;navigator.clipboard.writeText(t.textContent).then(function(){var was=b.textContent;b.textContent='Copied';setTimeout(function(){b.textContent=was;},1600);});});})();</script>`;
