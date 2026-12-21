// /maps/elections and the other sections' short addresses (site/_redirects) each open the section
// they name (owner, 21 Dec 2026: Phelim Birch's question C-O86).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from '@civgraph/registries/index.mjs';
import catalogueKinds from '@civgraph/registries/browser/catalogue-kinds.mjs';
import { matchRedirect, parseRedirects } from '../../scripts/lib/pages-redirects.mjs';

test('every section of the Maps page has a short address, by the name on its tab', () => {
  const rules = parseRedirects(readFileSync(path.join(REPO_ROOT, 'site/_redirects'), 'utf8'));
  /** @type {[string, string][]} the address's last part, the section's id */
  const wanted = [...catalogueKinds.sections.map(([id, , label]) => /** @type {[string, string]} */ ([String(label).toLowerCase(), String(id)])), ['elections', 'elections']];
  for (const [name, section] of wanted) {
    for (const from of [`/maps/${name}`, `/maps/${name}/`]) {
      const hit = matchRedirect(rules, from);
      assert.ok(hit, `${from} has no redirect`);
      assert.equal(hit.location, `/maps/#cat=${section}`, from);
      assert.equal(hit.status, 302, from);
    }
  }
});
