/**
 * The link of a contest's own source (scripts/lib/provenance-own-links.mjs): only where its address
 * opens the work the source names first. ID scheme: POWN-nn.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { readerLink, withOwnLink } from '../../scripts/lib/provenance-own-links.mjs';

const read = (/** @type {string} */ file) => JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
const papers = read('data/elections/newspaper-archive-papers.json');
const linked = (/** @type {string} */ title, /** @type {string} */ url) => readerLink({ title, url }, papers) === url;
/** Whether the source a contest file names has a link. */
const contest = (/** @type {string} */ file) => { const { source } = read(`data/elections-source/data/elections/${file}`); return linked(source.title, source.url); };
const BNL = 'https://irishnewsarchive.com/?a=d&d=BNL19240508.1.5';

test('POWN-01: a newspaper page is linked where the archive\'s paper, day and page are those named', () => {
  assert.ok(linked('Belfast News-Letter, 8 May 1924, p. 5 ("Antrim County Council")', BNL));
  assert.ok(linked('The Northern Herald, Friday 26 May 1928, p. 7', 'https://www.britishnewspaperarchive.co.uk/viewer/bl/0002547/19280526/105/0007'));
  assert.ok(linked('Ballymena Observer, 5 May 1933, p. 10', 'https://www.britishnewspaperarchive.com/image-viewer?issue=BL/0001426/19330505&page=0010'));
  // an article's address gives no page
  assert.ok(linked('Belfast News-Letter, 3 June 1955, p. 1', 'https://irishnewsarchive.com/?a=d&d=BNL19550603.2.144'));
  for (const title of ['Belfast News-Letter, 9 May 1924, p. 5', 'Belfast News-Letter, 8 May 1924, p. 6', 'Irish News, 8 May 1924, p. 5', 'Belfast News-Letter, May 1924', '']) assert.ok(!linked(title, BNL), title);
  assert.ok(!linked('Some Paper, 8 May 1924, p. 5', 'https://irishnewsarchive.com/?a=d&d=ZZZ19240508.1.5'));
});

test('POWN-02: a title of several works has the link of the first, and of no other', () => {
  assert.ok(contest('antrim-county-council/1920-06-03/antrim-area.json'));
  // the Newry Reporter first, with the Irish News's address; a minute book first, with a newspaper's
  assert.ok(!contest('armagh-county-council/1908-05-27/camlough.json'));
  assert.ok(!contest('ballymena-borough-council/1920-01-15/market-ward.json'));
  assert.ok(!contest('strabane-urban-district-council/1926/east-ward.json'));
  // named the Banbridge Chronicle, at the Dromore Weekly Times's address: not settled
  assert.ok(!contest('dromore-urban-district-council/1949-05-18/dromore.json'));
  // named the News-Letter and the Irish News until 29 Dec 2026; the addresses, and the contests beside
  // them, say the Belfast Telegraph and the Derry Journal
  for (const settled of ['antrim-town-commissioners/1929-01-15/antrim.json', 'antrim-town-commissioners/1932-01-15/antrim.json',
    'aughnacloy-town-commissioners/1932-01-15/aughnacloy.json', 'ballycastle-urban-district-council/1967-05-17/north.json',
    'magherafelt-rural-district-council/1946-10-31/bellaghy.json', 'newtownards-borough-council/1923-01-15/glen-ward.json']) assert.ok(contest(settled), settled);
});

test('POWN-03: no link to an archive cited in words alone, to a front page, or to what is no web address', () => {
  assert.ok(!contest('clogher-rural-district-council/1933-05-31/aghintain.json'));
  assert.ok(!linked('The Cork Examiner, 19 October 1984, p. 5', 'https://www.irishnewsarchive.com/'));
  for (const url of ['H:/scans/page.jpg', 'C:\\scans\\page.jpg', 'file:///d:/x.pdf', 'http://localhost/x', 'data/x.json']) assert.ok(!linked('A book', url), url);
  assert.equal(readerLink(null, papers), null);
  assert.ok(linked('Mayor of Limerick Election Results', 'https://www.limerick.ie/count/mayor-of-limerick-election-results'));
});

test('POWN-04: only the contest\'s own source takes the link, and not where another row has it', () => {
  const printed = { title: 'Belfast News-Letter, 8 May 1924, p. 5', url: BNL };
  const own = { title: printed.title, url: null, host: null, origin: 'import' };
  const other = { title: printed.title, url: null, host: null, origin: 'bibliography' };
  assert.deepEqual(withOwnLink([own, other], printed, papers), [{ ...own, url: BNL, host: 'irishnewsarchive.com' }, other]);
  const has = { ...other, url: BNL };
  assert.deepEqual(withOwnLink([own, has], printed, papers), [own, has]);
  assert.deepEqual(withOwnLink([own], { title: printed.title }, papers), [own]);
});
