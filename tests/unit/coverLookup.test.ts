import { work } from '../helpers/env.ts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { prepareDatabase } from '../../src/services/covers/database.ts';
import {
  hashGameFile,
  normalizeName,
  pickRelease,
  readDiscSerial,
  regionsFromName,
  serialFromSystemCnf,
} from '../../src/services/covers/identify.ts';
import { followThumbnailLink, libretroCoverUrl, libretroCoverUrls, thumbnailName } from '../../src/services/covers/libretro.ts';
import { lookupCover, usableCoverUrl } from '../../src/services/covers/lookup.ts';
import { zipAtomic } from '../../src/services/fs/zip.ts';
import { COVER, NES_HEADER, ROM, buildDatabase, isoWithSystemCnf, put, toRawMode2 } from '../helpers/openvgdb.ts';

const dbFile = path.join(work, 'openvgdb.sqlite');
buildDatabase(dbFile);
prepareDatabase(dbFile);
const db = new DatabaseSync(dbFile, { readOnly: true });
const card = path.join(work, 'card');
const GBA = ['openemu.system.gba'];

test('names are compared without case, region and dump tags, articles moved to the front', () => {
  assert.equal(normalizeName('Pixel Knight (Europe) (En,Fr,De) [!]'), 'pixel knight');
  assert.equal(normalizeName('PIXEL_KNIGHT'), 'pixel knight');
  assert.equal(normalizeName('Legend of Pixels, The (USA)'), 'the legend of pixels');
  assert.equal(normalizeName('Tom & Jerry - The Movie'), 'tom and jerry the movie');
  assert.equal(normalizeName('Game 2.0'), 'game 2 0', 'a version number is not cut as an extension');
});

test('regions are read from the tags of a name, full or GoodTools-style', () => {
  assert.deepEqual(regionsFromName('Pixel Knight (USA, Europe) (Rev 1)'), ['USA', 'Europe']);
  assert.deepEqual(regionsFromName('Pixel Knight (J) [!]'), ['Japan']);
  assert.deepEqual(regionsFromName('Pixel Knight (Germany)'), ['Germany']);
  assert.deepEqual(regionsFromName('Pixel Knight'), []);
});

test('the release: the region of the file name first, otherwise USA, Europe, Japan', () => {
  const releases = [
    { region: 'Japan', coverUrl: 'jp', title: null },
    { region: 'Europe', coverUrl: 'eu', title: null },
    { region: 'USA', coverUrl: 'us', title: null },
  ];
  assert.equal(pickRelease(releases, ['Europe'])?.coverUrl, 'eu');
  assert.equal(pickRelease(releases, ['Japan'])?.coverUrl, 'jp');
  assert.equal(pickRelease(releases, [])?.coverUrl, 'us', 'no region in the name: USA');
  assert.equal(pickRelease(releases.slice(0, 2), [])?.coverUrl, 'eu', 'no USA release: Europe');
  assert.equal(pickRelease([{ region: 'USA, Europe', coverUrl: 'both', title: null }], ['Europe'])?.coverUrl, 'both', 'a combined region');
  assert.equal(pickRelease([{ region: 'Germany', coverUrl: 'de', title: null }, ...releases.slice(0, 1)], ['Europe'])?.coverUrl, 'de');
  assert.equal(pickRelease([{ region: 'Korea', coverUrl: 'kr', title: null }], [])?.coverUrl, 'kr', 'otherwise the first one');
  assert.equal(pickRelease([], ['USA']), null);
});

test('the serial of a PlayStation disc comes from SYSTEM.CNF, in the form of the database', async () => {
  assert.equal(serialFromSystemCnf('BOOT = cdrom:\\SLUS_999.94;1\r\nTCB = 4'), 'SLUS-99994');
  assert.equal(serialFromSystemCnf('BOOT=cdrom:\\SCES_123.45;1'), 'SCES-12345');
  assert.equal(serialFromSystemCnf('BOOT = cdrom0:\\SLPS_001.23;1'), 'SLPS-00123');
  assert.equal(serialFromSystemCnf('BOOT = cdrom:\\PSX.EXE;1'), null, 'an old disc without a serial file');
  assert.equal(serialFromSystemCnf('TCB = 4'), null);

  const iso = isoWithSystemCnf('cdrom:\\SLUS_999.94;1');
  assert.equal(await readDiscSerial(await put(path.join(card, 'PS', 'Plain.iso'), iso)), 'SLUS-99994', '2048-byte sectors');
  assert.equal(
    await readDiscSerial(await put(path.join(card, 'PS', 'Raw Disc - One.img'), toRawMode2(iso))),
    'SLUS-99994',
    'raw MODE2/2352',
  );
  assert.equal(await readDiscSerial(await put(path.join(card, 'PS', 'Not A Disc.img'), Buffer.alloc(2352 * 20))), null);
});

test('hashes: the whole file in upper case; the iNES header is left out; a .zip by the game inside; discs are not hashed', async () => {
  const md5 = (data: Buffer): string => crypto.createHash('md5').update(data).digest('hex').toUpperCase();
  const plain = await hashGameFile(await put(path.join(card, 'GBA', 'Pixel.gba'), ROM.pixelUsa));
  assert.equal(plain?.md5, md5(ROM.pixelUsa));
  assert.match(plain?.crc32 ?? '', /^[0-9A-F]{8}$/);

  const nes = await put(path.join(card, 'FC', 'Castle.nes'), Buffer.concat([NES_HEADER, ROM.nesBody]));
  assert.equal((await hashGameFile(nes, { headerSizes: [16] }))?.md5, md5(ROM.nesBody), 'the header the database does not count');
  assert.equal((await hashGameFile(nes, { headerSizes: [] }))?.headerSize, 0, 'no header size for the system: the whole file');

  const inner = await put(path.join(work, 'src', 'Pixel Knight (USA).gba'), ROM.pixelUsa);
  const zip = path.join(card, 'GBA', 'Pixel Knight Zipped.zip');
  await zipAtomic([{ path: inner }], 'Pixel Knight (USA).gba', zip, ROM.pixelUsa.length);
  assert.equal((await hashGameFile(zip, { extensions: ['gba'] }))?.md5, md5(ROM.pixelUsa), 'the game inside the archive, not the archive');

  assert.equal(await hashGameFile(await put(path.join(card, 'PS', 'Hashless.img'), Buffer.alloc(4704))), null);
});

test('lookup step 1: the MD5 of the file (and the release of the file region)', async () => {
  const file = await put(path.join(card, 'GBA', 'My Copy.gba'), ROM.pixelUsa);
  const match = await lookupCover(db, { file, systems: GBA });
  assert.equal(match?.matchedBy, 'md5');
  assert.equal(match?.coverUrl, COVER.pixelUsa);
});

test('lookup step 1: the CRC32 when the database has no MD5 of the game', async () => {
  const match = await lookupCover(db, { file: await put(path.join(card, 'GBA', 'Unknown Name.gba'), ROM.crcOnly), systems: GBA });
  assert.equal(match?.matchedBy, 'crc32');
  assert.equal(match?.coverUrl, COVER.crcGame);
});

test('lookup step 1: a headered NES file and a zipped ROM are found by their hash', async () => {
  const nes = await put(path.join(card, 'FC', 'Some Name.nes'), Buffer.concat([NES_HEADER, ROM.nesBody]));
  assert.equal((await lookupCover(db, { file: nes, systems: ['openemu.system.nes'] }))?.coverUrl, COVER.castle);
  const zip = path.join(card, 'GBA', 'Pixel Knight Zipped.zip');
  const match = await lookupCover(db, { file: zip, systems: GBA, extensions: ['gba'] });
  assert.equal(match?.matchedBy, 'md5');
});

test('lookup step 2: a PlayStation image by the serial of SYSTEM.CNF (not hashed)', async () => {
  const img = await put(path.join(card, 'PS', 'SA - Disc One.img'), toRawMode2(isoWithSystemCnf('cdrom:\\SLUS_999.94;1')));
  const match = await lookupCover(db, { file: img, systems: ['openemu.system.psx'] });
  assert.equal(match?.matchedBy, 'serial');
  assert.equal(match?.coverUrl, COVER.spaceAgent);
});

test('lookup step 3: the file name with region tags; the region of the name picks the release', async () => {
  const unknownBytes = Buffer.from('bytes the database does not know');
  const europe = await lookupCover(db, {
    file: await put(path.join(card, 'GBA', 'Pixel Knight (Europe) [!].gba'), unknownBytes),
    systems: GBA,
  });
  assert.equal(europe?.matchedBy, 'name');
  assert.equal(europe?.coverUrl, COVER.pixelEurope);
  const japan = await lookupCover(db, { file: await put(path.join(card, 'GBA', 'pixel_knight (J).gba'), unknownBytes), systems: GBA });
  assert.equal(japan?.coverUrl, COVER.pixelJapan);
  const plain = await lookupCover(db, { file: await put(path.join(card, 'GBA', 'Pixel Knight.gba'), unknownBytes), systems: GBA });
  assert.equal(plain?.coverUrl, COVER.pixelUsa, 'no region in the name: USA');
  const article = await lookupCover(db, {
    file: await put(path.join(card, 'GBA', 'The Legend of Pixels.gba'), unknownBytes),
    systems: GBA,
  });
  assert.equal(article?.matchedBy, 'name');
  const byTitle = await lookupCover(db, {
    file: await put(path.join(card, 'GBA', 'pk.gba'), unknownBytes),
    systems: GBA,
    extraNames: ['Pixel Knight'],
  });
  assert.equal(byTitle?.coverUrl, COVER.pixelUsa, 'the CSV title after the file name');
});

test('only the systems of the platform are searched; nothing found gives null', async () => {
  const other = await put(path.join(card, 'GBA', 'Snes Only Game.gba'), Buffer.from('x'));
  assert.equal(await lookupCover(db, { file: other, systems: GBA }), null, 'a game of another system is not taken');
  assert.equal((await lookupCover(db, { file: other, systems: ['openemu.system.snes'] }))?.coverUrl, COVER.snesPixel);
  assert.equal(
    await lookupCover(db, { file: await put(path.join(card, 'GBA', 'Nothing Like It.gba'), Buffer.from('y')), systems: GBA }),
    null,
  );
  assert.equal(await lookupCover(db, { file: other, systems: [] }), null, 'a platform without OpenVGDB systems');
});

const LIBRETRO_GBA = 'https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/Named_Boxarts/';

test('libretro-thumbnails: the picture is named after the No-Intro name, with its special characters replaced', () => {
  assert.equal(thumbnailName('Quest: Fire & Ice (USA)'), 'Quest_ Fire _ Ice (USA)');
  assert.equal(libretroCoverUrl('GBA', 'Pixel Knight (USA)'), `${LIBRETRO_GBA}Pixel%20Knight%20(USA).png`);
  assert.equal(
    libretroCoverUrl('PSX', 'Space Agent (USA) (Disc 1)'),
    'https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation/master/Named_Boxarts/Space%20Agent%20(USA)%20(Disc%201).png',
  );
  assert.equal(libretroCoverUrl('Arcade', 'pacman'), null, 'a system without a repository');
  assert.equal(libretroCoverUrl('GBA', null), null);
});

test('libretro-thumbnails: a symbolic link (the name of the shared picture) leads to that picture', () => {
  const url = `${LIBRETRO_GBA}Disc%202.png`;
  assert.equal(followThumbnailLink(url, Buffer.from('Space Agent (USA).png')), `${LIBRETRO_GBA}Space%20Agent%20(USA).png`);
  assert.equal(followThumbnailLink(url, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), null, 'a real PNG');
  assert.equal(followThumbnailLink(url, Buffer.from('../../etc/passwd.png')), null, 'never outside the folder');
  assert.equal(followThumbnailLink(url, Buffer.from('<html>404</html>')), null);
});

test('a match gives the link of the database first, then the libretro picture; a release without a link has only libretro', async () => {
  const known = await lookupCover(db, { file: await put(path.join(card, 'GBA', 'Linked.gba'), ROM.pixelUsa), systems: GBA });
  assert.deepEqual(known?.urls, [COVER.pixelUsa, `${LIBRETRO_GBA}Pixel%20Knight%20(USA).png`]);
  const noLink = await lookupCover(db, { file: await put(path.join(card, 'GBA', 'No Link.gba'), ROM.noLink), systems: GBA });
  assert.equal(noLink?.coverUrl, null);
  assert.equal(noLink?.romName, 'Quest: Fire & Ice (USA)');
  assert.deepEqual(noLink?.urls, [`${LIBRETRO_GBA}Quest_%20Fire%20_%20Ice%20(USA).png`]);
});

const LIBRETRO_PS = 'https://raw.githubusercontent.com/libretro-thumbnails/Sony_-_PlayStation/master/Named_Boxarts/';

test('libretro-thumbnails: the name is also tried without its version tags, as newer Redump names have it', () => {
  assert.deepEqual(libretroCoverUrls('PSX', 'Space Agent (USA) (Disc 1) (v1.0)'), [
    `${LIBRETRO_PS}Space%20Agent%20(USA)%20(Disc%201)%20(v1.0).png`,
    `${LIBRETRO_PS}Space%20Agent%20(USA)%20(Disc%201).png`,
  ]);
  assert.equal(libretroCoverUrls('GBA', 'Pixel Knight (USA) (Rev 1)')[1], `${LIBRETRO_GBA}Pixel%20Knight%20(USA).png`);
  assert.deepEqual(libretroCoverUrls('GBA', 'Pixel Knight (USA)'), [`${LIBRETRO_GBA}Pixel%20Knight%20(USA).png`], 'no duplicate');
  assert.deepEqual(libretroCoverUrls('Arcade', 'pacman'), []);
});

test('the disc of the file name picks the entry of that disc; the other discs of the region come after it', async () => {
  const img = await put(path.join(card, 'PS', 'Space Agent (USA) (Disc 2).img'), Buffer.alloc(2352 * 4));
  const match = await lookupCover(db, { file: img, systems: ['openemu.system.psx'] });
  assert.equal(match?.matchedBy, 'name');
  assert.equal(match?.romName, 'Space Agent (USA) (Disc 2) (v1.0)');
  assert.deepEqual(match?.urls, [
    `${LIBRETRO_PS}Space%20Agent%20(USA)%20(Disc%202)%20(v1.0).png`,
    `${LIBRETRO_PS}Space%20Agent%20(USA)%20(Disc%202).png`,
    `${LIBRETRO_PS}Space%20Agent%20(USA)%20(Disc%201).png`,
  ]);
});

test('database links to sites that refuse automated requests (GameFAQs) are never asked; libretro is used instead', () => {
  assert.equal(usableCoverUrl('https://gamefaqs.gamespot.com/a/box/1/2/3_front.jpg'), null);
  assert.equal(usableCoverUrl('https://GAMEFAQS.gamespot.com/a/box/x.jpg'), null, 'the host is compared without case');
  assert.equal(usableCoverUrl('https://www.gamespot.com/x.jpg'), null);
  assert.equal(usableCoverUrl('https://art.gametdb.com/wii/cover/US/X.png'), 'https://art.gametdb.com/wii/cover/US/X.png');
  assert.equal(usableCoverUrl(' https://covers.example/a.png '), 'https://covers.example/a.png');
  assert.equal(usableCoverUrl('https://notgamespot.com.example/a.png'), 'https://notgamespot.com.example/a.png');
  for (const bad of [null, '', '   ', 'not a url', 'file:///etc/passwd', 'ftp://x/y.png'])
    assert.equal(usableCoverUrl(bad), null, String(bad));
});
