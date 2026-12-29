// The Irish governments from 1997 as office tenures (data/offices/tenures/ireland-governments.json,
// scripts/ingest/oireachtas/build_government_tenures.py): one Taoiseach at a time, the joins with
// the Elliott & Flackes tenures, and the citations, How Ireland Voted 2020 among them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

/** @typedef {{ id: string, personId: string, officeId: string, start: string | null, end: string | null, note?: string, citations: { kind: string, url?: string | null, page?: string, title: string }[] }} Tenure */

/** @param {string} path */
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
/** @type {Tenure[]} */
const tenures = json('data/offices/tenures/ireland-governments.json').tenures;

/** @param {Tenure} t @param {string} day */
const holds = (t, day) => /** @type {string} */ (t.start) <= day && (t.end === null || day < t.end);

/** @param {string} office @returns {string[]} the days from 26 June 1997 to 30 November 2026 on which the office has no holder or two */
function badDays(office) {
  const held = tenures.filter((t) => t.officeId === office);
  const out = [];
  for (let d = new Date('1997-06-26T00:00:00Z'); d <= new Date('2026-11-30T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    if (held.filter((t) => holds(t, day)).length !== 1) out.push(day);
  }
  return out;
}

test('GOV-01 one Taoiseach on every day from 26 June 1997; one Tánaiste but for 28-29 November 2017', () => {
  assert.deepEqual(badDays('taoiseach'), []);
  assert.deepEqual(badDays('tanaiste'), ['2017-11-28', '2017-11-29']);
});

const MEMBER = /^https:\/\/www\.oireachtas\.ie\/en\/members\/member\//;
const DEBATE = /^https:\/\/www\.oireachtas\.ie\/en\/debates\/debate\/(dail|seanad)\//;

test('GOV-02 every tenure cites the member record or, for an appointment the records lack, the Official Report first; the Taoiseach and Ceann Comhairle the Official Report too', () => {
  for (const t of tenures) {
    // an appointment read from the Official Report cites the debates first, then the member record where there is one
    const first = t.citations[0].url || '';
    assert.ok(MEMBER.test(first) || (DEBATE.test(first) && ['ie-attorney-general', 'ie-government-chief-whip', 'ie-minister-of-state'].includes(t.officeId))
      || (t.officeId === 'ie-attorney-general' && ['wikidata', 'web', 'book'].includes(String(t.citations[0]?.kind))), t.id);
    if (t.officeId !== 'ie-attorney-general' || t.personId === '103522') assert.ok(t.citations.some((c) => MEMBER.test(c.url || '')), t.id);
    if (['taoiseach', 'ceann-comhairle'].includes(t.officeId)) {
      assert.ok(t.citations.some((c) => /\/en\/debates\/debate\/dail\//.test(c.url || '')), t.id);
    }
  }
});

test('GOV-03 the Martin government of 27 June 2020: the Dáil vote and How Ireland Voted 2020', () => {
  const martin = tenures.find((t) => t.officeId === 'taoiseach' && t.start === '2020-06-27');
  assert.ok(martin);
  assert.match(martin.note || '', /27 June 2020 by 93 votes to 63, 3 abstaining/);
  assert.ok(martin.citations.some((c) => c.url === 'https://data.oireachtas.ie/ie/oireachtas/division/house/dail/33/2020-06-27/vote_17'));
  const book = tenures.filter((t) => t.citations.some((c) => c.kind === 'book' && /How Ireland Voted 2020/.test(c.title)));
  assert.ok(book.length >= 40, `${book.length}`);
  for (const t of book) {
    assert.ok((t.start || '') >= '2017-06-14' && (t.end === null || t.end > '2020-06-27'), t.id);
    for (const c of t.citations.filter((c) => c.kind === 'book')) assert.match(c.page || '', /^35[56](-356)?$/);
  }
});

test('GOV-04 no tenure elsewhere holds the same office for the same person at the same time; kept ids keep their first source', () => {
  /** @type {Tenure[]} */
  const others = readdirSync('data/offices/tenures').filter((n) => n.endsWith('.json') && n !== 'ireland-governments.json')
    .flatMap((n) => json(`data/offices/tenures/${n}`).tenures);
  for (const t of tenures) {
    for (const o of others) {
      if (o.personId !== t.personId || o.officeId !== t.officeId) continue;
      // an open tenure of another file runs as far as a source shows it in post (stillInPostOn, else the
      // date it was in post by, else its start), not on to today: a yearbook list of 1988 is not 1997
      const oEnd = o.end || o.stillInPostOn || o.startBy || o.start || '9999';
      const overlap = (o.start || o.startBy || '0000') < (t.end || '9999') && (t.start || '0000') <= oEnd && (t.start || '0000') !== o.end;
      assert.ok(!overlap, `${t.id} / ${o.id}`);
    }
  }
  const ahern = tenures.find((t) => t.id === 'taoiseach:103114:1997');
  assert.ok(ahern);
  assert.deepEqual([ahern.start, ahern.end], ['1997-06-26', '2008-05-07']);
  assert.ok(ahern.citations.some((c) => c.kind === 'book' && /Elliott/.test(c.title)));
});

test('GOV-05 every office is in offices.json; the Ceann Comhairle chairs Dáil Éireann', () => {
  const doc = json('data/offices/offices.json');
  const ids = new Set(doc.offices.map((/** @type {{ id: string }} */ o) => o.id));
  for (const t of tenures) assert.ok(ids.has(t.officeId), t.officeId);
  const cc = doc.offices.find((/** @type {{ id: string }} */ o) => o.id === 'ceann-comhairle');
  assert.equal(cc.institution, 'dail-eireann');
  assert.ok(doc.institutions.some((/** @type {{ id: string }} */ i) => i.id === 'dail-eireann'));
});

test('GOV-06 Attorneys General from 1922, one at a time; each from 1954 nominated in the Official Report; holders linked on evidence or registered once', () => {
  const ag = tenures.filter((t) => t.officeId === 'ie-attorney-general').sort((a, b) => String(a.start || a.startBy).localeCompare(String(b.start || b.startBy)));
  assert.ok(ag.length >= 37, `${ag.length}`);
  for (const [i, t] of ag.entries()) {
    const from = String(t.start || t.startBy);
    // from 1954 the Official Report gives each appointment; before, a Wikidata citation stands where it names none
    if (from >= '1954-06-02') assert.ok(t.citations.some((c) => DEBATE.test(c.url || '')), t.id);
    else assert.ok(t.citations.some((c) => DEBATE.test(c.url || '') || /^Wikipedia, '.+', citing /.test(c.title) || c.kind === 'book'), t.id);
    if (t.citations[0]?.kind === 'wikidata' || from < '1954') assert.ok(t.note, `${t.id}: the note says where the days come from`);
    const next = ag[i + 1];
    if (next && next.start && from >= '1997') assert.equal(t.end, next.start, `${t.id} ends where ${next.id} begins`);
    if (next) assert.ok(String(t.end) <= String(next.start || next.startBy), `${t.id} overlaps ${next.id}`);
  }
  assert.equal(ag.at(-1)?.end, null, 'the last Attorney General is in office');
  // Michael McDowell is the person already held (a member); the others are registered non-candidates
  assert.ok(ag.some((t) => t.personId === '103522'));
  // linked on evidence (member code and Wikidata, or the 1974 presidential candidacy): never a new person
  for (const id of ['123724', '100062', '101836', '112174', '159014', '103144', '103143', '100068', '113246', '112585', '112223', '127794']) assert.ok(ag.some((t) => t.personId === id), id);
  // before 1954 no date rests on Wikidata alone: the sources Wikipedia cites (and Boylan 1998) are cited instead
  for (const t of ag.filter((x) => String(x.start || x.startBy) < '1954')) assert.ok(!t.citations.some((c) => c.kind === 'wikidata'), t.id);
  /** @type {{ persons: { personId: string, displayName: string, basis: string[] }[] }} */
  const nc = json('data/elections/persons/non-candidate-persons.json');
  const registered = nc.persons.filter((p) => p.basis.includes('ie-attorney-general'));
  assert.equal(new Set(registered.map((p) => p.displayName)).size, registered.length, 'each registered once');
  for (const t of ag.filter((x) => Number(x.personId) >= 900001)) assert.ok(registered.some((p) => p.personId === t.personId), t.id);
  assert.ok(!registered.some((p) => ['900164', '900169'].includes(p.personId)), 'Sutherland and Fitzsimons are the candidates Civgraph holds, not registered');
});

test('GOV-07 Ministers of State in office at the 2024 dissolution hold office until 23 January 2025 (1977 Act); the Ceann Comhairle ends with the dissolution', () => {
  const mos = tenures.filter((t) => t.officeId === 'ie-minister-of-state');
  assert.deepEqual(mos.filter((t) => t.end === '2024-11-08').map((t) => t.id), []);
  const carried = mos.filter((t) => /dissolution of the Dáil on 8 November 2024/.test(t.note || ''));
  assert.ok(carried.length >= 15, `${carried.length}`);
  for (const t of carried) {
    assert.equal(t.end, '2025-01-23', t.id);
    assert.ok(t.citations.some((c) => /Ministers and Secretaries \(Amendment\) \(No\. 2\) Act 1977/.test(c.title)), t.id);
  }
  const cc = tenures.find((t) => t.id === 'ceann-comhairle:101272:2016-03-10');
  assert.equal(cc?.end, '2024-11-08');
  assert.ok(cc?.citations.some((c) => /Houses of the Oireachtas Commission Act 2003/.test(c.title)));
});

test('GOV-08 department renames join the ministers’ titles: each cites its order; Environment and Local Government runs to Housing, Local Government and Heritage', async () => {
  const { renamesOfOffice } = await import('@civgraph/registries/offices.mjs');
  /** @type {{ offices: { id: string }[], renames: { from?: string, to?: string, fromName: string, toName: string, date: string, citations: { url?: string | null }[] }[] }} */
  const doc = json('data/offices/offices.json');
  const ids = new Set(doc.offices.map((o) => o.id));
  assert.ok(doc.renames.length >= 80, `${doc.renames.length}`);
  // the one rename that is not a department's: the President of the Executive Council became the Taoiseach under the Constitution (w64-papers)
  const taoiseach = doc.renames.filter((r) => r.to === 'taoiseach');
  assert.deepEqual(taoiseach.map((r) => [r.from, r.date, r.citations[0]?.url]), [['ie-president-executive-council', '1937-12-29', 'https://www.irishstatutebook.ie/eli/cons/en/html']]);
  for (const r of doc.renames.filter((x) => x.to !== 'taoiseach')) {
    assert.match(r.citations[0]?.url || '', /^https:\/\/www\.irishstatutebook\.ie\/eli\/\d{4}\/si\/\d+\/made\/en\/html$/, r.fromName);
    for (const id of [r.from, r.to]) if (id) assert.ok(ids.has(id), id);
  }
  // walk the lineage forward from Environment and Local Government (1997)
  const chain = ['ie-minister-for-environment-and-local-government'];
  for (let next; (next = renamesOfOffice(doc, /** @type {string} */ (chain.at(-1))).find((l) => l.relation === 'to' && l.date > '1997'));) chain.push(/** @type {string} */ (next.office));
  assert.deepEqual(chain, ['ie-minister-for-environment-and-local-government', 'ie-minister-for-the-environment-heritage-and-local-government',
    'ie-minister-for-the-environment-community-and-local-government', 'ie-minister-for-housing-planning-community-and-local-government',
    'ie-minister-for-housing-planning-and-local-government', 'ie-minister-for-housing-local-government-and-heritage']);
  const health = renamesOfOffice(doc, 'ie-minister-for-health');
  assert.deepEqual(health.map((l) => [l.relation, l.office, l.date]), [['to', 'ie-minister-for-health-and-children', '1997-07-12'], ['from', 'ie-minister-for-health-and-children', '2011-06-04']]);
});

test('GOV-09 one Government Chief Whip on every day from 26 June 1997; Ministers of State before June 2017 from the Official Report, within the legal number', () => {
  assert.deepEqual(badDays('ie-government-chief-whip'), []);
  const early = tenures.filter((t) => t.officeId === 'ie-minister-of-state' && String(t.start || t.startBy) < '2017-06-14');
  assert.ok(early.length >= 150, `${early.length}`);
  for (const t of early.filter((x) => DEBATE.test(x.citations[0].url || ''))) {
    // ended at a change of Taoiseach: the 1977 Act is cited
    if (['2002-06-06', '2007-06-14', '2008-05-07', '2011-03-09', '2016-05-06', '2017-06-14'].includes(String(t.end)) && t.ended === null && !/member of the Government|Minister for/.test(t.note || '')) {
      assert.ok(t.citations.some((c) => /\(No\. 2\) Act 1977/.test(c.title)), t.id);
    }
  }
  // never more Ministers of State at once than the law allowed (17 from 1995, 20 from 2007)
  for (let d = new Date('1997-06-26T00:00:00Z'); d <= new Date('2017-06-13T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7)) {
    const day = d.toISOString().slice(0, 10);
    const n = tenures.filter((t) => t.officeId === 'ie-minister-of-state' && String(t.start || t.startBy) <= day && (t.end === null || day < t.end)).length;
    assert.ok(n <= (day < '2007-06-14' ? 17 : 20), `${day}: ${n}`);
  }
});

test('GOV-10 a yearbook names a minister on the term of its own year: "Republic of Ireland 2008" is no source for a term that ended in 2007', () => {
  let read = 0;
  for (const t of tenures) {
    for (const c of t.citations) {
      const year = /^'Republic of Ireland (\d{4})'|, 'Republic of Ireland (\d{4})'/.exec(c.title);
      if (!year) continue;
      read += 1;
      const y = year[1] || year[2];
      assert.ok((!t.start || t.start.slice(0, 4) <= y) && (!t.end || y <= t.end.slice(0, 4)), `${t.id} cites ${c.title}`);
    }
  }
  assert.ok(read > 200, `${read} citations read`);
  /** @param {string} id */
  const cited = (id) => (tenures.find((t) => t.id === id) || { citations: [] }).citations.some((c) => /'Republic of Ireland 2008'/.test(c.title));
  assert.equal(cited('ie-minister-of-state:103545:2008-05-13'), true);
  assert.equal(cited('ie-minister-of-state:103545:2002-06-19'), false);
  // Michael D'Arcy: the Official Report of 20 June 2017 has him appointed that day; the member record starts at 15 May 2018
  const darcy = tenures.find((t) => t.id === 'ie-minister-of-state:101220:2018-05-15');
  assert.equal(darcy.start, '2017-06-20');
  assert.ok(darcy.citations.some((c) => c.url === 'https://www.oireachtas.ie/en/debates/debate/dail/2017-06-20/3/'));
});
