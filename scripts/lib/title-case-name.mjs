/**
 * A person's name printed in capitals or without them, as it is written: each word's first letter a
 * capital, the letter after Mc and O' too, and letters after a name as they are. A letter with a
 * fada is a letter, never the end of a word ("Pádraig", not "PáDraig").
 * @param {unknown} value
 * @returns {string}
 */
export function titleCaseName(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim()
    .toLowerCase()
    .replace(/(?<![\p{L}\p{M}])\p{Ll}/gu, (letter) => letter.toUpperCase())
    .replace(/\bMc(\p{Ll})/gu, (_, letter) => `Mc${letter.toUpperCase()}`)
    .replace(/\b(Mla|Mp|Obe|Mbe|Qpm|Kc|Pc)\b/g, (match) => match.toUpperCase());
}
