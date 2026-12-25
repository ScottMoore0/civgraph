// @ts-check
/** Whether two printed labels are one party: for reading what a citation quotes against what a record says. */
import { loadRegistry } from '@civgraph/registries/index.mjs';
import { createPartyResolver } from '@civgraph/registries/party-resolver.mjs';

const words = (/** @type {string} */ s) => s.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);

/** One label for another: the same party in the registry, or its words cut short ("Ind. U." for Independent Unionist). @returns {(a: string, b: string) => boolean} */
export function samePartyRule() {
  const parties = createPartyResolver(/** @type {Parameters<typeof createPartyResolver>[0]} */ (loadRegistry('parties')));
  return (a, b) => {
    const [x, y] = [words(a), words(b)];
    return parties.resolve(a).id === parties.resolve(b).id || (x.length === y.length && x.every((w, i) => (y[i] ?? '').startsWith(w)));
  };
}
