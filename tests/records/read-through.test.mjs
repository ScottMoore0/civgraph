// Reading the new records database through once before stable order and the checksums
// (packages/loader/src/read-through.mjs): only when it fits in free memory, and never a change to
// the file that is built.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { createDatabase, tableChecksums, TableWriter, transaction } from '@civgraph/loader/db.mjs';
import { REPO_ROOT } from '@civgraph/loader/paths.mjs';
import { readThrough, SPARE_BYTES } from '@civgraph/loader/read-through.mjs';
import { stabiliseOrder } from '@civgraph/loader/stable-order.mjs';
import { HASHED_TABLES } from '@civgraph/schema';

const TMP = path.join(REPO_ROOT, 'tmp', 'records', 'test-read-through');
test.before(() => { rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); });
test.after(() => rmSync(TMP, { recursive: true, force: true }));

/** A small build in the order of records:build's last steps. `before` runs ahead of each step that goes over the file. */
function build(file, slugs, seed, before = () => {}) {
  const db = createDatabase(file);
  transaction(db, () => {
    const w = new TableWriter(db, 'person_cards');
    slugs.forEach((slug, ord) => w.add({ slug, ord, card: JSON.stringify({ slug, text: slug.repeat(40) }) }));
  });
  if (seed) { before(file); stabiliseOrder(db, seed); }
  before(file);
  const sums = tableChecksums(db, HASHED_TABLES);
  transaction(db, () => db.prepare('INSERT OR REPLACE INTO dataset (key, value) VALUES (?, ?)').run('table_checksums', JSON.stringify(sums)));
  db.close();
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

test('the database built is the same byte for byte with and without', () => {
  const slugs = Array.from({ length: 3000 }, (_, i) => `person-${String(i).padStart(5, '0')}`);
  const seed = path.join(TMP, 'seed.sqlite');
  build(seed, slugs);
  const next = [...slugs.slice(0, 700), 'new-one', ...slugs.slice(700).reverse()];
  const reads = [];
  const without = build(path.join(TMP, 'without.sqlite'), next, seed);
  const withIt = build(path.join(TMP, 'with.sqlite'), next, seed, (file) => reads.push(readThrough(file, { free: Infinity })));
  assert.equal(withIt, without);
  assert.equal(reads.length, 2);
  for (const r of reads) assert.ok(r.read > 500_000 && r.read === r.size && r.why === '', JSON.stringify(r));
});

test('a file is read only when 2 GB would still be free', () => {
  const file = path.join(TMP, 'seed.sqlite');
  const { size } = statSync(file);
  assert.equal(SPARE_BYTES, 2 * 1024 ** 3);
  assert.deepEqual(readThrough(file, { free: size + SPARE_BYTES }), { size, read: size, why: '' });
  const refused = readThrough(file, { free: size + SPARE_BYTES - 1 });
  assert.equal(refused.read, 0);
  assert.match(refused.why, /does not fit in 20\d\d MB of free memory with 2048 MB to spare/);
});

test('a file that cannot be read is reported, not thrown', () => {
  const r = readThrough(path.join(TMP, 'none.sqlite'), { free: Infinity });
  assert.equal(r.read, 0);
  assert.match(r.why, /ENOENT/);
});
