/**
 * The cleaned name of a candidate whose name came to us as a printer set it: the pre-1973
 * Northern Ireland council returns ("Wm. Jas. M'Clenahan", "Lieut.-Col. Fitzgerald, J.P.").
 *
 * Two layers (owner approval of 28 Nov 2026; decision O5, the name as printed keeps its titles,
 * the cleaned name is split into title, first, middle and last):
 *  1. cleanPrintedName(): the printer's conventions, by rule, from a table
 *     (data/elections/ni-local/name-abbreviations.json): standard contractions of forenames
 *     ("Wm." William), the turned comma ("M'Kittrick" McKittrick), titles, honours and the
 *     generational suffix apart. An abbreviation with more than one reading ("Ed.") is held,
 *     never expanded by rule.
 *  2. decideForenameFill(): an initial-only or surname-only candidacy takes the forename the same
 *     person's other candidacies write out, under strict rules (same council and ward or division,
 *     within fifteen years, one forename only, no rival of the surname there), with the
 *     contests that supplied it as evidence.
 *     A case it holds for review may be settled by a reviewed decision with its citations
 *     (reviewedFillDecision(), data/elections/ni-local/name-review-decisions.json).
 *
 * Pure: the table and the rows are passed in. Neither layer touches the name as printed, nor the
 * name the person ids are keyed on: the result is a separate display name and its parts.
 *
 * The parts a candidacy carries (its nameParts) are this module's for these councils, in the one
 * shape of packages/core/src/person-name-parts.mjs (cleanedNameParts): the general reader,
 * personNameParts(), is not run over them a second time.
 */
import { compactNameParts } from './person-name-parts.mjs';
import { generationOf, splitGenerationalSuffix } from './name-suffixes.mjs';

/**
 * @typedef {{ abbr: string, forms: string[], expansion: string, rule: string, examples?: string[] }} ForenameRule
 * @typedef {{ abbr: string, options: string[], why?: string, examples?: string[] }} AmbiguousForename
 * @typedef {{ forms: string[], title: string, shown: boolean, female?: boolean }} TitleRule
 * @typedef {{ rule: string, marks?: string[] }} NamedRule
 * @typedef {object} AbbreviationTable  data/elections/ni-local/name-abbreviations.json
 * @property {ForenameRule[]} forenames
 * @property {AmbiguousForename[]} ambiguous
 * @property {NamedRule} turnedComma
 * @property {NamedRule} replacementApostrophe
 * @property {NamedRule} capitals
 * @property {NamedRule} joinedInitials
 * @property {NamedRule} initialStop
 * @property {TitleRule[]} titles
 * @property {string[]} peerages
 * @property {string[]} honours
 * @property {string[]} particles
 *
 * @typedef {object} NameParts
 * @property {string} title    the titles, as typed ("Mrs.", "Lieut.-Col."), space-separated
 * @property {string} first
 * @property {string} middle   every forename after the first, space-separated
 * @property {string} last
 * @property {string} suffix   "Jnr" or "Snr"
 * @property {string} honours  post-nominals ("J.P., M.P."), not part of the display name
 *
 * @typedef {{ rule: string, from: string, to: string }} NameChange  one change a rule made
 * @typedef {{ token: string, options: string[] }} HeldAbbreviation  an abbreviation not expanded
 *
 * @typedef {object} CleanedName
 * @property {string} name         the name read (candidateName), unchanged
 * @property {string} display      the cleaned name to show
 * @property {NameParts} parts
 * @property {boolean} female      a woman's title (Mrs., Miss, Lady)
 * @property {boolean} parsed      false for a peerage or a name the parser could not split
 * @property {NameChange[]} changes
 * @property {HeldAbbreviation[]} held
 */

const INITIAL = /^[A-Z]\.$/;
const BARE_INITIAL = /^[A-Z]$/;
const JOINED_INITIALS = /^(?:[A-Z]\.){2,}$/;
const APOSTROPHES = /['’‘`]/g;

/**
 * The table's forms, looked up by the token as typed.
 * @param {AbbreviationTable} table
 */
function lookups(table) {
  /** @type {Map<string, ForenameRule>} */
  const forenames = new Map();
  for (const f of table.forenames) for (const form of f.forms) forenames.set(form, f);
  /** @type {Map<string, AmbiguousForename>} */
  const ambiguous = new Map();
  for (const a of table.ambiguous) ambiguous.set(a.abbr, a);
  /** @type {Array<{ words: string[], rule: TitleRule }>} */
  const titles = [];
  for (const t of table.titles) for (const form of t.forms) titles.push({ words: form.split(/\s+/), rule: t });
  titles.sort((a, b) => b.words.length - a.words.length);
  /** @type {Map<string, string>} */
  return { forenames, ambiguous, titles, honours: new Set(table.honours), particles: new Set(table.particles) };
}

/** @type {WeakMap<AbbreviationTable, ReturnType<typeof lookups>>} */
const LOOKUPS = new WeakMap();

/** @param {AbbreviationTable} table */
function lookupsFor(table) {
  let found = LOOKUPS.get(table);
  if (!found) { found = lookups(table); LOOKUPS.set(table, found); }
  return found;
}

/**
 * A name that begins with the turned comma ("M'Kittrick", "M'C.") written with Mc.
 * @param {string} word
 * @returns {string}
 */
export function turnedCommaToMc(word) {
  return word.replace(/(^|-)M['’‘`](?=[A-Z])/g, '$1Mc');
}

/**
 * A word set in capitals, in the usual case: "BICKERSTAFF" Bickerstaff, "M'COMB" M'Comb.
 * @param {string} word
 * @returns {string}
 */
function fromCapitals(word) {
  return word.toLowerCase().replace(/(^|[-'’\s])([a-z])/g, (_m, sep, ch) => sep + ch.toUpperCase())
    .replace(/^(Mc|Mac)([a-z])/, (_m, mc, ch) => mc + ch.toUpperCase());
}

/**
 * Honours and suffixes in a comma-separated tail (", J.P., M.P.", ", jun.").
 * @param {string} tail
 * @param {ReturnType<typeof lookups>} L
 * @returns {{ honours: string[], suffix: string, suffixForm: string } | null}  null: not all known
 */
function readTail(tail, L) {
  /** @type {string[]} */
  const honours = [];
  let suffix = '';
  let suffixForm = '';
  for (const item of tail.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (L.honours.has(item)) honours.push(item);
    else if (generationOf(item, { setApart: true })) { suffix = generationOf(item, { setApart: true }); suffixForm = item; }
    else return null;
  }
  return { honours, suffix, suffixForm };
}

/**
 * The cleaned name of one candidacy, by the table's rules (layer 1).
 * @param {string} name  the candidate name as typed (candidateName)
 * @param {AbbreviationTable} table
 * @returns {CleanedName}
 */
export function cleanPrintedName(name, table) {
  const L = lookupsFor(table);
  const original = String(name || '').replace(/\s+/g, ' ').trim();
  /** @type {NameChange[]} */
  const changes = [];
  /** @type {HeldAbbreviation[]} */
  const held = [];
  /** @type {NameParts} */
  const parts = { title: '', first: '', middle: '', last: '', suffix: '', honours: '' };
  const unparsed = () => ({ name: original, display: original, parts: { ...parts, title: original }, female: false, parsed: false, changes: [], held: [] });
  if (!original) return unparsed();
  // A peer is named by his title ("The Earl of Belmore"): nothing to split.
  if (table.peerages.some((p) => original.replace(/^The /, '').startsWith(`${p} `))) return unparsed();

  let text = original;
  const repaired = text.replace(/([OM])�(?=[A-Z])/g, "$1'");
  if (repaired !== text) { changes.push({ rule: table.replacementApostrophe.rule, from: text, to: repaired }); text = repaired; }

  // ", J.P., M.P." and ", jun." after the name; "(Junior)" too.
  let suffix = '';
  /** @type {string[]} */
  let honours = [];
  // "(jun.)", "(Junior)", "(Sr.)" (packages/core/src/name-suffixes.mjs)
  const paren = /\s*,?\s*(\(([^()]+)\))$/.exec(text);
  if (paren && generationOf(/** @type {string} */ (paren[2]), { setApart: true })) {
    suffix = generationOf(/** @type {string} */ (paren[2]), { setApart: true });
    changes.push({ rule: 'suffix', from: /** @type {string} */ (paren[1]), to: suffix });
    text = text.slice(0, paren.index).trim();
  }
  const comma = text.indexOf(',');
  if (comma >= 0) {
    const tail = readTail(text.slice(comma + 1), L);
    if (!tail) return unparsed();
    honours = tail.honours;
    if (tail.honours.length) changes.push({ rule: 'honours-apart', from: tail.honours.join(', '), to: '' });
    if (tail.suffix) { suffix = tail.suffix; changes.push({ rule: 'suffix', from: tail.suffixForm, to: tail.suffix }); }
    text = text.slice(0, comma).trim();
  }

  let words = text.split(' ').filter(Boolean);
  // Titles before the name, the longest form first ("Lt. Col." before "Lt.").
  /** @type {string[]} */
  const titles = [];
  /** @type {string[]} */
  const shownTitles = [];
  let female = false;
  for (let matched = true; matched && words.length > 1;) {
    matched = false;
    for (const t of L.titles) {
      if (t.words.length < words.length && t.words.every((w, i) => words[i] === w)) {
        const typed = words.slice(0, t.words.length).join(' ');
        titles.push(typed);
        if (t.rule.shown) shownTitles.push(typed);
        else changes.push({ rule: 'title-not-shown', from: typed, to: '' });
        if (t.rule.female) female = true;
        words = words.slice(t.words.length);
        matched = true;
        break;
      }
    }
  }
  // A suffix without its comma ("Patrick Murphy Jnr", "John Smith III", "the younger").
  if (!suffix && words.length > 1) {
    const g = splitGenerationalSuffix(words.join(' '));
    if (g.suffix) {
      suffix = g.suffix;
      if (g.form !== g.suffix) changes.push({ rule: 'suffix', from: g.form, to: g.suffix });
      words = g.text.split(' ').filter(Boolean);
    }
  }
  // "St. Clair" is one forename.
  /** @type {string[]} */
  const joined = [];
  for (let i = 0; i < words.length; i += 1) {
    const w = /** @type {string} */ (words[i]);
    const next = words[i + 1];
    if (w === 'St.' && next && /^[A-Z][a-z]/.test(next) && i + 1 < words.length - 1) { joined.push(`${w} ${next}`); i += 1; }
    else joined.push(w);
  }
  words = joined;
  if (!words.length) return unparsed();

  // The surname: the last word, with any particles before it ("de la Cherois").
  let cut = words.length - 1;
  while (cut > 1 && L.particles.has(/** @type {string} */ (words[cut - 1]))) cut -= 1;
  let last = words.slice(cut).join(' ');
  /** @type {string[]} */
  const givens = [];
  for (const w of words.slice(0, cut)) {
    if (JOINED_INITIALS.test(w)) {
      const spaced = w.replace(/\./g, '. ').trim().split(' ');
      changes.push({ rule: table.joinedInitials.rule, from: w, to: spaced.join(' ') });
      givens.push(...spaced);
      continue;
    }
    if (BARE_INITIAL.test(w)) {
      changes.push({ rule: table.initialStop.rule, from: w, to: `${w}.` });
      givens.push(`${w}.`);
      continue;
    }
    const rule = L.forenames.get(w);
    if (rule) {
      changes.push({ rule: rule.rule, from: w, to: rule.expansion });
      givens.push(rule.expansion);
      continue;
    }
    const ambiguous = L.ambiguous.get(w);
    if (ambiguous) held.push({ token: w, options: ambiguous.options });
    const mc = turnedCommaToMc(w);
    if (mc !== w) changes.push({ rule: table.turnedComma.rule, from: w, to: mc });
    givens.push(mc);
  }
  const mcLast = last.split(' ').map(turnedCommaToMc).join(' ');
  if (mcLast !== last) { changes.push({ rule: table.turnedComma.rule, from: last, to: mcLast }); last = mcLast; }
  if (/^[A-Z][A-Z'’-]{2,}$/.test(last)) {
    const cased = fromCapitals(last);
    changes.push({ rule: table.capitals.rule, from: last, to: cased });
    last = cased;
  }

  // A title the display leaves out ("Mr.") stays where there is no forename to show the name by.
  if (!givens.length && shownTitles.length < titles.length) {
    shownTitles.splice(0, shownTitles.length, ...titles);
    for (let i = changes.length - 1; i >= 0; i -= 1) if (changes[i]?.rule === 'title-not-shown') changes.splice(i, 1);
  }
  parts.title = titles.join(' ');
  parts.first = givens[0] || '';
  parts.middle = givens.slice(1).join(' ');
  parts.last = last;
  parts.suffix = suffix;
  parts.honours = honours.join(', ');
  return { name: original, display: displayOf(parts, shownTitles), parts, female, parsed: true, changes, held };
}

/**
 * The display name of a set of parts: the shown titles, the forenames, the surname and suffix.
 * @param {NameParts} parts
 * @param {string[]} shownTitles
 * @returns {string}
 */
function displayOf(parts, shownTitles) {
  return [...shownTitles, parts.first, parts.middle, parts.last, parts.suffix].filter(Boolean).join(' ');
}

/**
 * The shown titles of a cleaned name (every title but those the table does not show, which show
 * only where there is no forename).
 * @param {CleanedName} cleaned
 * @param {AbbreviationTable} table
 * @param {boolean} hasFirst
 * @returns {string[]}
 */
function shownTitlesOf(cleaned, table, hasFirst) {
  const hidden = new Set(table.titles.filter((t) => !t.shown).flatMap((t) => t.forms));
  /** @type {string[]} */
  const out = [];
  let rest = cleaned.parts.title;
  // Titles are typed forms separated by spaces; a multi-word form is matched whole.
  const forms = table.titles.flatMap((t) => t.forms).sort((a, b) => b.length - a.length);
  while (rest) {
    const form = forms.find((f) => rest === f || rest.startsWith(`${f} `));
    if (!form) { out.push(rest); break; }
    if (!hidden.has(form) || !hasFirst) out.push(form);
    rest = rest.slice(form.length).trim();
  }
  return out;
}

/**
 * A cleaned name's parts as a candidacy carries them (person-name-parts.mjs NameParts): empty
 * parts left out, and none at all for a name the cleaning could not split (a peer, an unknown
 * tail), rather than a second reader's guess.
 * @param {CleanedName} cleaned
 * @returns {import('./person-name-parts.mjs').NameParts}
 */
export function cleanedNameParts(cleaned) {
  return cleaned.parsed ? compactNameParts(cleaned.parts) : {};
}

/**
 * The cleaned name with its first forename replaced (layer 2's fill), its display rebuilt.
 * @param {CleanedName} cleaned
 * @param {string} first
 * @param {AbbreviationTable} table
 * @param {NameChange} change
 * @returns {CleanedName}
 */
export function withForename(cleaned, first, table, change) {
  const parts = { ...cleaned.parts, first };
  return {
    ...cleaned,
    parts,
    display: displayOf(parts, shownTitlesOf(cleaned, table, Boolean(first))),
    changes: [...cleaned.changes, change],
    held: cleaned.held.filter((h) => h.token !== cleaned.parts.first),
  };
}

/**
 * The cleaned name with a held abbreviation among its middle names written out ("William Ch.
 * Seyers" -> "William Charles Seyers"), its display rebuilt.
 * @param {CleanedName} cleaned
 * @param {string} token   the held abbreviation ("Ch.")
 * @param {string} middle  the written-out name
 * @param {AbbreviationTable} table
 * @param {NameChange} change
 * @returns {CleanedName}
 */
export function withMiddleName(cleaned, token, middle, table, change) {
  const words = cleaned.parts.middle.split(' ');
  const at = words.indexOf(token);
  if (at < 0) return cleaned;
  words[at] = middle;
  const parts = { ...cleaned.parts, middle: words.join(' ') };
  return {
    ...cleaned,
    parts,
    display: displayOf(parts, shownTitlesOf(cleaned, table, Boolean(parts.first))),
    changes: [...cleaned.changes, change],
    held: cleaned.held.filter((h) => h.token !== token),
  };
}

/**
 * The held abbreviation among a cleaned name's middle names, if there is one.
 * @param {CleanedName} cleaned
 * @returns {HeldAbbreviation | undefined}
 */
export function heldMiddle(cleaned) {
  const words = cleaned.parts.middle.split(' ');
  return cleaned.held.find((h) => h.token !== cleaned.parts.first && words.includes(h.token));
}

/**
 * A forename written out in full: not an initial, not an abbreviation with a stop.
 * @param {string} word
 * @returns {boolean}
 */
export function isWrittenOut(word) {
  return /^[A-Z][a-zà-ÿ'-]+$/.test(word) || /^St\. [A-Z][a-z]+$/.test(word);
}

/**
 * Whether a cleaned name lacks its first forename: none at all, an initial, or a held abbreviation.
 * @param {CleanedName} cleaned
 * @returns {boolean}
 */
export function forenameMissing(cleaned) {
  if (!cleaned.parsed || !cleaned.parts.last) return false;
  const first = cleaned.parts.first;
  return !first || INITIAL.test(first) || cleaned.held.some((h) => h.token === first);
}

/**
 * A surname compared across spellings of the printer: case, the turned comma, apostrophes and accents.
 * @param {string} last
 * @returns {string}
 */
export function surnameKey(last) {
  return turnedCommaToMc(String(last || '')).normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(APOSTROPHES, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * Whether a written-out forename can be the one an initial or an abbreviation stands for:
 * "J." John; "Alex." Alexander; "Fl." Felix (the abbreviation's letters in order, first letter first).
 * @param {string} short  the target's first forename ('' when there is none)
 * @param {string} full   a written-out forename
 * @returns {boolean}
 */
export function forenameConsistent(short, full) {
  if (!short) return true;
  const stem = short.replace(/\.$/, '').toLowerCase();
  const f = full.toLowerCase();
  if (!stem || f[0] !== stem[0]) return false;
  let at = 0;
  for (const ch of f) if (ch === stem[at]) at += 1;
  return at >= stem.length;
}

/**
 * The initial letters of a middle-name string ("A. Joseph" -> "AJ").
 * @param {string} middle
 * @returns {string}
 */
function middleInitials(middle) {
  return middle.split(' ').filter(Boolean).map((w) => w[0]).join('');
}

/**
 * One candidacy as layer 2 sees it.
 * @typedef {object} FillRow
 * @property {string} sourceFile
 * @property {string} name        candidateName
 * @property {string} council     the council (its aldermen's body folded in)
 * @property {string} ward        the ward or division, as filed
 * @property {string} round       the council's poll date
 * @property {number} year
 * @property {number | null} personId
 * @property {CleanedName} cleaned
 */

/**
 * @typedef {{ sourceFile: string, name: string, year: number, ward: string }} FillEvidence
 * @typedef {'fill' | 'review' | 'female' | 'none'} FillKind
 * @typedef {object} FillDecision
 * @property {FillKind} kind
 * @property {string} [first]       the forename to fill (kind 'fill')
 * @property {string} [middle]      a held middle abbreviation written out (kind 'fill', a reviewed decision)
 * @property {string} [initialIs]   the later forename the printed initial stands for, `first` being a forename
 *                                  the print left out (kind 'fill', a reviewed newspaper decision)
 * @property {string} reason        why (a rule id)
 * @property {FillEvidence[]} evidence
 */

/** The longest gap, in years, between the candidacy filled and one that supplies the forename. */
export const FILL_MAX_YEARS = 15;

/**
 * @param {FillRow} r
 * @returns {FillEvidence}
 */
const evidenceOf = (r) => ({ sourceFile: r.sourceFile, name: r.name, year: r.year, ward: r.ward });

/**
 * Layer 2: the forename the same person's other candidacies write out, or why not.
 *
 * A candidacy takes a forename only when every rule holds (the councillor rules of the person
 * registry's initials joins, 19 Nov 2026, kept): the other candidacy is the same person on the
 * person registry, of the same council and the same ward or division, within FILL_MAX_YEARS, its
 * forename consistent with the initial (or abbreviation), its middle initials and suffix agree,
 * never in the same contest or round; those candidacies write out one forename only; and no other
 * person of the surname in that ward and period writes out a forename the initial could stand
 * for. A woman's title is never filled (her record may hold a man of the surname: the J. Glasgow
 * case). Anything less is for review: better two records than a father and son made one.
 * @param {FillRow} target
 * @param {FillRow[]} pool  candidacies of the same surname (any council), the target among them or not
 * @returns {FillDecision}
 */
export function decideForenameFill(target, pool) {
  const t = target.cleaned;
  if (!forenameMissing(t)) return { kind: 'none', reason: 'forename-present', evidence: [] };
  if (t.female) return { kind: 'female', reason: 'woman-title', evidence: [] };
  const key = surnameKey(t.parts.last);
  const near = pool.filter((r) => r !== target && r.sourceFile !== target.sourceFile
    && !(r.council === target.council && r.round === target.round)
    && Math.abs(r.year - target.year) <= FILL_MAX_YEARS
    && surnameKey(r.cleaned.parts.last) === key
    && !r.cleaned.female && isWrittenOut(r.cleaned.parts.first)
    && forenameConsistent(t.parts.first, r.cleaned.parts.first));
  const samePerson = near.filter((r) => target.personId !== null && r.personId === target.personId);
  if (!samePerson.length) {
    const others = near.filter((r) => r.council === target.council && r.ward === target.ward);
    return others.length
      ? { kind: 'review', reason: 'other-record-in-ward', evidence: others.slice(0, 3).map(evidenceOf) }
      : { kind: 'none', reason: 'no-written-out-forename', evidence: [] };
  }
  const sameCouncil = samePerson.filter((r) => r.council === target.council);
  if (!sameCouncil.length) return { kind: 'review', reason: 'other-council-only', evidence: samePerson.slice(0, 3).map(evidenceOf) };
  const names = new Set(sameCouncil.map((r) => r.cleaned.parts.first));
  if (names.size > 1) return { kind: 'review', reason: 'forenames-differ', evidence: sameCouncil.slice(0, 3).map(evidenceOf) };
  const first = /** @type {string} */ ([...names][0]);
  const sameWard = sameCouncil.filter((r) => r.ward === target.ward);
  if (!sameWard.length) return { kind: 'review', reason: 'other-ward-only', evidence: sameCouncil.slice(0, 3).map(evidenceOf) };
  if (sameWard.some((r) => r.cleaned.parts.suffix !== t.parts.suffix)) return { kind: 'review', reason: 'suffix-differs', evidence: sameWard.slice(0, 3).map(evidenceOf) };
  const want = middleInitials(t.parts.middle);
  // Middle initials: where the target has them, the other candidacy has the same; where only the
  // other has them ("J. Smith" and "John A. Smith"), the fill is of the first forename alone.
  if (want && sameWard.some((r) => middleInitials(r.cleaned.parts.middle) !== want)) return { kind: 'review', reason: 'middle-differs', evidence: sameWard.slice(0, 3).map(evidenceOf) };
  const rival = near.find((r) => r.personId !== target.personId && r.council === target.council
    && r.ward === target.ward && r.cleaned.parts.first !== first);
  if (rival) return { kind: 'review', reason: 'rival-in-ward', evidence: [evidenceOf(rival)] };
  const evidence = [...sameWard].sort((a, b) => Math.abs(a.year - target.year) - Math.abs(b.year - target.year)
    || a.sourceFile.localeCompare(b.sourceFile)).slice(0, 3).map(evidenceOf);
  return { kind: 'fill', first, reason: 'same-person-forename', evidence };
}

/**
 * One cited source a reviewed decision rests on, besides the contests in its evidence: a
 * newspaper report, or the contest a written-out name came from, with what it states (paraphrased).
 * @typedef {{ source: string, date?: string, page?: string, url?: string, states: string }} ReviewCitation
 */

/**
 * A reviewed decision on a case the fills held for review
 * (data/elections/ni-local/name-review-decisions.json, 29 Nov 2026 review): the forename the
 * evidence settles ('resolved'), or the printed form kept ('kept': a woman's title, or the
 * evidence shows the printed form is all there is).
 * @typedef {object} ReviewDecision
 * @property {'resolved' | 'kept'} decision
 * @property {string} [first]          the forename (resolved only)
 * @property {string} [middle]         the written-out middle name a held abbreviation stands for (resolved only)
 * @property {string} [initialIs]      with `first`: the printed initial is this second forename, and `first` is a forename the
 *                                     print left out ("C. Patterson" is Irvine Charles Patterson); reviewed-newspaper only
 * @property {string} rule            reviewed-same-ward-record, reviewed-same-person, reviewed-newspaper, reviewed-directory,
 *                                     kept-woman-title, kept-as-printed (reviewed-directory: a printed directory of the time, the
 *                                     Belfast and Ulster Directory, lists him a member of that council in full; wave 43, 6 Dec 2026)
 * @property {'high' | 'medium'} confidence
 * @property {FillEvidence[]} [evidence] the Civgraph contests that write the forename out
 * @property {ReviewCitation[]} [citations]
 * @property {string} [note]
 */

/** The rules a reviewed decision may name, by its kind. */
export const REVIEW_RULES = Object.freeze({
  resolved: Object.freeze(['reviewed-same-ward-record', 'reviewed-same-person', 'reviewed-newspaper', 'reviewed-directory']),
  kept: Object.freeze(['kept-woman-title', 'kept-as-printed']),
});

/**
 * A reviewed decision read against the candidacy it is for: a fill (kind 'fill', the decision's
 * forename, its rule and evidence), the printed form kept (kind 'none'), or 'invalid' when the
 * decision no longer fits the name (the forename is no longer missing, the forename disagrees
 * with the initial, a woman's title would be filled, or the rule is not one of REVIEW_RULES).
 * @param {CleanedName} cleaned  the candidacy's cleaned name (layer 1)
 * @param {ReviewDecision} decision
 * @returns {FillDecision}
 */
export function reviewedFillDecision(cleaned, decision) {
  const evidence = decision.evidence || [];
  if (decision.decision === 'kept') {
    return REVIEW_RULES.kept.includes(decision.rule)
      ? { kind: 'none', reason: decision.rule, evidence }
      : { kind: 'review', reason: 'invalid-decision', evidence: [] };
  }
  const cited = evidence.length > 0 || (decision.citations || []).length > 0;
  if (decision.middle !== undefined) {
    // A held abbreviation among the middle names ("William Ch. Seyers"), its first forename present.
    const held = heldMiddle(cleaned);
    const fitsMiddle = decision.decision === 'resolved' && REVIEW_RULES.resolved.includes(decision.rule) && !decision.first
      && Boolean(held) && !cleaned.female && isWrittenOut(decision.middle) && forenameConsistent(held?.token || '', decision.middle) && cited;
    return fitsMiddle ? { kind: 'fill', middle: decision.middle, reason: decision.rule, evidence } : { kind: 'review', reason: 'invalid-decision', evidence: [] };
  }
  const first = decision.first || '';
  if (decision.initialIs !== undefined) {
    // The man went by a forename the print left out: the printed initial is his second forename.
    const fitsBefore = decision.decision === 'resolved' && decision.rule === 'reviewed-newspaper'
      && forenameMissing(cleaned) && !cleaned.female && INITIAL.test(cleaned.parts.first)
      && isWrittenOut(first) && isWrittenOut(decision.initialIs)
      && forenameConsistent(cleaned.parts.first, decision.initialIs) && (decision.citations || []).length > 0;
    return fitsBefore ? { kind: 'fill', first, initialIs: decision.initialIs, reason: decision.rule, evidence }
      : { kind: 'review', reason: 'invalid-decision', evidence: [] };
  }
  const fits = decision.decision === 'resolved' && REVIEW_RULES.resolved.includes(decision.rule)
    && forenameMissing(cleaned) && !cleaned.female && isWrittenOut(first)
    && forenameConsistent(cleaned.parts.first, first) && cited;
  return fits ? { kind: 'fill', first, reason: decision.rule, evidence } : { kind: 'review', reason: 'invalid-decision', evidence: [] };
}

/**
 * A forename fill as data/elections/ni-local/forename-fills.json records it.
 * @typedef {{ first?: string, middle?: string, initialIs?: string, rule: string, personId?: number | null, evidence?: FillEvidence[] }} ForenameFill
 */

/**
 * What a fill writes in place of the printed form: the forename, the middle name, or the left-out
 * forename and the initial written out ("Irvine Charles"). The change a fill records carries it as `to`.
 * @param {ForenameFill} fill
 * @returns {string}
 */
export function fillText(fill) {
  if (fill.initialIs) return `${fill.first} ${fill.initialIs}`;
  return fill.first || fill.middle || '';
}

/**
 * The cleaned name of a candidacy with its recorded forename fill, if it still applies (the
 * candidacy still lacks its forename, and the forename agrees with its initial; or, for a
 * reviewed middle-name fill, the middle abbreviation is still held and agrees with the name).
 * @param {string} name
 * @param {AbbreviationTable} table
 * @param {ForenameFill | null | undefined} fill
 * @returns {CleanedName}
 */
export function cleanedWithFill(name, table, fill) {
  const cleaned = cleanPrintedName(name, table);
  if (fill?.middle) {
    const held = heldMiddle(cleaned);
    if (!held || !forenameConsistent(held.token, fill.middle)) return cleaned;
    return withMiddleName(cleaned, held.token, fill.middle, table, { rule: fill.rule, from: held.token, to: fill.middle });
  }
  if (fill?.first && fill.initialIs) {
    // "C. Patterson" -> "Irvine Charles Patterson": the left-out forename first, the initial written out after it.
    if (!forenameMissing(cleaned) || !INITIAL.test(cleaned.parts.first) || !forenameConsistent(cleaned.parts.first, fill.initialIs)) return cleaned;
    const middle = [fill.initialIs, cleaned.parts.middle].filter(Boolean).join(' ');
    return withForename({ ...cleaned, parts: { ...cleaned.parts, middle } }, fill.first, table,
      { rule: fill.rule, from: cleaned.parts.first, to: fillText(fill) });
  }
  if (!fill?.first || !forenameMissing(cleaned) || !forenameConsistent(cleaned.parts.first, fill.first)) return cleaned;
  return withForename(cleaned, fill.first, table, { rule: fill.rule, from: cleaned.parts.first, to: fill.first });
}
