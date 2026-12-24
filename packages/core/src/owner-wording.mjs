// @ts-check
/**
 * The owner's sign-off of the site's wording (owner's rule: no AI prose on the site). A notice,
 * legend note or warning written for him is a DRAFT in data/owner-wording.json until he approves
 * it; the build carries the draft so he can see it in place, and the publish refuses while any is
 * a draft, or while an approved text has changed since he approved it
 * (scripts/check/rules/owner-wording.mjs, run by scripts/publish/publish.sh and by
 * npm run check:owner-wording). Pure: the caller reads the texts. Unit test owner-wording.test.mjs.
 *
 * An item names where its text is used (`at`), each place one of:
 *   i18n:<key>                       a keyed line of data/i18n/strings/*.txt (its English)
 *   data-entry:<id>:<field>          a field of a statistic (data/database/data-entries/*.json),
 *                                    a dotted path for a nested one (cellText.Join.same)
 *   facts-text:<file>:<key>          a text of data/facts/<file>.json, which an import writes into the
 *                                    facts it loads (the Northern Ireland Yearbooks' source notes)
 *   map-reference:<map>:<label>      the note of a map's reference (data/database/maps.json),
 *                                    named by the start of its label
 *   source-text:<file>:<start>        a note of Civgraph's in a printed text the site gives in full
 *                                    (data/texts/<file>.md), named by its first words
 *   electorate-note:<id>:<field>     a field of a note in data/elections/electorate-notes.json
 * Every place of one item must hold the same text. An approved item keeps the text he approved
 * (`approved.text`) and the day (`approved.on`), from his words in chat.
 */

/**
 * @typedef {{ id: string, status: 'draft' | 'approved', at: string[], approved?: { on: string, text: string, words?: string } }} WordingItem
 * @typedef {{ schemaVersion: number, about?: string, items: WordingItem[] }} WordingRegister
 */

/**
 * Why the publish must wait: one line an item that is a draft, has changed since it was approved,
 * or cannot be found where it says it is used. None when every item is approved as it stands.
 * @param {WordingRegister} register
 * @param {(place: string) => string | null} textAt  the text at a place, or null when there is none
 * @returns {string[]}
 */
export function wordingRefusals(register, textAt) {
  /** @type {string[]} */
  const out = [];
  const ids = new Set();
  for (const item of register.items || []) {
    if (ids.has(item.id)) out.push(`${item.id}: listed twice`);
    ids.add(item.id);
    if (!item.at?.length) { out.push(`${item.id}: used nowhere (at is empty)`); continue; }
    const texts = item.at.map((place) => ({ place, text: textAt(place) }));
    const missing = texts.filter((t) => t.text === null);
    for (const t of missing) out.push(`${item.id}: no text at ${t.place}`);
    if (missing.length) continue;
    const distinct = [...new Set(texts.map((t) => t.text))];
    if (distinct.length > 1) { out.push(`${item.id}: its places hold ${distinct.length} different texts`); continue; }
    const text = /** @type {string} */ (distinct[0]);
    if (item.status !== 'approved') out.push(`${item.id}: a draft the owner has not approved: "${text}"`);
    else if (!item.approved || item.approved.text !== text) out.push(`${item.id}: changed since the owner approved it`);
  }
  return out;
}

/**
 * The drafts as the owner reads them: each item's id, places and current text.
 * @param {WordingRegister} register
 * @param {(place: string) => string | null} textAt
 * @returns {Array<{ id: string, status: string, at: string[], text: string | null }>}
 */
export function wordingList(register, textAt) {
  return (register.items || []).map((item) => ({ id: item.id, status: item.status, at: item.at, text: item.at?.length ? textAt(/** @type {string} */ (item.at[0])) : null }));
}
