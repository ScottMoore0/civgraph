/** What Windows-1252 has at 0x80 to 0x9f: its dashes, quotation marks and euro. Node's own decoder of that name leaves them as control characters. */
const C1 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';

/**
 * A saved page's text: UTF-8 where the bytes are, else Windows-1252, as the Assembly's archive pages
 * are (they say iso-8859-1, which browsers read as Windows-1252).
 * @param {Uint8Array} bytes @returns {string}
 */
export function decodePage(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {
    return Buffer.from(bytes).toString('latin1').replace(/[\u0080-\u009f]/g, (c) => C1.charAt(c.charCodeAt(0) - 0x80));
  }
}
