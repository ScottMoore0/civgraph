// Every file under functions/ is a route entry and nothing else (PKG-8; refactor R2, 4 Dec 2026): the
// handler code lives in packages/api (src/handlers/, src/pages/, src/v1/), in the strict api package
// project. A route file may only import from a @civgraph package, re-export from one, and bind an
// export to an imported handler, to an imported factory called with literal arguments
// (browsePageHandler('persons')), or to a literal list of strings (ROUTE_PATTERNS, which
// scripts/check/rules/routes-manifest.mjs reads). No function bodies, no relative imports, no helper
// modules: functions/_middleware.js is the one underscore file, and it is a route entry too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { REPO_ROOT } from '@civgraph/config/node';

const FUNCTIONS = path.join(REPO_ROOT, 'functions');

/** @param {string} dir @returns {string[]} every .js file under dir */
function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return jsFiles(full);
    return e.name.endsWith('.js') ? [full] : [];
  });
}

const fromPackage = (/** @type {ts.Expression | undefined} */ spec) => Boolean(spec && ts.isStringLiteral(spec) && spec.text.startsWith('@civgraph/'));
const literal = (/** @type {ts.Expression} */ e) => ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e) || ts.isNumericLiteral(e);

/**
 * What in a route file's source is more than a route entry (empty when it is only that).
 * @param {string} source
 * @returns {string[]}
 */
export function routeFileProblems(source) {
  const sf = ts.createSourceFile('route.js', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {Set<string>} */
  const imported = new Set();
  /** @type {string[]} */
  const problems = [];
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st)) {
      if (!fromPackage(st.moduleSpecifier)) { problems.push(`import not from a @civgraph package: ${st.getText()}`); continue; }
      const names = st.importClause?.namedBindings;
      if (st.importClause?.name) imported.add(st.importClause.name.text);
      if (names && ts.isNamedImports(names)) for (const el of names.elements) imported.add(el.name.text);
      continue;
    }
    if (ts.isExportDeclaration(st)) {
      if (!fromPackage(st.moduleSpecifier)) problems.push(`export not from a @civgraph package: ${st.getText()}`);
      continue;
    }
    if (ts.isVariableStatement(st) && st.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
      && (st.declarationList.flags & ts.NodeFlags.Const)) {
      for (const d of st.declarationList.declarations) {
        const init = d.initializer;
        const name = d.name.getText();
        const ok = init && (
          (ts.isIdentifier(init) && imported.has(init.text))
          || (ts.isCallExpression(init) && ts.isIdentifier(init.expression) && imported.has(init.expression.text) && init.arguments.every(literal))
          || (name === 'ROUTE_PATTERNS' && ts.isArrayLiteralExpression(init) && init.elements.every(literal)));
        if (!ok) problems.push(`export const ${name} is not an imported handler, a factory call or ROUTE_PATTERNS`);
      }
      continue;
    }
    problems.push(`code: ${st.getText().split('\n')[0]}`);
  }
  return problems;
}

test('a route file: the shapes it may take, and what it may not hold', () => {
  assert.deepEqual(routeFileProblems("// x\nexport { onRequestGet } from '@civgraph/api/handlers/data-maps.js';\n"), []);
  assert.deepEqual(routeFileProblems("import { serveQub } from '@civgraph/api/handlers/qub/page.js';\nexport const onRequestGet = serveQub;\n"), []);
  assert.deepEqual(routeFileProblems("import { browsePageHandler } from '@civgraph/api/pages/browse-page.js';\nexport const onRequestGet = browsePageHandler('maps');\n"), []);
  assert.deepEqual(routeFileProblems("export { onRequestGet } from '@civgraph/api/x.js';\nexport const ROUTE_PATTERNS = ['/a/*', '/b.json'];\n"), []);
  assert.equal(routeFileProblems('export async function onRequestGet(context) { return context.next(); }\n').length, 1);
  assert.equal(routeFileProblems("import { serve } from '@civgraph/api/x.js';\nexport const onRequestGet = (context) => serve(context, 1);\n").length, 1);
  assert.equal(routeFileProblems("import { helper } from '../_helper.js';\nexport const onRequestGet = helper;\n").length, 2, 'a relative import, and a binding to what it imports');
  assert.equal(routeFileProblems("export const onRequestGet = notImported;\n").length, 1);
  assert.equal(routeFileProblems("import { f } from '@civgraph/api/x.js';\nexport const onRequestGet = f(SOME_CONST);\n").length, 1);
  assert.equal(routeFileProblems("const VERSION = 'v1';\nexport { onRequest } from '@civgraph/api/x.js';\n").length, 1);
});

test('every file under functions/ is a route entry; the handler code is in packages/api', () => {
  const files = jsFiles(FUNCTIONS);
  assert.ok(files.length > 60, `found ${files.length} route files`);
  /** @type {string[]} */
  const bad = [];
  for (const file of files) {
    const rel = path.relative(REPO_ROOT, file).split(path.sep).join('/');
    for (const p of routeFileProblems(readFileSync(file, 'utf8'))) bad.push(`${rel}: ${p}`);
  }
  assert.deepEqual(bad, [], 'move the code into packages/api and re-export it (functions/README.md)');
});

test('functions/ holds no helper module: _middleware.js is its one underscore file', () => {
  const helpers = jsFiles(FUNCTIONS).map((f) => path.relative(FUNCTIONS, f).split(path.sep).join('/'))
    .filter((rel) => path.posix.basename(rel).startsWith('_'));
  assert.deepEqual(helpers, ['_middleware.js']);
});
