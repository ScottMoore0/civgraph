// The browser's slice of data/database/nai-links.json (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated nai-links.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild and TypeScript read it).
import naiLinks from './nai-links.data.mjs';

export default naiLinks;
