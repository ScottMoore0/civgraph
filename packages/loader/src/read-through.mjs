/**
 * Read a file once from start to end, so that the operating system holds it in memory. The steps of
 * records:build that go over the whole new database (stable order, validate, checksums) read it in
 * key order, which on disk is almost random. On a hard disk one such read took 5 to 30 ms, while
 * the whole 5 GB read through in 35 s (28 Dec 2026). The file is only read, so the database built is
 * the same byte for byte.
 */
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { freemem } from 'node:os';

/** Memory that must still be free once the file is held. */
export const SPARE_BYTES = 2 * 1024 ** 3;
const CHUNK_BYTES = 16 * 1024 ** 2;

/**
 * Reads the file only when it fits in free memory with SPARE_BYTES to spare. It is a help, never a
 * condition: a file that cannot be read is reported, and the build goes on as it would without.
 * @param {string} file
 * @param {{ free?: number }} [options] free: the free memory in bytes
 * @returns {{ size: number, read: number, why: string }} read: bytes read; why: the reason it was not read ('' when it was)
 */
export function readThrough(file, { free = freemem() } = {}) {
  const mb = (/** @type {number} */ n) => `${Math.round(n / 1024 ** 2)} MB`;
  let fd = -1;
  let size = 0;
  let read = 0;
  try {
    fd = openSync(file, 'r');
    size = fstatSync(fd).size;
    if (size + SPARE_BYTES > free) return { size, read, why: `${mb(size)} does not fit in ${mb(free)} of free memory with ${mb(SPARE_BYTES)} to spare` };
    const chunk = Buffer.allocUnsafe(Math.min(CHUNK_BYTES, size || 1));
    for (let n = readSync(fd, chunk); n > 0; n = readSync(fd, chunk)) read += n;
    return { size, read, why: '' };
  } catch (error) {
    return { size, read, why: error instanceof Error ? error.message : String(error) };
  } finally {
    if (fd >= 0) closeSync(fd);
  }
}
