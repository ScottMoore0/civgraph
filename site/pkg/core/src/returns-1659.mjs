// The served page imports /pkg/core/src/returns-1659.mjs, which the dist build and the dev servers answer with
// packages/core/src/returns-1659.mjs (packages/served.json): this file is never served. It lets Node, the unit
// tests and tsc resolve that import to the same module. Do not edit: edit the package.
export * from '../../../../packages/core/src/returns-1659.mjs';
