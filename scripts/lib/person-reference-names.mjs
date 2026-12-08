/**
 * A person's other names from data/elections/persons/reference-names.json, as the person record
 * carries them: the formal names official notices print, each cited, and every other name the
 * person is known by (the formal ones and the familiar ones newspapers print).
 * @typedef {{ name: string, familiar?: boolean, citations?: { citation: string, url?: string | null }[] }} ReferenceName
 * @param {ReferenceName[] | undefined} entries
 * @returns {{ formalNames?: { name: string, source: string, url: string | null }[], knownAliases?: string[] }}
 */
export function personReferenceNames(entries) {
  if (!entries?.length) return {};
  const formalNames = entries.filter((entry) => !entry.familiar).map((entry) => ({
    name: entry.name,
    source: (entry.citations || []).map((c) => c.citation).join('; '),
    url: entry.citations?.[0]?.url || null,
  }));
  return { ...(formalNames.length ? { formalNames } : {}), knownAliases: entries.map((entry) => entry.name) };
}
