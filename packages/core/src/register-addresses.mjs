/**
 * The postal addresses of payers and donors, taken out of register-of-interests entries (owner,
 * 29 Nov 2026: personal data that adds nothing; the rest of the entry stays). The registers print
 * them in two ways, and both go:
 *
 *   1. as a field: "Payer Public Address:", "Donor Public Address:", "Public Address:" (the
 *      Commons' donor blocks), "Address of donor:" and a sentence that starts "Address:". The
 *      field goes whole, label and value; its value runs to the next field the registers print
 *      after it (FOLLOWING_FIELDS), or to the end of the text.
 *   2. in the text of an entry about money or gifts received (earnings, employment, directorships,
 *      donations, gifts, visits, hospitality, sponsorship: PAYER_CATEGORIES), after the payer's
 *      name: "Payments from YouGov, 50 Featherstone Street, London EC1Y 8RT, for surveys". The
 *      street address goes: from the comma before the last part of the clause that starts with a
 *      number (a house, unit or floor number, up to four parts before the postcode) to the UK
 *      postcode that ends it; with no such part, the postcode alone.
 *
 * A land-and-property or shareholding entry's address is the member's own declared interest, not
 * a payer's, and stays (its category does not match PAYER_CATEGORIES).
 *
 * Pure, no imports: the Browse build, the records loader, the graph build, the server-rendered
 * register page (packages/ui) and Browse's client page (served at /pkg/core/src/) all use it.
 */

/** The fields whose value is a payer's or donor's address. */
const ADDRESS_FIELD = /(?:Payer Public Address|Donor Public Address|Public Address|Address of donor|(?<=^|[.;]\s{0,3})Address):\s*/gi;

/**
 * The fields the registers print after an address field: its value ends where one of these begins
 * (at a word start, case-insensitively). A field's label may run on before its colon ("Amount of
 * donation or nature and value if donation in kind:", "Estimate of the probable value (or amount
 * of any donation):"); the one-word labels (SHORT_FOLLOWING_FIELDS) must be followed by the colon.
 */
export const FOLLOWING_FIELDS = Object.freeze([
  'Estimate of the probable value', 'Amount of donation', 'Donor Status', 'Donor Company', 'Donor Name',
  'Payment Type', 'Payment Description', 'Published Date', 'Registration Date', 'Received Date', 'Accepted Date',
  'Is Private Individual', 'Is Sole Beneficiary', 'Date received', 'Dates received', 'Date accepted',
  'Purpose of visit', 'Date of visit', 'Dates of visit', 'Destination of visit', 'Name of donor', 'Who paid',
  'Additional information', 'Role, work or services', 'Regularity Of Payment', 'Monetary Value', 'Payer Name',
]);
export const SHORT_FOLLOWING_FIELDS = Object.freeze(['Name', 'Value', 'Hours', 'Destination']);

const escapeRe = (/** @type {string} */ l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const FOLLOWING = new RegExp(
  `(?:^|\\s)(?:(?:${FOLLOWING_FIELDS.map(escapeRe).join('|')})\\b[^:.;]{0,80}|(?:${SHORT_FOLLOWING_FIELDS.map(escapeRe).join('|')})\\s*):`,
  'i',
);

/** The categories whose entries name a payer or donor in their text. */
export const PAYER_CATEGORIES = /employ|earning|remunerat|directorship|donation|gift|benefit|hospitality|visit|sponsor|support|payment/i;
/** The categories whose addresses are the member's own interests (land, property, shares): kept. */
const OWN_INTEREST_CATEGORIES = /land|property|shareholding/i;

/** A UK postcode (upper case, as printed). */
const POSTCODE = '[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}';
/** A part of a clause between commas: no full stop, semicolon, colon or bracket. */
const PART = '[^,.;:()]{1,60}';
/**
 * A street address in running text: a comma, a part that starts with a number, up to four more
 * parts, and the postcode (in the last part, or the part itself).
 */
const STREET_ADDRESS = new RegExp(`,\\s*\\d[^,.;:()]{0,59}(?:,${PART}){0,4}?[, ]\\s*${POSTCODE}\\b`, 'g');
/** A postcode alone, with the comma or space before it. */
const BARE_POSTCODE = new RegExp(`,?\\s+${POSTCODE}\\b(?=[^A-Za-z0-9]|$)`, 'g');

/**
 * The address fields taken out of a text (label and value).
 * @param {string} text
 */
function withoutAddressFields(text) {
  let out = '';
  let from = 0;
  ADDRESS_FIELD.lastIndex = 0;
  for (let m = ADDRESS_FIELD.exec(text); m; m = ADDRESS_FIELD.exec(text)) {
    if (m.index < from) continue;
    const valueStart = m.index + m[0].length;
    const next = FOLLOWING.exec(text.slice(valueStart));
    const end = next ? valueStart + next.index : text.length;
    out += text.slice(from, m.index);
    from = end;
    ADDRESS_FIELD.lastIndex = end;
  }
  return out + text.slice(from);
}

/**
 * A register entry's text without the postal addresses of its payers and donors.
 * @param {unknown} text      an interest's text (or its summary, or the entry's description)
 * @param {unknown} [category]  the interest's category: the running-text rule applies to the
 *   categories of PAYER_CATEGORIES (not land, property or shareholdings); without a category it
 *   applies unless the text itself is about land, property or shares
 * @returns {string}
 */
export function withoutPayerAddresses(text, category) {
  const source = typeof text === 'string' ? text : text == null ? '' : String(text);
  if (!source) return source;
  let out = withoutAddressFields(source);
  const cat = typeof category === 'string' ? category : '';
  const payerText = cat ? PAYER_CATEGORIES.test(cat) && !OWN_INTEREST_CATEGORIES.test(cat) : !OWN_INTEREST_CATEGORIES.test(source);
  if (payerText) out = out.replace(STREET_ADDRESS, '').replace(BARE_POSTCODE, '');
  return out === source ? source : out.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,;])/g, '$1').trim();
}

/**
 * @typedef {{ category?: unknown, interestText?: unknown, interestSummary?: unknown, [key: string]: unknown }} RegisterInterestText
 * @typedef {{ description?: unknown, interestSummary?: unknown, interests?: unknown, [key: string]: unknown }} RegisterEntryText
 */

/**
 * Whether an interest has anything to show: a nil return, or text left once the addresses are out.
 * One whose only text was a donor's address has nothing, and would be a heading over an empty space.
 * @param {{ category?: unknown, interestText?: unknown, interestSummary?: unknown, isNone?: unknown }} interest
 * @returns {boolean}
 */
export function interestHasContent(interest) {
  return Boolean(interest.isNone || withoutPayerAddresses(interest.interestText || interest.interestSummary || '', interest.category).trim());
}

/**
 * A register entry (its card or its full record) with every text cleared of payers' and donors'
 * addresses: the entry's description and summary, and each interest's text and summary. A summary
 * of several categories ("Employment and earnings: … / Land and property: …") is cleared part by
 * part. Returns a new object; the input is not changed.
 * @template {RegisterEntryText} T
 * @param {T} entry
 * @returns {T}
 */
export function registerEntryWithoutAddresses(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  /** @type {Record<string, unknown>} */
  const out = { ...entry };
  for (const key of ['description', 'interestSummary']) {
    if (typeof out[key] === 'string') out[key] = summaryWithoutAddresses(/** @type {string} */ (out[key]));
  }
  if (Array.isArray(entry.interests)) {
    out['interests'] = entry.interests.map((/** @type {unknown} */ i) => {
      if (!i || typeof i !== 'object') return i;
      const interest = /** @type {RegisterInterestText} */ (i);
      const next = { ...interest };
      if (typeof interest.interestText === 'string') next.interestText = withoutPayerAddresses(interest.interestText, interest.category);
      if (typeof interest.interestSummary === 'string') next.interestSummary = withoutPayerAddresses(interest.interestSummary, interest.category);
      return next;
    });
  }
  return /** @type {T} */ (out);
}

/**
 * An entry summary: parts joined by " / ", each "<category>: <text>" (the Browse build's
 * summary), cleared part by part with its own category; a summary of another shape is cleared
 * as one text.
 * @param {string} summary
 */
function summaryWithoutAddresses(summary) {
  const parts = summary.split(' / ');
  return parts.map((part) => {
    const m = /^([^:]{3,120}?): (.*)$/s.exec(part);
    const category = m?.[1] ?? '';
    // "<category>: <text>" when the words before the colon name a category; else one text.
    const isCategory = PAYER_CATEGORIES.test(category) || OWN_INTEREST_CATEGORIES.test(category);
    return m && isCategory ? `${category}: ${withoutPayerAddresses(m[2] ?? '', category)}` : withoutPayerAddresses(part);
  }).join(' / ');
}
