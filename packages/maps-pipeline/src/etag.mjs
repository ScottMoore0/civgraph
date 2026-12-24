/**
 * What an R2 (S3) ETag says of an object's bytes. For a single-part upload it is their MD5. For a
 * multipart one it is "<md5 of the parts' MD5s>-<parts>", which a local file reproduces when it is
 * cut into parts of the size the upload used: the plausible sizes are tried. No I/O.
 *
 * Used to say whether a local file is an object already on R2 without reading the object:
 * scripts/publish/map-mirror-parity.mjs (the local mirror) and source-download.mjs (what a map's
 * tiles may be built from).
 */
import { createHash } from 'node:crypto';

const MIB = 1024 * 1024;
/** Part sizes tried for a multipart ETag, most likely first (8 MiB: scripts/publish/r2-put-file.mjs PART_SIZE). */
export const PART_SIZES = Object.freeze([8, 5, 10, 16, 15, 20, 25, 32, 50, 64, 100, 128].map((n) => n * MIB));
/** Then every other whole number of MiB from 5 to 128, tried only when none of those matches. */
export const ALL_PART_SIZES = Object.freeze([...PART_SIZES, ...Array.from({ length: 124 }, (_, i) => (i + 5) * MIB).filter((p) => !PART_SIZES.includes(p))]);


/**
 * What is known of a local file's bytes: its MD5 (hex) and the multipart ETags it gives,
 * by part size. Only what was needed is computed.
 * @typedef {{ md5?: string, multipart?: Record<string, string> }} Digest
 */

/**
 * An S3 ETag, unquoted: { md5 } for a single-part upload, { md5, parts } for a multipart one
 * (the md5 then being of the parts' digests, not of the file). Null when it is neither.
 * @param {string | null | undefined} etag
 * @returns {{ md5: string, parts: number | null } | null}
 */
export function parseEtag(etag) {
  const m = /^(?:W\/)?"?([0-9a-f]{32})(?:-(\d+))?"?$/i.exec(String(etag || '').trim());
  if (!m) return null;
  return { md5: /** @type {string} */ (m[1]).toLowerCase(), parts: m[2] ? Number(m[2]) : null };
}

/**
 * The part sizes that cut `size` bytes into exactly `parts` parts, in the order given.
 * @param {number} size
 * @param {number} parts
 * @param {readonly number[]} [sizes]
 */
export function candidatePartSizes(size, parts, sizes = ALL_PART_SIZES) {
  return sizes.filter((p) => Math.ceil(size / p) === parts);
}

/**
 * A digester fed a file's bytes in order (chunks of any size): its MD5 when `md5`, and the
 * multipart ETag ("<md5 of the parts' MD5s>-<parts>") for each part size in `partSizes`, all in
 * one pass. No I/O: the caller streams the file in.
 * @param {{ md5: boolean, partSizes: number[] }} need
 */
export function createDigester({ md5, partSizes }) {
  const whole = md5 ? createHash('md5') : null;
  const cuts = partSizes.map((size) => ({ size, filled: 0, part: createHash('md5'), parts: /** @type {Buffer[]} */ ([]) }));
  return {
    /** @param {Uint8Array} chunk */
    update(chunk) {
      whole?.update(chunk);
      for (const cut of cuts) {
        for (let offset = 0; offset < chunk.length;) {
          const take = Math.min(cut.size - cut.filled, chunk.length - offset);
          cut.part.update(chunk.subarray(offset, offset + take));
          cut.filled += take;
          offset += take;
          if (cut.filled === cut.size) { cut.parts.push(cut.part.digest()); cut.part = createHash('md5'); cut.filled = 0; }
        }
      }
    },
    /** @returns {Digest} */
    result() {
      /** @type {Digest} */
      const out = {};
      if (whole) out.md5 = whole.digest('hex');
      if (cuts.length) {
        out.multipart = {};
        for (const cut of cuts) {
          if (cut.filled > 0) cut.parts.push(cut.part.digest());
          out.multipart[String(cut.size)] = `${createHash('md5').update(Buffer.concat(cut.parts)).digest('hex')}-${cut.parts.length}`;
        }
      }
      return out;
    },
  };
}

/**
 * Whether a file's bytes are the object an ETag names: null when the ETag cannot say (absent, or
 * of no size of part tried here).
 * @param {Uint8Array} bytes
 * @param {{ etag: string | null | undefined, bytes: number | null | undefined }} object
 * @returns {boolean | null}
 */
export function isObject(bytes, object) {
  if (typeof object.bytes === 'number' && object.bytes !== bytes.length) return false;
  const etag = parseEtag(object.etag);
  if (!etag) return null;
  if (etag.parts === null) return createHash('md5').update(bytes).digest('hex') === etag.md5;
  const wanted = `${etag.md5}-${etag.parts}`;
  for (const sizes of [PART_SIZES, ALL_PART_SIZES.slice(PART_SIZES.length)]) {
    const partSizes = candidatePartSizes(bytes.length, etag.parts, sizes);
    if (!partSizes.length) continue;
    const digester = createDigester({ md5: false, partSizes });
    digester.update(bytes);
    if (Object.values(digester.result().multipart ?? {}).includes(wanted)) return true;
  }
  return candidatePartSizes(bytes.length, etag.parts).length ? false : null;
}
