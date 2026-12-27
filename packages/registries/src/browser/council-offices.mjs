// The browser's slice of the council offices in data/offices (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated council-offices.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild and TypeScript read it).
import councilOffices from './council-offices.data.mjs';

export default councilOffices;
