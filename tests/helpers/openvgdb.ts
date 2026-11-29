import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import zlib from 'node:zlib';

/**
 * Fixtures of the cover search: a small database in the OpenVGDB schema, the games it knows, and PlayStation disc
 * images with a SYSTEM.CNF. Nothing here comes from the real database or the network.
 */

/** ROM bytes of the games, as the files on the card hold them (the NES one with a 16-byte iNES header). */
export const ROM = {
  pixelUsa: Buffer.from('pixel knight usa rom bytes'),
  nesBody: Buffer.from('castle climb rom body'),
  crcOnly: Buffer.from('a game known by its crc only'),
  /** A game whose release has no cover link in the database: only libretro-thumbnails has its picture. */
  noLink: Buffer.from('a game without a cover link'),
};
export const NES_HEADER = Buffer.concat([Buffer.from('NES\x1a', 'latin1'), Buffer.alloc(12)]);

const md5 = (data: Buffer): string => crypto.createHash('md5').update(data).digest('hex').toUpperCase();
const crc = (data: Buffer): string => (zlib.crc32(data) >>> 0).toString(16).toUpperCase().padStart(8, '0');

/** Cover URLs of the fixture releases. */
export const COVER = {
  pixelUsa: 'https://covers.example/pixel-usa.png',
  pixelEurope: 'https://covers.example/pixel-eu.png',
  pixelJapan: 'https://covers.example/pixel-jp.png',
  castle: 'https://covers.example/castle.png',
  spaceAgent: 'https://covers.example/space-agent.jpg',
  snesPixel: 'https://covers.example/snes-pixel.png',
  crcGame: 'https://covers.example/crc.png',
};

/** Writes the fixture database to `file`. */
export function buildDatabase(file: string): void {
  const db = new DatabaseSync(file);
  db.exec(`
    CREATE TABLE REGIONS (regionID INTEGER PRIMARY KEY AUTOINCREMENT, regionName TEXT);
    CREATE TABLE SYSTEMS (systemID INTEGER PRIMARY KEY AUTOINCREMENT, systemName TEXT, systemShortName TEXT,
      systemHeaderSizeBytes INTEGER, systemHashless INTEGER, systemHeader INTEGER, systemSerial TEXT, systemOEID TEXT);
    CREATE TABLE ROMs (romID INTEGER PRIMARY KEY AUTOINCREMENT, systemID INTEGER, regionID INTEGER, romHashCRC TEXT,
      romHashMD5 TEXT, romHashSHA1 TEXT, romSize INTEGER, romFileName TEXT, romExtensionlessFileName TEXT, romParent TEXT,
      romSerial TEXT, romHeader TEXT, romLanguage TEXT, TEMPromRegion TEXT, romDumpSource TEXT);
    CREATE TABLE RELEASES (releaseID INTEGER PRIMARY KEY AUTOINCREMENT, romID INTEGER, releaseTitleName TEXT,
      regionLocalizedID INTEGER, TEMPregionLocalizedName TEXT, TEMPsystemShortName TEXT, TEMPsystemName TEXT,
      releaseCoverFront TEXT, releaseCoverBack TEXT, releaseCoverCart TEXT, releaseCoverDisc TEXT, releaseDescription TEXT,
      releaseDeveloper TEXT, releasePublisher TEXT, releaseGenre TEXT, releaseDate TEXT, releaseReferenceURL TEXT,
      releaseReferenceImageURL TEXT);
    INSERT INTO REGIONS (regionID, regionName) VALUES (7, 'Europe'), (13, 'Japan'), (21, 'USA'), (29, 'USA, Europe');
    INSERT INTO SYSTEMS (systemID, systemShortName, systemHeaderSizeBytes, systemSerial, systemOEID) VALUES
      (20, 'GBA', NULL, NULL, 'openemu.system.gba'),
      (25, 'NES', 16, NULL, 'openemu.system.nes'),
      (26, 'SNES', NULL, NULL, 'openemu.system.snes'),
      (38, 'PSX', NULL, '1', 'openemu.system.psx');
  `);
  const rom = db.prepare(
    'INSERT INTO ROMs (romID, systemID, regionID, romHashCRC, romHashMD5, romExtensionlessFileName, romSerial) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  rom.run(1, 20, 21, crc(ROM.pixelUsa), md5(ROM.pixelUsa), 'Pixel Knight (USA)', null);
  rom.run(2, 20, 7, 'AAAAAAAA', 'A'.repeat(32), 'Pixel Knight (Europe) (En,Fr,De)', null);
  rom.run(3, 20, 13, 'BBBBBBBB', 'B'.repeat(32), 'Pixel Knight (Japan)', null);
  rom.run(4, 25, 21, crc(ROM.nesBody), md5(ROM.nesBody), 'Castle Climb (USA)', null);
  rom.run(5, 38, 21, null, null, 'Space Agent (USA) (Disc 1)', 'SLUS-99994');
  rom.run(6, 26, 21, 'CCCCCCCC', 'C'.repeat(32), 'Snes Only Game (USA)', null);
  rom.run(7, 20, 21, crc(ROM.crcOnly), null, 'Crc Game (USA)', null);
  rom.run(8, 20, 21, 'DDDDDDDD', 'D'.repeat(32), 'Legend of Pixels, The (USA)', null);
  rom.run(9, 20, 21, crc(ROM.noLink), md5(ROM.noLink), 'Quest: Fire & Ice (USA)', null);
  rom.run(10, 38, 21, null, null, 'Space Agent (USA) (Disc 2) (v1.0)', 'SLUS-99976');
  const release = db.prepare('INSERT INTO RELEASES (romID, releaseTitleName, regionLocalizedID, releaseCoverFront) VALUES (?, ?, ?, ?)');
  release.run(1, 'Pixel Knight', 21, COVER.pixelUsa);
  release.run(2, 'Pixel Knight', 7, COVER.pixelEurope);
  release.run(3, 'Pixel Knight', 13, COVER.pixelJapan);
  release.run(4, 'Castle Climb', 21, COVER.castle);
  release.run(5, 'Space Agent', 21, COVER.spaceAgent);
  release.run(6, 'Snes Only Game', 21, COVER.snesPixel);
  release.run(7, 'Crc Game', 21, COVER.crcGame);
  release.run(8, 'The Legend of Pixels', 21, 'https://covers.example/legend.png');
  release.run(9, 'Quest: Fire & Ice', 21, null);
  db.close();
}

// ── Disc images ────────────────────────────────────────────────────────────

const SECTOR = 2048;

/** A minimal ISO 9660 disc (2048-byte sectors) whose root holds SYSTEM.CNF with `boot`. */
export function isoWithSystemCnf(boot: string): Buffer {
  const sectors = 24;
  const disc = Buffer.alloc(sectors * SECTOR);
  const dirRecord = (lba: number, size: number, name: string, flags: number): Buffer => {
    const nameBytes = Buffer.from(name, 'latin1');
    const length = 33 + nameBytes.length + (nameBytes.length % 2 === 0 ? 1 : 0);
    const record = Buffer.alloc(length);
    record[0] = length;
    record.writeUInt32LE(lba, 2);
    record.writeUInt32BE(lba, 6);
    record.writeUInt32LE(size, 10);
    record.writeUInt32BE(size, 14);
    record[25] = flags;
    record[32] = nameBytes.length;
    nameBytes.copy(record, 33);
    return record;
  };
  const pvd = disc.subarray(16 * SECTOR, 17 * SECTOR);
  pvd[0] = 1;
  pvd.write('CD001', 1, 'latin1');
  dirRecord(18, SECTOR, '\0', 2).copy(pvd, 156);
  const cnf = Buffer.from(`BOOT = ${boot}\r\nTCB = 4\r\nEVENT = 10\r\nSTACK = 801FFFF0\r\n`, 'latin1');
  const dir = disc.subarray(18 * SECTOR, 19 * SECTOR);
  let at = 0;
  for (const record of [
    dirRecord(18, SECTOR, '\0', 2),
    dirRecord(18, SECTOR, '\x01', 2),
    dirRecord(19, 3000, 'SLUS_999.94;1', 0),
    dirRecord(20, cnf.length, 'SYSTEM.CNF;1', 0),
  ]) {
    record.copy(dir, at);
    at += record.length;
  }
  cnf.copy(disc, 20 * SECTOR);
  return disc;
}

/** The same disc as raw MODE2/2352 sectors (sync, header, subheader, then the 2048 data bytes), like a PS1 .img. */
export function toRawMode2(iso: Buffer): Buffer {
  const count = iso.length / SECTOR;
  const raw = Buffer.alloc(count * 2352);
  for (let i = 0; i < count; i++) {
    const sector = raw.subarray(i * 2352, (i + 1) * 2352);
    Buffer.from([0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00]).copy(sector, 0);
    sector[15] = 2; // mode 2
    iso.copy(sector, 24, i * SECTOR, (i + 1) * SECTOR);
  }
  return raw;
}

/** Writes `data` to `file`, creating the folder. */
export async function put(file: string, data: Buffer | string): Promise<string> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
  return file;
}
