/**
 * The value a design token holds in packages/ui/assets/tokens.css, for the checks that pin a colour:
 * they name the token and the colour it shows, not the raw variable between the two.
 */

/**
 * @param {string} css   the tokens file's text
 * @param {string} name  the token, with its dashes ("--map-seat-ring")
 * @returns {string | null}  its value with every var() followed, lower case; null when not declared
 */
export function tokenValue(css, name) {
  const seen = new Set();
  let token = name;
  for (;;) {
    if (seen.has(token)) return null;
    seen.add(token);
    const at = css.indexOf(`${token}:`);
    if (at < 0) return null;
    const value = css.slice(at + token.length + 1, css.indexOf(';', at)).trim();
    const next = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value)?.[1];
    if (!next) return value.toLowerCase();
    token = next;
  }
}
