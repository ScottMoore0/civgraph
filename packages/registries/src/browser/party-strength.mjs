// The browser's slice of data/elections/parties/party-strength.json (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated party-strength.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild and TypeScript read it).
import partyStrength from './party-strength.data.mjs';

export default partyStrength;
