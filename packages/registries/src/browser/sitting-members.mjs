// The browser's slice of data/registries/election-context.json (sittingMembers) (generated: node packages/registries/src/browser/build.mjs).
// Readers import this module, not the JSON. It re-exports the generated sitting-members.data.mjs (plain ES, no
// JSON import attribute, so Node, every esbuild and TypeScript read it).
import sittingMembers from './sitting-members.data.mjs';

export default sittingMembers;
