/**
 * The Downloads page: the records database and the graph are replaced with every publish, so their
 * sizes and checksums are read again from the manifest beside them. Without it, the page's own stay.
 */
import { SITE } from '../../../pkg/config/src/config.js';
import { megabytesText } from '../../../pkg/core/src/format.js';

/** The manifest is on the data origin, which answers civgraph.net only: a local server passes it through /_r/. */
const MANIFEST = `${location.hostname === 'localhost' ? '/_r' : SITE.dataOrigin}/data/downloads/manifest.json`;

/** @typedef {{ name?: string, bytes?: number, sha256?: string }} ManifestFile */

const answer = await fetch(MANIFEST, { cache: 'no-cache' }).catch(() => null);
/** @type {{ files?: ManifestFile[] } | null} */
const manifest = answer?.ok ? await answer.json().catch(() => null) : null;
for (const file of manifest?.files ?? []) {
  const row = document.querySelector(`tr[data-file="${CSS.escape(file.name ?? '')}"]`);
  const size = row?.querySelector('td.num');
  const sha = row?.querySelector('.sha');
  if (size && file.bytes) size.textContent = megabytesText(file.bytes);
  if (sha && file.sha256) sha.textContent = `SHA-256 ${file.sha256}`;
}
