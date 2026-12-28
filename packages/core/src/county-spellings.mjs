/**
 * The other spellings a county's maps have used, so that a search by one finds the areas named by
 * another. County Laois is Leix on the Republic's council maps up to 1957, Laoighis on those from
 * 1965 and on the county maps (Phelim Birch's spelling, owner, 26 Dec 2026), and Laois today.
 */
const SPELLINGS = [['laois', 'laoighis', 'leix']];
const OF = new Map(SPELLINGS.flatMap((group) => group.map((word) => /** @type {[string, string[]]} */ ([word, group]))));
const ANY = new RegExp(`\\b(?:${[...OF.keys()].join('|')})\\b`);

/**
 * The text a name is searched in: the name in lower case and, where it holds such a county, the
 * name again in each other spelling, a line each.
 * @param {unknown} name
 * @returns {string}
 */
export function searchableName(name) {
  const text = String(name ?? '').toLowerCase();
  const word = ANY.exec(text)?.[0];
  if (!word) return text;
  const others = /** @type {string[]} */ (OF.get(word)).filter((w) => w !== word);
  return [text, ...others.map((other) => text.replace(ANY, other))].join('\n');
}
