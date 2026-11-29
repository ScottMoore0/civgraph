/**
 * A record page's links (packages/api/src/pages/links.js loadRecordLinks) as the page shows them:
 * "What links here" groups for the backlinks component, and the slugs of the records this one
 * links to. Pure; the words are keyed in data/i18n/strings/browse.txt.
 */
import { recordPagePath } from '../../page-types.mjs';

/**
 * @typedef {import('@civgraph/api/pages/links.js').RecordLinks} RecordLinks
 * @typedef {{ label: string, total: number, items: { href: string, label: string, detail?: string }[] }} BacklinkGroup
 */

/** The heading of each relation's group of incoming links, by the linking record's type. */
export const RELATION_LABELS = Object.freeze(/** @type {Record<string, string>} */ ({
  elected: 'Elected here',
  candidate: 'Candidates',
  election: 'Elections',
  'register-entry': 'Register of interests',
  'office-holder': 'Offices held',
  source: 'Sources',
  map: 'Maps',
  constituency: 'Constituencies',
  body: 'Bodies',
  place: 'Places',
}));

/**
 * The incoming links as backlinks() groups, in RELATION_LABELS order; a relation with no label of
 * its own is headed by its key.
 * @param {RecordLinks | null | undefined} links
 * @returns {BacklinkGroup[]}
 */
export function backlinkGroups(links) {
  const order = Object.keys(RELATION_LABELS);
  const rank = (/** @type {string} */ relation) => (order.includes(relation) ? order.indexOf(relation) : order.length);
  return [...(links?.incoming || [])]
    .sort((a, b) => rank(a.relation) - rank(b.relation) || a.fromType.localeCompare(b.fromType))
    .map((group) => ({
      label: RELATION_LABELS[group.relation] || group.relation,
      total: group.n,
      items: group.items.map((item) => ({
        href: recordPagePath(item.fromType, item.fromSlug),
        label: item.fromLabel,
        ...(item.year ? { detail: String(item.year) } : {}),
      })),
    }))
    .filter((group) => group.items.length);
}

/**
 * The slugs of the records of `targetType` this record links to (optionally by one relation), in
 * the order the build gave them, each once.
 * @param {RecordLinks | null | undefined} links
 * @param {string} targetType
 * @param {string} [relation]
 * @returns {string[]}
 */
export function linkedSlugs(links, targetType, relation) {
  const slugs = (links?.outgoing || [])
    .filter((link) => link.targetType === targetType && (!relation || link.relation === relation))
    .map((link) => link.targetSlug);
  return [...new Set(slugs)];
}
