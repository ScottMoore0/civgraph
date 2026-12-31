// The Irish local elections' count sidecars (data/elections/roi-local-counts/<date>/<area>.json):
// the count-by-count results from the Department's results books, laid over each contest's rows by
// the election manifest build. Every count must reconcile, and every candidate must be one the
// contest itself lists, or the build would show a count nobody stood in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuilderSource } from '../../scripts/lib/builder-source.mjs';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const COUNTS = path.join(ROOT, 'data', 'elections', 'roi-local-counts');
const SOURCE = 'data/elections-source/data/elections/ireland-local';
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

const fixes = new Map(readJson(path.join(ROOT, 'data', 'elections', 'corrections', 'source-checked-fixes.json')).records
  .map((record) => [record.sourceFile, record]));

// The contest's names as the build reads them: the imported rows, a gap-fill's list, renames.
function contestNames(date, file) {
  const sourceFile = `${SOURCE}/${date}/${file}`;
  let names = readJson(path.join(ROOT, sourceFile)).candidates.map((candidate) => candidate.name);
  for (const op of fixes.get(sourceFile)?.operations || []) {
    if (op.op === 'replaceCandidates') names = op.candidates.map((candidate) => candidate.name);
    if (op.op === 'candidate' && op.set?.name) names = names.map((name) => (norm(name) === norm(op.name) ? op.set.name : name));
  }
  return names;
}

const sidecars = existsSync(COUNTS)
  ? readdirSync(COUNTS).flatMap((date) => readdirSync(path.join(COUNTS, date)).map((file) => ({ date, file, data: readJson(path.join(COUNTS, date, file)) })))
  : [];

// Areas with no count file: the book's own count sheet does not add up (reasons: LEFT_OUT in
// scripts/ingest/dhlgh-local/build_counts.py), but for the two of 1999 named below.
const NO_COUNT_FILE = /** @type {Record<string, { areas: number, without: string[] }>} */ ({
  '2024-06-07': { areas: 166, without: [] },
  '2019-05-24': { areas: 166, without: ['tallaght-south.json'] },
  '2014-05-23': { areas: 137, without: ['clare-west.json', 'limerick-city-east.json', 'sligo.json', 'templemore-thurles.json'] },
  '2009-06-05': { areas: 171, without: ['sligo-strandhill.json', 'tipperary.json', 'tralee.json'] },
  '2004-06-11': { areas: 180, without: ['wexford.json'] },
  // Castleconnell's pages are blank in the Department's file; Kilbeggan was not contested.
  '1999-06-11': { areas: 180, without: ['artane.json', 'ballyfermot.json', 'bantry.json', 'cabra-glasnevin.json', 'castleconnell.json', 'ennis.json', 'kilbeggan.json', 'pembroke.json', 'rathmines.json'] },
  // Granard was not contested.
  '1991-06-27': { areas: 177, without: ['galway-no-1.json', 'granard.json', 'mallow.json'] },
  '1985-06-20': { areas: 177, without: ['ballyfermot.json', 'boyle.json', 'cork-north-central.json', 'cork-north-east.json', 'cork-south-central.json', 'cork-south-west.json', 'cork-south.json', 'donaghmede.json', 'drumcondra.json', 'finglas.json', 'naas.json', 'north-inner-city.json', 'pembroke.json', 'skibereen.json', 'terenure.json', 'tullow.json'] },
  // Sheets with running totals hidden by the binding, or that do not close; and the borough areas of Dun Laoghaire and
  // Sligo, of which the book has no sheets (first preferences only: stream w65-council-gaps).
  '1979-06-07': { areas: 157, without: ['athlone-roscommon.json', 'ballyragget.json', 'boyle.json', 'dun-laoghaire-no-1.json', 'dun-laoghaire-no-3.json', 'ennis.json', 'killaloe.json', 'letterkenny.json', 'miltown-malbay.json', 'naas.json', 'sligo-east-ward.json', 'sligo-north-ward.json', 'sligo-west-ward.json', 'swords.json', 'tallaght.json'] },
});

// The borough of Galway's three areas of 1979: the Department's book has no sheets for boroughs, so
// the counts are IrelandElection.com's, checked against the Galway Advertiser (w49-roi-2).
const NOT_FROM_A_BOOK = new Set(['1979-06-07/galway-no-1.json', '1979-06-07/galway-no-2.json', '1979-06-07/galway-no-3.json']);

const indexed1979 = readJson(path.join(ROOT, 'data', 'elections-source', 'data', 'elections_index.json')).bodies
  .find((body) => body.slug === 'ireland-local').dates.find((d) => d.date === '1979-06-07');

test('RLC-01 every area from 1979 to 2024 has a count file, but for the sheets that do not close', () => {
  for (const [date, { areas, without }] of Object.entries(NO_COUNT_FILE)) {
    const files = readdirSync(path.join(ROOT, SOURCE, date)).filter((file) => file !== '_index.json').sort();
    const have = new Set(sidecars.filter((s) => s.date === date).map((s) => s.file));
    assert.equal(files.length, areas, date);
    if (date === '1979-06-07') assert.deepEqual([indexed1979.totalAreas, indexed1979.constituencies.length], [areas + 1, areas], 'elections_index.json: every area of 1979 has a result but Dun Laoghaire No 2');
    assert.deepEqual(files.filter((file) => !have.has(file)), without, date);
  }
});

test('RLC-02 each count file is one of the area files and names the book', () => {
  for (const { date, file, data } of sidecars) {
    const sourceFile = path.join(ROOT, SOURCE, date, file);
    assert.ok(existsSync(sourceFile), `${date}/${file} has no contest file`);
    assert.equal(data.electionDate, date);
    assert.equal(data.constituency, readJson(sourceFile).constituency, `${file}: constituency`);
    if (NOT_FROM_A_BOOK.has(`${date}/${file}`)) {
      assert.match(data.pageUrl, /^https:\/\/irelandelection\.com\/electiondetail\.php\?/, `${file}: pageUrl`);
      assert.match(data.note, /^Every count from IrelandElection\.com .+ Galway Advertiser, 14 June 1979, p\. 16\.$/, `${file}: note`);
      continue;
    }
    assert.match(data.pageUrl, /^https:\/\/opendata\.housing\.gov\.ie\/.+#page=\d+$/, `${file}: pageUrl`);
    assert.match(data.note, /^Every count from the Department of .+, pp?\. \d+/, `${file}: note`);
  }
});

test('RLC-03 every count adds up to the valid poll, and the poll figures agree', () => {
  for (const { date, file, data } of sidecars) {
    const { valid_poll: valid, total_poll: total, spoiled, quota, seats } = data.meta;
    // The books before 1999 print no spoilt votes for an area.
    if (date >= '1999' || NOT_FROM_A_BOOK.has(`${date}/${file}`)) assert.equal(total, valid + spoiled, `${file}: total poll`);
    else assert.deepEqual([total, spoiled], [undefined, undefined], `${file}: spoilt votes`);
    assert.equal(quota, Math.floor(valid / (seats + 1)) + 1, `${file}: Droop quota`);
    assert.equal(data.nonTransferable.length, data.numCounts, `${file}: non-transferable per count`);
    for (let k = 0; k < data.numCounts; k += 1) {
      const sum = data.candidates.reduce((total, candidate) => total + (candidate.counts[k] ?? 0), 0) + data.nonTransferable[k];
      assert.equal(sum, valid, `${file}: count ${k + 1} adds up to ${sum}, not ${valid}`);
    }
  }
});

test('RLC-04 the members elected fill the seats, in order, at a count they could be elected at', () => {
  for (const { file, data } of sidecars) {
    const { quota, seats } = data.meta;
    const elected = data.candidates.filter((candidate) => candidate.status === 'Elected');
    assert.equal(elected.length, seats, `${file}: elected`);
    assert.deepEqual(elected.map((c) => c.electedOrder).sort((a, b) => a - b), Array.from({ length: seats }, (_, i) => i + 1), `${file}: order`);
    for (const candidate of data.candidates) {
      assert.ok(candidate.counts.length >= 1 && candidate.counts.length <= data.numCounts, `${file}: ${candidate.name} counts`);
      if (candidate.status !== 'Elected') {
        assert.equal(candidate.lastCount, candidate.counts.length, `${file}: ${candidate.name} last count`);
        continue;
      }
      assert.equal(candidate.counts.length, data.numCounts, `${file}: ${candidate.name} stays in the count`);
      const reached = candidate.counts[candidate.electedAt - 1] >= quota;
      assert.ok(reached || candidate.electedAt === data.numCounts, `${file}: ${candidate.name} elected at count ${candidate.electedAt}`);
      assert.ok(candidate.counts.slice(0, candidate.electedAt - 1).every((votes) => votes < quota), `${file}: ${candidate.name} reached the quota earlier`);
    }
  }
});

test('RLC-05 every candidate in a count file is one the contest lists', () => {
  for (const { date, file, data } of sidecars) {
    const names = contestNames(date, file);
    assert.equal(names.length, data.candidates.length, `${file}: number of candidates`);
    for (const candidate of data.candidates) assert.ok(names.includes(candidate.name), `${file}: ${candidate.name} is not in the contest`);
  }
});

test('RLC-06 the manifest build lays the local count files over the contests and keeps their person ids', () => {
  const builder = readBuilderSource('scripts/build/build-test2-election-manifest.mjs');
  assert.match(builder, /ROI_LOCAL_COUNTS_ROOT = path\.join\(ROOT, 'data', 'elections', 'roi-local-counts'\)/);
  assert.match(builder, /entry\?\.bodySlug === 'ireland-local' \? ROI_LOCAL_COUNTS_ROOT/);
  assert.match(builder, /carrySourcePersonId && localCandidate\?\.sourcePersonId \? \{ source_person_id: localCandidate\.sourcePersonId \}/);
  assert.match(builder, /\['Counts', raw\.countSourceNote\]/);
});

test('RLC-07 Galway Borough 1979: the three areas add up to the borough totals of the book (Local Elections, 1979, p. 222)', () => {
  const sum = { seats: 0, 'meta.valid_poll': 0, 'meta.total_poll': 0, 'meta.spoiled': 0 };
  for (const n of [1, 2, 3]) {
    for (const op of fixes.get(`${SOURCE}/1979-06-07/galway-no-${n}.json`).operations) {
      if (op.op === 'set' && op.path in sum) sum[op.path] += op.value;
    }
  }
  assert.deepEqual(sum, { seats: 12, 'meta.valid_poll': 13408, 'meta.total_poll': 13521, 'meta.spoiled': 113 });
});

test('RLC-08 no heading of a count breaks into capitals inside a word ("FÉIn", "DÁSon"): the books print Fein\'s and Dáson\'s', () => {
  // the Department's own spreadsheet of 2024 heads the count so
  const printed = new Set(['TSionnaigh']);
  const broken = [];
  for (const { date, file, data } of sidecars) {
    for (const word of data.countDescriptions.join(' ').match(/[\p{L}]+/gu) || []) {
      if (/\p{Lu}{2,}\p{Ll}|\p{Ll}[ÁÉÍÓÚ]/u.test(word.replace(/^Ma?c(?=\p{Lu})/u, '')) && !printed.has(word)) broken.push(`${date}/${file}: ${word}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('RLC-09 no name or heading carries a maiden name: build_counts.py leaves them out, as most of these women are living', () => {
  const maiden = /[([]\s*n[ée]e\b|\bn[ée]e\s+[\p{L}'’]+(?=[,)\]])/iu;
  for (const { date, file, data } of sidecars) {
    for (const text of [...(data.countDescriptions || []), ...data.candidates.map((c) => c.printedName || '')]) assert.doesNotMatch(text, maiden, `${date}/${file}`);
  }
  for (const file of ['person_id_merges.csv', 'person_id_confirmed_merges.csv']) {
    assert.doesNotMatch(readFileSync(path.join(ROOT, 'data', 'elections', 'persons', file), 'utf8'), /Mulholland \(n[ée]e/i, file);
  }
});
