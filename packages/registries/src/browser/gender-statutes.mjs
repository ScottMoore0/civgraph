// The browser's slice of data/facts/gender-rules.json (statutes) (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated gender-statutes.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild and TypeScript read it).
import genderStatutes from './gender-statutes.data.mjs';

export default genderStatutes;
