import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import zlib from 'node:zlib';
import { listZipEntries, openZipEntry, pickGameEntry } from '../fs/zipRead.ts';

/**
 * What identifies a game in OpenVGDB, read from the game file: its hashes, the serial of a disc, its normalized name
 * and the regions written in its name. The rules follow OpenEmu (GameInfoHelper.swift): MD5 of the whole file in
 * upper case, without the ROM header the database does not count (NES, Atari 7800, Lynx), the serial of a disc, the
 * extensionless file name. A .zip is hashed by the game file inside it; disc images are not hashed (slow, and the
 * database holds hashes of the .bin tracks, not of the images the console uses).
 */

/** Extensions of disc images and their side files: identified by the serial, never hashed. */
export const DISC_EXTENSIONS: readonly string[] = ['img', 'iso', 'bin', 'cue', 'ccd', 'mdf', 'chd', 'pbp', 'cso', 'ecm'];
export const isDiscFile = (file: string): boolean => DISC_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase());

// ── Names and regions ────────────────────────────────────────────────────────────

/**
 * A name as it is compared: lower case, without region and dump tags in brackets ("(USA)", "[!]", "(Rev 1)"),
 * "Legend of Zelda, The" as "the legend of zelda", "&" as "and", punctuation as spaces.
 */
export function normalizeName(name: string): string {
  // The name comes without its extension: "Game 2.0" keeps its ".0".
  let text = name
    .replace(/\([^)]*\)|\[[^\]]*\]|\{[^}]*\}/g, ' ')
    .replace(/_/g, ' ')
    .trim();
  // "Title, The" (and its French, German, Spanish, Italian forms) is "The Title".
  const article = /^(.*?),\s*(the|a|an|le|la|les|l'|der|die|das|el|los|las|il|lo|gli)\s*(?=$|-|:)/i.exec(text);
  if (article) text = `${article[2]} ${article[1]}${text.slice(article[0].length)}`;
  return text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Region names of OpenVGDB (REGIONS.regionName) for the codes found in game names. */
const REGION_CODES: Readonly<Record<string, string>> = {
  usa: 'USA',
  us: 'USA',
  u: 'USA',
  'north america': 'USA',
  ntsc: 'USA',
  'ntsc-u': 'USA',
  europe: 'Europe',
  eur: 'Europe',
  eu: 'Europe',
  e: 'Europe',
  pal: 'Europe',
  uk: 'UK',
  germany: 'Germany',
  g: 'Germany',
  france: 'France',
  f: 'France',
  spain: 'Spain',
  s: 'Spain',
  italy: 'Italy',
  i: 'Italy',
  netherlands: 'Netherlands',
  sweden: 'Sweden',
  australia: 'Australia',
  a: 'Australia',
  japan: 'Japan',
  jp: 'Japan',
  jpn: 'Japan',
  j: 'Japan',
  'ntsc-j': 'Japan',
  korea: 'Korea',
  k: 'Korea',
  china: 'China',
  c: 'China',
  brazil: 'Brazil',
  b: 'Brazil',
  asia: 'Asia',
  world: 'World',
  w: 'World',
};

/** The regions written in a game name: "(USA, Europe)", "(J)", "(Japan) (Rev 1)" → ["USA", "Europe"], ["Japan"]. */
export function regionsFromName(name: string): string[] {
  const found: string[] = [];
  for (const group of name.matchAll(/\(([^)]*)\)/g)) {
    for (const part of (group[1] ?? '').split(/[,/+]/)) {
      const region = REGION_CODES[part.trim().toLowerCase()];
      if (region && !found.includes(region)) found.push(region);
    }
  }
  return found;
}

/** The order of regions when the name says none, or none of its regions has a cover. */
export const REGION_PREFERENCE: readonly string[] = ['USA', 'Europe', 'Japan', 'World'];

export interface ReleaseCandidate {
  /** REGIONS.regionName ("USA", "USA, Europe", …); null when unknown. */
  region: string | null;
  /** The front cover link of the database (RELEASES.releaseCoverFront); null when it has none. */
  coverUrl: string | null;
  title: string | null;
}

const regionParts = (region: string | null): string[] => (region ?? '').split(',').map((part) => part.trim().toLowerCase());

/**
 * The release to take the cover of: one of the regions of the file name (in their order), then USA, Europe, Japan,
 * World; otherwise the first one. Europe in the name also matches the European countries of the database.
 */
export function pickRelease<T extends ReleaseCandidate>(releases: readonly T[], wanted: readonly string[]): T | null {
  if (!releases.length) return null;
  const european = ['uk', 'germany', 'france', 'spain', 'italy', 'netherlands', 'sweden', 'europe'];
  const matches = (release: T, region: string): boolean => {
    const parts = regionParts(release.region);
    const want = region.toLowerCase();
    return parts.includes(want) || (want === 'europe' && parts.some((part) => european.includes(part)));
  };
  for (const region of [...wanted, ...REGION_PREFERENCE]) {
    const hit = releases.find((release) => matches(release, region));
    if (hit) return hit;
  }
  return releases[0] ?? null;
}

// ── Disc serials ────────────────────────────────────────────────────────────

/**
 * The serial of a PlayStation disc as OpenVGDB writes it ("SLUS-00594"), from the BOOT line of SYSTEM.CNF
 * ("BOOT = cdrom:\SLUS_005.94;1"). Null when there is no boot file with a serial-like name.
 */
export function serialFromSystemCnf(text: string): string | null {
  const boot = /^\s*BOOT2?\s*=\s*(\S+)/im.exec(text)?.[1];
  if (!boot) return null;
  const file =
    boot
      .split(/[\\/:]/)
      .pop()
      ?.replace(/;\d+$/, '') ?? '';
  const match = /^([A-Z]{4})[_-]?(\d{3})\.?(\d{2})/i.exec(file);
  return match ? `${match[1]!.toUpperCase()}-${match[2]}${match[3]}` : null;
}

const SECTOR = 2048;
const RAW_SECTOR = 2352;
const SYNC = Buffer.from([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00]);

/** Reads one 2048-byte sector of an image, whatever its sector size (raw 2352 or plain 2048). */
type SectorReader = (lba: number) => Promise<Buffer>;

async function sectorReader(handle: fsp.FileHandle): Promise<SectorReader | null> {
  const { size } = await handle.stat();
  const probe = Buffer.alloc(16);
  // Raw sectors begin with the sync pattern; the mode byte tells where the 2048 data bytes start.
  if (
    size % RAW_SECTOR === 0 &&
    (await handle.read(probe, 0, 16, 16 * RAW_SECTOR)).bytesRead === 16 &&
    probe.subarray(0, 12).equals(SYNC)
  ) {
    const offset = probe[15] === 2 ? 24 : 16;
    return async (lba) => {
      const buffer = Buffer.alloc(SECTOR);
      await handle.read(buffer, 0, SECTOR, lba * RAW_SECTOR + offset);
      return buffer;
    };
  }
  if (size % SECTOR === 0) {
    return async (lba) => {
      const buffer = Buffer.alloc(SECTOR);
      await handle.read(buffer, 0, SECTOR, lba * SECTOR);
      return buffer;
    };
  }
  return null;
}

/** A file of the root directory of an ISO 9660 disc, by name (any case, without ";1"); null when absent. */
async function readRootFile(read: SectorReader, wanted: string, maxBytes: number): Promise<Buffer | null> {
  const pvd = await read(16);
  if (pvd[0] !== 1 || pvd.toString('latin1', 1, 6) !== 'CD001') return null;
  const rootLba = pvd.readUInt32LE(156 + 2);
  const rootSize = pvd.readUInt32LE(156 + 10);
  for (let sector = 0; sector * SECTOR < Math.min(rootSize, 64 * SECTOR); sector++) {
    const block = await read(rootLba + sector);
    for (let at = 0; at < SECTOR;) {
      const length = block[at] ?? 0;
      if (length === 0) break;
      const nameLength = block[at + 32] ?? 0;
      const name = block.toString('latin1', at + 33, at + 33 + nameLength).replace(/;\d+$/, '');
      if (name.toUpperCase() === wanted.toUpperCase()) {
        const lba = block.readUInt32LE(at + 2);
        const size = Math.min(block.readUInt32LE(at + 10), maxBytes);
        const parts: Buffer[] = [];
        for (let i = 0; i * SECTOR < size; i++) parts.push(await read(lba + i));
        return Buffer.concat(parts).subarray(0, size);
      }
      at += length;
    }
  }
  return null;
}

/** The serial of a PlayStation disc image (.img, .iso, .bin), read from SYSTEM.CNF; null when it has none. */
export async function readDiscSerial(file: string): Promise<string | null> {
  const handle = await fsp.open(file, 'r');
  try {
    const read = await sectorReader(handle);
    if (!read) return null;
    const cnf = await readRootFile(read, 'SYSTEM.CNF', 4096);
    return cnf ? serialFromSystemCnf(cnf.toString('latin1')) : null;
  } finally {
    await handle.close();
  }
}

// ── Hashes ────────────────────────────────────────────────────────────

/**
 * ROM headers the database does not count, by the system of OpenVGDB: skipped only when the file really starts with
 * one (`systemHeaderSizeBytes` of the SYSTEMS table, recognised by its magic bytes).
 */
const HEADERS: readonly { size: number; has: (head: Buffer) => boolean }[] = [
  { size: 16, has: (head) => head.toString('latin1', 0, 4) === 'NES\x1a' },
  { size: 128, has: (head) => head.toString('latin1', 1, 10) === 'ATARI7800' },
  { size: 64, has: (head) => head.toString('latin1', 0, 4) === 'LYNX' },
];

export interface RomHashes {
  /** Upper-case hex, as OpenVGDB stores them. */
  md5: string;
  crc32: string;
  /** The bytes of a ROM header that were left out (0 for none). */
  headerSize: number;
}

/** MD5 and CRC32 of a stream, without the first `skip` bytes. */
async function hashStream(stream: Readable, skip: (head: Buffer) => number): Promise<RomHashes> {
  const md5 = crypto.createHash('md5');
  let crc = 0;
  let headerSize = -1;
  let pending = Buffer.alloc(0);
  for await (const chunk of stream as AsyncIterable<Buffer>) {
    let data = chunk;
    if (headerSize < 0) {
      pending = Buffer.concat([pending, chunk]);
      if (pending.length < 256) continue;
      headerSize = skip(pending);
      data = pending.subarray(headerSize);
    }
    md5.update(data);
    crc = zlib.crc32(data, crc);
  }
  if (headerSize < 0) {
    headerSize = skip(pending);
    const data = pending.subarray(headerSize);
    md5.update(data);
    crc = zlib.crc32(data, crc);
  }
  return { md5: md5.digest('hex').toUpperCase(), crc32: (crc >>> 0).toString(16).toUpperCase().padStart(8, '0'), headerSize };
}

/** The header size to skip for a file that starts with `head`, among the header sizes of the systems searched. */
export function headerToSkip(head: Buffer, headerSizes: readonly number[]): number {
  return HEADERS.find((header) => headerSizes.includes(header.size) && header.has(head))?.size ?? 0;
}

/**
 * The hashes of a game file; for a .zip, of the game file inside it (`extensions`: the game extensions of the
 * platform). Null for disc images (not hashed) and archives without files.
 */
export async function hashGameFile(
  file: string,
  options: { headerSizes?: readonly number[]; extensions?: readonly string[] } = {},
): Promise<RomHashes | null> {
  if (isDiscFile(file)) return null;
  const skip = (head: Buffer): number => headerToSkip(head, options.headerSizes ?? []);
  if (path.extname(file).toLowerCase() === '.zip') {
    const entry = pickGameEntry(await listZipEntries(file), options.extensions ?? []);
    if (!entry || isDiscFile(entry.name)) return null;
    return hashStream(await openZipEntry(file, entry), skip);
  }
  return hashStream(fs.createReadStream(file), skip);
}
