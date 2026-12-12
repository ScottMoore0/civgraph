// The journal-articles person facts import (scripts/ingest/facts/import_journal_person_facts.py; the
// owner's go of 12 Dec 2026): how names are compared (a peer's ordinal, rank and place must agree), how an
// article's date is compared with the held one (only where nothing is held is a date added), and the shape
// of what it wrote: every fact cites an article by DOI and fact id, and no held date was replaced.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { referenceCitation } from '../../scripts/lib/reference-person-facts.mjs';

const ROOT = path.resolve('.');
const IMPORTER = path.join(ROOT, 'scripts', 'ingest', 'facts', 'import_journal_person_facts.py');
const hasPython = spawnSync('python', ['--version']).status === 0;
const skip = !hasPython && 'python is not installed';
const readJson = (/** @type {string} */ rel) => JSON.parse(readFileSync(path.join(ROOT, rel), 'utf8'));

/** Run Python with the importer loaded (its main() does not run) and return the JSON it prints. @param {string} code */
function py(code) {
  const r = spawnSync('python', ['-c', `import json, runpy, sys\nm = runpy.run_path(sys.argv[1])\n${code}`, IMPORTER], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('names: surname and first forename agree; a peer\'s ordinal, rank and place must not differ', { skip }, () => {
  const out = py(`print(json.dumps([
    m['names_agree']('Arthur French', 'Rt Hon. Arthur French'),
    m['names_agree']('J. Smith', 'John Smith'),
    m['names_agree']('Thomas Knox', 'John Knox'),
    m['titles_agree']('Robert Dillon, 7th earl of Roscommon', 'Robert Dillon, 6th earl of Roscommon'),
    m['titles_agree']('Arthur Annesley, 14th Baron Altham', 'Arthur Annesley, 6th Viscount Valentia'),
    m['titles_agree']('Charles O\\'Hara, Baron Tyrawley', 'Charles O\\'Hara, 1st baron Tyrawley'),
    m['titles_agree']('James Hamilton, 1st Viscount Strabane', 'James Hamilton, earl of Clanbrassil'),
  ]))`);
  assert.deepEqual(out, [true, true, false, false, false, true, false]);
});

test('dates: added only where none is held; a more exact or a different date is listed, never written', { skip }, () => {
  const out = py(`print(json.dumps([m['compare_dates'](n, h) for n, h in [
    ('1780', None), ('1780', '1780-03-02'), ('1780-03-02', '1780'), ('1781', '1780'), ('2000-03-21', '2000-03-20')]]))`);
  assert.deepEqual(out, ['none', 'agrees', 'refines', 'conflicts', 'conflicts']);
  const dates = py(`print(json.dumps([m['date_of'](r) for r in [
    {'date': '1802', 'value': '1802', 'note': ''}, {'date': '1665', 'value': 'possibly 1665; married 1704', 'note': ''},
    {'date': '1780/1861', 'value': 'born 1780', 'note': ''}, {'date': '1873-12-07', 'value': '7 December 1873 at Dover', 'note': ''}]]))`);
  assert.deepEqual(dates, ['1802', null, null, '1873-12-07']);
});

test('a reference citation names the DOI of a journal article', () => {
  const text = referenceCitation({ author: 'James Kelly', title: "'Select documents', Irish Historical Studies 34(134)", year: 2004, page: '203', doi: '10.1017/s0021121400004296' });
  assert.equal(text, "James Kelly, 'Select documents', Irish Historical Studies 34(134) (2004), p. 203, doi:10.1017/s0021121400004296");
});

test('the committed files: every journal date, occupation, office, peerage and Privy Council tenure cites an article by DOI and fact', () => {
  const ref = readJson('data/elections/persons/reference-dates.json');
  const mine = Object.entries(ref.people).filter(([, e]) => String(e.source).startsWith('journal:'));
  assert.ok(mine.length > 0);
  for (const [pid, e] of mine) {
    const work = ref.sources[e.source];
    assert.ok(work?.title && work.year && work.doi === e.source.slice('journal:'.length), `source of ${pid}`);
    assert.ok(e.born || e.died, pid);
    assert.ok(e.page && e.matchedBy && e.facts?.length, pid);
  }
  for (const file of ['reference-occupations.json', 'reference-offices.json']) {
    const doc = readJson(`data/elections/persons/${file}`);
    for (const rows of Object.values(doc.people)) {
      for (const row of /** @type {{ value: string, source: { doi?: string, fact?: string } }[]} */ (rows)) {
        if (row.source?.doi) assert.ok(row.source.fact && row.value.length < 80, row.value);
      }
    }
  }
  const pc = readJson('data/offices/tenures/journal-person-facts.json').tenures;
  assert.ok(pc.length > 0);
  for (const t of pc) {
    assert.equal(t.officeId, 'irish-privy-counsellor');
    assert.equal(t.end, null);
    assert.match(t.citations[0].url, /^https:\/\/doi\.org\/10\./);
    assert.ok(t.matchedBy);
  }
  // peerages are reference offices ("Created ... (peerage of Ireland)", from its year), never honours.json,
  // whose every entry cites Elliott & Flackes and a second source
  const offices = Object.values(readJson('data/elections/persons/reference-offices.json').people).flat();
  const peerages = offices.filter((/** @type {{ value: string, source: { doi?: string } }} */ r) => r.source?.doi && /^Created .* \(peerage of Ireland\)$/.test(r.value));
  assert.ok(peerages.length > 0 && peerages.every((/** @type {{ start?: string }} */ r) => /^\d{4}$/.test(r.start ?? '')));
  const honours = readJson('data/elections/persons/honours.json').honours;
  assert.ok(!honours.some((/** @type {{ citations: { url?: string, fact?: string }[] }} */ h) => h.citations.some((c) => c.fact && /^https:\/\/doi\.org\//.test(c.url ?? ''))));
});
