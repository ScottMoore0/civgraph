// The browser's slice of data/registries/election-context.json (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated election-context.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild and TypeScript read it).
import electionContext from './election-context.data.mjs';

export default electionContext;
