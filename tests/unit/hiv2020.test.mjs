// How Ireland Voted 2020 (Gallagher, Marsh and Reidy, eds, 2021) on Civgraph (stream w34-hiv2020):
// the Dáil and Seanad 2020 contests read against the volume (data/elections/hiv2020-checks.json),
// the TDs' occupations from its Appendix B (reference-occupations.json, shown on person pages and
// loaded into person_facts), their birth months where Civgraph had none or only the year
// (reference-dates.json), and the book cited on the eleven Taoiseach's nominees of 27 June 2020.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { toHtmlString } from '@civgraph/core/html.js';
import { circaText, dateText } from '@civgraph/core/format.js';
import { personBody } from '@civgraph/ui/templates/records/person.js';
import { referenceOccupations } from '../../scripts/lib/reference-person-facts.mjs';
import { canonicalElectionTitle, isPartyInternalBody } from '../../scripts/lib/election-names.mjs';

const at = (/** @type {string} */ file) => new URL(`../../${file}`, import.meta.url);
const json = (/** @type {string} */ file) => JSON.parse(readFileSync(at(file), 'utf8'));
// The parties' ballots on the 2020 programme for government (How Ireland Voted 2020, ch. 13).
const PFG_BALLOTS = ['fianna-fail-programme-for-government-ballot', 'fine-gael-programme-for-government-ballot', 'green-party-programme-for-government-ballot'];
const registryIds = new Set(json('data/elections/persons/person_registry.json').entities.map((/** @type {{ personId: number | string }} */ e) => String(e.personId)));

test('HIV-01 every contest read against the volume exists, and only agreement marks it checked', () => {
  const doc = json('data/elections/hiv2020-checks.json');
  const dail = doc.records.filter((/** @type {{ file: string }} */ r) => r.file.includes('/dail-eireann/2020-02-08/'));
  const seanad = doc.records.filter((/** @type {{ file: string }} */ r) => r.file.includes('/seanad-eireann/2020-03-30/'));
  assert.equal(dail.length, 39);
  assert.equal(seanad.length, 7);
  const ballots = doc.records.filter((/** @type {{ file: string }} */ r) => r.file.includes('-programme-for-government-ballot/2020-06-26/'));
  assert.equal(ballots.length, 3);
  for (const r of doc.records) {
    assert.ok(existsSync(at(r.file)), r.file);
    assert.ok(['agrees', 'differs'].includes(r.status), r.file);
    assert.ok(r.check && r.figuresAgreed > 0, r.file);
    // a difference is only ever noted, with the volume's page; a Dáil contest that agrees has none
    for (const d of r.differences ?? []) assert.match(d.note, /\(.*p\. \d+/, `${r.file}: ${d.field}`);
    if (r.status === 'agrees' && dail.includes(r)) assert.equal((r.differences ?? []).length, 0, r.file);
  }
  assert.deepEqual(doc.counts, { contests: 49, agrees: doc.records.filter((/** @type {{ status: string }} */ r) => r.status === 'agrees').length, differs: doc.records.filter((/** @type {{ status: string }} */ r) => r.status === 'differs').length });
  const volume = json('data/elections/walker-volumes.json').volumes.find((/** @type {{ id: string }} */ v) => v.id === 'hiv-2020');
  assert.deepEqual(volume.rules.map((/** @type {{ body: string }} */ r) => r.body), ['dail-eireann', 'seanad-eireann', ...PFG_BALLOTS]);
});

test('HIV-02 occupations: one cited phrase a TD, every person in the registry', () => {
  const all = json('data/elections/persons/reference-occupations.json');
  // the volume's rows only: the file also holds journal articles' occupations (w53-core-persons, 12 Dec 2026)
  const hiv = (/** @type {{ source?: { title?: string } }} */ row) => row.source?.title === 'How Ireland Voted 2020: The End of an Era';
  const doc = { ...all, people: Object.fromEntries(Object.entries(all.people)
    .map(([id, rows]) => [id, /** @type {any[]} */ (rows).filter(hiv)]).filter(([, rows]) => rows.length)) };
  const ids = Object.keys(doc.people);
  assert.equal(ids.length, 159);
  for (const id of ids) {
    assert.ok(registryIds.has(id), `${id} is not in the registry`);
    const rows = referenceOccupations(doc, id);
    assert.equal(rows.length, 1, id);
    assert.ok(rows[0]?.occupation, id);
    assert.match(String(rows[0]?.source), /^Michael Gallagher, Michael Marsh and Theresa Reidy \(eds\), How Ireland Voted 2020: The End of an Era \(2021\), p\. 3(4[89]|5[0-4])$/, id);
  }
  assert.deepEqual(referenceOccupations(doc, 'no-such-person'), []);
  assert.deepEqual(referenceOccupations({ people: { 1: [{ value: ' ' }] } }, 1), []);
});

test('HIV-03 birth dates from the volume where Civgraph had none, only the year, or a year a third source refutes', () => {
  const doc = json('data/elections/persons/reference-dates.json');
  assert.ok(doc.sources['hiv-2020']);
  const rows = Object.entries(doc.people).filter(([, r]) => /** @type {{ source: string }} */ (r).source === 'hiv-2020');
  // 17 from w34 (8 where Civgraph had none or only the year, 9 settled 30 Nov); 6 settled 1 Dec 2026 (w36-hiv-research)
  // and Jackie Cahill's (owner decision, 1 Dec 2026; c. 1963 since 3 Dec); 10 TDs settled 3 Dec 2026 (w37-td-birthdates)
  // and Anne Rabbitte's c. 1970–73 (owner decision, 3 Dec 2026)
  assert.equal(rows.length, 35);
  for (const [id, r] of rows) {
    const row = /** @type {{ born: string, page: string, preferOver?: { born: string }, checkedAgainst?: { born: { title: string, url: string }[] } }} */ (r);
    assert.ok(registryIds.has(id), id);
    // a full date only where a source states it (Aengus Ó Snodaigh: TheJournal.ie 2011), or a checked Wikidata date
    // that stands (Catherine Martin, owner decision of 3 Dec 2026, with its note)
    assert.match(row.born, /^\d{4}(-\d{2}(-\d{2})?)?$/, id);
    assert.match(row.page, /^3(4[89]|5[0-4])$/, id);
    // a preferred date names its year in the reason
    if (row.preferOver) assert.ok(row.preferOver.born.includes(row.born.slice(0, 4)), id);
    // the volume's date replaces Wikidata's year only where a third, independent source agrees with it
    if (row.preferOver && row.checkedAgainst) {
      assert.ok(row.checkedAgainst.born.length >= 1, id);
      for (const c of row.checkedAgainst.born) assert.match(c.url, /^https:\/\/www\.(irishtimes\.com|thejournal\.ie|irishexaminer\.com|limerickpost\.ie|rte\.ie)\//, id);
    }
  }
  // w37-td-birthdates (3 Dec 2026): c. where the dated ages straddle a new year; the year alone where the book and
  // Wikidata disagree on the month and the ages settle only the year; Ó Snodaigh's stated date stands
  const born = (/** @type {string} */ id) => {
    const row = /** @type {{ born: string, approx?: { born?: boolean | string }, bookGives?: { born: string }, preferOver?: unknown }} */ (doc.people[id]);
    return [row.born, row.approx?.born ?? false, row.bookGives?.born ?? null, Boolean(row.preferOver)];
  };
  assert.deepEqual(born('103245'), ['1986', true, '1985-03', true]); // Emer Higgins
  assert.deepEqual(born('102123'), ['1971', true, '1970-07', true]); // Steven Matthews
  assert.deepEqual(born('103129'), ['1980-01', false, null, true]); // Brian Leddin
  assert.deepEqual(born('103560'), ['1970', false, null, true]); // Pa Daly
  assert.deepEqual(born('103481'), ['1966', true, '1965-05', true]); // Martin Browne
  // Catherine Martin: Wikidata's 30 September 1972 stands (owner decision, 3 Dec 2026); the note gives its only stated source
  assert.deepEqual(born('101820'), ['1972-09-30', false, '1972-12', false]);
  assert.match(/** @type {{ note: { born: string } }} */ (doc.people['101820']).note.born, /only stated source/);
  assert.deepEqual(born('101906'), ['1975', false, '1975-11', true]); // James Browne
  assert.deepEqual(born('100424'), ['1964-07-31', false, '1964-08', false]); // Aengus Ó Snodaigh
  assert.deepEqual(born('103493'), ['1964', false, '1964-06', true]); // Matt Shanahan
  assert.deepEqual(born('103350'), ['1974', false, '1974-07', true]); // Jennifer Whitmore
  // Anne Rabbitte: the dated ages split between 1970 and 1973, shown c. 1970–73 (owner decision, 3 Dec 2026)
  assert.deepEqual(born('101066'), ['1970', '1973', '1970-10', true]);
  assert.equal(circaText(dateText('1970'), true, '1973'), 'c. 1970–73');
  assert.equal(circaText(dateText('1898'), true, '1902'), 'c. 1898–1902');
  assert.equal(circaText(dateText('1970'), true, true), 'c. 1970');
  assert.equal(circaText(dateText('1970'), false, '1973'), '1970');
  const rabbitte = toHtmlString(personBody({ id: '101066', slug: 'anne-rabbitte-101066', name: 'Anne Rabbitte', born: '1970', bornApprox: true, bornApproxTo: '1973' }).body);
  assert.match(rabbitte, /c\. 1970–73/);
  assert.doesNotMatch(rabbitte, /"birthDate"/);
  // Michael Collins (Cork South-West): 1968, not Wikidata's 1958
  assert.equal(/** @type {{ born: string }} */ (doc.people['50272']).born, '1968-02');
  // Réada Cronin: neither the book's 1965 nor Wikidata's 1963; the third sources agree on 1964
  const cronin = /** @type {{ born: string, bookGives?: { born: string } }} */ (doc.people['102088']);
  assert.deepEqual([cronin.born, cronin.bookGives?.born], ['1964', '1965']);
  // Jackie Cahill (the TD, 103323): an approximate year, shown "c. 1963" (owner decision, 3 Dec 2026; was c. 1962)
  const cahill = /** @type {{ born: string, approx?: { born?: boolean } }} */ (doc.people['103323']);
  assert.deepEqual([cahill.born, cahill.approx?.born, born('103323')[2]], ['1963', true, null]);
  assert.equal(doc.people['128570'], undefined);
  assert.equal(circaText(dateText(cahill.born), cahill.approx?.born), 'c. 1963');
  assert.equal(circaText(dateText('1964'), false), '1964');
  const html = toHtmlString(personBody({ id: '103323', slug: 'jackie-cahill-103323', name: 'Jackie Cahill', born: '1963', bornApprox: true }).body);
  assert.match(html, /c\. 1963/);
});

test('HIV-06 Seanad 2020: the official count sheets and handbook are cited and the panel fixes laid over the imports', () => {
  const fixes = json('data/elections/corrections/source-checked-fixes.json');
  const batch = 'seanad-2020-official-2026-11-30';
  assert.ok(fixes.batches[batch]);
  // The 2020 panels only: other Seanad years have panels of the same file names (the 1993 and 1997 fills).
  const byFile = new Map(fixes.records.filter((/** @type {{ sourceFile: string }} */ r) => r.sourceFile.includes('/seanad-eireann/2020-03-30/'))
    .map((/** @type {{ sourceFile: string }} */ r) => [r.sourceFile.split('/').pop(), r]));
  const ic = byFile.get('industrial-and-commercial-panel.json');
  const added = ic.operations.filter((/** @type {{ op: string }} */ o) => o.op === 'addCandidateRows').map((/** @type {{ rows: { candidateName: string, Occurred_On_Count: string }[] }} */ o) => [o.rows[0].candidateName, o.rows.length]);
  assert.deepEqual(added, [['Declan James Allen', 1], ['Patrick Kinsella', 2], ['Patrick Hunt', 3]]);
  for (const f of ['administrative-panel.json', 'agricultural-panel.json', 'cultural-and-educational-panel.json', 'industrial-and-commercial-panel.json', 'labour-panel.json']) {
    const note = byFile.get(f).operations.find((/** @type {{ op: string, path?: string }} */ o) => o.op === 'set' && o.path === 'electorateNote');
    assert.match(note.value, /^1,161 electors/, f);
  }
  const web = json('data/elections/web-checked-sources.json').records.filter((/** @type {{ batch: string }} */ r) => r.batch === batch);
  assert.equal(web.length, 7);
  // Marie Sherlock's Counts 11 and 12 settled on the sheet's figures (Results Handbook pp. 22-23): all seven agree
  assert.deepEqual(web.filter((/** @type {{ checked: boolean }} */ r) => !r.checked).map((/** @type {{ file: string }} */ r) => r.file), []);
  const sherlock = byFile.get('labour-panel.json').operations.filter((/** @type {{ op: string, name?: string }} */ o) => o.op === 'candidateCount' && o.name === 'Marie Sherlock')
    .map((/** @type {{ count: string, set: { Transfers: string, Total_Votes: string } }} */ o) => [o.count, o.set.Transfers, o.set.Total_Votes]);
  assert.deepEqual(sherlock, [['11', '370', '81673'], ['12', '3276', '84949']]);
});

test('HIV-04 the book is cited on the eleven Taoiseach nominees of 2020, after their member records', () => {
  const extra = Object.fromEntries(Object.entries(json('data/offices/tenure-extra-citations.json').tenures)
    .filter(([id]) => id.startsWith('seanad-taoiseach-nominee:')));
  const { tenures } = json('data/offices/tenures/seanad.json');
  const byId = new Map(tenures.map((/** @type {{ id: string }} */ t) => [t.id, t]));
  assert.equal(Object.keys(extra).length, 11);
  for (const [id, cites] of Object.entries(extra)) {
    const tenure = byId.get(id);
    assert.ok(tenure, id);
    assert.equal(tenure.start, '2020-06-29');
    assert.equal(tenure.citations[0].kind, 'official');
    assert.deepEqual(tenure.citations.slice(1), cites);
    for (const c of /** @type {{ kind: string, page: string }[]} */ (cites)) assert.deepEqual([c.kind, c.page], ['book', '289-290']);
  }
});

test('HIV-05 the record page shows the occupation in its infobox, with its reference', () => {
  const html = toHtmlString(personBody({
    id: '1', slug: 'jane-doe-1', name: 'Jane Doe',
    occupations: [{ occupation: 'Teacher', source: 'How Ireland Voted 2020 (2021), p. 348' }],
  }).body);
  assert.match(html, /Occupation/);
  assert.match(html, /Teacher/);
  assert.ok(html.includes('How Ireland Voted 2020 (2021), p. 348'));
});

test('HIV-07 the 2020 programme-for-government ballots are party ballots on a proposal: options, not people', () => {
  const index = json('data/elections-source/data/elections_index.json');
  const parties = { 'fianna-fail-programme-for-government-ballot': 'fianna-fail', 'fine-gael-programme-for-government-ballot': 'fine-gael', 'green-party-programme-for-government-ballot': 'green-ie' };
  for (const slug of PFG_BALLOTS) {
    const body = index.bodies.find((/** @type {{ slug: string }} */ b) => b.slug === slug);
    assert.equal(body.bodyType, 'party-internal', slug);
    assert.equal(body.partyId, parties[/** @type {keyof typeof parties} */ (slug)], slug);
    assert.ok(isPartyInternalBody({ bodySlug: slug }), slug);
    assert.equal(body.dates.length, 1, slug);
    const [entry] = body.dates;
    // counted as a referendum is (election-types "ordinal"): the person-id build never makes people of Yes and No
    assert.equal(entry.contestType, 'referendum', slug);
    assert.equal(entry.date, '2020-06-26', slug);
    assert.equal(canonicalElectionTitle({ body: body.name, bodySlug: slug, date: entry.date }), `June 2020 ${body.name}`);
    for (const name of entry.constituencies) {
      const file = `data/elections-source/data/elections/${slug}/${entry.date}/${name.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
      const { countInfo, countGroup } = json(file).Constituency;
      assert.deepEqual(countGroup.map((/** @type {{ candidateName: string, Party_Name: string, Status: string }} */ r) => [r.candidateName, r.Party_Name, r.Status]), [['Yes', 'Yes', 'Elected'], ['No', 'No', '']], file);
      const [yes, no] = countGroup.map((/** @type {{ Total_Votes: string }} */ r) => r.Total_Votes);
      // where the votes are published, they and the spoiled papers make the poll
      if (yes) assert.equal(Number(yes) + Number(no) + Number(countInfo.Spoiled), Number(countInfo.Total_Poll), file);
    }
  }
  // the leadership ballots keep their titles
  assert.equal(canonicalElectionTitle({ body: 'Fianna Fáil leadership', bodySlug: 'fianna-fail-leadership', date: '1979-12-07' }), 'December 1979 Fianna Fáil leadership election');
  assert.equal(isPartyInternalBody({ bodySlug: 'dail-eireann' }), false);
  // by name alone too (the rule's word boundary was a literal backspace until 1 Dec 2026, so a name never matched)
  assert.equal(isPartyInternalBody({ body: 'Ulster Unionist Party leadership' }), true);
  assert.equal(isPartyInternalBody({ body: 'Green Party programme for government ballot' }), true);
  assert.equal(isPartyInternalBody({ body: 'Dáil Éireann' }), false);
});
