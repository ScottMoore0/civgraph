/**
 * A person's gender, from sources only, each value with its source (owner, 28 Nov 2026).
 *
 * Every source gives evidence, `{ value, kind, citation, url?, licence? }`:
 *   wikidata          the person's Wikidata item, sex or gender (P21), as Wikidata gives it;
 *   ukparliament      the UK Parliament Members API gender of the member ids the person holds;
 *   niassembly        the prefix the NI Assembly lists its member with (Mrs, Ms, Miss, Mr ...);
 *   democracyclub     the gender Democracy Club holds for the candidate;
 *   official-results  the gender the official results give the candidacy (Dáil 2016-2024);
 *   printed-title     a style printed before the name in a return ("Mrs. J. Glasgow");
 *   statute           a candidacy in an election women were barred by law from standing in.
 * The sources agree or the person gets no value: two values are a conflict, flagged for the
 * owner and never settled by preference. A first name is never a source. Given names are read
 * in one place only, to hold back a printed title for checking where the same record also stood
 * under a given name of the other gender (a husband and wife under one record).
 *
 * Read by scripts/build/build-browse-indexes.mjs, with data/facts/wikidata-person-facts.json,
 * data/facts/official-gender.json and data/facts/gender-rules.json.
 */

/** @typedef {'wikidata' | 'ukparliament' | 'niassembly' | 'democracyclub' | 'official-results' | 'printed-title' | 'statute'} GenderSourceKind */
/** @typedef {{ value: string, kind: GenderSourceKind, citation: string, url?: string, licence?: string }} GenderEvidence */
/**
 * @typedef {{ value: string | null, evidence: GenderEvidence[], conflict: string[] | null, heldBack: string[] }} GenderResolution
 *   value: the gender every source gives, or null; conflict: the values when the sources differ;
 *   heldBack: why evidence was set aside for checking (never shown on the page).
 */
/**
 * @typedef {{ value: string, statement?: string, rank?: string }} WikidataGenderStatement
 * @typedef {{ gender?: WikidataGenderStatement[], dib?: string[], ukparliament?: string[], niassembly?: string[], democracyclub?: string[] }} WikidataItemFacts
 * @typedef {{ labels?: Record<string, string>, redirects?: Record<string, { to: string }>, missing?: Record<string, unknown>, notHuman?: Record<string, unknown>, items?: Record<string, WikidataItemFacts> }} WikidataFactsDoc
 * @typedef {{ ukparliament?: Record<string, { gender?: string | null }>, niassembly?: Record<string, { prefix?: string }>, democracyclub?: Record<string, { gender?: string }> }} OfficialGenderDoc
 * @typedef {{ id: string, value: string, electionKey: string, electionTitle?: string, notTitle?: string, before: string, rule: string, citations?: { title: string, url?: string }[] }} StatuteRule
 * @typedef {{ statutes?: StatuteRule[], titles?: Record<string, string[]>, reviewNames?: Record<string, string[]> }} GenderRulesDoc
 * @typedef {{ key: string, title?: string, date?: string, constituency?: string, name?: string, gender?: string }} Candidacy
 */

export const MALE = 'male';
export const FEMALE = 'female';
const QID = /^Q[1-9]\d*$/;

/** The words Wikidata's two commonest values carry, which the page shows; any other value is shown as Wikidata labels it. */
const WIKIDATA_VALUES = Object.freeze({ Q6581097: MALE, Q6581072: FEMALE });

/**
 * The item an id stands for now: the target of a Wikidata redirect (a merged item), or the id.
 * @param {string | null | undefined} qid
 * @param {WikidataFactsDoc} facts
 * @returns {string | null}
 */
export function resolveQid(qid, facts) {
  if (!qid || !QID.test(qid)) return null;
  return facts.redirects?.[qid]?.to || qid;
}

/**
 * The item, resolved, when it may give facts: not deleted, and an instance of human.
 * @param {string | null | undefined} qid
 * @param {WikidataFactsDoc} facts
 * @returns {string | null}
 */
export function usableQid(qid, facts) {
  const q = resolveQid(qid, facts);
  if (!q || facts.missing?.[q] || facts.notHuman?.[q] || (qid && (facts.missing?.[qid] || facts.notHuman?.[qid]))) return null;
  return q;
}

/**
 * Wikidata's sex or gender of the item: its preferred statements, else its normal ones.
 * @param {string | null} qid  a usable item (usableQid)
 * @param {WikidataFactsDoc} facts
 * @returns {GenderEvidence[]}
 */
export function wikidataGender(qid, facts) {
  if (!qid) return [];
  const statements = facts.items?.[qid]?.gender || [];
  const preferred = statements.filter((s) => s.rank === 'preferred');
  const chosen = preferred.length ? preferred : statements;
  const values = [...new Set(chosen.map((s) => /** @type {Record<string, string>} */ (WIKIDATA_VALUES)[s.value] || facts.labels?.[s.value] || s.value))];
  return values.map((value) => ({ value, kind: 'wikidata', citation: `Wikidata, ${qid} (sex or gender, P21)`, url: `https://www.wikidata.org/wiki/${qid}#P21`, licence: 'CC0 1.0' }));
}

/**
 * The Members API gender of each member id.
 * @param {Iterable<string>} ids  UK Parliament member ids
 * @param {OfficialGenderDoc} official
 * @returns {GenderEvidence[]}
 */
export function ukParliamentGender(ids, official) {
  /** @type {GenderEvidence[]} */
  const out = [];
  for (const id of [...new Set(ids)].sort()) {
    const code = official.ukparliament?.[id]?.gender;
    const value = code === 'M' ? MALE : code === 'F' ? FEMALE : null;
    if (value) out.push({ value, kind: 'ukparliament', citation: `UK Parliament Members API, member ${id}`, url: `https://members.parliament.uk/member/${encodeURIComponent(id)}/career`, licence: 'Open Parliament Licence v3.0' });
  }
  return out;
}

/**
 * The gender a style says ("Mrs" female, "Sir" male), or null for one that says none (Dr, Rev).
 * @param {string} style
 * @param {GenderRulesDoc} rules
 * @returns {string | null}
 */
export function styleGender(style, rules) {
  const s = String(style || '').replace(/\./g, '').trim().toLowerCase();
  if (!s) return null;
  for (const [value, words] of Object.entries(rules.titles || {})) {
    if (words.some((w) => w.toLowerCase() === s)) return value;
  }
  return null;
}

/**
 * The prefix each NI Assembly member is listed with, where it says a gender.
 * @param {Iterable<string>} ids  AIMS PersonIds
 * @param {OfficialGenderDoc} official
 * @param {GenderRulesDoc} rules
 * @returns {GenderEvidence[]}
 */
export function niAssemblyGender(ids, official, rules) {
  /** @type {GenderEvidence[]} */
  const out = [];
  for (const id of [...new Set(ids)].sort()) {
    const prefix = String(official.niassembly?.[id]?.prefix || '');
    // "Rt Hon Dr", "Rev Dr": the last word is the style; "Rt Hon" alone says nothing.
    const value = styleGender(prefix.split(/\s+/).pop() || '', rules);
    if (value) out.push({ value, kind: 'niassembly', citation: `Northern Ireland Assembly member list (listed as "${prefix}"), member ${id}`, url: `https://aims.niassembly.gov.uk/mlas/details.aspx?per=${encodeURIComponent(id)}&sel=1&ind=0&prv=0`, licence: 'Open Government Licence v3.0' });
  }
  return out;
}

/**
 * The gender Democracy Club holds for each person id; a value it holds that names neither
 * "female" nor "male" is kept as it is given.
 * @param {Iterable<string>} ids  Democracy Club person ids
 * @param {OfficialGenderDoc} official
 * @returns {GenderEvidence[]}
 */
export function democracyClubGender(ids, official) {
  /** @type {GenderEvidence[]} */
  const out = [];
  for (const id of [...new Set(ids)].sort()) {
    for (const raw of String(official.democracyclub?.[id]?.gender || '').split('|')) {
      const v = raw.trim().toLowerCase();
      if (!v) continue;
      const value = /^(f|female|woman)$/.test(v) ? FEMALE : /^(m|male|man)$/.test(v) ? MALE : v;
      out.push({ value, kind: 'democracyclub', citation: `Democracy Club candidates, person ${id}`, url: `https://candidates.democracyclub.org.uk/person/${encodeURIComponent(id)}`, licence: 'CC BY 4.0, Democracy Club (https://democracyclub.org.uk)' });
    }
  }
  return out;
}

/**
 * The gender the official results give the person's candidacies (M or F), one evidence per value.
 * @param {Candidacy[]} candidacies
 * @returns {GenderEvidence[]}
 */
export function officialResultsGender(candidacies) {
  /** @type {Map<string, string[]>} */
  const byValue = new Map();
  for (const c of candidacies) {
    const value = c.gender === 'M' ? MALE : c.gender === 'F' ? FEMALE : null;
    if (!value) continue;
    const titles = byValue.get(value) || [];
    if (c.title && !titles.includes(c.title)) titles.push(c.title);
    byValue.set(value, titles);
  }
  return [...byValue].map(([value, titles]) => ({ value, kind: 'official-results', citation: `Official results: ${titles.join('; ') || 'the candidacy'}` }));
}

/** A style printed before the name: "Mrs. ", "Miss ", "The Hon. Mrs ", "Lady ". */
const PRINTED_STYLE = /^(?:the\s+)?(?:(?:rt\.?\s+)?hon\.?\s+)?([A-Za-z]+)\.?\s+(?=\S)/i;

/**
 * The style printed before a name, if any ("Mrs" from "Mrs. J. Glasgow").
 * @param {string} name
 * @returns {string | null}
 */
export function printedStyle(name) {
  const m = PRINTED_STYLE.exec(String(name || '').trim());
  return m ? /** @type {string} */ (m[1]) : null;
}

/**
 * The gender styles printed before the person's name in the returns say, one evidence per value,
 * citing the candidacies. Held back (and said why) where the record also stood under a given name
 * the review list gives the other gender.
 * @param {Candidacy[]} candidacies  with the name as the return printed it
 * @param {GenderRulesDoc} rules
 * @returns {{ evidence: GenderEvidence[], heldBack: string[] }}
 */
export function printedTitleGender(candidacies, rules) {
  /** @type {Map<string, string[]>} */
  const byValue = new Map();
  for (const c of candidacies) {
    const style = printedStyle(c.name || '');
    const value = style ? styleGender(style, rules) : null;
    if (!value) continue;
    const where = [c.title, c.constituency].filter(Boolean).join(', ');
    const cites = byValue.get(value) || [];
    const line = `"${c.name}"${where ? ` (${where})` : ''}`;
    if (!cites.includes(line)) cites.push(line);
    byValue.set(value, cites);
  }
  if (!byValue.size) return { evidence: [], heldBack: [] };
  /** @type {string[]} */
  const heldBack = [];
  for (const value of byValue.keys()) {
    const other = value === FEMALE ? MALE : value === MALE ? FEMALE : null;
    const names = new Set((rules.reviewNames?.[other || ''] || []).map((n) => n.toLowerCase()));
    for (const c of candidacies) {
      if (printedStyle(c.name || '') && styleGender(/** @type {string} */ (printedStyle(c.name || '')), rules)) continue;
      const first = String(c.name || '').trim().split(/\s+/)[0]?.toLowerCase() || '';
      if (names.has(first)) {
        heldBack.push(`printed title says ${value}, but the record also stood as "${c.name}"`);
        break;
      }
    }
  }
  if (heldBack.length) return { evidence: [], heldBack };
  const evidence = [...byValue].map(([value, cites]) => /** @type {GenderEvidence} */ ({ value, kind: 'printed-title', citation: `Printed as ${cites.slice(0, 3).join('; ')}${cites.length > 3 ? ` and ${cites.length - 3} more` : ''}` }));
  return { evidence, heldBack: [] };
}

/**
 * The gender the law gives a candidate in an election women were barred from: the first
 * candidacy each rule covers, cited to the rule.
 * @param {Candidacy[]} candidacies
 * @param {GenderRulesDoc} rules
 * @returns {GenderEvidence[]}
 */
export function statuteGender(candidacies, rules) {
  /** @type {GenderEvidence[]} */
  const out = [];
  for (const rule of rules.statutes || []) {
    const key = new RegExp(rule.electionKey);
    const title = rule.electionTitle ? new RegExp(rule.electionTitle, 'i') : null;
    const notTitle = rule.notTitle ? new RegExp(rule.notTitle, 'i') : null;
    const hits = candidacies.filter((c) => c.date && c.date < rule.before && key.test(c.key)
      && (!title || title.test(c.title || '')) && !(notTitle && notTitle.test(c.title || '')));
    if (!hits.length) continue;
    hits.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const first = /** @type {Candidacy} */ (hits[0]);
    out.push({ value: rule.value, kind: 'statute', citation: `${rule.rule}; stood in the ${first.title || first.key}${hits.length > 1 ? ` (and ${hits.length - 1} more before then)` : ''}`, url: rule.citations?.[0]?.url || '' });
  }
  return out.map((e) => (e.url ? e : { value: e.value, kind: e.kind, citation: e.citation }));
}

/**
 * The person's gender from all the evidence: the one value every source gives, or none.
 * @param {GenderEvidence[]} evidence
 * @param {string[]} [heldBack]
 * @returns {GenderResolution}
 */
export function resolveGender(evidence, heldBack = []) {
  const values = [...new Set(evidence.map((e) => e.value))];
  if (values.length === 1) return { value: /** @type {string} */ (values[0]), evidence, conflict: null, heldBack };
  return { value: null, evidence, conflict: values.length > 1 ? values.sort() : null, heldBack };
}

/** The order sources are cited in: registers first, then the person's own returns, then the law. */
const CITE_ORDER = ['ukparliament', 'niassembly', 'official-results', 'democracyclub', 'wikidata', 'printed-title', 'statute'];

/**
 * The fields a person record carries: `gender` M or F (as the candidacies' official values are
 * coded) or the value as a source gives it, `genderSource` the citations as one line, and
 * `genderCitations` each with its link and licence. Nothing when there is no single value.
 * @param {GenderResolution} resolution
 * @returns {{ gender?: string, genderSource?: string, genderCitations?: { label: string, url?: string, licence?: string }[] }}
 */
export function genderFields(resolution) {
  if (!resolution.value) return {};
  const value = resolution.value === MALE ? 'M' : resolution.value === FEMALE ? 'F' : resolution.value;
  const cited = [...resolution.evidence].sort((a, b) => CITE_ORDER.indexOf(a.kind) - CITE_ORDER.indexOf(b.kind));
  const genderCitations = cited.map((e) => ({ label: e.citation, ...(e.url ? { url: e.url } : {}), ...(e.licence ? { licence: e.licence } : {}) }));
  return { gender: value, genderSource: cited.map((e) => e.citation).join('; '), genderCitations };
}

/**
 * The Dictionary of Irish Biography entries the person's item names (P6829), as reference links:
 * the entry's DOI, which resolves to its dib.ie page.
 * @param {string | null} qid  a usable item
 * @param {WikidataFactsDoc} facts
 * @returns {{ source: string, label: string, url: string, licence: string, doi: string }[]}
 */
export function dibProfiles(qid, facts) {
  if (!qid) return [];
  return (facts.items?.[qid]?.dib || []).filter((id) => /^\d{6}(\.[A-D])?$/.test(id)).map((id) => ({
    source: 'Dictionary of Irish Biography (Royal Irish Academy)',
    label: 'Dictionary of Irish Biography',
    url: `https://doi.org/10.3318/dib.${id}.v1`,
    licence: 'CC BY 4.0',
    doi: `10.3318/dib.${id}.v1`,
  }));
}
