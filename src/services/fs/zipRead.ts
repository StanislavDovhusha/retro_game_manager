import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';

/**
 * Reading ZIP archives: the list of entries (from the central directory) and a stream of one entry, unpacked on the
 * fly. Only what game archives and the OpenVGDB download use: "stored" and "deflate" entries, no encryption, no
 * multi-disk archives; ZIP64 sizes are read when an entry has them. Nothing is loaded into memory as a whole.
 */

export interface ZipEntry {
  name: string;
  /** 0 — stored, 8 — deflate. */
  method: number;
  compressedSize: number;
  size: number;
  crc32: number;
  /** Where the local header of the entry starts. */
  localOffset: number;
  isDirectory: boolean;
}

const EOCD = 0x06054b50;
const EOCD64_LOCATOR = 0x07064b50;
const EOCD64 = 0x06064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
/** The end record is in the last 22 bytes plus a comment of up to 64 KiB. */
const TAIL = 22 + 0xffff;

async function readAt(handle: fsp.FileHandle, position: number, length: number): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  return buffer.subarray(0, bytesRead);
}

/** The entries of an archive; throws when the file is not a readable ZIP. */
export async function listZipEntries(file: string): Promise<ZipEntry[]> {
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const tailStart = Math.max(0, size - TAIL);
    const tail = await readAt(handle, tailStart, size - tailStart);
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tail.readUInt32LE(i) === EOCD) {
        end = i;
        break;
      }
    }
    if (end < 0) throw new Error('not a ZIP archive (no end of central directory)');
    let count = tail.readUInt16LE(end + 10);
    let dirSize = tail.readUInt32LE(end + 12);
    let dirOffset = tail.readUInt32LE(end + 16);
    // ZIP64: the real values are in the ZIP64 end record the locator points at.
    if (end >= 20 && tail.readUInt32LE(end - 20) === EOCD64_LOCATOR) {
      const record = await readAt(handle, Number(tail.readBigUInt64LE(end - 20 + 8)), 56);
      if (record.readUInt32LE(0) === EOCD64) {
        count = Number(record.readBigUInt64LE(32));
        dirSize = Number(record.readBigUInt64LE(40));
        dirOffset = Number(record.readBigUInt64LE(48));
      }
    }
    const dir = await readAt(handle, dirOffset, dirSize);
    const entries: ZipEntry[] = [];
    let at = 0;
    for (let i = 0; i < count && at + 46 <= dir.length; i++) {
      if (dir.readUInt32LE(at) !== CENTRAL) throw new Error('a broken central directory');
      const flags = dir.readUInt16LE(at + 8);
      const nameLength = dir.readUInt16LE(at + 28);
      const extraLength = dir.readUInt16LE(at + 30);
      const commentLength = dir.readUInt16LE(at + 32);
      const nameBytes = dir.subarray(at + 46, at + 46 + nameLength);
      const name = nameBytes.toString(flags & 0x800 ? 'utf8' : 'latin1');
      let size = dir.readUInt32LE(at + 24);
      let compressedSize = dir.readUInt32LE(at + 20);
      let localOffset = dir.readUInt32LE(at + 42);
      // ZIP64 extra field: the values that are 0xffffffff above, in this order.
      const extra = dir.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
      for (let x = 0; x + 4 <= extra.length;) {
        const id = extra.readUInt16LE(x);
        const length = extra.readUInt16LE(x + 2);
        if (id === 0x0001) {
          let p = x + 4;
          if (size === 0xffffffff) {
            size = Number(extra.readBigUInt64LE(p));
            p += 8;
          }
          if (compressedSize === 0xffffffff) {
            compressedSize = Number(extra.readBigUInt64LE(p));
            p += 8;
          }
          if (localOffset === 0xffffffff) localOffset = Number(extra.readBigUInt64LE(p));
        }
        x += 4 + length;
      }
      entries.push({
        name,
        method: dir.readUInt16LE(at + 10),
        compressedSize,
        size,
        crc32: dir.readUInt32LE(at + 16) >>> 0,
        localOffset,
        isDirectory: name.endsWith('/'),
      });
      at += 46 + nameLength + extraLength + commentLength;
    }
    return entries;
  } finally {
    await handle.close();
  }
}

/** A stream of the unpacked bytes of one entry. */
export async function openZipEntry(file: string, entry: ZipEntry): Promise<Readable> {
  if (entry.method !== 0 && entry.method !== 8) throw new Error(`unsupported compression method ${entry.method}`);
  const handle = await fsp.open(file, 'r');
  let header: Buffer;
  try {
    header = await readAt(handle, entry.localOffset, 30);
  } finally {
    await handle.close();
  }
  if (header.length < 30 || header.readUInt32LE(0) !== LOCAL) throw new Error('a broken local header');
  const dataStart = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
  if (entry.compressedSize === 0) return fs.createReadStream(file, { start: dataStart, end: dataStart - 1 });
  const raw = fs.createReadStream(file, { start: dataStart, end: dataStart + entry.compressedSize - 1 });
  return entry.method === 0 ? raw : raw.pipe(zlib.createInflateRaw());
}

/**
 * The game file inside an archive: the largest file whose extension is one of `extensions` (any file when none
 * matches). Null for an archive without files.
 */
export function pickGameEntry(entries: readonly ZipEntry[], extensions: readonly string[]): ZipEntry | null {
  const files = entries.filter((entry) => !entry.isDirectory && !entry.name.startsWith('__MACOSX/'));
  const ext = (name: string): string => name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  const games = files.filter((entry) => extensions.includes(ext(entry.name)));
  const pool = games.length ? games : files;
  return pool.reduce<ZipEntry | null>((best, entry) => (!best || entry.size > best.size ? entry : best), null);
}
