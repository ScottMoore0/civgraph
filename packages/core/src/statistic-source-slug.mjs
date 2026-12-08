/**
 * The map page of the census statistic a source slug was made for. Until 8 Dec 2026 each statistic
 * had two pages, /browse/maps/<id> and /browse/sources/table-<id>; now it has the first (owner).
 * Asked only once no source has the slug: a hidden statistic keeps its source page, its only one.
 * @param {string} slug  a source page's slug
 * @returns {string | null}
 */
export function statisticOfSourceSlug(slug) {
  return /^table-(.+)$/i.exec(String(slug || ''))?.[1]?.toLowerCase() ?? null;
}
