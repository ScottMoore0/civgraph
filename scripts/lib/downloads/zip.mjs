// @ts-check
/**
 * A ZIP file written one entry at a time, for the combined downloads. Entries are deflated
 * whole (no file of theirs is near the memory), names are UTF-8, and every entry carries the day given,
 * so the same files give the same bytes and the same checksum. No ZIP64: the caller stays under
 * MAX_BYTES (the combined files are held to 1 GB).
 */
import { closeSync, openSync, writeSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';

/** What a ZIP without ZIP64 can address, and how many entries it can count. */
const MAX_BYTES = 0xffffffff;
const MAX_ENTRIES = 0xffff;

const UTF8 = 0x0800;
const DEFLATED = 8;

/**
 * A day as a ZIP's date field (midnight).
 * @param {string} day  YYYY-MM-DD
 */
function dosDate(day) {
  const [y = 1980, m = 1, d = 1] = day.split('-').map(Number);
  return ((y - 1980) << 9) | (m << 5) | d;
}

/**
 * The fields a file's local header and its line of the central directory share.
 * @param {number} date @param {number} crc @param {number} packed @param {number} size @param {number} nameLength
 */
function common(date, crc, packed, size, nameLength) {
  const out = Buffer.alloc(26);
  out.writeUInt16LE(20, 0);
  out.writeUInt16LE(UTF8, 2);
  out.writeUInt16LE(DEFLATED, 4);
  out.writeUInt16LE(0, 6);
  out.writeUInt16LE(date, 8);
  out.writeUInt32LE(crc, 10);
  out.writeUInt32LE(packed, 14);
  out.writeUInt32LE(size, 18);
  out.writeUInt16LE(nameLength, 22);
  return out;
}

/**
 * Open a ZIP file for writing.
 * @param {string} file
 * @param {string} day  the day its entries carry, YYYY-MM-DD
 * @returns {{ add: (name: string, body: Buffer) => void, close: () => { entries: number, bytes: number } }}
 */
export function createZip(file, day) {
  const fd = openSync(file, 'w');
  const date = dosDate(day);
  /** @type {Buffer[]} */
  const directory = [];
  const names = new Set();
  let at = 0;
  const put = (/** @type {Buffer} */ bytes) => {
    let done = 0;
    while (done < bytes.length) done += writeSync(fd, bytes, done);
    at += bytes.length;
    if (at > MAX_BYTES) throw new Error(`${file}: over 4 GB, which needs ZIP64`);
  };
  const signature = (/** @type {number} */ value) => { const b = Buffer.alloc(4); b.writeUInt32LE(value); return b; };
  return {
    add(name, body) {
      if (names.has(name)) throw new Error(`${file}: ${name} is added twice`);
      if (/^\/|\\|(^|\/)\.\.(\/|$)/.test(name)) throw new Error(`${file}: ${name} is not a path inside the file`);
      names.add(name);
      const nameBytes = Buffer.from(name, 'utf8');
      const packed = deflateRawSync(body, { level: 9 });
      const fields = common(date, crc32(body), packed.length, body.length, nameBytes.length);
      const offset = at;
      put(Buffer.concat([signature(0x04034b50), fields, nameBytes]));
      put(packed);
      const tail = Buffer.alloc(14);
      tail.writeUInt32LE(offset, 10);
      // "made by" 2.0, the shared fields, then: comment length, disk, attributes (all 0) and the offset.
      directory.push(Buffer.concat([signature(0x02014b50), Buffer.from([20, 0]), fields, tail, nameBytes]));
    },
    close() {
      if (directory.length > MAX_ENTRIES) throw new Error(`${file}: ${directory.length} entries, more than a ZIP counts`);
      const start = at;
      const list = Buffer.concat(directory);
      put(list);
      const end = Buffer.alloc(18);
      end.writeUInt16LE(directory.length, 4);
      end.writeUInt16LE(directory.length, 6);
      end.writeUInt32LE(list.length, 8);
      end.writeUInt32LE(start, 12);
      put(Buffer.concat([signature(0x06054b50), end]));
      closeSync(fd);
      return { entries: directory.length, bytes: at };
    },
  };
}
