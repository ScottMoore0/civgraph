/**
 * The pre-1973 Northern Ireland local elections, grouped by year (src/ni-local-groups.mjs,
 * scripts/build/build-ni-local-grouped.mjs, packages/map/app/ni-local-view.js).
 *
 * Holds: every pre-1973 NI council round is in exactly one year's entry and nothing else is;
 * the year files agree with the election catalogue; hatching is decided from the published
 * rounds and the intake's status (and only those reasons); a level is offered only when it has
 * results or hatching that year, on the edition the rules choose; aldermen are told apart.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  NI_COUNCIL_SLUGS,
  NI_LOCAL_LEVEL_IDS,
  buildNiLocalGroupEntry,
  councilTier,
  countedElectionKey,
  countedElections,
  currentNiLocalGroupKey,
  niLocalGroupTitle,
  groupNiLocalRounds,
  isAldermanicBody,
  isAldermanicContest,
  isNiLocalCouncilRound,
  isNiLocalGroupKey,
  niLocalGroupKey,
  niLocalGroupScopeNote,
  niLocalGroupYear,
  replaceNiLocalRoundsWithGroups
} from '@civgraph/map/ni-local-groups.mjs';
import { leadingParty, niLocalAreaName, voteShareOpacity } from '@civgraph/map/app/ni-local-view.js';
import { ELECTION_MANIFEST } from '@civgraph/loader/paths.mjs';
import { drawableLayerFeatures, nameKeys } from '../../scripts/build/build-ni-local-grouped.mjs';
import { pollFigures, roundFigures } from '../../scripts/build/browse-indexes/elections.mjs';

const ROOT = process.cwd();
const read = (rel) => JSON.parse(fs.readFileSync(path.resolve(ROOT, rel), 'utf8'));
const manifest = read(ELECTION_MANIFEST);
const coverage = read('render/metadata/ni-local-coverage.json');
const yearFile = (year) => read(`render/metadata/ni-local/${year}.json`);

const HATCH_REASONS = [
  /^Results held back: not yet confirmed from a source$/,
  /^Results incomplete: some contests are not yet confirmed$/,
  // A round's line from data/elections/round-completeness.json.
  /^Results incomplete: .+\.$/,
  /^Result for .+ held back: no source yet names the member$/,
  /^Incomplete: the result for .+ is held back$/,
  /^Results held back in review$/,
  /^No results yet, though an election was held$/
];

test('council kinds and aldermen are read from the body slug', () => {
  assert.equal(councilTier('armagh-county-council'), 'county-council');
  assert.equal(councilTier('belfast-county-borough-council'), 'county-borough');
  assert.equal(councilTier('belfast-county-borough-council-aldermen'), 'county-borough');
  assert.equal(councilTier('bangor-borough-council'), 'borough');
  assert.equal(councilTier('portstewart-urban-district-council'), 'urban-district');
  assert.equal(councilTier('newry-no-2-rural-district-council'), 'rural-district');
  assert.equal(councilTier('antrim-town-commissioners'), 'town-commissioners');
  assert.equal(councilTier('dail-eireann'), null);
  assert.equal(isAldermanicBody('londonderry-county-borough-council-aldermen'), true);
  assert.equal(isAldermanicBody('londonderry-county-borough-council'), false);
  assert.equal(isAldermanicContest('lurgan-borough-council', 'Alderman'), true);
  assert.equal(isAldermanicContest('lurgan-borough-council', 'Councillor'), false);
  assert.equal(isAldermanicContest('belfast-county-borough-council', 'Alderman and Councillor'), false);
});

test('group keys and titles: the island before 1921, Northern Ireland from 1921', () => {
  assert.equal(niLocalGroupKey(1946), 'ni-local__1946');
  assert.equal(niLocalGroupKey(1921), 'ni-local__1921');
  assert.equal(niLocalGroupKey(1911), 'ireland-local__1911');
  assert.equal(niLocalGroupKey(1920), 'ireland-local__1920');
  assert.equal(niLocalGroupYear('ni-local__1946'), 1946);
  assert.equal(niLocalGroupYear('ireland-local__1911'), 1911);
  assert.equal(isNiLocalGroupKey('ni-local__1946'), true);
  assert.equal(isNiLocalGroupKey('ireland-local__1911'), true);
  // The Republic's local elections keep their own keys and are not year entries.
  assert.equal(isNiLocalGroupKey('ireland-local__2019-05-24'), false);
  assert.equal(isNiLocalGroupKey('belfast-county-borough-council__1946-05-15'), false);
  assert.equal(currentNiLocalGroupKey('ni-local__1911'), 'ireland-local__1911');
  assert.equal(currentNiLocalGroupKey('ni-local__1946'), 'ni-local__1946');
  assert.equal(niLocalGroupTitle(1911), '1911 Irish local elections');
  assert.equal(niLocalGroupTitle(1924), '1924 Northern Ireland local elections');
  const early = buildNiLocalGroupEntry(1911, [{ key: 'x__1911-01-15', bodySlug: 'strabane-urban-district-council', date: '1911-01-15' }]);
  assert.equal(early.body, 'Irish local elections');
  assert.equal(early.bodySlug, 'irish-local-elections');
  assert.deepEqual(early.previousKeys, ['ni-local__1911']);
  const later = buildNiLocalGroupEntry(1924, []);
  assert.equal(later.body, 'Northern Ireland local elections');
  assert.equal(later.previousKeys, undefined);
});

test('pre-1921 rounds anywhere on the island are grouped; the Republic\'s local elections are not', () => {
  const fake = [
    { key: 'cork-county-council__1911-06-01', bodySlug: 'cork-county-council', date: '1911-06-01' },
    { key: 'dublin-county-borough-council__1911-01-15', bodySlug: 'dublin-county-borough-council', date: '1911-01-15' },
    { key: 'ireland-local__1985-06-20', bodySlug: 'ireland-local', date: '1985-06-20' },
    { key: 'cork-county-council__1925-06-23', bodySlug: 'cork-county-council', date: '1925-06-23' }
  ];
  const groups = groupNiLocalRounds(fake);
  // Cork and Dublin in 1911 are the island's year; Cork in 1925 is not Northern Ireland's.
  assert.deepEqual([...groups.keys()], [1911]);
  assert.equal(groups.get(1911).length, 2);
  assert.equal(isNiLocalCouncilRound(fake[2]), false);
  assert.equal(isNiLocalCouncilRound(fake[3]), false);
});

test('every council round of 1921-72 in the catalogue is a listed Northern Ireland council', () => {
  const unlisted = manifest.elections.filter((entry) => entry.date >= '1921' && entry.date < '1973'
    && entry.bodyGroup !== 'local-government' && councilTier(entry.bodySlug)
    && !String(entry.bodySlug).startsWith('ireland-')
    && !NI_COUNCIL_SLUGS.has(String(entry.bodySlug).replace(/-aldermen$/, '')));
  assert.deepEqual(unlisted.map((entry) => entry.key), [], 'flag the council niLocalGroup in data/registries/councils.json, then run node packages/registries/src/browser/build.mjs');
});

test('every pre-1973 NI council round is in exactly one year, and only those are grouped', () => {
  const rounds = manifest.elections.filter(isNiLocalCouncilRound);
  assert.ok(rounds.length > 700, `expected the council rounds, found ${rounds.length}`);
  for (const round of rounds) {
    assert.ok(round.date < '1973-01-01', round.key);
    assert.notEqual(round.bodyGroup, 'local-government', round.key);
  }
  const groups = groupNiLocalRounds(manifest.elections);
  const seen = new Map();
  for (const [year, list] of groups) {
    for (const round of list) {
      assert.equal(Number(round.date.slice(0, 4)), year, round.key);
      assert.ok(!seen.has(round.key), `${round.key} in two years`);
      seen.set(round.key, year);
    }
  }
  assert.equal(seen.size, rounds.length);
  // Post-1973 councils, Westminster, Stormont and the Dáil stay as they are.
  const others = manifest.elections.filter((entry) => !isNiLocalCouncilRound(entry));
  assert.ok(others.some((entry) => entry.bodyGroup === 'local-government'), 'the 1973- district elections are kept');
  // A council's by-election is its own record (owner's decision, 13 Dec 2026).
  for (const entry of others.filter((other) => other.kind !== 'by-election')) {
    assert.ok(!(entry.date < '1973' && councilTier(entry.bodySlug) && entry.bodyGroup !== 'local-government' && !String(entry.bodySlug).startsWith('ireland-')), entry.key);
  }
  const listed = replaceNiLocalRoundsWithGroups(manifest.elections);
  assert.equal(listed.length, others.length + groups.size);
  assert.equal(listed.filter((entry) => entry.niLocalGroup).length, groups.size);
  assert.ok(listed.filter((entry) => entry.bodyGroup === 'local-government').length === others.filter((entry) => entry.bodyGroup === 'local-government').length);
});

test('the year entry names the year and counts councils without their aldermanic polls', () => {
  const rounds = [
    { key: 'a__1946-05-15', bodySlug: 'belfast-county-borough-council', date: '1946-05-15', body: 'Belfast County Borough Council' },
    { key: 'b__1946-05-15', bodySlug: 'belfast-county-borough-council-aldermen', date: '1946-05-15', body: 'Belfast County Borough Council (aldermen)' },
    { key: 'c__1946-10-03', bodySlug: 'antrim-county-council', date: '1946-10-03', body: 'Antrim County Council' }
  ];
  const entry = buildNiLocalGroupEntry(1946, rounds);
  assert.equal(entry.key, 'ni-local__1946');
  assert.equal(entry.displayTitle, '1946 Northern Ireland local elections');
  assert.equal(entry.date, '1946');
  assert.equal(entry.councilCount, 2);
  assert.equal(entry.hasAldermen, true);
  assert.deepEqual(entry.dates, ['1946-05-15', '1946-10-03']);
});

test('the year files agree with the catalogue and are up to date', () => {
  const groups = groupNiLocalRounds(manifest.elections);
  assert.equal(coverage.years.length, groups.size);
  for (const [year, rounds] of groups) {
    const file = yearFile(year);
    assert.equal(file.key, niLocalGroupKey(year));
    assert.deepEqual(file.rounds.map((round) => round.key), rounds.map((round) => round.key), `${year} rounds`);
    for (const level of NI_LOCAL_LEVEL_IDS) assert.ok(file.levels[level], `${year} ${level}`);
  }
  execFileSync(process.execPath, ['scripts/build/build-ni-local-grouped.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
});

test('hatching has a stated reason, and only the defined ones', () => {
  let hatched = 0;
  for (const { year } of coverage.years) {
    const file = yearFile(year);
    for (const [id, level] of Object.entries(file.levels)) {
      for (const view of ['councillors', 'aldermen']) {
        for (const item of level.features[view]) {
          if (!item.hatch) continue;
          hatched += 1;
          assert.ok(HATCH_REASONS.some((re) => re.test(item.why)), `${year} ${id} ${item.l}: ${item.why}`);
        }
      }
    }
  }
  assert.ok(hatched > 0, 'some areas are hatched');
});

test('a council the calendar says polled, with no published round, is hatched at its level', () => {
  const status = read('data/elections/ni-local/round-status.json');
  let checked = 0;
  for (const { year } of coverage.years) {
    const file = yearFile(year);
    for (const missing of file.missing) {
      const row = status.rounds.find((r) => r.slug === missing.bodySlug && String(r.workRound || r.round).startsWith(String(year)));
      assert.ok(row, `${missing.bodySlug} ${year} has a calendar row`);
      assert.equal(row.calendar, 'held');
      if (missing.tier !== 'rural-district' && missing.tier !== 'urban-district') continue;
      const districts = file.levels.districts;
      if (!districts.available) continue;
      const stem = missing.bodySlug.replace(/-(rural|urban)-district-council$/, '').replace(/-/g, ' ');
      const rural = missing.tier === 'rural-district';
      const item = districts.features[missing.aldermen ? 'aldermen' : 'councillors']
        .find((f) => f.l.toLowerCase().replace(/\./g, '').replace(/no(\d)/, 'no $1').startsWith(`${stem} ${rural ? 'rural' : 'urban'}`));
      if (!item) continue; // no polygon for it in this edition
      assert.equal(item.hatch, 1, `${year} ${missing.bodySlug}`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, 'some missing district rounds were checked');
});

test('published rounds are never reported missing, and excluded rounds are held back', () => {
  for (const { year } of coverage.years) {
    const file = yearFile(year);
    const published = new Set(file.rounds.map((round) => round.bodySlug));
    for (const missing of file.missing) {
      assert.ok(!published.has(missing.bodySlug), `${year} ${missing.bodySlug}`);
      assert.ok(['held back in review', 'not yet transcribed'].includes(missing.reason));
    }
  }
});

test('levels are offered only with results or hatching, on the edition the rules choose', () => {
  for (const { year, levels } of coverage.years) {
    const file = yearFile(year);
    // The editions follow the date the councils polled, as the builder chooses them: a year's
    // rounds before Northern Ireland's first editions (3 May 1921) are drawn on the 1911-16 ones,
    // so 1921, whose Belfast by-elections start in January, draws them too.
    const preNI = String(file.dates?.[0] || year) < '1921-05-03';
    for (const [id, level] of Object.entries(file.levels)) {
      const any = level.features.councillors.some((f) => f.n || f.hatch) || level.features.aldermen.some((f) => f.n);
      assert.equal(level.available, any, `${year} ${id}`);
      if (!level.available) assert.ok(level.reason, `${year} ${id} says why`);
      assert.equal(levels[id].available, level.available);
      if (id === 'ced' && level.sourceMapId) {
        assert.equal(level.sourceMapId, preNI ? 'county-ed-1911' : 'county-ed-1924-06-20', `${year} CED edition`);
      }
      if (id === 'ded' && level.sourceMapId) {
        assert.ok(preNI ? level.sourceMapId.startsWith('eds-ulster-') : level.sourceMapId.startsWith('ded-'), `${year} DED edition ${level.sourceMapId}`);
      }
      if (id === 'counties' && level.sourceMapId) {
        // Before 1921 the island's 1899 counties are still to be added, so no year draws on them.
        assert.ok(!preNI, `${year} counties: no edition before 1921`);
        assert.equal(level.sourceMapId, 'counties-county-boroughs-1915', `${year} counties edition`);
      }
      if (id === 'towns') assert.equal(level.sourceMapId, undefined, `${year} towns: the editions are still to be added`);
      assert.equal(file.title, year < 1921 ? `${year} Irish local elections` : `${year} Northern Ireland local elections`);
      assert.equal(file.key, year < 1921 ? `ireland-local__${year}` : `ni-local__${year}`);
    }
  }
  // Belfast's wards are on the DED map every year from 1923.
  const f1946 = yearFile(1946);
  const ded = f1946.levels.ded;
  assert.equal(ded.available, true);
  assert.ok(ded.features.councillors.some((f) => f.k === 'CLIFTON|ANTRIM' && f.n), 'Clifton ward, Belfast');
  assert.ok(!ded.features.councillors.some((f) => f.k === 'CLIFTON|DOWN' && f.r?.some(([ri]) => f1946.rounds[ri].bodySlug.startsWith('belfast'))), 'the Bangor Clifton is not Belfast');
});

test('aldermen: years with aldermanic polls say so, and their results stay apart', () => {
  const f1946 = yearFile(1946);
  assert.equal(f1946.hasAldermen, true);
  const aldermenRound = f1946.rounds.findIndex((round) => round.bodySlug === 'belfast-county-borough-council-aldermen');
  assert.ok(aldermenRound >= 0);
  for (const level of Object.values(f1946.levels)) {
    for (const item of level.features.councillors) {
      for (const [ri, ci] of item.r || []) {
        assert.ok(!(f1946.rounds[ri].aldermen || f1946.rounds[ri].contests[ci].aldermen), `councillor view holds an aldermanic contest: ${item.l}`);
      }
    }
    for (const item of level.features.aldermen) {
      for (const [ri, ci] of item.r || []) {
        assert.ok(f1946.rounds[ri].aldermen || f1946.rounds[ri].contests[ci].aldermen, `aldermen view holds a councillor contest: ${item.l}`);
      }
    }
  }
  const noAldermen = coverage.years.filter((y) => !y.hasAldermen);
  for (const { year } of noAldermen) {
    const file = yearFile(year);
    assert.ok(file.rounds.every((round) => !round.aldermen && round.contests.every((c) => !c.aldermen)), `${year}`);
  }
});

test('map colouring helpers', () => {
  assert.deepEqual(leadingParty({}), null);
  const lead = leadingParty({ UUP: 3, 'NI Labour': 1 });
  assert.equal(lead.party, 'UUP');
  assert.equal(lead.share, 75);
  assert.equal(lead.tie, false);
  assert.equal(leadingParty({ UUP: 2, 'Nationalist Party': 2 }).tie, true);
  assert.ok(voteShareOpacity(70) > voteShareOpacity(40));
  assert.equal(voteShareOpacity(5), 0.25);
  assert.equal(voteShareOpacity(95), 0.85);
  assert.equal(niLocalAreaName("ST. ANNE'S"), "St. Anne's");
  assert.equal(niLocalAreaName('ADMINISTRATIVE COUNTY OF DOWN'), 'Administrative County of Down');
  assert.equal(niLocalAreaName('Bangor Municipal Borough'), 'Bangor Municipal Borough');
});

test('Clogher Rural District\'s Aughentaine is placed on the DED map (the boundary files spell it AGHINTAIN)', () => {
  assert.ok(nameKeys('Aughentaine').includes('aghintain'));
  let rounds = 0;
  for (const { year } of coverage.years) {
    const file = yearFile(year);
    const unplaced = file.levels.ded?.unplaced || [];
    file.rounds.forEach((round, ri) => {
      if (round.bodySlug !== 'clogher-rural-district-council') return;
      round.contests.forEach((contest, ci) => {
        if (!/^(aughentaine?|aghintain)$/i.test(contest.area)) return; // filed as Aghintain, the DED name, since w19-tidy
        rounds += 1;
        assert.ok(!unplaced.some(([r, c]) => r === ri && c === ci), `${year} ${contest.area}`);
      });
    });
  }
  assert.ok(rounds >= 19, `${rounds} Aughentaine contests`);
});

test('levels draw only on editions the map app can draw', () => {
  const layer = { labelProperty: 'name', features: [] };
  const maps = new Map([
    ['a', { id: 'a' }],
    ['b', { id: 'b', placeholder: true }],
    ['c', { id: 'c' }],
    ['d', { id: 'd', hidden: true }]
  ]);
  const render = new Map([['a', { id: 'a-vector', sourceMapId: 'a' }], ['b', { id: 'b-vector', sourceMapId: 'b' }], ['d', { id: 'd-vector', sourceMapId: 'd' }]]);
  // b is still to be added, c has no render layer; d is hidden from the catalogue but drawable (a version of another map).
  assert.deepEqual(Object.keys(drawableLayerFeatures({ a: layer, b: layer, c: layer, d: layer }, maps, render)), ['a', 'd']);
});

// Rounds (owner, 13 Dec 2026): the council polls of one calendar year are one round, one election.
test('a round counts once: its polls share its key, everything else keeps its own', () => {
  const poll = { key: 'antrim-county-council__1949-05-12', body: 'Antrim County Council', bodySlug: 'antrim-county-council', date: '1949-05-12', kind: 'general' };
  const other = { ...poll, key: 'armagh-county-council__1949-05-12', body: 'Armagh County Council', bodySlug: 'armagh-county-council' };
  const westminster = { key: 'house-of-commons-of-the-united-kingdom__1950-02-23', bodySlug: 'house-of-commons-of-the-united-kingdom', date: '1950-02-23', kind: 'general', contestType: 'election' };
  const byElection = { key: 'parliament-of-northern-ireland__1950-03-01', bodySlug: 'parliament-of-northern-ireland', date: '1950-03-01', kind: 'by-election', contestType: 'election' };
  assert.equal(countedElectionKey(poll), 'ni-local__1949');
  assert.equal(countedElectionKey({ ...poll, key: 'x__1911-01-15', date: '1911-01-15' }), 'ireland-local__1911');
  assert.equal(countedElectionKey(westminster), westminster.key);
  assert.deepEqual(countedElections([poll, other, westminster, byElection]), [
    { key: 'ni-local__1949', kind: 'general', contestType: 'election' },
    { key: westminster.key, kind: 'general', contestType: 'election' },
    { key: byElection.key, kind: 'by-election', contestType: 'election' },
  ]);
  // Over the catalogue: the election files less the polls, plus one per year.
  const polls = manifest.elections.filter(isNiLocalCouncilRound);
  const years = groupNiLocalRounds(manifest.elections);
  assert.equal(countedElections(manifest.elections).length, manifest.elections.length - polls.length + years.size);
});

test("the round years from 1921 are the years of the owner's NI local election descriptions", () => {
  // Phelim Birch's document lists the owner's 56 NI local election descriptions by year: 1921,
  // 1923-1940, 1946, 1947, 1949-1961, 1964-1972, then 1973-2023 (w53-council-rounds). A round
  // year outside the list, or a listed year with no round, is for the owner.
  const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
  const listed = [1921, ...span(1923, 1940), 1946, 1947, ...span(1949, 1961), ...span(1964, 1972)];
  // The years whose polls are all by-elections (owner's decision, 13 Dec 2026) have no round; their
  // by-elections are their own records. The owner's list still describes them: his to settle.
  const byElectionYears = [1921, 1935, 1940, 1950, 1951, 1953, 1954, 1956, 1957, 1959, 1960, 1965, 1966, 1968, 1969, 1970, 1971, 1972];
  const rounds = [...groupNiLocalRounds(manifest.elections).keys()].filter((year) => year >= 1921);
  assert.deepEqual(rounds, listed.filter((year) => !byElectionYears.includes(year)));
});

test('a council poll filed as a by-election is its own record, in no round', () => {
  const list = JSON.parse(fs.readFileSync(new URL('../../data/elections/corrections/council-by-elections.json', import.meta.url), 'utf8'));
  const keys = new Set(list.records.map((/** @type {{ electionKey: string }} */ record) => record.electionKey));
  const filed = manifest.elections.filter((/** @type {{ key: string }} */ entry) => keys.has(entry.key));
  assert.equal(filed.length, keys.size, 'every listed poll is in the catalogue');
  for (const entry of filed) {
    assert.equal(entry.kind, 'by-election', entry.key);
    assert.equal(entry.isByElection, true, entry.key);
    assert.equal(isNiLocalCouncilRound(entry), false, entry.key);
  }
  // The 1919 polls were all by-elections too: the island's rounds run 1899-1920 without it.
  assert.equal(groupNiLocalRounds(manifest.elections).has(1919), false);
});

test('a pre-partition round says what it lists; a Northern Ireland round needs no note', () => {
  const ni = [{ bodySlug: 'armagh-rural-district-council' }];
  assert.equal(niLocalGroupScopeNote(1911, ni), 'Lists only the councils Civgraph holds in what became Northern Ireland.');
  assert.equal(niLocalGroupScopeNote(1911, [...ni, { bodySlug: 'castleblayney-no-2-rural-district-council' }]),
    'Lists only the councils Civgraph holds in what became Northern Ireland, including Castleblayney No. 2 Rural District Council, the County Armagh part of Castleblayney union.');
  assert.equal(niLocalGroupScopeNote(1949, ni), null);
  assert.equal(niLocalGroupTitle(1949), '1949 Northern Ireland local elections');
});

test("a poll's and a round's figures: seats, contests, those returned unopposed, candidacies", () => {
  const elected = { name: 'A', status: 'Elected unopposed' };
  const results = [
    { seatsTotal: 2, contestStatus: 'uncontested', candidates: [elected, { ...elected, name: 'B' }] },
    { seatsTotal: 1, contestStatus: 'contested', validPoll: 900, candidates: [{ name: 'C', firstPrefs: 500 }, { name: 'D', firstPrefs: 400 }] },
  ];
  assert.deepEqual(pollFigures(results), { seats: 3, contests: 2, unopposed: 1, candidacies: 4 });
  assert.deepEqual(pollFigures(undefined), { seats: 0, contests: 0, unopposed: 0, candidacies: 0 });
  assert.deepEqual(roundFigures([pollFigures(results), pollFigures(results)]), { polls: 2, contests: 4, unopposed: 2, candidacies: 8, seats: 6 });
});
