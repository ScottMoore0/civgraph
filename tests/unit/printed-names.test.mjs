import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  cleanPrintedName, cleanedNameParts, cleanedWithFill, decideForenameFill, forenameConsistent, forenameMissing,
  heldMiddle, reviewedFillDecision, surnameKey, turnedCommaToMc, FILL_MAX_YEARS,
} from '@civgraph/core/printed-names.mjs';
import { compactNameParts, personNameParts } from '@civgraph/core/person-name-parts.mjs';
import { printedNameEntry } from '@civgraph/core/election-domain.mjs';
import { candidacyPrintedName } from '@civgraph/ui/templates/records/person.js';

// The cleaned names of the pre-1973 NI council candidates (owner approval of 28 Nov 2026):
// layer 1 by the table's rules, layer 2 by the same person's written-out forename.

const TABLE_FILE = 'data/elections/ni-local/name-abbreviations.json';
const FILLS_FILE = 'data/elections/ni-local/forename-fills.json';
const DECISIONS_FILE = 'data/elections/ni-local/name-review-decisions.json';
const table = JSON.parse(readFileSync(TABLE_FILE, 'utf8'));
const clean = (/** @type {string} */ name) => cleanPrintedName(name, table);

test('the table: each forename rule has its abbreviation among its forms, a written-out expansion and a unique id', () => {
  const ids = new Set();
  for (const rule of table.forenames) {
    assert.ok(rule.forms.includes(rule.abbr), rule.abbr);
    assert.match(rule.expansion, /^[A-Z][a-z]+$/, rule.abbr);
    assert.ok(!ids.has(rule.rule), `duplicate rule ${rule.rule}`);
    ids.add(rule.rule);
    for (const ex of rule.examples || []) {
      const cleaned = clean(ex);
      assert.ok(cleaned.changes.some((c) => c.rule === rule.rule && c.to === rule.expansion), `${ex}: ${rule.rule}`);
      assert.ok(cleaned.display.includes(rule.expansion), `${ex} -> ${cleaned.display}`);
    }
  }
  const forms = table.forenames.flatMap((/** @type {{ forms: string[] }} */ r) => r.forms);
  assert.equal(new Set(forms).size, forms.length, 'a form belongs to one rule');
  for (const a of table.ambiguous) {
    assert.ok(!forms.includes(a.abbr), `${a.abbr} is ambiguous and must not also be a rule`);
    assert.ok(a.options.length >= 1);
  }
});

test('layer 1: standard contractions are expanded, in any forename position', () => {
  assert.equal(clean('Wm. Scott').display, 'William Scott');
  assert.equal(clean("Wm. Jas. M'Clenahan").display, 'William James McClenahan');
  assert.equal(clean('Robt. J. Boyd').display, 'Robert J. Boyd');
  assert.equal(clean('Chas. A. M. Alexander').display, 'Charles A. M. Alexander');
  assert.equal(clean('Patk. Reihill').display, 'Patrick Reihill');
  assert.equal(clean('Jos M\'Kenna').display, 'Joseph McKenna');
  const parts = clean('Wm. Jas. M\'Clenahan').parts;
  assert.deepEqual([parts.first, parts.middle, parts.last], ['William', 'James', 'McClenahan']);
});

test('layer 1: an ambiguous abbreviation is held, never expanded', () => {
  for (const name of ['Matt. Workman', 'Fras. A. Clarke', 'Ed. J. Molloy', 'Fl. McKinley', 'Con. Askin']) {
    const cleaned = clean(name);
    assert.equal(cleaned.held.length, 1, name);
    assert.equal(cleaned.parts.first, name.split(' ')[0], name);
    assert.ok(forenameMissing(cleaned), name);
  }
  assert.deepEqual(clean('William Ch. Seyers').held.map((h) => h.token), ['Ch.']);
});

test('layer 1: the turned comma is Mc, for a surname and an initial alike', () => {
  assert.equal(turnedCommaToMc("M'Kittrick"), 'McKittrick');
  assert.equal(turnedCommaToMc('M’Kittrick'), 'McKittrick');
  assert.equal(turnedCommaToMc("Knox-M'Kee"), 'Knox-McKee');
  assert.equal(turnedCommaToMc("O'Neill"), "O'Neill");
  assert.equal(turnedCommaToMc('Maxwell'), 'Maxwell');
  assert.equal(clean("John M'C. M'Connell").display, 'John McC. McConnell');
  assert.ok(clean("James M'Guill").changes.some((c) => c.rule === 'turned-comma-mc'));
});

test('layer 1: titles, honours and suffixes are parts of their own', () => {
  const col = clean('Lieut.-Col. Fitzgerald, J.P.');
  assert.equal(col.display, 'Lieut.-Col. Fitzgerald');
  assert.deepEqual(col.parts, { title: 'Lieut.-Col.', first: '', middle: '', last: 'Fitzgerald', suffix: '', honours: 'J.P.' });
  assert.equal(clean('Hugh Minford, M.P.').parts.honours, 'M.P.');
  assert.equal(clean('Mrs. M. Beattie').display, 'Mrs. M. Beattie');
  assert.ok(clean('Mrs. M. Beattie').female);
  assert.ok(clean('Miss M. V. McCaughen').female);
  // "Mr." is left out where there is a forename to show, kept where there is none.
  assert.equal(clean('Mr. John Randall').display, 'John Randall');
  assert.equal(clean("Mr. M'Laughlin").display, 'Mr. McLaughlin');
  assert.equal(clean('John Fleming, jun.').display, 'John Fleming Jnr');
  assert.equal(clean('Patrick J. Duffy, senr.').parts.suffix, 'Snr');
  assert.equal(clean('Thomas Montague (Junior)').display, 'Thomas Montague Jnr');
});

test('layer 1: peers, particles, St. Clair, capitals, joined initials and lost apostrophes', () => {
  const peer = clean('The Earl of Belmore');
  assert.equal(peer.display, 'The Earl of Belmore');
  assert.equal(peer.parsed, false);
  assert.equal(clean('George L. de la Cherois').parts.last, 'de la Cherois');
  assert.equal(clean('Hugh de Fellenberg Montgomery').parts.middle, 'de Fellenberg');
  assert.equal(clean('St. Clair M. Dobbs').parts.first, 'St. Clair');
  assert.equal(clean('W. C. BICKERSTAFF').display, 'W. C. Bickerstaff');
  assert.equal(clean('W.J. Chambers').display, 'W. J. Chambers');
  assert.equal(clean('F J Anderson').display, 'F. J. Anderson');
  assert.equal(clean('Henry O�H. O�Neill').display, "Henry O'H. O'Neill");
});

test('layer 1: the name read is returned unchanged, and an unchanged name records no change', () => {
  const cleaned = clean("Wm. M'Kee");
  assert.equal(cleaned.name, "Wm. M'Kee");
  const plain = clean('Norman Armstrong');
  assert.equal(plain.display, 'Norman Armstrong');
  assert.deepEqual(plain.changes, []);
});

test('forename consistency: an initial or an abbreviation and the written-out forename', () => {
  assert.ok(forenameConsistent('J.', 'John'));
  assert.ok(!forenameConsistent('J.', 'William'));
  assert.ok(forenameConsistent('Alex.', 'Alexander'));
  assert.ok(!forenameConsistent('Alex.', 'Alec'));
  assert.ok(forenameConsistent('Fl.', 'Felix'));
  assert.ok(forenameConsistent('', 'Robert'));
  assert.equal(surnameKey("M'Kee"), surnameKey('McKee'));
  assert.notEqual(surnameKey('MacKee'), surnameKey('McKee'));
});

/**
 * @param {Partial<import('@civgraph/core/printed-names.mjs').FillRow> & { name: string }} r
 * @returns {import('@civgraph/core/printed-names.mjs').FillRow}
 */
const row = (r) => ({
  sourceFile: `c/${r.round || '1949'}/${r.ward || 'north'}-${r.name}.json`, council: 'cookstown-urban-district-council', ward: 'north',
  round: '1949', year: 1949, personId: 1, ...r, cleaned: clean(r.name),
});

test('layer 2: an initial takes the forename of the same person in the same council and ward', () => {
  const target = row({ name: 'J. Glasgow', year: 1952, round: '1952', sourceFile: 'c/1952/north.json' });
  const decision = decideForenameFill(target, [target, row({ name: 'John Glasgow', year: 1946, round: '1946', sourceFile: 'c/1946/north.json' })]);
  assert.equal(decision.kind, 'fill');
  assert.equal(decision.first, 'John');
  assert.deepEqual(decision.evidence, [{ sourceFile: 'c/1946/north.json', name: 'John Glasgow', year: 1946, ward: 'north' }]);
  const filled = cleanedWithFill('J. Glasgow', table, { first: 'John', rule: decision.reason });
  assert.equal(filled.display, 'John Glasgow');
  assert.deepEqual(filled.changes.at(-1), { rule: 'same-person-forename', from: 'J.', to: 'John' });
  // A fill that no longer fits the name (the initial was corrected) does not apply.
  assert.equal(cleanedWithFill('W. Glasgow', table, { first: 'John', rule: 'same-person-forename' }).display, 'W. Glasgow');
});

test('layer 2: a woman\'s title is never filled (the J. Glasgow case)', () => {
  const target = row({ name: 'Mrs. J. Glasgow', year: 1949 });
  const decision = decideForenameFill(target, [row({ name: 'John Glasgow', year: 1946, round: '1946' })]);
  assert.equal(decision.kind, 'female');
});

test('layer 2: held for review when unsure', () => {
  const t = row({ name: 'J. Smith', year: 1952, round: '1952' });
  const at = (/** @type {Partial<import('@civgraph/core/printed-names.mjs').FillRow> & { name: string }} */ r) => row({ year: 1946, round: '1946', ...r });
  // another ward of the council only
  assert.equal(decideForenameFill(t, [at({ name: 'John Smith', ward: 'south' })]).reason, 'other-ward-only');
  // another council only
  assert.equal(decideForenameFill(t, [at({ name: 'John Smith', council: 'tyrone-county-council' })]).reason, 'other-council-only');
  // two forenames for the one initial
  assert.equal(decideForenameFill(t, [at({ name: 'John Smith' }), at({ name: 'James Smith', year: 1939, round: '1939' })]).reason, 'forenames-differ');
  // father and son
  assert.equal(decideForenameFill(t, [at({ name: 'John Smith, sen.' })]).reason, 'suffix-differs');
  // middle initials disagree
  assert.equal(decideForenameFill(row({ name: 'J. A. Smith', year: 1952, round: '1952' }), [at({ name: 'John B. Smith' })]).reason, 'middle-differs');
  // another person of the surname in the ward with a forename the initial could stand for
  assert.equal(decideForenameFill(t, [at({ name: 'John Smith' }), at({ name: 'James Smith', personId: 2, year: 1949, round: '1949b' })]).reason, 'rival-in-ward');
  // a written-out name of another person record only
  assert.equal(decideForenameFill(t, [at({ name: 'John Smith', personId: 2 })]).reason, 'other-record-in-ward');
});

test('layer 2: nothing beyond the period, from the same contest or round, or for a full forename', () => {
  const t = row({ name: 'J. Smith', year: 1952, round: '1952' });
  assert.equal(decideForenameFill(t, [row({ name: 'John Smith', year: 1952 - FILL_MAX_YEARS - 1, round: '1930' })]).kind, 'none');
  assert.equal(decideForenameFill(t, [row({ name: 'John Smith', year: 1952, round: '1952', sourceFile: 'other.json' })]).kind, 'none');
  assert.equal(decideForenameFill(t, [{ ...row({ name: 'John Smith', year: 1946, round: '1946' }), sourceFile: t.sourceFile }]).kind, 'none');
  assert.equal(decideForenameFill(row({ name: 'John Smith' }), [row({ name: 'John Smith', round: '1946', year: 1946 })]).kind, 'none');
});

test('the committed fills: each is written out, agrees with the initial it fills, and names its evidence', () => {
  const fills = JSON.parse(readFileSync(FILLS_FILE, 'utf8'));
  let n = 0;
  for (const [file, byName] of Object.entries(fills.fills)) {
    assert.match(file, /^data\/elections-source\/data\/elections\/[a-z0-9-]+\/\d{4}(?:-\d{2}-\d{2})?\//);
    for (const [name, fill] of Object.entries(/** @type {Record<string, import('@civgraph/core/printed-names.mjs').ForenameFill>} */ (byName))) {
      n += 1;
      const cleaned = clean(name);
      if (fill.middle) {
        // A reviewed middle-name fill: the held middle abbreviation, written out.
        const held = heldMiddle(cleaned);
        assert.ok(held && forenameConsistent(held.token, fill.middle) && !fill.first, `${name} -> ${fill.middle}`);
        assert.ok(cleanedWithFill(name, table, fill).display.includes(fill.middle), name);
      } else if (fill.initialIs) {
        // A forename the print left out: the initial is the second forename, written out after it.
        assert.ok(forenameMissing(cleaned) && !cleaned.female && fill.rule === 'reviewed-newspaper', `${file}: ${name}`);
        assert.ok(forenameConsistent(cleaned.parts.first, fill.initialIs), `${name} -> ${fill.first} ${fill.initialIs}`);
        assert.equal(cleanedWithFill(name, table, fill).parts.first, fill.first, name);
      } else {
        assert.ok(forenameMissing(cleaned) && !cleaned.female, `${file}: ${name}`);
        assert.ok(forenameConsistent(cleaned.parts.first, fill.first || ''), `${name} -> ${fill.first}`);
      }
      // A reviewed newspaper or directory fill may rest on its citations alone (they are in the decisions file).
      if (fill.rule !== 'reviewed-newspaper' && fill.rule !== 'reviewed-directory') assert.ok(fill.evidence?.length, `${name}: evidence`);
      for (const e of fill.evidence || []) {
        assert.notEqual(e.sourceFile, file);
        assert.ok(Math.abs(e.year - Number(file.split('/')[5]?.slice(0, 4))) <= FILL_MAX_YEARS);
      }
    }
  }
  assert.equal(n, fills.counts.filled + (fills.counts.reviewed || 0));
});

test('reviewed decisions: a resolved case is filled, a kept one stays as printed, one that no longer fits is refused', () => {
  const evidence = [{ sourceFile: 'x/1933.json', name: 'Edward Clarke', year: 1933, ward: 'tempo' }];
  const citations = [{ source: 'Belfast News-Letter (Irish Newspaper Archives)', date: '1924-05-08', page: 'p. 7', states: 'names John Smith as nominated' }];
  const filled = reviewedFillDecision(clean('Ed. Clarke'), { decision: 'resolved', first: 'Edward', rule: 'reviewed-same-ward-record', confidence: 'high', evidence });
  assert.deepEqual([filled.kind, filled.first, filled.reason], ['fill', 'Edward', 'reviewed-same-ward-record']);
  assert.equal(reviewedFillDecision(clean('J. Smith'), { decision: 'resolved', first: 'John', rule: 'reviewed-newspaper', confidence: 'medium', citations }).kind, 'fill');
  assert.equal(reviewedFillDecision(clean('Mrs. M. Beattie'), { decision: 'kept', rule: 'kept-woman-title', confidence: 'high' }).kind, 'none');
  // A held middle abbreviation, written out from the same ward ("William Ch. Seyers": Charles).
  const middle = reviewedFillDecision(clean('William Ch. Seyers'), { decision: 'resolved', middle: 'Charles', rule: 'reviewed-same-ward-record', confidence: 'high', evidence });
  assert.deepEqual([middle.kind, middle.middle], ['fill', 'Charles']);
  const seyers = cleanedWithFill('William Ch. Seyers', table, { middle: 'Charles', rule: 'reviewed-same-ward-record' });
  assert.equal(seyers.display, 'William Charles Seyers');
  assert.deepEqual([seyers.held, seyers.changes.at(-1)], [[], { rule: 'reviewed-same-ward-record', from: 'Ch.', to: 'Charles' }]);
  assert.equal(reviewedFillDecision(clean('William Ch. Seyers'), { decision: 'resolved', middle: 'Christian', rule: 'reviewed-same-ward-record', confidence: 'high', evidence }).kind, 'fill');
  assert.equal(reviewedFillDecision(clean('William Ch. Seyers'), { decision: 'resolved', middle: 'Robert', rule: 'reviewed-same-ward-record', confidence: 'high', evidence }).reason, 'invalid-decision');
  assert.equal(reviewedFillDecision(clean('William Charles Seyers'), { decision: 'resolved', middle: 'Charles', rule: 'reviewed-same-ward-record', confidence: 'high', evidence }).reason, 'invalid-decision');
  const refused = [
    [clean('Mrs. M. Beattie'), { decision: 'resolved', first: 'Mary', rule: 'reviewed-newspaper', confidence: 'high', citations }],   // a woman's title
    [clean('J. Smith'), { decision: 'resolved', first: 'William', rule: 'reviewed-newspaper', confidence: 'high', citations }],     // not the initial
    [clean('John Smith'), { decision: 'resolved', first: 'John', rule: 'reviewed-newspaper', confidence: 'high', citations }],      // not missing
    [clean('J. Smith'), { decision: 'resolved', first: 'John', rule: 'same-person-forename', confidence: 'high', citations }],     // not a reviewed rule
    [clean('J. Smith'), { decision: 'resolved', first: 'John', rule: 'reviewed-newspaper', confidence: 'high' }],                  // no evidence at all
    [clean('J. Smith'), { decision: 'kept', rule: 'kept-somehow', confidence: 'high' }],
  ];
  for (const [cleaned, d] of refused) {
    assert.equal(reviewedFillDecision(cleaned, /** @type {import('@civgraph/core/printed-names.mjs').ReviewDecision} */ (d)).reason, 'invalid-decision', `${cleaned.name} ${d.first}`);
  }
});

test('reviewed decisions: a forename the print left out, the initial being the second forename ("C. Patterson": Irvine Charles)', () => {
  const citations = [{ source: 'Fermanagh Herald (Irish Newspaper Archives)', date: '1964-05-16', page: 'p. 7', states: 'names the candidate Irvine Charles Patterson' }];
  const evidence = [{ sourceFile: 'x/1955.json', name: 'Chas. E. Patterson', year: 1955, ward: 'south' }];
  const ok = reviewedFillDecision(clean('C. Patterson'), { decision: 'resolved', first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-newspaper', confidence: 'high', citations });
  assert.deepEqual([ok.kind, ok.first, ok.initialIs, ok.reason], ['fill', 'Irvine', 'Charles', 'reviewed-newspaper']);
  const shown = cleanedWithFill('C. Patterson', table, { first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-newspaper' });
  assert.equal(shown.display, 'Irvine Charles Patterson');
  assert.deepEqual([shown.parts.first, shown.parts.middle], ['Irvine', 'Charles']);
  assert.deepEqual(shown.changes.at(-1), { rule: 'reviewed-newspaper', from: 'C.', to: 'Irvine Charles' });
  // A middle initial already printed stays after the written-out second forename.
  assert.equal(cleanedWithFill('C. J. Patterson', table, { first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-newspaper' }).display, 'Irvine Charles J. Patterson');
  // The fill no longer applies once the print is not an initial, or the initial disagrees.
  assert.equal(cleanedWithFill('Charles Patterson', table, { first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-newspaper' }).display, 'Charles Patterson');
  assert.equal(cleanedWithFill('D. Patterson', table, { first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-newspaper' }).display, 'D. Patterson');
  const refused = [
    { decision: 'resolved', first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-same-ward-record', confidence: 'high', evidence }, // newspaper only
    { decision: 'resolved', first: 'Irvine', initialIs: 'Charles', rule: 'reviewed-newspaper', confidence: 'high' },                  // no citation
    { decision: 'resolved', first: 'Irvine', initialIs: 'David', rule: 'reviewed-newspaper', confidence: 'high', citations },        // not the initial
    { decision: 'resolved', first: 'I.', initialIs: 'Charles', rule: 'reviewed-newspaper', confidence: 'high', citations },          // not written out
  ];
  for (const d of refused) {
    assert.equal(reviewedFillDecision(clean('C. Patterson'), /** @type {import('@civgraph/core/printed-names.mjs').ReviewDecision} */ (d)).reason, 'invalid-decision', JSON.stringify(d));
  }
  assert.equal(reviewedFillDecision(clean('Mrs. C. Patterson'), { decision: 'resolved', first: 'Irene', initialIs: 'Charlotte', rule: 'reviewed-newspaper', confidence: 'high', citations }).reason, 'invalid-decision');
});

test('the committed review decisions: each cites its evidence, never fills a woman, and agrees with the initial', () => {
  const file = JSON.parse(readFileSync(DECISIONS_FILE, 'utf8'));
  let resolved = 0;
  let kept = 0;
  for (const [sourceFile, byName] of Object.entries(file.decisions)) {
    assert.match(sourceFile, /^data\/elections-source\/data\/elections\/[a-z0-9-]+\/\d{4}(?:-\d{2}-\d{2})?\//);
    for (const [name, d] of Object.entries(/** @type {Record<string, import('@civgraph/core/printed-names.mjs').ReviewDecision>} */ (byName))) {
      assert.ok(['high', 'medium'].includes(d.confidence), `${name}: confidence`);
      assert.ok((d.evidence || []).length + (d.citations || []).length > 0, `${name}: cites nothing`);
      for (const c of d.citations || []) assert.ok(c.source && c.states, `${name}: citation`);
      const cleaned = clean(name);
      if (d.decision === 'resolved') {
        resolved += 1;
        assert.equal(reviewedFillDecision(cleaned, d).kind, 'fill', `${sourceFile}: ${name} -> ${d.first}`);
      } else {
        kept += 1;
        assert.equal(reviewedFillDecision(cleaned, d).kind, 'none', `${sourceFile}: ${name}`);
        if (cleaned.female) assert.equal(d.rule, 'kept-woman-title');
      }
    }
  }
  assert.deepEqual({ resolved, kept }, file.counts);
});

test('the bundle candidacy carries the cleaned name only where the build cleaned it', () => {
  assert.deepEqual(printedNameEntry({ candidateName: 'Wm. Scott' }, 'Wm. Scott'), {});
  const parts = { first: 'William', last: 'Scott' };
  const entry = printedNameEntry({ candidateName: 'Wm. Scott', Name_As_Printed: '*Wm. Scott', Name_Display: 'William Scott', Name_Parts: parts,
    Name_Changes: [{ rule: 'abbr-wm', from: 'Wm.', to: 'William' }] }, 'Wm. Scott');
  assert.equal(entry.displayName, 'William Scott');
  assert.equal(entry.nameAsPrinted, '*Wm. Scott');
  assert.deepEqual(entry.nameParts, parts);
  // No printed form on file: the name as typed stands for it.
  assert.equal(printedNameEntry({ Name_Display: 'William Scott' }, 'Wm. Scott').nameAsPrinted, 'Wm. Scott');
  // Unchanged: no display name, but the printed form all the same (a person's page compares it).
  assert.deepEqual(printedNameEntry({ Name_Display: 'Norman Armstrong', Name_As_Printed: 'Norman Armstrong' }, 'Norman Armstrong'), { nameAsPrinted: 'Norman Armstrong' });
});

test("one name model: the cleaned name's parts in the shape of person-name-parts (Elections phase 0)", () => {
  // Empty parts left out, honours kept apart from the suffix; nothing without a surname.
  assert.deepEqual(cleanedNameParts(clean("Wm. Jas. M'Clenahan, J.P.")), { first: 'William', middle: 'James', last: 'McClenahan', honours: 'J.P.' });
  assert.deepEqual(cleanedNameParts(clean('Mrs. J. Glasgow')), { title: 'Mrs.', first: 'J.', last: 'Glasgow' });
  assert.deepEqual(cleanedNameParts(clean('Thos. Scott, jun.')), { first: 'Thomas', last: 'Scott', suffix: 'Jnr' });
  // A peer is not split by the cleaning, and no second reader guesses at him.
  assert.deepEqual(cleanedNameParts(clean('The Earl of Belmore')), {});
  // Every key the general reader can give, the cleaning gives in the same place.
  const general = personNameParts('Major James Myles Jnr');
  const cleaned = cleanedNameParts(clean('Major James Myles, jun.'));
  for (const key of Object.keys(general)) assert.equal(typeof cleaned[/** @type {keyof typeof cleaned} */ (key)], 'string', key);
  assert.deepEqual(compactNameParts({ title: '', first: 'John', middle: '', last: 'Glasgow', suffix: '', honours: '' }), { first: 'John', last: 'Glasgow' });
  assert.deepEqual(compactNameParts({ title: 'Mr.', last: '' }), {});
  // A filled forename is in the parts as well as the display name.
  const filled = cleanedWithFill('J. Glasgow', table, { first: 'John', rule: 'same-person-forename' });
  assert.equal(filled.display, 'John Glasgow');
  assert.deepEqual(cleanedNameParts(filled), { first: 'John', last: 'Glasgow' });
});

test('the person page shows the name as printed only where it differs', () => {
  assert.equal(candidacyPrintedName({ nameAsPrinted: 'Mrs. J. Glasgow' }, 'John Glasgow'), 'Mrs. J. Glasgow');
  assert.equal(candidacyPrintedName({ nameAsPrinted: 'John Glasgow' }, 'John Glasgow'), '');
  assert.equal(candidacyPrintedName({}, 'John Glasgow'), '');
});
