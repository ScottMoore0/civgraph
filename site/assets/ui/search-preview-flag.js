// The browser is served packages/ui/assets/search-preview-flag.js at this path (packages/served.json;
// the dist build and the dev servers map it, so this file is never served). It stays so that Node and
// tsc resolve the served-URL imports of browse/ and apps/elections/ to the same module.
// Do not edit: edit packages/ui/assets/search-preview-flag.js.
export * from '../../../packages/ui/assets/search-preview-flag.js';
