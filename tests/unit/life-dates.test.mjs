// Where a person's dates of birth and death come from, as the person pages say it (owner,
// 28 Nov 2026): the label follows the dates the record has, and a Wikidata date is cited to the
// reference Wikidata gives for it (packages/core/src/life-dates.mjs).
import assert from 'node:assert/strict';
import test from 'node:test';
import { LIFE_DATE_LABELS, lifeCitationText, lifeDateNotes, lifeNoteHtml, wikidataLifeCitation } from '@civgraph/core/life-dates.mjs';

const LABELS = {
  Q5273969: 'Dictionary of Irish Biography',
  Q5375741: 'Encyclopædia Britannica Online',
  Q36578: 'Integrated Authority File',
  Q328: 'English Wikipedia',
  P6213: 'UK Parliament ID'
};
const WD = 'https://www.wikidata.org/wiki/Q296597#P569';

test('the label follows the dates the record has', () => {
  assert.deepEqual(lifeDateNotes({ born: '1969-02-13', bornSource: 'Wikidata' }).map((n) => [n.label, n.text]), [['Date of birth', 'Wikidata']]);
  assert.deepEqual(lifeDateNotes({ died: '1952', diedSource: 'Wikidata' }).map((n) => n.label), ['Date of death']);
  assert.deepEqual(lifeDateNotes({ born: '1926-04-06', died: '2014-09-12', bornSource: 'Wikidata', diedSource: 'Wikidata' }).map((n) => [n.label, n.text]), [['Date of birth and date of death', 'Wikidata']]);
  assert.deepEqual(lifeDateNotes({ born: '1883', died: '1943', bornSource: 'Wikidata', diedSource: 'General Register Office' }).map((n) => n.label), ['Date of birth', 'Date of death']);
  // A source with no date says nothing ("Born and died" for a living person was the bug).
  assert.deepEqual(lifeDateNotes({ born: '1969-02-13', bornSource: 'Wikidata', diedSource: 'Wikidata' }).map((n) => n.label), ['Date of birth']);
  assert.deepEqual(lifeDateNotes({ born: '1969-02-13' }), []);
  assert.deepEqual(lifeDateNotes(null), []);
  assert.equal(LIFE_DATE_LABELS.both, 'Date of birth and date of death');
});

test('a Wikidata date is cited to the work its statement names, linked where it can be', () => {
  const citation = wikidataLifeCitation({ references: [
    { statedIn: 'Q36578' },
    { statedIn: 'Q5375741', url: 'https://www.britannica.com/biography/Ian-Paisley' },
    { importedFrom: 'Q328' },
    { statedIn: 'Q5273969', url: 'https://www.dib.ie/biography/x' }
  ] }, LABELS, WD);
  // A named work with a link first, at most two, in Wikidata's order.
  assert.deepEqual(citation, { works: [{ title: 'Encyclopædia Britannica Online', url: 'https://www.britannica.com/biography/Ian-Paisley' }, { title: 'Dictionary of Irish Biography', url: 'https://www.dib.ie/biography/x' }], wikidata: WD });
  assert.equal(lifeCitationText(/** @type {any} */ (citation)), 'Encyclopædia Britannica Online; Dictionary of Irish Biography (via Wikidata)');
  // An identifier alone is named by its property, a URL alone by its host.
  assert.deepEqual(wikidataLifeCitation({ references: [{ property: 'P6213', url: 'https://beta.parliament.uk/people/x' }] }, LABELS)?.works, [{ title: 'UK Parliament', url: 'https://beta.parliament.uk/people/x' }]);
  assert.deepEqual(wikidataLifeCitation({ references: [{ url: 'https://www.rte.ie/news/x' }] }, LABELS)?.works, [{ title: 'rte.ie', url: 'https://www.rte.ie/news/x' }]);
  // The same work twice is named once.
  assert.equal(wikidataLifeCitation({ references: [{ statedIn: 'Q36578' }, { statedIn: 'Q36578', url: 'https://d-nb.info/gnd/1' }] }, LABELS)?.works?.length, 1);
});

test('an import or no reference is said honestly', () => {
  const imported = wikidataLifeCitation({ references: [{ importedFrom: 'Q328', url: 'https://en.wikipedia.org/wiki/Timmy_Dooley' }] }, LABELS, WD);
  assert.deepEqual(imported, { importedFrom: 'English Wikipedia', importUrl: 'https://en.wikipedia.org/wiki/Timmy_Dooley', wikidata: WD });
  assert.equal(lifeCitationText(/** @type {any} */ (imported)), 'Wikidata, imported from English Wikipedia');
  const none = wikidataLifeCitation({ references: [] }, LABELS, WD);
  assert.deepEqual(none, { unreferenced: true, wikidata: WD });
  assert.equal(lifeCitationText(/** @type {any} */ (none)), 'Wikidata (no reference given)');
  assert.equal(wikidataLifeCitation(null, LABELS), null);
});

test('the notes as HTML: the works and Wikidata linked, text escaped', () => {
  const bornCitation = { works: [{ title: 'Dictionary of Irish Biography', url: 'https://www.dib.ie/biography/x' }], wikidata: WD };
  const [note] = lifeDateNotes({ born: '1948-10-06', bornCitation, bornSource: 'ignored' });
  assert.equal(lifeNoteHtml(/** @type {any} */ (note)), 'Date of birth: <a href="https://www.dib.ie/biography/x" target="_blank" rel="noopener noreferrer">Dictionary of Irish Biography</a> (via <a href="https://www.wikidata.org/wiki/Q296597#P569" target="_blank" rel="noopener noreferrer">Wikidata</a>).');
  const [imported] = lifeDateNotes({ born: '1969', bornCitation: { importedFrom: 'English Wikipedia', importUrl: 'https://en.wikipedia.org/wiki/X' } });
  assert.match(lifeNoteHtml(/** @type {any} */ (imported)), /^Date of birth: Wikidata, imported from <a href="https:\/\/en\.wikipedia\.org\/wiki\/X"[^>]*>English Wikipedia<\/a>\.$/);
  const [book] = lifeDateNotes({ died: '1943', diedSource: 'Boylan <1998>, p. 3' });
  assert.equal(lifeNoteHtml(/** @type {any} */ (book)), 'Date of death: Boylan &lt;1998&gt;, p. 3.');
  // an online work's title is the link, the other source beside it is text
  const [online] = lifeDateNotes({ died: '2023', diedSource: 'Wikipedia (English), A <B>; a statement', diedSourceLink: { text: 'Wikipedia (English), A <B>', url: 'https://en.wikipedia.org/wiki/A' } });
  assert.equal(lifeNoteHtml(/** @type {any} */ (online)), 'Date of death: <a href="https://en.wikipedia.org/wiki/A" target="_blank" rel="noopener noreferrer">Wikipedia (English), A &lt;B&gt;</a>; a statement.');
});
