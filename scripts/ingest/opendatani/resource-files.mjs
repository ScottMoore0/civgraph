/**
 * Where an OpenDataNI resource's file is kept, and how a fetch answer is judged.
 *
 * The April 2026 mirror named each file from the last part of its URL alone, so resources that
 * share one (the 162 Belfast Bikes months all ending in `BelfastBikes`, a PxStat table's CSV and
 * XLSX both ending in `en`) overwrote each other while the manifest said "ok": 221 files in 52
 * datasets were lost (gap audit B, 9 Dec 2026). Here the path always holds the resource id, so two
 * resources can never share a file: `<dataset>/<resource id>/<file name>`.
 */

/**
 * @typedef {object} OdniResource
 * @property {string} dataset     the CKAN dataset (package) name
 * @property {string} resourceId  the CKAN resource id
 * @property {string} url
 * @property {string} [title]     the resource name
 * @property {string} [format]    the portal's format, such as CSV or GeoJSON
 */

const UNSAFE = /[^A-Za-z0-9._-]+/g;

/**
 * One path segment of letters, digits, dot, dash and underscore (safe on Windows and in an R2 key).
 * @param {string} text
 * @param {number} [max]
 * @returns {string}
 */
export function safeSegment(text, max = 120) {
  const s = String(text || '').replace(UNSAFE, '_').replace(/_+/g, '_').replace(/^[._]+|[._]+$/g, '');
  return s.slice(0, max).replace(/[._]+$/, '') || '_';
}

/**
 * The file name of a resource: the URL's last part (or the resource name when the URL ends in a
 * bare `download`), with the format as its extension when it has none.
 * @param {OdniResource} resource
 * @returns {string}
 */
export function fileNameFor(resource) {
  let base = '';
  try {
    base = decodeURIComponent(new URL(resource.url).pathname.split('/').pop() || '');
  } catch { /* not a URL: fall back to the title */ }
  if (!base || base === 'download') base = resource.title || resource.resourceId;
  const name = safeSegment(base);
  const ext = safeSegment(String(resource.format || '').toLowerCase(), 12);
  return /\.(?=[A-Za-z0-9]{1,8}$)[0-9]*[A-Za-z]/.test(name) || ext === '_' ? name : `${name}.${ext}`;
}

/**
 * The resource's path under the target folder, always holding its resource id.
 * @param {OdniResource} resource
 * @returns {string}
 */
export function relativePathFor(resource) {
  return `${safeSegment(resource.dataset)}/${safeSegment(resource.resourceId)}/${fileNameFor(resource)}`;
}

/**
 * Every resource's path, checked to be distinct (two rows with one resource id are an error in
 * the list, not something to overwrite).
 * @param {OdniResource[]} resources
 * @returns {Map<string, string>} resource id to relative path
 */
export function planPaths(resources) {
  /** @type {Map<string, string>} */
  const byId = new Map();
  /** @type {Map<string, string>} */
  const owner = new Map();
  for (const r of resources) {
    const rel = relativePathFor(r);
    const had = owner.get(rel.toLowerCase());
    if (had !== undefined) throw new Error(`resources ${had} and ${r.resourceId} would share ${rel}`);
    owner.set(rel.toLowerCase(), r.resourceId);
    byId.set(r.resourceId, rel);
  }
  return byId;
}

/**
 * Whether a body is an ArcGIS hub's "being generated" note in place of the export it was asked
 * for (`{"message":"Up to date download file is being generated...","status":"InProgress"}`, or
 * `"status":"Pending"`): not the file, so it is not kept.
 * @param {string} body
 * @returns {boolean}
 */
export function isPendingExport(body) {
  try {
    const j = JSON.parse(body);
    if (!j || typeof j !== 'object' || Array.isArray(j)) return false;
    const { status, message } = /** @type {{ status?: unknown, message?: unknown }} */ (j);
    return status === 'InProgress' || status === 'Pending' || /being generated/i.test(String(message ?? ''));
  } catch {
    return false;
  }
}

const BOT_MARKERS = /captcha|are you a robot|request rejected|access denied|cf-chl|challenge-platform|bot check|unusual traffic/i;
const CERT_CODES = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS|HOSTNAME_MISMATCH/;

/**
 * Whether an answer is the site refusing us (stop asking that host) rather than a missing file.
 * @param {{ status?: number, contentType?: string, format?: string, head?: string, errorCode?: string }} answer
 * @returns {string | null} the reason, or null when it is not a refusal
 */
export function refusalOf({ status = 0, contentType = '', format = '', head = '', errorCode = '' }) {
  if (status === 401 || status === 403 || status === 429) return `HTTP ${status}`;
  if (errorCode && CERT_CODES.test(errorCode)) return `certificate error ${errorCode}`;
  const wantsHtml = /html|web ?page/i.test(format);
  if (/html/i.test(contentType) && !wantsHtml && BOT_MARKERS.test(head)) return 'bot check page';
  return null;
}
