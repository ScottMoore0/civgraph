/**
 * Party chips link to the party's Browse page (el-places, 14 Nov 2026). The app has no party pages
 * of its own: Browse's party pages already hold each party's history, leaders, seats and votes by
 * body, members and ballot spellings, from the same records, so a second page in the app would
 * copy them and could drift. A chip is linked to the page of the party its row is counted under
 * (the chip's data-party-id); one with no party id, to the page of the same name beside it that has
 * one, else when the parties' name list knows its label (/_api/parties?view=names, about 40 KB,
 * read once).
 *
 * partyHref and idsByName are pure; linkPartyChips touches only the chips of the view it is given.
 */
import { partyNames } from './api.js';
import { partyBrowseUrl } from './place-urls.js';
import { partyPageSlug } from '../../../pkg/core/src/party-browse-slugs.mjs';

/**
 * A party's Browse page: its record's, else the one its label names; null when neither is known.
 * @param {unknown} label @param {Record<string, string>} names @param {string | null | undefined} [partyId]
 */
export function partyHref(label, names, partyId) {
  const slug = partyPageSlug(names, label, { partyId });
  return slug ? partyBrowseUrl(slug) : null;
}

/**
 * The party each name stands for on one page, from the chips that carry a party id; a name two
 * parties are shown under is left out.
 * @param {Iterable<{ name: string, partyId: string | null | undefined }>} chips
 * @returns {Map<string, string | null>}
 */
export function idsByName(chips) {
  /** @type {Map<string, string | null>} */
  const out = new Map();
  for (const { name, partyId } of chips) if (partyId) out.set(name, out.has(name) && out.get(name) !== partyId ? null : partyId);
  return out;
}

/**
 * Wrap each party chip (.cg-party) of a view that is not already inside a link, or in the heading
 * of a fold-out (<summary>, itself a control: axe nested-interactive), in a link to its
 * party's page. Does nothing once the view is gone (`stale`).
 * @param {HTMLElement} root
 * @param {() => boolean} stale
 */
export async function linkPartyChips(root, stale) {
  if (!root.querySelector('.cg-party')) return;
  const names = await partyNames().catch(() => ({}));
  if (stale()) return;
  const chips = /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll('.cg-party'));
  const ids = idsByName([...chips].map((c) => ({ name: c.textContent, partyId: c.dataset['partyId'] })));
  for (const chip of chips) {
    // Not in a fold-out's heading: a link inside a summary is a control inside a control.
    if (chip.closest('a, summary')) continue;
    const href = partyHref(chip.textContent, names, chip.dataset['partyId'] || ids.get(chip.textContent));
    if (!href) continue;
    const a = document.createElement('a');
    a.href = href;
    a.className = 'el-party-link';
    chip.replaceWith(a);
    a.append(chip);
  }
}
