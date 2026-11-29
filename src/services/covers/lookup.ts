import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import {
  hashGameFile,
  isDiscFile,
  normalizeName,
  pickRelease,
  readDiscSerial,
  regionsFromName,
  type ReleaseCandidate,
} from './identify.ts';
import { libretroCoverUrls } from './libretro.ts';

/**
 * Finding the front cover of a game in OpenVGDB, step by step until a match that has a picture to download (the link
 * of the database, or the libretro-thumbnails picture of the same game, see libretro.ts):
 *   1. the hash of the game file (MD5, then CRC32; a .zip by the game inside it; disc images are not hashed);
 *   2. the serial of a disc (SYSTEM.CNF of a PlayStation image) for systems that the database identifies by serial;
 *   3. the file name without its extension, normalized (no case, no region or dump tags).
 * Every query is limited to the systems of the platform folder (`openvgdb` of the platform in the console's profile).
 * When several releases match, the region of the file name wins, then USA, Europe, Japan, World.
 */

export interface CoverQuery {
  /** The game file on the card. */
  file: string;
  /** OpenVGDB system identifiers of the platform (`openemu.system.psx`, …). */
  systems: readonly string[];
  /** The game extensions of the platform: which file inside a .zip is the game. */
  extensions?: readonly string[];
  /** Other names of the game to try after the file name (its title in the CSV). */
  extraNames?: readonly string[];
}

export type MatchedBy = 'md5' | 'crc32' | 'serial' | 'name';

export interface CoverCandidate extends ReleaseCandidate {
  /** The No-Intro / Redump name of the ROM (ROMs.romExtensionlessFileName). */
  romName: string | null;
  /** SYSTEMS.systemShortName of the ROM. */
  system: string | null;
  /** The picture URLs to try, in order: the link of the database, then libretro-thumbnails. */
  urls: string[];
}

export interface CoverMatch extends CoverCandidate {
  matchedBy: MatchedBy;
}

interface SystemRow {
  systemID: number;
  headerSize: number;
  serial: boolean;
}

const placeholders = (count: number): string => Array.from({ length: count }, () => '?').join(', ');

function systemsOf(db: DatabaseSync, oeids: readonly string[]): SystemRow[] {
  if (!oeids.length) return [];
  return db
    .prepare(`SELECT systemID, systemHeaderSizeBytes, systemSerial FROM SYSTEMS WHERE systemOEID IN (${placeholders(oeids.length)})`)
    .all(...oeids)
    .map((row) => ({
      systemID: Number(row.systemID),
      headerSize: Number(row.systemHeaderSizeBytes ?? 0),
      serial: String(row.systemSerial ?? '') === '1',
    }));
}

/** The ROMs of the given systems with a column equal to the value. */
function romsBy(
  db: DatabaseSync,
  column: 'romHashMD5' | 'romHashCRC' | 'romSerial',
  value: string,
  systemIds: readonly number[],
): number[] {
  return db
    .prepare(`SELECT romID FROM ROMs WHERE ${column} = ? AND systemID IN (${placeholders(systemIds.length)})`)
    .all(value, ...systemIds)
    .map((row) => Number(row.romID));
}

function romsByName(db: DatabaseSync, name: string, systemIds: readonly number[]): number[] {
  return db
    .prepare(
      `SELECT DISTINCT n.romID FROM RGM_NAMES n JOIN ROMs r ON r.romID = n.romID WHERE n.normName = ? AND r.systemID IN (${placeholders(systemIds.length)})`,
    )
    .all(name, ...systemIds)
    .map((row) => Number(row.romID));
}

/**
 * The releases of these ROMs (a ROM without a release counts with its own region), each with the pictures it can
 * give: the cover link of the database and the libretro-thumbnails picture named after the ROM. Only candidates with
 * at least one picture.
 */
export function coverCandidates(db: DatabaseSync, romIds: readonly number[]): CoverCandidate[] {
  if (!romIds.length) return [];
  return db
    .prepare(
      `SELECT rel.releaseTitleName AS title, rel.releaseCoverFront AS url, COALESCE(relRegion.regionName, romRegion.regionName) AS region,
              r.romExtensionlessFileName AS romName, s.systemShortName AS system
       FROM ROMs r
       JOIN SYSTEMS s ON s.systemID = r.systemID
       LEFT JOIN RELEASES rel ON rel.romID = r.romID
       LEFT JOIN REGIONS relRegion ON relRegion.regionID = rel.regionLocalizedID
       LEFT JOIN REGIONS romRegion ON romRegion.regionID = r.regionID
       WHERE r.romID IN (${placeholders(romIds.length)})
       ORDER BY rel.releaseID, r.romID`,
    )
    .all(...romIds)
    .map((row) => {
      const coverUrl = usableCoverUrl(row.url);
      const romName = typeof row.romName === 'string' ? row.romName : null;
      const system = typeof row.system === 'string' ? row.system : null;
      const libretro = libretroCoverUrls(system, romName);
      return {
        title: typeof row.title === 'string' ? row.title : null,
        coverUrl,
        region: typeof row.region === 'string' ? row.region : null,
        romName,
        system,
        urls: coverUrl ? [coverUrl, ...libretro] : libretro,
      };
    })
    .filter((candidate) => candidate.urls.length > 0);
}

/**
 * Sites that refuse automated requests (HTTP 403 to any client that is not a browser): their links in the database are
 * never asked, the libretro pictures are tried instead. GameFAQs is where most console entries of OpenVGDB point.
 */
const REFUSING_HOSTS = ['gamefaqs.gamespot.com', 'gamespot.com'];

/** The database link of a cover when the application may ask for it: an https address on a site that accepts it. */
export function usableCoverUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    return REFUSING_HOSTS.some((refused) => host === refused || host.endsWith(`.${refused}`)) ? null : url.href;
  } catch {
    return null;
  }
}

/** At most this many libretro-thumbnails URLs are tried for a game (a missing picture is a quick 404). */
const MAX_LIBRETRO_URLS = 4;

const discNumber = (name: string): number | null => {
  const match = /\bDisc\s*(\d+)/i.exec(name);
  return match ? Number(match[1]) : null;
};

/**
 * The URLs of the chosen release, then the libretro pictures of the other matched ROMs of the same region (the
 * same game under another revision or disc name), the file's disc first; libretro URLs are capped.
 */
function withOtherPictures(release: CoverCandidate, candidates: readonly CoverCandidate[], disc: number | null): string[] {
  const others = candidates
    .filter((candidate) => candidate !== release && candidate.region === release.region)
    .sort((a, b) => Number(discNumber(b.romName ?? '') === disc) - Number(discNumber(a.romName ?? '') === disc))
    .flatMap((candidate) => candidate.urls.filter((url) => url !== candidate.coverUrl));
  const urls = [...new Set([...release.urls, ...others])];
  const database = release.coverUrl ? [release.coverUrl] : [];
  return [...database, ...urls.filter((url) => url !== release.coverUrl).slice(0, MAX_LIBRETRO_URLS)];
}

/** The cover of a game, or null when the database has none for it. */
export async function lookupCover(db: DatabaseSync, query: CoverQuery): Promise<CoverMatch | null> {
  const systems = systemsOf(db, query.systems);
  if (!systems.length) return null;
  const ids = systems.map((system) => system.systemID);
  const stem = path.basename(query.file, path.extname(query.file));
  const wanted = regionsFromName(stem);
  const disc = discNumber(stem);
  const found = (romIds: number[], matchedBy: MatchedBy): CoverMatch | null => {
    const candidates = coverCandidates(db, romIds);
    // The disc of the file name first, so that "Disc 2" takes the picture of disc 2 when the database has one.
    const sameDisc = disc === null ? candidates : candidates.filter((candidate) => discNumber(candidate.romName ?? '') === disc);
    const release = pickRelease(sameDisc.length ? sameDisc : candidates, wanted);
    return release ? { ...release, urls: withOtherPictures(release, candidates, disc), matchedBy } : null;
  };

  // 1. The hash (not for discs).
  if (!isDiscFile(query.file)) {
    const hashes = await hashGameFile(query.file, {
      headerSizes: systems.map((system) => system.headerSize).filter((size) => size > 0),
      extensions: query.extensions,
    }).catch(() => null);
    if (hashes) {
      const byMd5 = found(romsBy(db, 'romHashMD5', hashes.md5, ids), 'md5');
      if (byMd5) return byMd5;
      const byCrc = found(romsBy(db, 'romHashCRC', hashes.crc32, ids), 'crc32');
      if (byCrc) return byCrc;
    }
  }

  // 2. The serial of a disc.
  const serialSystems = systems.filter((system) => system.serial).map((system) => system.systemID);
  if (serialSystems.length && isDiscFile(query.file)) {
    const serial = await readDiscSerial(query.file).catch(() => null);
    if (serial) {
      const bySerial = found(romsBy(db, 'romSerial', serial.toUpperCase(), serialSystems), 'serial');
      if (bySerial) return bySerial;
    }
  }

  // 3. The name: the file name, then the other names of the game.
  for (const name of [stem, ...(query.extraNames ?? [])]) {
    const norm = normalizeName(name);
    if (!norm) continue;
    const byName = found(romsByName(db, norm, ids), 'name');
    if (byName) return byName;
  }
  return null;
}
