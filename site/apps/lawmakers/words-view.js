/**
 * The word counts' markup (Lawmakers: /lawmakers/words and /lawmakers/<chamber>/words), pure: app.js
 * puts it on the page and words.js runs it. It was the page of Words in parliament (/apps/words/)
 * until 9 Dec 2026; its ids are the ones words.js looks up. An apostrophe in the text is written
 * &#39;, which the page shows as one: the string scan (extract-ui-strings.mjs) would read a pair of
 * straight ones in a line as a quoted string and miss the sentence it is in.
 */
import { html } from '../../pkg/core/src/html.js';
import { HOME, WORDS_HOME } from './config.js';
import { chamberPath } from './route.js';
import { breadcrumb } from './views.js';

/** @typedef {import('./config.js').Legislature} Legislature */

/**
 * The view: every chamber (l null), or one chamber's, with the others there to add.
 * @param {Legislature | null} l
 */
export function wordsPage(l) {
  const head = l
    ? html`
    ${breadcrumb([['/', 'Home'], [HOME, 'Lawmakers'], [chamberPath(l.id), l.name], ['', 'Words']])}
    <header class="cg-record-header">
      <h1>Words in ${l.theName}</h1>
      <p class="cg-lede">How often a word or phrase was used in ${l.theName}, year by year, by party and by speaker.</p>
      ${l.scope ? html`<dl class="cg-facts"><dt>In scope</dt><dd>${l.scope}</dd></dl>` : ''}
      <p><a href="${WORDS_HOME}">Word counts for every chamber</a></p>
    </header>`
    : html`
    ${breadcrumb([['/', 'Home'], [HOME, 'Lawmakers'], ['', 'Word counts']])}
    <header class="cg-record-header">
      <h1>Words in parliament</h1>
      <p class="cg-lede">How often a word or phrase was used in the Dáil, the Seanad and the Northern Ireland Assembly,
      and by Irish and Northern Ireland members at Westminster, from 1803 to 2026: year by year, by chamber,
      by party and by speaker. Counts come from the official reports of about 855 million spoken words.</p>
    </header>`;
  return html`${head}
  <div class="lm-words-app">
  <form class="search" id="searchForm" role="search" novalidate>
    <label class="big" for="q">Words or two-word phrases, separated by commas</label>
    <div class="search-row">
      <div class="combo">
        <input id="q" name="q" type="text" autocomplete="off" spellcheck="false" placeholder="e.g. partition, home rule"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="suggest" aria-describedby="qHint">
        <ul id="suggest" class="suggest" role="listbox" aria-label="Suggested terms" hidden></ul>
      </div>
      <button type="submit" class="cg-button cg-button--primary">Search</button>
    </div>
    <p class="hint" id="qHint">Up to seven terms. Single words and two-word phrases only; capitals and accents as typed are folded to lower case.</p>

    <div class="controls">
      <fieldset>
        <legend>Chambers</legend>
        <div class="chips" id="bodyChips"></div>
      </fieldset>
      <div class="field">
        <label for="split">Lines</label>
        <select id="split">
          <option value="none">One per term</option>
          <option value="body">By chamber</option>
          <option value="party">By party</option>
        </select>
      </div>
      <div class="field" id="pbField" hidden>
        <label for="pb">Parties in</label>
        <select id="pb"></select>
      </div>
      <fieldset>
        <legend>Language</legend>
        <div class="cg-segmented">
          <label><input type="radio" name="speech" value="en" checked><span>English</span></label>
          <label><input type="radio" name="speech" value="ga"><span lang="ga">Gaeilge</span></label>
        </div>
      </fieldset>
      <div class="field">
        <label for="sm">Smoothing</label>
        <select id="sm">
          <option value="0">None</option>
          <option value="1">3 years</option>
          <option value="2">5 years</option>
          <option value="3">7 years</option>
          <option value="5">11 years</option>
        </select>
      </div>
      <fieldset>
        <legend>Years</legend>
        <div class="range">
          <label class="visually-hidden" for="from">From year</label>
          <input type="number" id="from" min="1803" max="2026" step="1" inputmode="numeric">
          <span aria-hidden="true">to</span>
          <label class="visually-hidden" for="to">To year</label>
          <input type="number" id="to" min="1803" max="2026" step="1" inputmode="numeric">
        </div>
      </fieldset>
    </div>
  </form>

  <div id="status" class="status" role="status" aria-live="polite"></div>
  <div id="notices"></div>

  <div id="empty" class="empty">
    <p>Type a word or phrase above, or try one of these:</p>
    <div class="examples" id="examples"></div>
  </div>

  <section id="results" class="results" hidden aria-labelledby="chartHeading">
    <h2 id="chartHeading">Uses per million words, by year</h2>
    <p class="panel-intro" id="chartIntro"></p>
    <div id="panels" class="panels"></div>
    <div class="actions">
      <button type="button" class="cg-button" id="csvBtn">Download the plotted figures (CSV)</button>
      <button type="button" class="cg-button" id="copyBtn">Copy link to this view</button>
      <span id="copyMsg" class="hint" role="status" aria-live="polite"></span>
    </div>

    <h2 id="spkHeading">Who said it most</h2>
    <p class="panel-intro">The thirty speakers who used the term most, across all the chambers, for those with at least 5,000 words on record.
    Rates are uses per 10,000 of the speaker&#39;s own words in that chamber; the rate column ranks only speakers with 20,000 words or more.</p>
    <div class="inline-controls">
      <div class="field" id="focusField"><label for="focus">Term</label><select id="focus"></select></div>
      <div class="field"><label for="spkBody">Chamber</label><select id="spkBody"></select></div>
      <div class="field"><label for="spkSort">Order by</label>
        <select id="spkSort"><option value="uses">Uses</option><option value="rate">Uses per 10,000 words</option></select></div>
    </div>
    <div id="speakers"></div>

    <h2 id="partyHeading">Which parties said it</h2>
    <p class="panel-intro">For one term and chamber over the years shown: each party&#39;s share of the uses against its members&#39; share of all the words spoken.
    A ratio above 1 means the party&#39;s members used the term more than their share of the debate would predict.</p>
    <div class="inline-controls">
      <div class="field"><label for="cmpBody">Chamber</label><select id="cmpBody"></select></div>
    </div>
    <div id="parties"></div>
  </section>

  <section aria-labelledby="howHeading">
    <h2 id="howHeading">How this is counted</h2>
    <div class="prose">
      <ul>
        <li><strong>Words.</strong> Each speech is split into lower-case words of letters and digits, keeping an apostrophe inside a word (<em>don&#39;t</em>, <em>O&#39;Brien</em>). Accents are kept and nothing is stemmed, so <em>house</em> and <em>houses</em> are different terms. Two-word phrases are counted within a paragraph.</li>
        <li><strong>Rates.</strong> A rate is uses per million words spoken in the same chamber, year, party and language. When lines combine chambers or parties, the uses and the words are each added up first, so the rate is never an average of rates. Smoothing does the same over a window of years.</li>
        <li><strong>Stop words and cut-offs.</strong> Common words such as <em>the</em> and <em>of</em> (187 English and 81 Irish stop words) are not searchable on their own, nor are phrases made only of them. A single word is kept if it was used at least 10 times in that language; a two-word phrase if it was used at least 100 times. Speaker lists count speakers with at least 5,000 words.</li>
        <li><strong>Irish.</strong> The language is decided paragraph by paragraph and is approximate; Irish counts are kept apart from English.</li>
        <li><strong>Who is included at Westminster.</strong> Commons speeches count only when the speaker held an Irish or Northern Ireland seat in Civgraph&#39;s election record on that date; the Lords set is 36 peers linked to Northern Ireland, from 1999. From 1803 to 1918 a printed speaker label (such as &quot;MR. PARNELL&quot;) is counted only when exactly one Irish member sitting that day fits it and no member for a British seat does, so <strong>Irish members&#39; words before 1919 are a lower bound</strong>; 167 volumes are also missing from the Hansard archive, which thins the 1890s.</li>
        <li><strong>Reading the chart.</strong> A gap means no sittings, or no members in scope, that year. A dotted stretch means fewer than 100,000 words were spoken that year in the chambers shown, so one speech can swing the rate. Older reports were scanned, so expect some misread words before the 1990s.</li>
        <li><strong>Parties</strong> are as each source records them at the date of the speech, grouped under Civgraph&#39;s party records where one exists (so <em>DUP</em> and <em>Democratic Unionist Party</em> are one line).</li>
      </ul>
    </div>
  </section>

  <section class="credit" aria-labelledby="srcHeading">
    <h2 id="srcHeading">Sources and licences</h2>
    <p class="panel-intro">These are counts of words: no debate text is reproduced here.</p>
    <dl>
      <dt>Dáil Éireann, Seanad Éireann (1919–2026)</dt>
      <dd>Houses of the Oireachtas, Official Report of debates and member data (<a href="https://data.oireachtas.ie/">data.oireachtas.ie</a>). Contains Oireachtas information licensed under the <a href="https://www.oireachtas.ie/en/open-data/license/">Oireachtas (Open Data) PSI Licence</a>.</dd>
      <dt>House of Commons, House of Lords (1919–2026)</dt>
      <dd>Hansard, read from mySociety&#39;s ParlParse XML of the Official Report; Lords party affiliations from the UK Parliament Members API. Contains Parliamentary information licensed under the <a href="https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/">Open Parliament Licence v3.0</a>.</dd>
      <dt>House of Commons (1803–1918)</dt>
      <dd>Historic Hansard, from the UK Parliament Hansard archive (hansard-archive.parliament.uk). Contains Parliamentary information licensed under the <a href="https://www.parliament.uk/site-information/copyright-parliament/open-parliament-licence/">Open Parliament Licence v3.0</a>.</dd>
      <dt>Northern Ireland Assembly (September 2012–2026)</dt>
      <dd>Official Report (Hansard) and member data from the <a href="https://data.niassembly.gov.uk/">Northern Ireland Assembly open data</a> service. Contains Parliamentary information licensed under the <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/">Open Government Licence v3.0</a>.</dd>
      <dt>Northern Ireland Assembly (1998–August 2012)</dt>
      <dd>Official Report of the Northern Ireland Assembly, © Northern Ireland Assembly Commission, Parliamentary copyright; the Assembly&#39;s open data has no Hansard before September 2012. Only word counts are derived from it.</dd>
      <dt>Members and parties</dt>
      <dd>Names, parties and seats from the sources above and Civgraph&#39;s register of people and elections; speakers link to Civgraph&#39;s Browse pages where a person record exists, otherwise to the official member page.</dd>
    </dl>
  </section>
  </div>`;
}
