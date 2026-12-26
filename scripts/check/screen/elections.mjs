/**
 * One election through every result screen, each contest compared with its rows in the records build
 * (scripts/check/screen-results.mjs runs this for all of them, split over workers).
 */
import { openSqliteHandle } from '@civgraph/storage/node';
import { RECORDS_DB } from '@civgraph/loader/paths.mjs';
import { compareCandidates, compareChange, compareElection, compareFacts, compareParties, comparePartyChanges, contestBefore, plainName, sameAreaName } from './compare.mjs';
import { figure, tablesOf, textOf } from './read-html.mjs';
import { openBrowse, openElectionsApp, openMapPanel } from './screens.mjs';
import { appContestPage, browsePanel, mapCountView, mapPartyView, mapPluralityView, mapReferendumView } from './shown.mjs';
import { storedReader } from './stored.mjs';

/** @typedef {import('./stored.mjs').StoredContest} StoredContest */
/** @typedef {import('./screens.mjs').PanelResult} PanelResult */
/** @typedef {{ screen: string, check: string, election: string, contest: string, address: string, shown: string, stored: string }} Finding */

/** An address part, as the site writes an election's. @param {string} key */
const electionSlug = (key) => key.replace('__', '-');

/** @param {string} [dbFile] */
export async function openComparison(dbFile = RECORDS_DB) {
  const db = openSqliteHandle(dbFile, { readOnly: true });
  const stored = storedReader(db);
  const map = await openMapPanel();
  const app = await openElectionsApp();
  const browse = await openBrowse();

  /** @param {string} key @returns {Promise<{ contests: number, findings: Finding[] }>} */
  async function election(key) {
    const contests = stored(key);
    /** @type {Finding[]} */
    const findings = [];
    /** @param {string} screen @param {StoredContest | null} contest @param {string} address @param {Array<{ check: string, shown: string, stored: string }>} list */
    const add = (screen, contest, address, list) => { for (const f of list) findings.push({ screen, election: key, contest: contest?.name || '', address, ...f }); };

    await mapPanel(key, contests, add);
    // The election's own totals by party: its overview in the Elections app, and Browse's election page.
    if (!contests.some((c) => c.referendum)) add('elections-app', null, `/elections/${electionSlug(key)}/`, compareElection(await app.election(key), contests));
    // The Elections app compares with the election the manifest names as the one before.
    const previousKey = map.manager.catalogue.elections.find((e) => e.key === key)?.['previousKey'];
    /** @type {StoredContest[] | null} */
    let earlier = null;
    const previousOf = () => (earlier ??= previousKey ? stored(String(previousKey)) : []);
    for (const c of contests) {
      const appAddress = `/elections/${electionSlug(key)}/${c.slug}/`;
      try {
        const shown = appContestPage((await app.contest(electionSlug(key), c.slug)).html);
        if (shown) add('elections-app', c, appAddress, [...compareCandidates(shown.notes.includes('list') ? { facts: shown.facts, notes: shown.notes } : shown, c), ...compareFacts(shown, c)]);
        const listed = await app.sources(key, c.seq);
        // A source only the Wikipedia article gives (`article`) is not the contest's own, and is not listed.
        const own = c.sources.filter((x) => !x.article);
        const missing = own.filter((x) => !listed.some((title) => plainName(title) === plainName(x.title)));
        if (missing.length || listed.length !== own.length) add('elections-app', c, appAddress, [{ check: 'source', shown: `${listed.length} sources`, stored: `${own.length}: ${missing.slice(0, 3).map((x) => x.title).join(' | ')}` }]);
        const change = tablesOf(await app.change(electionSlug(key), c.slug)).find((t) => /el-share-change/.test(t.attrs['class'] || '') && !('data-notional' in t.attrs));
        if (change) add('elections-app', c, appAddress, compareChange(change.rows.map((r) => figure(r.cells[2]?.text)), contestBefore(c, previousOf())));
      } catch (error) { add('elections-app', c, appAddress, [{ check: 'error', shown: String(error), stored: '' }]); }
      const browseAddress = `/browse/elections/${electionSlug(key)}-${c.slug}`;
      const panel = browsePanel(await browse.panel({ parentElectionKey: key, constituency: c.name, bodySlug: key.split('__')[0] }));
      if (panel) add('browse', c, browseAddress, [...compareCandidates(panel, c), ...compareFacts(panel, c)]);
      else if (c.candidates.length) add('browse', c, browseAddress, [{ check: 'missing', shown: 'no result', stored: `${c.candidates.length} candidates` }]);
    }
    return { contests: contests.length, findings };
  }

  /** @param {string} key @param {StoredContest[]} contests @param {(screen: string, contest: StoredContest | null, address: string, list: Array<{ check: string, shown: string, stored: string }>) => void} add */
  async function mapPanel(key, contests, add) {
    const opened = await map.open(key);
    if (!opened) return;
    const { manager } = map;
    const { entry, bundle } = opened;
    const base = `/maps/#${new URLSearchParams({ electionBody: String(entry['body']), electionDate: String(entry['date']) })}`;
    const before = manager.previousBundle ? stored(manager.previousBundle.key) : [];
    const beforeRows = manager.previousBundle?.results || [];
    const named = (/** @type {PanelResult | null | undefined} */ r) => (r ? `${r.constituency}${r.localBody ? ` (${r.localBody})` : ''}` : 'nothing');
    const isContest = (/** @type {PanelResult | null | undefined} */ r, /** @type {StoredContest} */ c) => r?.constituency === c.name && String(r?.localBody || '') === c.body;
    if (bundle.results.length !== contests.length) add('map', null, base, [{ check: 'contests', shown: String(bundle.results.length), stored: String(contests.length) }]);

    // The links of the election's own tables: each opens the contest it names.
    const wrongLinks = new Set();
    for (const view of ['party', 'candidate', 'constituency']) {
      const html = manager.mainPaneContract.renderPanelContent(null, view);
      for (const m of html.matchAll(/<button\b[^>]*data-election-result-key="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)) {
        const label = textOf(/** @type {string} */ (m[2]));
        const target = manager.findResultByKey(textOf(/** @type {string} */ (m[1])));
        if (target?.constituency !== label) wrongLinks.add(`${label}\t${named(target)}`);
      }
    }
    for (const pair of wrongLinks) {
      const [label, target] = /** @type {[string, string]} */ (pair.split('\t'));
      add('map', contests.find((c) => c.name === label) || null, base, [{ check: 'table-link', shown: target, stored: label }]);
    }

    const results = manager.currentResults();
    for (const c of contests) {
      // A presidential election's map lists its results by area: the contest itself is in the bundle.
      const row = isContest(results[c.seq], c) ? results[c.seq] : bundle.results[c.seq];
      const selectable = row === results[c.seq];
      if (!row || !isContest(row, c)) { add('map', c, base, [{ check: 'order', shown: named(row), stored: c.name }]); continue; }
      const selected = map.selectedResultKey(row);
      const address = `${base}${base.includes('#') ? '&' : '#'}electionSelected=${encodeURIComponent(selected)}`;
      /** @type {Array<{ check: string, shown: string, stored: string }>} */
      const list = [];
      const reopened = manager.findResultByKey(selected);
      if (selectable && !isContest(reopened, c)) list.push({ check: 'address', shown: named(reopened), stored: c.name });
      const layer = manager.getActiveElectionStyleLayer();
      for (const f of selectable ? c.features : []) {
        const property = String(layer?.['labelProperty'] || bundle['labelProperty'] || 'name');
        const id = String(layer?.['promoteId'] || layer?.['idProperty'] || 'id');
        const clicked = manager.enrichFeature({ mapId: String(bundle['layerId'] || c.layerId), id: f.id, featureName: f.name, properties: { [id]: f.id, [property]: f.name } }).electionResult;
        if (!isContest(clicked, c)) { list.push({ check: 'click', shown: named(clicked), stored: c.name }); break; }
      }
      // The contest the changes are worked out from.
      const previous = manager.findPreviousSelectedResult(row);
      const expected = contestBefore(c, before);
      if (expected && !isContest(previous, /** @type {StoredContest} */ (expected))) list.push({ check: 'previous', shown: named(previous), stored: expected.name });
      else if (!expected && previous && !sameAreaName(String(previous.constituency), c.name)) list.push({ check: 'previous-other-name', shown: named(previous), stored: 'no contest of this name last time' });
      const compared = row.previous ? beforeRows.find((r) => r['validPoll'] === row.previous?.['validPoll'] && r['leadingVotes'] === row.previous?.['leadingVotes'] && r['leadingParty'] === row.previous?.['leadingParty']) : null;
      if (row.previous && expected && !beforeRows.some((r) => isContest(r, /** @type {StoredContest} */ (expected)) && r['validPoll'] === row.previous?.['validPoll'] && r['leadingVotes'] === row.previous?.['leadingVotes'])) list.push({ check: 'previous-totals', shown: named(compared), stored: expected.name });

      await manager.ensureAnimationPayload(row, bundle);
      if (previous) await manager.ensureAnimationPayload(previous, manager.previousBundle);
      const seen = new Set();
      for (const wanted of ['party', 'counts']) {
        const view = manager.normalizePanelView(wanted, row);
        if (seen.has(view)) continue;
        seen.add(view);
        const html = manager.mainPaneContract.renderPanelContent(row, view);
        // The panel numbers the counts it shows, leaving out those in which nothing moved.
        const visible = view === 'counts' ? manager.countStages(row, row.candidates || []).visibleCounts : [];
        const shown = mapReferendumView(html) || mapPluralityView(html) || (view === 'counts' ? mapCountView(html, visible) : mapPartyView(html));
        if (!shown) continue;
        const partyless = shown.notes.filter((n) => /^Winners not recorded/.test(n));
        const winners = c.candidates.filter((p) => p.elected).length;
        if (partyless.length && c.facts['seats'] !== null && winners >= Number(c.facts['seats'])) list.push({ check: 'winners-note', shown: /** @type {string} */ (partyless[0]), stored: `${winners} winners named` });
        list.push(...compareCandidates(shown, c), ...compareFacts(shown, c), ...compareParties(shown, c), ...(previous ? comparePartyChanges(shown, c, before.find((b) => isContest(previous, b))) : []));
        // The source under the figures is one of this contest's own.
        const note = /<div class="test2-election-source-note"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1];
        if (note && view !== 'counts') {
          // Titled, or linked by its address alone where the page it names has gone.
          const words = textOf(note);
          if (c.sources.length && !c.sources.some((s) => (s.title && words.includes(textOf(s.title))) || (s.url && note.includes(s.url.replace(/&/g, '&amp;'))))) list.push({ check: 'source', shown: words.slice(0, 160), stored: c.sources.slice(0, 3).map((s) => s.title || s.url).join(' | ') });
        }
      }
      add('map', c, address, list.filter((f, i) => list.findIndex((g) => g.check === f.check && g.shown === f.shown) === i));
    }
  }
  return { election, close: () => db.close() };
}
