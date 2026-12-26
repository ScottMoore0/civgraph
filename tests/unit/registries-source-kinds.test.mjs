/**
 * The source-kinds registry (data/registries/source-kinds.json) against the literal it replaced
 * (Browse's CITATION_KIND_LABELS, now in site/browse/graph.js), the "directory" kind the Belfast and
 * Ulster Directory fills carry, and the provenance build's refusal of an unregistered kind.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, loadRegistry, registryErrors } from '@civgraph/registries/index.mjs';
import { browserSourceKinds, journalArticle, sourceKindIds, unregisteredSourceKinds, withArticleKind } from '@civgraph/registries/source-kinds.mjs';
import { sourceKindLabels } from '../../site/pkg/registries/src/browser/source-kind-labels.mjs';
import { readBrowseSource } from '../../scripts/lib/browse-source.mjs';

const registry = loadRegistry('source-kinds');

// Browse's labels as they were written before the registry (browse.js, 12 Nov 2026).
const BEFORE = {
  news: 'newspaper', newspaper: 'newspaper', official: 'official return or notice', academic: 'academic compilation',
  book: 'book', 'book-or-print': 'book', 'results-compilation': 'results compilation', web: 'website', other: '',
};

// The contests filed from the Belfast and Ulster Directory (wave 11, 12 Nov 2026).
const DIRECTORY_FILES = [
  'aughnacloy-town-commissioners/1949-05-18/aughnacloy.json',
  'ballymoney-urban-district-council/1949-05-18/ballymoney.json',
  'belfast-rural-district-council/1949-06-02/ballyduff.json',
  'belfast-rural-district-council/1949-06-02/ballygolan.json',
  'belfast-rural-district-council/1949-06-02/ballygomartin.json',
  'belfast-rural-district-council/1949-06-02/carnmoney.json',
  'belfast-rural-district-council/1949-06-02/jordanstown.json',
  'belfast-rural-district-council/1949-06-02/monkstown.json',
  'belfast-rural-district-council/1949-06-02/whiteabbey.json',
  'belfast-rural-district-council/1949-06-02/whitehouse.json',
  'donaghadee-urban-district-council/1949-05-18/north-ward.json',
  'gilford-town-commissioners/1949-05-18/gilford.json',
  'holywood-urban-district-council/1949-05-18/holywood.json',
  'holywood-urban-district-council/1961-05-17/holywood.json',
];

test('source kinds: every label Browse showed is unchanged, and a directory shows as one', () => {
  const labels = browserSourceKinds(registry).labels;
  for (const [kind, label] of Object.entries(BEFORE)) assert.equal(labels[kind], label, kind);
  assert.equal(labels.directory, 'directory');
  // The one kind the literal lacked still shows no kind, as before.
  assert.equal(labels['official-count-sheets'], '');
  assert.deepEqual(Object.keys(labels).sort(), [...Object.keys(BEFORE), 'academic-article', 'directory', 'official-count-sheets'].sort());
  // Browse reads the generated slice, which matches the registry.
  assert.deepEqual({ ...sourceKindLabels }, labels);
  const browse = readBrowseSource();
  assert.ok(browse.includes('const CITATION_KIND_LABELS = sourceKindLabels;'));
});

test('source kinds: a single journal article reads "academic article" and ranks as a compilation does (owner, 25 Dec 2026)', () => {
  const { labels, strength } = browserSourceKinds(registry);
  assert.equal(labels['academic-article'], 'academic article');
  assert.equal(strength['academic-article'], strength['academic']);
  const articles = [
    { title: "Rona Fitzgerald, 'The 1991 local government elections in the republic of Ireland', Irish Political Studies 7(1) (1992), pp. 99–104, at p. 100 (doi:10.1080/07907189208406498)", publisher: 'Irish Political Studies' },
    { title: "T. Gogarty, 'A County Louth Bye-Election in 1767', Journal of the County Louth Archaeological Society 1(3) (Sep. 1906), pp. 49-53" },
    { title: "Aughey, Arthur, 'Ulster unionist party leadership election', Irish Political Studies 11 (1996), pp. 160-167, doi:10.1080/07907189608406563, p. 166", publisher: 'Taylor & Francis' },
    { title: "John Coakley, 'The Impact of the 1918 Reform Act in Ireland', Parliamentary History 37(1) (2018), Appendix, pp. 131-132", publisher: 'Wiley' },
    { title: "Hogan, David, 'Dail Eireann', Parliamentary Affairs VIII(2) (1954), pp. 215-229, at p. 218", publisher: 'Parliamentary Affairs' },
    { title: "'The 1981 Irish general election', Parliamentary Affairs (1982), at p. 42", publisher: 'Parliamentary Affairs' },
    { title: 'The Irish electorate, 1868-1915', publisher: 'Irish Historical Studies 18 (71), pp. 359-406 (Cambridge University Press)' },
  ];
  for (const c of articles) {
    assert.ok(journalArticle(c), c.title);
    assert.equal(withArticleKind({ ...c, kind: 'academic' }).kind, 'academic-article', c.title);
  }
  const others = [
    { title: 'Parliamentary Election Results in Ireland, 1801-1922', publisher: 'Royal Irish Academy' },
    { title: 'Parliamentary Election Results in Ireland, 1801-1922, ed. B. M. Walker (Royal Irish Academy, 1978), p. 70', publisher: 'Royal Irish Academy' },
    { title: 'H. S. Smith, The Register of Parliamentary Contested Elections, 2nd edn (London: Simpkin, Marshall, and Co., 1842), p. 237', publisher: 'Simpkin, Marshall, and Co.' },
    { title: 'The History of Parliament: the House of Commons 1820-1832, ed. D. R. Fisher (2009): Youghal', publisher: 'History of Parliament Trust' },
    { title: 'How Ireland Voted 2020: The End of an Era', publisher: 'Palgrave Macmillan, Cham' },
    // A book and working papers with DOIs.
    { title: "Gibbons, Ivan, 'The British Labour Party and the Establishment of the Irish Free State, 1918–1924' (2015), at p. 129 (doi:10.1057/9781137444080)", publisher: '' },
    { title: "Buckley, Fiona, 'Gender and Candidate Success in the 2011 Irish General Election', SSRN Electronic Journal (2012) (doi:10.2139/ssrn.2305119)", publisher: 'SSRN Electronic Journal' },
  ];
  for (const c of others) assert.equal(withArticleKind({ ...c, kind: 'academic' }).kind, 'academic', c.title);
  // Only a source filed as academic is looked at.
  assert.equal(withArticleKind({ ...articles[0], kind: 'web' }).kind, 'web');
  assert.equal(withArticleKind({ ...articles[0], kind: null }).kind, null);
});

test('source kinds: the Belfast and Ulster Directory contests are cited as a directory', () => {
  const ids = new Set(sourceKindIds(registry));
  for (const file of DIRECTORY_FILES) {
    const doc = JSON.parse(readFileSync(path.join(REPO_ROOT, 'data/elections-source/data/elections', file), 'utf8'));
    assert.equal(doc.source.kind, 'directory', file);
    assert.match(doc.source.title, /^Belfast and Ulster Directory \d{4}, pp?\. \d+/, file);
    assert.ok(ids.has(doc.source.kind));
  }
});

test('source kinds: unregistered kinds are listed with their counts; null kinds are not kinds', () => {
  const citations = [{ kind: 'news' }, { kind: null }, {}, { kind: 'gazeteer' }, { kind: 'directory' }, { kind: 'gazeteer' }, { kind: 'almanac' }];
  assert.deepEqual(unregisteredSourceKinds(registry, citations), [['almanac', 1], ['gazeteer', 2]]);
  assert.deepEqual(unregisteredSourceKinds(registry, [{ kind: 'directory' }]), []);
});

test('source kinds: the registry refuses a kind given twice, and the schema a kind without a label', () => {
  const twice = structuredClone(registry);
  twice.kinds.push({ ...twice.kinds[0] });
  assert.ok(registryErrors('source-kinds', twice).some((e) => e.includes('id news is given twice')));
  const unlabelled = structuredClone(registry);
  delete (/** @type {Record<string, unknown>} */ (unlabelled.kinds[0])).label;
  assert.ok(registryErrors('source-kinds', unlabelled).length > 0);
  assert.deepEqual(registryErrors('source-kinds', registry), []);
});
