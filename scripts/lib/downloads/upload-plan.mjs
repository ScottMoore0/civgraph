// @ts-check
/**
 * Which of the combined downloads an upload may write. Each carries its date in its name and never
 * changes once published, so one already there is left alone when it is the same file, and refuses
 * the whole upload when it is not, or cannot be told. Pure: scripts/publish/r2-upload-bundles.mjs reads the files and R2.
 *
 * @typedef {{ name: string, bytes: number, sha256: string }} Listed  a file of data/database/download-bundles.json
 * @typedef {{ bytes: number | null, sha256: string | null }} Found  a file on this computer, or on R2 (null: not known)
 */

/**
 * @param {readonly Listed[]} bundles
 * @param {(name: string) => Found | null} local  the file as it is on this computer; null: not there
 * @param {(name: string) => Found | null} remote  the file as it is on R2; null: not there
 * @returns {{ upload: string[], keep: string[], refuse: string[] }}  nothing to upload when anything is refused
 */
export function planBundlesUpload(bundles, local, remote) {
  /** @type {string[]} */
  const upload = [];
  /** @type {string[]} */
  const keep = [];
  /** @type {string[]} */
  const refuse = [];
  for (const b of bundles) {
    const same = (/** @type {Found} */ f) => f.bytes === b.bytes && f.sha256 === b.sha256;
    const here = local(b.name);
    const there = remote(b.name);
    if (!/^civgraph-[a-z-]+-\d{4}-\d{2}-\d{2}[a-z]?\.(zip|csv)$/.test(b.name)) refuse.push(`${b.name}: not a dated bundle's name`);
    else if (!here) refuse.push(`${b.name}: not in the folder`);
    else if (!same(here)) refuse.push(`${b.name}: not the file the list names (size or SHA-256)`);
    else if (!there) upload.push(b.name);
    else if (same(there)) keep.push(b.name);
    else refuse.push(`${b.name}: already published, and not known to be the same file; give the new one another date or a letter`);
  }
  return { upload: refuse.length ? [] : upload, keep, refuse };
}
