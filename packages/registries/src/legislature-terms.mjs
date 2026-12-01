/**
 * The legislature terms registry (data/registries/legislature-terms.json): each body's terms, with
 * the official number, polling day, first meeting and dissolution, and the divisions on choosing the
 * head of government at the opening (scripts/ingest/oireachtas/build_dail_terms.py writes the
 * Dáil's). Pure: the views take the loaded value, so the records build and a test read it alike.
 */

/** @typedef {import('@civgraph/types').LegislatureTermsRegistry} LegislatureTermsRegistry */
/** @typedef {LegislatureTermsRegistry['bodies'][string]} LegislatureBody */
/** @typedef {LegislatureBody['terms'][number]} LegislatureTerm */

/**
 * A body's terms, newest first ([] for a body the registry does not hold).
 * @param {LegislatureTermsRegistry} registry
 * @param {string} body  the body code the divisions use (dail)
 * @returns {LegislatureTerm[]}
 */
export function termsOfBody(registry, body) {
  return [...(registry.bodies[body]?.terms || [])].sort((a, b) => b.house - a.house);
}

/**
 * The checks the schema cannot state: house numbers run 1, 2, 3 ... in order; each term meets
 * after the previous one met and is dissolved on or after it met; only the last may be sitting.
 * @param {LegislatureTermsRegistry} registry
 * @returns {string[]}
 */
export function checkLegislatureTerms(registry) {
  /** @type {string[]} */
  const errors = [];
  for (const [body, { terms }] of Object.entries(registry.bodies)) {
    terms.forEach((t, i) => {
      const what = `${body} ${t.name}`;
      if (t.house !== i + 1) errors.push(`${what}: house ${t.house} where ${i + 1} was expected`);
      const prev = terms[i - 1];
      if (prev && !(prev.firstMeeting < t.firstMeeting)) errors.push(`${what}: first meeting ${t.firstMeeting} not after the previous term's`);
      if (t.dissolution && t.dissolution < t.firstMeeting) errors.push(`${what}: dissolved ${t.dissolution} before it met ${t.firstMeeting}`);
      if (t.dissolution === null && i !== terms.length - 1) errors.push(`${what}: no dissolution, but not the last term`);
      if (t.pollingDay && t.pollingDay > t.firstMeeting) errors.push(`${what}: polling day ${t.pollingDay} after the first meeting`);
      for (const d of t.openingDivisions || []) if (d.date < t.firstMeeting) errors.push(`${what}: opening division ${d.division} before the first meeting`);
    });
  }
  return errors;
}
