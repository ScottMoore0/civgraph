// The browser's slice of data/registries/election-bodies.json: every body's short name (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated body-short-labels.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild incl. Cloudflare's wrangler 3.114, and TypeScript read it).
import bodyShortLabels from './body-short-labels.data.mjs';

export default bodyShortLabels;
