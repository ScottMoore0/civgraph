/**
 * The Lawmakers app's markup: pure functions from data to escaped HTML (packages/core/src/html.js),
 * so the unit test renders them without a DOM. app.js puts them on the page and wires them.
 */
import { html, raw } from '../../pkg/core/src/html.js';
import { dateText, numberText, safeUrl, yearSpan } from '../../pkg/core/src/format.js';
import { HOME, LEGISLATURES, LICENCES, SECTIONS, SORTS, WORDS_APP } from './config.js';
import { chamberPath, searchPath } from './route.js';
import { divisionOutcome, findTerms, memberSummary, paging, snippetRuns } from './lib.js';

/** @typedef {import('./config.js').Legislature} Legislature */
/** @typedef {import('./route.js').SearchState} SearchState */
/** @typedef {import('./api.js').SearchAnswer} SearchAnswer */
/** @typedef {import('./api.js').SpeechAnswer} SpeechAnswer */
/** @typedef {import('./api.js').MetaAnswer} MetaAnswer */
/** @typedef {import('./api.js').DivisionsAnswer} DivisionsAnswer */
/** @typedef {import('./api.js').MembersAnswer} MembersAnswer */
/** @typedef {import('./lib.js').Term} Term */

/** @param {string} url @param {string} text */
const outLink = (url, text) => html`<a href="${safeUrl(url)}" rel="noopener">${text}</a>`;

/** @param {Array<[string, string]>} crumbs [href, text]; the last is the page itself (href '') */
const breadcrumb = (crumbs) => html`<nav class="lm-crumbs" aria-label="Breadcrumb"><ol>${crumbs.map(([href, text]) => (href
  ? html`<li><a href="${href}">${text}</a></li>` : html`<li><span aria-current="page">${text}</span></li>`))}</ol></nav>`;

/** @param {keyof typeof LICENCES} key */
function licence(key) {
  const l = LICENCES[key];
  return l.url ? outLink(l.url, l.name) : html`${l.name}`;
}

/* ============================== home ============================== */

export function homePage() {
  return html`
    ${breadcrumb([['/', 'Home'], ['/apps/', 'Apps'], ['', 'Lawmakers']])}
    <header class="cg-record-header">
      <h1>Lawmakers</h1>
      <p class="cg-lede">The legislatures that have made law for Ireland and Northern Ireland: their terms, members, divisions,
        the words spoken in them and, where the text may be published, their debates.</p>
    </header>
    <ul class="cg-card-grid lm-chambers">
      ${LEGISLATURES.map((l) => html`<li>
        <a class="cg-card" href="${chamberPath(l.id)}">
          <h2 class="cg-card__title">${l.name}</h2>
          <p class="cg-card__meta">${l.jurisdiction} · ${l.years}${l.scope ? html` · ${l.scope}` : ''}</p>
          <p class="lm-card__lede">${l.lede}</p>
          <p class="cg-badge-list">${[l.speeches && 'Speech search', l.votes && 'Divisions', l.words && 'Word counts', l.personsBody && 'Members']
            .filter(Boolean).map((b) => html`<span class="cg-badge">${b}</span>`)}</p>
        </a>
      </li>`)}
    </ul>
    <section class="lm-about" aria-labelledby="lm-about-h">
      <h2 id="lm-about-h">About this app</h2>
      <p>A person who sat in more than one chamber is one person here: each member links to their one page in
        Civgraph’s register of people, which lists every seat they held. Word counts open in
        <a href="${WORDS_APP}">Words in parliament</a> with the chamber chosen.</p>
    </section>`;
}

/* ============================== a chamber ============================== */

/** @param {Legislature} l */
function holdingsHtml(l) {
  return html`
    <div class="cg-table-wrap" tabindex="0" role="region" aria-label="What Civgraph holds">
      <table class="cg-table lm-holdings">
        <thead><tr><th scope="col">What</th><th scope="col">Years</th><th scope="col">Rights</th><th scope="col">Notes</th></tr></thead>
        <tbody>${l.holdings.map((h) => html`<tr>
          <td>${h.href ? html`<a href="${safeUrl(h.href)}">${h.what}</a>` : h.what}</td>
          <td class="lm-nowrap">${h.span}</td>
          <td>${licence(/** @type {keyof typeof LICENCES} */ (h.rights))}</td>
          <td>${h.note || ''}</td>
        </tr>`)}</tbody>
      </table>
    </div>
    ${l.gaps?.length ? html`<div class="cg-notice cg-notice--warning"><p><strong>Not held, or not shown</strong></p>
      <ul>${l.gaps.map((g) => html`<li>${g}</li>`)}</ul></div>` : ''}`;
}

/** @param {Legislature} l */
function wordsHtml(l) {
  if (!l.words) {
    return html`<p class="lm-muted">No word counts: ${l.id === 'stormont'
      ? 'the 1921–45 volumes are scanned print, and the later debates are not held.' : 'this chamber’s debates are not counted.'}</p>`;
  }
  return html`
    <p>How often a word or phrase was used in ${l.theName}${l.scope ? html` (${l.scope.toLowerCase()})` : ''}, year by year, by party and by speaker, in
      <a href="${WORDS_APP}?b=${l.words}">Words in parliament</a>.</p>
    <form class="cg-search lm-words" action="${WORDS_APP}" method="get" role="search">
      <input type="hidden" name="b" value="${l.words}">
      <label class="visually-hidden" for="lm-words-q">Words or two-word phrases, separated by commas</label>
      <input type="search" id="lm-words-q" name="q" placeholder="e.g. partition, housing" autocomplete="off">
      <button type="submit" class="cg-button cg-button--primary">Count</button>
    </form>`;
}

/** @param {Legislature} l */
function speechesHtml(l) {
  if (!l.speeches) {
    return html`<p class="lm-muted">${l.id === 'ni-assembly' || l.id === 'stormont'
      ? 'Not searchable: see what is held above, and why.'
      : 'Not yet searchable. The Seanad is the pilot; this chamber’s debates follow.'}</p>`;
  }
  return html`
    <p>Search every speech in the Official Report, and read each in its debate.</p>
    <form class="cg-search" action="${searchPath(l.id, { q: '', speaker: '', party: '', speech: '', from: '', to: '', sort: 'newest' })}" method="get" role="search" data-lm-search>
      <label class="visually-hidden" for="lm-speech-q">Search the speeches</label>
      <input type="search" id="lm-speech-q" name="q" placeholder="e.g. neutrality, &quot;home rule&quot;" autocomplete="off">
      <button type="submit" class="cg-button cg-button--primary">Search</button>
    </form>`;
}

/** @param {Legislature} l */
export function chamberPage(l) {
  const has = /** @type {Record<string, boolean>} */ ({
    holdings: true, terms: Boolean(l.electionsBody), members: Boolean(l.personsBody), divisions: Boolean(l.votes), words: true, speeches: true,
  });
  const sections = SECTIONS.filter(([id]) => has[String(id)]);
  return html`
    ${breadcrumb([['/', 'Home'], ['/apps/', 'Apps'], [HOME, 'Lawmakers'], ['', l.name]])}
    <header class="cg-record-header">
      <h1>${l.name}</h1>
      <p class="cg-lede">${l.lede}</p>
      <dl class="cg-facts">
        <dt>Jurisdiction</dt><dd>${l.jurisdiction}</dd>
        <dt>Years</dt><dd>${l.years}</dd>
        ${l.scope ? html`<dt>In scope</dt><dd>${l.scope}</dd>` : ''}
        <dt>Debate text</dt><dd>${licence(l.textLicence)}${l.textNote ? html` (${l.textNote})` : ''}</dd>
      </dl>
    </header>
    <nav class="cg-tabs__bar" aria-label="On this page">${sections.map(([id, label]) => html`<a href="#lm-${id}">${label}</a>`)}</nav>
    <section id="lm-holdings" aria-labelledby="lm-holdings-h"><h2 id="lm-holdings-h">What Civgraph holds</h2>${holdingsHtml(l)}</section>
    ${has['terms'] ? html`<section id="lm-terms" aria-labelledby="lm-terms-h"><h2 id="lm-terms-h">Terms</h2>
      <p class="lm-muted">From each general election to the next, from Civgraph’s election records.</p>
      <div data-lm-slot="terms"><p class="lm-muted" role="status">Loading the terms…</p></div></section>` : ''}
    ${has['members'] ? html`<section id="lm-members" aria-labelledby="lm-members-h"><h2 id="lm-members-h">Members</h2>
      <p class="lm-muted">Members elected to ${l.theName} in Civgraph’s register of people, the most recent first. Each name is one
        person across every chamber they sat in.</p>
      <div data-lm-slot="members"><p class="lm-muted" role="status">Loading the members…</p></div></section>` : ''}
    ${has['divisions'] ? html`<section id="lm-divisions" aria-labelledby="lm-divisions-h"><h2 id="lm-divisions-h">Divisions</h2>
      <p class="lm-muted">Each recorded vote, the newest first. Select one to see how every member voted.</p>
      <div data-lm-slot="divisions"><p class="lm-muted" role="status">Loading the divisions…</p></div></section>` : ''}
    <section id="lm-words" aria-labelledby="lm-words-h"><h2 id="lm-words-h">Words</h2>${wordsHtml(l)}</section>
    <section id="lm-speeches" aria-labelledby="lm-speeches-h"><h2 id="lm-speeches-h">Speeches</h2>${speechesHtml(l)}</section>`;
}

/**
 * The terms, newest first. Numbered only where the legislature terms registry holds the chamber (the
 * Dáil: number, polling day, first meeting, dissolution and the divisions on choosing a Taoiseach at
 * the opening); otherwise from its general elections, unnumbered, since a body's official numbering
 * does not always start at its first general election on record.
 * @param {Term[]} terms
 * @param {Legislature} l
 */
export function termsHtml(terms, l) {
  if (!terms.length) return html`<p class="lm-muted">No general elections on record for this chamber.</p>`;
  if (terms.some((t) => t.number)) return numberedTermsHtml(terms, l);
  return html`<div class="cg-table-wrap lm-scroll" tabindex="0" role="region" aria-label="Terms of ${l.theName}">
    <table class="cg-table cg-table--compact">
      <thead><tr><th scope="col">From</th><th scope="col">To</th><th scope="col">Election</th></tr></thead>
      <tbody>${terms.map((t) => html`<tr>
        <td class="lm-nowrap">${dateText(t.from)}</td><td class="lm-nowrap">${t.to ? dateText(t.to) : 'sitting'}</td>
        <td><a href="/browse/elections/${encodeURIComponent(t.election.replace("__", "-"))}">${t.title}</a></td>
      </tr>`)}</tbody>
    </table></div>`;
}

/**
 * The registry's terms: number, polling day (linked to the election), first meeting, dissolution, and
 * each division on choosing the head of government at the opening, linked to the division.
 * @param {Term[]} terms
 * @param {Legislature} l
 */
function numberedTermsHtml(terms, l) {
  const yes = l.id === 'dail' || l.id === 'seanad' ? 'Tá' : 'Ayes';
  const no = l.id === 'dail' || l.id === 'seanad' ? 'Níl' : 'Noes';
  return html`<div class="cg-table-wrap lm-scroll" tabindex="0" role="region" aria-label="Terms of ${l.theName}">
    <table class="cg-table cg-table--compact">
      <thead><tr><th scope="col">Term</th><th scope="col">Polling day</th><th scope="col">First met</th><th scope="col">Dissolved</th>
        <th scope="col">Votes on the head of government</th></tr></thead>
      <tbody>${terms.map((t) => html`<tr>
        <th scope="row" class="lm-nowrap">${t.number}</th>
        <td class="lm-nowrap">${t.election ? html`<a href="/browse/elections/${encodeURIComponent(t.election.replace('__', '-'))}">${dateText(t.from)}</a>` : (t.from && t.from !== t.firstMeeting ? dateText(t.from) : '')}</td>
        <td class="lm-nowrap">${t.firstMeeting ? dateText(t.firstMeeting) : ''}</td>
        <td class="lm-nowrap">${t.dissolution ? dateText(t.dissolution) : 'sitting'}</td>
        <td>${(t.openings || []).map((d, i) => html`${i ? html`<br>` : ''}<a href="/browse/#/divisions/${encodeURIComponent(d.division)}">${dateText(d.date)}</a>:
          ${d.outcome ? d.outcome.toLowerCase() : 'result not recorded'}, ${yes} ${numberText(d.ta)}, ${no} ${numberText(d.nil)}${d.staon ? html`, abstained ${numberText(d.staon)}` : ''}${d.question ? html` <span class="lm-muted">${d.question}</span>` : ''}`)}</td>
      </tr>`)}</tbody>
    </table></div>`;
}

/**
 * @param {MembersAnswer} answer
 * @param {Legislature} l
 */
export function membersHtml(answer, l) {
  // The People list's body filter matches anyone who stood for the chamber, and elected=yes anyone
  // elected to anything: a candidate elected only elsewhere is left out here.
  const rows = answer.persons.map((p) => ({ p, m: memberSummary(/** @type {Parameters<typeof memberSummary>[0]} */ (p), String(l.electionsBody)) }))
    .filter((r) => r.m.years.length);
  const left = answer.persons.length - rows.length;
  const pg = paging(answer.offset, answer.limit, answer.total);
  return html`${rows.length ? html`<div class="cg-table-wrap" tabindex="0" role="region" aria-label="Members">
    <table class="cg-table cg-table--compact">
      <thead><tr><th scope="col">Member</th><th scope="col">Party</th><th scope="col">Seat</th><th scope="col">Elected</th></tr></thead>
      <tbody>${rows.map(({ p, m }) => html`<tr>
          <td><a href="${safeUrl(p.browseUrl)}">${p.name || p.title}</a></td>
          <td>${m.party}</td><td>${m.constituency}</td><td>${m.years.join(', ')}</td>
        </tr>`)}</tbody>
    </table></div>` : html`<p class="lm-muted">No members on this page.</p>`}
    ${left ? html`<p class="lm-muted">${left} candidate${left === 1 ? '' : 's'} on this page who stood here but were elected only elsewhere ${left === 1 ? 'is' : 'are'} left out.</p>` : ''}
    ${pagerHtml(pg, answer.total, 'members', 'candidate')}`;
}

/**
 * Previous and next buttons for a list the app pages in place.
 * @param {ReturnType<typeof paging>} pg @param {number} total @param {string} list @param {string} noun
 */
function pagerHtml(pg, total, list, noun) {
  if (pg.pages <= 1) return '';
  return html`<div class="cg-pager">
    <p class="cg-pager__status">Page ${numberText(pg.page)} of ${numberText(pg.pages)} (${numberText(total)} ${noun}s)</p>
    <ul class="cg-pager__links">
      <li><button type="button" class="cg-button" data-lm-page="${list}" data-offset="${pg.prev ?? ''}" ${raw(pg.prev === null ? 'disabled' : '')}>← Previous</button></li>
      <li><button type="button" class="cg-button" data-lm-page="${list}" data-offset="${pg.next ?? ''}" ${raw(pg.next === null ? 'disabled' : '')}>Next →</button></li>
    </ul></div>`;
}

/**
 * @param {DivisionsAnswer} answer
 * @param {Legislature} l
 */
export function divisionsHtml(answer, l) {
  const years = answer.years.slice().reverse();
  const pg = paging(answer.offset, answer.limit, answer.total);
  return html`
    <div class="lm-toolbar">
      <label for="lm-div-year">Year</label>
      <select id="lm-div-year" class="lm-select" data-lm-year>
        <option value="">Every year (${numberText(answer.years.reduce((n, y) => n + y.divisions, 0))})</option>
        ${years.map((y) => html`<option value="${y.year}" ${raw(answer.year === y.year ? 'selected' : '')}>${y.year} (${numberText(y.divisions)})</option>`)}
      </select>
    </div>
    ${answer.divisions.length ? html`<div class="cg-table-wrap" tabindex="0" role="region" aria-label="Divisions">
      <table class="cg-table cg-table--compact">
        <thead><tr><th scope="col">Date</th><th scope="col">Question</th><th scope="col" class="lm-num">${l.id === 'dail' || l.id === 'seanad' ? 'Tá' : 'Ayes'}</th>
          <th scope="col" class="lm-num">${l.id === 'dail' || l.id === 'seanad' ? 'Níl' : 'Noes'}</th><th scope="col">Result</th></tr></thead>
        <tbody>${answer.divisions.map((d) => html`<tr>
          <td class="lm-nowrap">${dateText(d.date)}</td>
          <td><a href="/browse/#/divisions/${encodeURIComponent(d.id)}">${d.title || d.question || d.id}</a>${d.title && d.question ? html`<br><span class="lm-muted">${d.question}</span>` : ''}${divisionCitations(d.citations)}</td>
          <td class="lm-num">${numberText(d.ayes)}</td><td class="lm-num">${numberText(d.noes)}</td><td>${divisionOutcome(d)}</td>
        </tr>`)}</tbody>
      </table></div>` : html`<p class="lm-muted">No divisions in that year.</p>`}
    ${pagerHtml(pg, answer.total, 'divisions', 'division')}`;
}

/**
 * A division's further citations (a book that gives its figures), each on its own line after the question.
 * @param {ReadonlyArray<{ title?: string, citation?: string, page?: string, url?: string | null, note?: string }> | undefined} citations
 */
function divisionCitations(citations) {
  return (citations || []).map((c) => html`<br><span class="lm-muted">Also cited: ${c.url ? outLink(c.url, c.citation || c.title || '') : c.citation || c.title || ''}${c.note ? html` (${c.note})` : ''}</span>`);
}

/* ============================== speech search ============================== */

/**
 * The search page, with its form filled from the state; the speaker and party lists come with the meta.
 * @param {Legislature} l @param {SearchState} s @param {MetaAnswer | null} meta
 */
export function searchPage(l, s, meta) {
  const speakers = meta?.speakers || [];
  const parties = meta?.parties || [];
  const years = meta?.years || [];
  const first = years[0]?.year ?? '';
  const last = years[years.length - 1]?.year ?? '';
  return html`
    ${breadcrumb([['/', 'Home'], [HOME, 'Lawmakers'], [chamberPath(l.id), l.name], ['', 'Speeches']])}
    <header class="cg-record-header">
      <h1>Speeches in ${l.theName}</h1>
      <p class="cg-lede">${meta ? html`${numberText(meta.speeches)} speeches, ${yearSpan(first, last)}, from the Official Report.` : ''}
        Words must all occur; put a phrase in quotes, a minus before a word to leave it out, OR between two words for either.</p>
    </header>
    <form class="lm-search" data-lm-search-form role="search">
      <div class="cg-search lm-search__bar">
        <label class="visually-hidden" for="lm-q">Search the speeches</label>
        <input type="search" id="lm-q" name="q" value="${s.q}" placeholder="e.g. neutrality, &quot;home rule&quot;" autocomplete="off">
        <button type="submit" class="cg-button cg-button--primary">Search</button>
      </div>
      <div class="lm-filters">
        <label class="lm-field lm-field--wide">Speaker
          <select name="speaker" class="lm-select"><option value="">Anyone</option>
            ${speakers.map((p) => html`<option value="${p.key}" ${raw(s.speaker === p.key ? 'selected' : '')}>${p.name}${p.party ? ` (${p.party})` : ''}</option>`)}
          </select></label>
        <label class="lm-field">Party
          <select name="party" class="lm-select"><option value="">Any party</option>
            ${parties.map((p) => html`<option value="${p.party}" ${raw(s.party === p.party ? 'selected' : '')}>${p.party}</option>`)}
          </select></label>
        <label class="lm-field">Language
          <select name="speech" class="lm-select">
            <option value="">Either</option>
            <option value="en" ${raw(s.speech === 'en' ? 'selected' : '')}>English</option>
            <option value="ga" ${raw(s.speech === 'ga' ? 'selected' : '')} lang="ga">Gaeilge</option>
          </select></label>
        <label class="lm-field lm-field--year">From<input type="number" name="from" value="${s.from}" min="${first}" max="${last}" inputmode="numeric" placeholder="${first}"></label>
        <label class="lm-field lm-field--year">To<input type="number" name="to" value="${s.to}" min="${first}" max="${last}" inputmode="numeric" placeholder="${last}"></label>
        <label class="lm-field">Order
          <select name="sort" class="lm-select">${SORTS.map(([v, label]) => html`<option value="${v}" ${raw(s.sort === v ? 'selected' : '')}>${label}</option>`)}</select></label>
      </div>
    </form>
    <p class="lm-status" role="status" aria-live="polite" data-lm-status></p>
    <ol class="lm-results" data-lm-results></ol>
    <div data-lm-more></div>
    ${meta ? creditHtml(meta) : ''}`;
}

/** @param {{ credit: string, licence: string, licenceUrl: string }} c */
export const creditHtml = (c) => html`<p class="lm-credit">${c.credit} ${outLink(c.licenceUrl, c.licence)}.</p>`;

/** The count line above the results. @param {SearchAnswer} a */
export function statusText(a) {
  if (a.total === null || a.total === undefined) return '';
  if (!a.total) return 'No speeches match.';
  return `${a.totalCapped ? 'More than ' : ''}${numberText(a.total)} speech${a.total === 1 && !a.totalCapped ? '' : 'es'} match.`;
}

/**
 * A result; its link carries the search, so the speech page marks its words and leads back to it.
 * @param {SearchAnswer['results'][number]} r @param {string} [query] the search's query string ('' or '?…')
 */
export function resultHtml(r, query = '') {
  return html`<li class="lm-result">
    <p class="lm-result__meta"><a class="lm-result__title" href="${r.url}${query}">${r.title || 'Untitled debate'}</a>
      <span class="lm-muted"> · ${dateText(r.date)}</span></p>
    <p class="lm-result__who">${r.personUrl ? html`<a href="${r.personUrl}">${r.speaker}</a>` : r.speaker}${r.party ? html` <span class="lm-muted">(${r.party})</span>` : ''}${r.lang === 'ga' ? html` <span class="cg-badge" lang="ga">Gaeilge</span>` : ''}</p>
    <p class="lm-result__snippet">${snippetRuns(r.snippet, r.marks).map((run) => (run.mark ? html`<mark>${run.text}</mark>` : run.text))}</p>
  </li>`;
}

/* ============================== a speech ============================== */

/**
 * A speech's text, its paragraphs kept and the search's words marked.
 * @param {string} text @param {string[]} terms
 */
function speechText(text, terms) {
  return text.split('\n').filter((p) => p.trim()).map((p) => html`<p>${snippetRuns(p, findTerms(p, terms)).map((run) => (run.mark ? html`<mark>${run.text}</mark>` : run.text))}</p>`);
}

/**
 * A speech in its debate section.
 * @param {Legislature} l @param {SpeechAnswer} a @param {string[]} terms the search's words, to mark @param {string} back the search to return to
 */
export function speechPage(l, a, terms, back) {
  return html`
    ${breadcrumb([['/', 'Home'], [HOME, 'Lawmakers'], [chamberPath(l.id), l.name], [back, 'Speeches'], ['', dateText(a.date)]])}
    <header class="cg-record-header">
      <h1>${a.title || 'Debate'}</h1>
      <p class="cg-lede">${l.name}, ${dateText(a.date)}. ${a.section.length} speech${a.section.length === 1 ? '' : 'es'} in this part of the debate${a.truncated ? ' (the first shown)' : ''}.</p>
      <p><a href="${back}">← Back to the search</a>${a.sourceUrl ? html` · ${outLink(a.sourceUrl, 'This debate in the Official Report')}` : ''}</p>
    </header>
    <ol class="lm-debate">
      ${a.section.map((sp) => html`<li class="lm-speech${sp.id === a.id ? ' lm-speech--this' : ''}" id="${`s-${sp.id.split('/').pop()?.replace('#', '-')}`}" ${raw(sp.id === a.id ? 'tabindex="-1"' : '')}>
        <p class="lm-speech__who">${sp.personUrl ? html`<a href="${sp.personUrl}">${sp.speaker}</a>` : sp.speaker}${sp.party ? html` <span class="lm-muted">(${sp.party}${sp.constituency ? `, ${sp.constituency}` : ''})</span>` : ''}${sp.lang === 'ga' ? html` <span class="cg-badge" lang="ga">Gaeilge</span>` : ''}</p>
        <div class="lm-speech__text" ${raw(sp.lang === 'ga' ? 'lang="ga"' : '')}>${speechText(sp.text, sp.id === a.id ? terms : [])}</div>
      </li>`)}
    </ol>
    ${creditHtml(a)}`;
}

/** @param {string} path */
export const missingPage = (path) => html`<h1>Not found</h1><p>There is no page at ${path} in Lawmakers. <a href="${HOME}">All the legislatures</a>.</p>`;
