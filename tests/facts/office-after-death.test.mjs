// Two men of one name joined by mistake show themselves when one is reported dead and the other takes office later
// (Robert Ball of Drogheda: the alderman was dead by 10 January 1776, the sheriff was elected in 1831). So nobody,
// joined or not, may hold an office after a death that one of his own terms reports.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

/** @typedef {{ personId: string, officeId: string, start?: string | null, startBy?: string | null, stillInPostOn?: string | null, end?: string | null, ended?: string | null, note?: string | null }} Term */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The days of death a term gives, as far as they are printed: 1776, 1776-01 or 1776-01-10. @param {Term} t */
function deaths(t) {
  const out = [...(t.note || '').matchAll(/Reported dead: (?:(?:(\d{1,2}) )?([A-Z][a-z]+) )?(\d{4})/g)].map(([, day, month, year]) => {
    const m = MONTHS.findIndex((x) => month && x.startsWith(month.slice(0, 3))) + 1;
    return [year, m && String(m).padStart(2, '0'), day && day.padStart(2, '0')].filter(Boolean).join('-');
  });
  if (t.ended === 'died' && t.end) out.push(t.end);
  return out;
}

/** The terms that begin, or are seen to go on, after the holder's death. @param {Term[]} terms @param {Map<string, string>} keep dropped number -> kept number */
function afterDeath(terms, keep) {
  /** @type {Map<string, Term[]>} */
  const by = new Map();
  for (const t of terms) {
    let id = String(t.personId);
    for (let hops = 0; keep.has(id) && hops < 12; hops++) id = /** @type {string} */ (keep.get(id));
    const own = by.get(id);
    if (own) own.push(t); else by.set(id, [t]);
  }
  const found = [];
  for (const [id, own] of by) {
    const dead = own.flatMap(deaths).sort()[0];
    if (!dead) continue;
    for (const t of own) for (const day of [t.start || t.startBy, t.stillInPostOn]) {
      const n = Math.min(String(day || '').length, dead.length);   // a year against a day says nothing within the year
      if (day && String(day).slice(0, n) > dead.slice(0, n)) { found.push(`${id}: reported dead ${dead}, but ${t.officeId} ${day}`); break; }
    }
  }
  return found;
}

/** @param {string} f */
function confirmed(f) {
  /** @type {Map<string, string>} */
  const keep = new Map();
  for (const row of readFileSync(f, 'utf8').split(/\r?\n/).slice(1)) { const [k, drop] = row.split(',', 2); if (drop) keep.set(drop, k); }
  return keep;
}

test('nobody holds an office after his reported death', () => {
  const dir = 'data/offices/tenures/';
  /** @type {Term[]} */
  const terms = readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => JSON.parse(readFileSync(dir + f, 'utf8')).tenures || []);
  assert.ok(terms.filter((t) => deaths(t).length).length > 600, 'the reports of death are read');
  assert.deepEqual(afterDeath(terms, confirmed('data/elections/persons/person_id_confirmed_merges.csv')), []);
});

test('a wrong join is caught, and a year alone is not taken for a contradiction', () => {
  const alderman = { personId: '1', officeId: 'alderman', start: '1766-04-09', note: 'In place of: A B · Reported dead: 10 January 1776' };
  const sheriff = { personId: '2', officeId: 'sheriff', startBy: '1831' };
  assert.deepEqual(afterDeath([alderman, sheriff], new Map()), []);
  assert.deepEqual(afterDeath([alderman, sheriff], new Map([['2', '1']])), ['1: reported dead 1776-01-10, but sheriff 1831']);
  assert.deepEqual(afterDeath([alderman, { ...sheriff, startBy: '1776' }], new Map([['2', '1']])), []);
  assert.equal(afterDeath([{ ...alderman, note: null, end: '1776-01', ended: 'died' }, { ...sheriff, startBy: '1770', stillInPostOn: '1776-02-01' }], new Map([['2', '1']])).length, 1);
});

test('the two Robert Balls of Drogheda are two men', () => {
  /** @type {Term[]} */
  const terms = JSON.parse(readFileSync('data/offices/tenures/drogheda-corporation-1649-1842.json', 'utf8')).tenures;
  const of = (/** @type {string} */ id) => terms.filter((t) => t.personId === id).map((t) => `${t.officeId.split('-')[0]} ${String(t.start || t.startBy).slice(0, 4)}`).sort();
  assert.deepEqual(of('935535'), ['alderman 1766', 'mayor 1766', 'sheriff 1760']);
  assert.deepEqual(of('935675'), ['sheriff 1831']);
  const keep = confirmed('data/elections/persons/person_id_confirmed_merges.csv');
  assert.equal(keep.get('935251'), '935535');
  assert.ok(!keep.has('935675'));
});
