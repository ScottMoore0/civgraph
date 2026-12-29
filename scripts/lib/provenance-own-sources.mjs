/**
 * The sources a contest file names itself, as the first rows of its provenance: the address recorded
 * when it was imported (`source_url`), and the work its figures were transcribed from (`source`).
 * Where `source` gives that same address, the two are one source and make one row, which carries the
 * link: two rows showed the work without its link and then its bare address as "not checked"
 * (29 Dec 2026). Pure.
 */

/** @typedef {{ title?: string, publisher?: string, kind?: string, check?: string, url?: string }} PrintedSource */

const hostOf = (/** @type {string} */ url) => { try { return new URL(url).host; } catch { return null; } };

/**
 * @param {{ sourceUrl: string | null, printed: PrintedSource | null }} contest
 */
export function ownSources({ sourceUrl, printed }) {
  const linked = sourceUrl && printed?.url === sourceUrl ? sourceUrl : null;
  return [
    ...(sourceUrl && !linked ? [{
      title: null,
      publisher: null,
      url: sourceUrl,
      archiveUrl: null,
      host: hostOf(sourceUrl),
      kind: null,
      origin: 'import',
      basis: 'source-url',
      scope: null,
      checked: false,
      check: 'recorded when the contest was imported; not checked against the figures',
      match: null,
      document: null,
    }] : []),
    ...(printed ? [{
      title: printed.title,
      publisher: printed.publisher ?? null,
      url: linked,
      archiveUrl: null,
      host: linked ? hostOf(linked) : null,
      kind: printed.kind ?? 'news',
      origin: 'import',
      basis: 'transcribed',
      scope: 'this contest',
      checked: true,
      check: printed.check ?? 'figures transcribed from this source',
      match: 'exact',
      document: null,
    }] : []),
  ];
}
