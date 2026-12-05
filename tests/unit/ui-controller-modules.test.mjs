// The UI controller's method modules (packages/map/src/ui/*, refactor R8a, 5 Dec 2026) and installMethods.
//
// packages/map/src/ui-controller.js keeps the state and start-up of UIController; its other methods are written
// in classes under packages/map/src/ui/ and installed on UIController.prototype (as the map app's are, held by
// map-app-modules.test.mjs). These tests hold that wiring: every method class is installed, no method is
// defined twice, a method class declares no constructor or field (installMethods copies only the prototype),
// and each method module's methods type `this` as the whole controller.
//
//   node --test <this file>   (also run by npm run test:unit)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { UI_CONTROLLER_ENTRY, uiControllerSourceFiles } from '../../scripts/lib/map-app-source.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(import.meta.url);
const espree = require('espree');

/** @param {string} file */
function parse(file) {
  return espree.parse(readFileSync(path.join(ROOT, file), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
}

test('every method class under packages/map/src/ui is installed on UIController, and no method is defined twice', () => {
  const files = uiControllerSourceFiles(ROOT);
  assert.equal(files[0], UI_CONTROLLER_ENTRY);
  const ui = parse(UI_CONTROLLER_ENTRY);
  const uiClass = ui.body.find((n) => n.type === 'ClassDeclaration' && n.id.name === 'UIController');
  assert.ok(uiClass, 'ui-controller.js declares UIController');
  const install = ui.body.find((n) => n.type === 'ExpressionStatement' && n.expression.callee?.name === 'installMethods');
  assert.ok(install, 'ui-controller.js calls installMethods');
  assert.equal(install.expression.arguments[0].name, 'UIController');
  const installed = install.expression.arguments[1].elements.map((e) => e.name);

  // The class's own members: its accessors, constructor, field and the methods it keeps.
  const seen = new Map(uiClass.body.body.map((m) => [m.key.name, 'UIController']));
  const exported = [];
  for (const file of files.slice(1)) {
    for (const node of parse(file).body) {
      const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : null;
      if (decl?.type !== 'ClassDeclaration' || !/Methods$/.test(decl.id.name)) continue;
      exported.push(decl.id.name);
      for (const member of decl.body.body) {
        assert.equal(member.type, 'MethodDefinition', `${decl.id.name} declares a field (${member.key?.name}): installMethods copies only methods`);
        assert.equal(member.kind, 'method', `${decl.id.name}.${member.key.name} is a ${member.kind}: keep accessors and the constructor in UIController`);
        const name = member.key.name;
        assert.ok(!seen.has(name), `${name} is defined in ${seen.get(name)} and ${decl.id.name}`);
        seen.set(name, decl.id.name);
      }
    }
  }
  assert.deepEqual([...installed].sort(), [...exported].sort());
  // The class had 296 members when it was split; this changes only when a method is added or removed.
  assert.ok(seen.size >= 290, `expected the controller's members, found ${seen.size}`);
});

test('each method of a method module types `this` as the whole controller', () => {
  for (const file of uiControllerSourceFiles(ROOT).slice(1)) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    const ast = espree.parse(text, { ecmaVersion: 'latest', sourceType: 'module', comment: true, range: true });
    const docs = ast.comments.filter((c) => c.type === 'Block' && c.value.startsWith('*'));
    for (const node of ast.body) {
      const decl = node.type === 'ExportNamedDeclaration' ? node.declaration : null;
      if (decl?.type !== 'ClassDeclaration') continue;
      let previousEnd = decl.body.range[0];
      for (const member of decl.body.body) {
        const lead = docs.filter((c) => c.range[0] >= previousEnd && c.range[1] <= member.range[0]);
        assert.ok(lead.some((c) => /@this \{UIControllerThis\}/.test(c.value)), `${file}: ${member.key.name} has no @this {UIControllerThis}`);
        previousEnd = member.range[1];
      }
    }
  }
});
