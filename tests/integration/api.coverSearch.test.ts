import { work } from '../helpers/env.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { coverSearchesIdle } from '../../src/services/covers/coverService.ts';
import { closeDatabase, databaseFile, ensureDatabase, LATEST_RELEASE_URL, UPDATE_INTERVAL_MS } from '../../src/services/covers/database.ts';
import { setCoverHttp, type CoverHttp } from '../../src/services/covers/http.ts';
import { DOWNLOADED_KEY, readCoverMarker } from '../../src/services/fs/coverArt.ts';
import { zipAtomic } from '../../src/services/fs/zip.ts';
import { getJournal } from '../../src/services/journalService.ts';
import { dataPaths } from '../../src/utils/dataPaths.ts';
import { COVER, ROM, buildDatabase, isoWithSystemCnf, put, toRawMode2 } from '../helpers/openvgdb.ts';
import { startApi } from '../helpers/server.ts';

const api = await startApi();
const sd = path.join(work, 'SD');
const src = path.join(work, 'src');
const p = (...parts: string[]): string => path.join(sd, ...parts);
const ZIP_URL = 'https://downloads.example/openvgdb.zip';

// ── The fake network ────────────────────────────────────────────────────────────

/** The release archive of the fixture database. */
async function releaseArchive(): Promise<Buffer> {
  const sqlite = path.join(work, 'release', 'openvgdb.sqlite');
  await fs.mkdir(path.dirname(sqlite), { recursive: true });
  await fs.rm(sqlite, { force: true });
  buildDatabase(sqlite);
  const zip = path.join(work, 'release', 'openvgdb.zip');
  await fs.rm(zip, { force: true });
  const { size } = await fs.stat(sqlite);
  await zipAtomic([{ path: sqlite }], 'openvgdb.sqlite', zip, size);
  return fs.readFile(zip);
}
const archive = await releaseArchive();
const portrait = await sharp({ create: { width: 300, height: 420, channels: 3, background: '#c03030' } })
  .jpeg()
  .toBuffer();

const calls: string[] = [];
let tag = 'v29.0';
let failCovers = false;
let brokenCovers = false;
/** Like GameFAQs: the links of the database answer 403. */
let refuseDatabaseLinks = false;
/** libretro answers with the body of a git symbolic link for these URLs. */
const symlinks = new Map<string, string>();
let gate: Promise<void> | null = null;
let inFlight = 0;
let maxInFlight = 0;
const fake: CoverHttp = {
  async get(url) {
    calls.push(url);
    if (url === LATEST_RELEASE_URL) {
      return Buffer.from(JSON.stringify({ tag_name: tag, assets: [{ name: 'openvgdb.zip', browser_download_url: ZIP_URL }] }));
    }
    if (url === ZIP_URL) return archive;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (gate) await gate;
      if (failCovers) throw new Error('getaddrinfo ENOTFOUND covers.example');
      if (refuseDatabaseLinks && url.startsWith('https://covers.example/')) throw new Error('HTTP 403');
      const link = symlinks.get(url);
      if (link) return Buffer.from(link);
      if (brokenCovers) return Buffer.from('<html>not an image</html>');
      return portrait;
    } finally {
      inFlight--;
    }
  },
};
setCoverHttp(fake);

// ── The card ────────────────────────────────────────────────────────────

await put(p('GBA', 'filelist.csv'), '');
await put(p('PS', 'filelist.csv'), '');
assert.equal((await api('PUT', '/api/sd/root', { body: { root: sd } })).status, 200);
const platform = async (name: string): Promise<void> => {
  assert.equal((await api('PUT', '/api/sd/platform', { body: { name } })).status, 200);
};
await platform('GBA');

let n = 0;
/** Adds a game without a picture; returns the response body. */
async function add(title: string, bytes: Buffer, ext = 'gba'): Promise<Record<string, unknown>> {
  const file = await put(path.join(src, `${n++}`, `${title}.${ext}`), bytes);
  const res = await api('POST', '/api/games/add', { body: { game: { type: 'path', path: file }, title, image: null } });
  assert.equal(res.status, 200, res.text);
  return res.body as Record<string, unknown>;
}
const cover = (dir: string, title: string): string => p(dir, 'images', `${title}.png`);
const exists = (file: string): Promise<boolean> =>
  fs
    .stat(file)
    .then(() => true)
    .catch(() => false);
const journalText = (): string =>
  getJournal()
    .map((entry) => entry.message)
    .join('\n');

test('the database is downloaded on first use and checked again at most once a week', async () => {
  calls.length = 0;
  const now = Date.now();
  assert.equal(await ensureDatabase(now), databaseFile());
  assert.deepEqual(calls, [LATEST_RELEASE_URL, ZIP_URL], 'the release, then its archive');
  assert.ok(databaseFile().startsWith(dataPaths.root), 'in the data folder of the application, not on the card');
  assert.match(journalText(), /The OpenVGDB database was downloaded \(v29\.0\)/);

  calls.length = 0;
  await ensureDatabase(now + UPDATE_INTERVAL_MS - 1000);
  assert.deepEqual(calls, [], 'within a week: not even the release is asked for');

  await ensureDatabase(now + UPDATE_INTERVAL_MS + 1000);
  assert.deepEqual(calls, [LATEST_RELEASE_URL], 'after a week: the same release, nothing downloaded');

  tag = 'v30.0';
  calls.length = 0;
  await ensureDatabase(now + 3 * UPDATE_INTERVAL_MS);
  assert.deepEqual(calls, [LATEST_RELEASE_URL, ZIP_URL], 'a new release is downloaded');
  tag = 'v29.0';
});

test('"Add game" without a picture: the game is added at once, the cover is found online in the background', async () => {
  let release!: () => void;
  gate = new Promise((resolve) => (release = resolve));
  const body = await add('Pixel Knight', ROM.pixelUsa);
  assert.equal(body.coverLookup, true);
  assert.equal(body.imageGenerated, false);
  assert.equal(await exists(cover('GBA', 'Pixel Knight')), false, 'no cover yet: the search runs in the background');
  assert.deepEqual((await api('GET', '/api/covers/status')).body, { pending: ['Pixel Knight.gba'] }, '"Looking for cover…"');

  release();
  gate = null;
  assert.ok(await coverSearchesIdle());
  assert.deepEqual((await api('GET', '/api/covers/status')).body, { pending: [] });
  const png = await fs.readFile(cover('GBA', 'Pixel Knight'));
  const meta = await sharp(png).metadata();
  assert.equal(meta.format, 'png');
  assert.ok(
    meta.width! <= 640 && meta.height! <= 480 && (meta.width === 640 || meta.height === 480),
    `fitted to the cover size: ${meta.width}×${meta.height}`,
  );
  assert.ok(png.includes(Buffer.from(DOWNLOADED_KEY)), 'marked as downloaded automatically');
  assert.equal(await readCoverMarker(cover('GBA', 'Pixel Knight')), null, 'not marked as a generated cover');
  assert.match(journalText(), /Cover found online for “Pixel Knight”/);
});

test('a downloaded cover is not redrawn when the game is renamed', async () => {
  const renamed = await api('POST', '/api/games/rename', {
    body: { rel: 'Pixel Knight.gba', title: 'Pixel Knight Renamed', confirmed: true },
  });
  assert.equal(renamed.status, 200, renamed.text);
  const png = await fs.readFile(cover('GBA', 'Pixel Knight Renamed'));
  assert.ok(png.includes(Buffer.from(DOWNLOADED_KEY)), 'the same picture, only renamed');
});

test('a PlayStation image is found by its serial', async () => {
  await platform('PS');
  await add('Space Agent - Disc 1', toRawMode2(isoWithSystemCnf('cdrom:\\SLUS_999.94;1')), 'img');
  assert.ok(await coverSearchesIdle());
  assert.ok((await fs.readFile(cover('PS', 'Space Agent - Disc 1'))).includes(Buffer.from(DOWNLOADED_KEY)));
  assert.ok(calls.includes(COVER.spaceAgent));
  await platform('GBA');
});

test('fallback: a game the database does not know gets the drawn cover; no error is shown', async () => {
  const body = await add('Totally Unknown Game', Buffer.from('unknown bytes'));
  assert.equal(body.coverLookup, true);
  assert.deepEqual(body.warnings, [], 'the user sees no error');
  assert.ok(await coverSearchesIdle());
  const marker = await readCoverMarker(cover('GBA', 'Totally Unknown Game'));
  assert.equal(marker?.title, 'Totally Unknown Game', 'the cover the application draws');
  assert.match(journalText(), /No cover found online for “Totally Unknown Game” — a cover was drawn/);
});

test('fallback: no network for the picture, or a broken picture → the drawn cover', async () => {
  failCovers = true;
  await add('Pixel Knight (Europe)', ROM.pixelUsa);
  assert.ok(await coverSearchesIdle());
  failCovers = false;
  assert.ok(await readCoverMarker(cover('GBA', 'Pixel Knight (Europe)')), 'drawn after the network error');

  brokenCovers = true;
  await add('Pixel Knight (Japan)', ROM.pixelUsa);
  assert.ok(await coverSearchesIdle());
  brokenCovers = false;
  assert.ok(await readCoverMarker(cover('GBA', 'Pixel Knight (Japan)')), 'drawn when the picture cannot be read');
});

test('fallback: no database (no internet at all) → the drawn cover', async () => {
  closeDatabase();
  await fs.rm(dataPaths.openvgdb, { recursive: true, force: true });
  setCoverHttp({
    get: async () => {
      throw new Error('network is down');
    },
  });
  await add('Offline Game', ROM.pixelUsa);
  assert.ok(await coverSearchesIdle());
  setCoverHttp(fake);
  assert.ok(await readCoverMarker(cover('GBA', 'Offline Game')));
  assert.match(journalText(), /The OpenVGDB database could not be downloaded: network is down/);
});

test('several games added together: at most 3 pictures are downloaded at once', async () => {
  let release!: () => void;
  gate = new Promise((resolve) => (release = resolve));
  maxInFlight = 0;
  for (let i = 1; i <= 6; i++) await add(`Batch Game ${i}`, ROM.pixelUsa);
  // Wait until the first searches reach the network.
  for (let i = 0; i < 100 && inFlight < 3; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(inFlight, 3, 'three are waiting for their pictures');
  release();
  gate = null;
  assert.ok(await coverSearchesIdle());
  assert.equal(maxInFlight, 3);
  for (let i = 1; i <= 6; i++) assert.ok(await exists(cover('GBA', `Batch Game ${i}`)));
});

test('"Download covers automatically" off: the cover is drawn at once, nothing is looked for', async () => {
  assert.equal((await api('PUT', '/api/settings', { body: { covers: { autoDownload: false } } })).status, 200);
  calls.length = 0;
  const body = await add('Drawn Right Away', ROM.pixelUsa);
  assert.equal(body.coverLookup, false);
  assert.equal(body.imageGenerated, true);
  assert.ok(await readCoverMarker(cover('GBA', 'Drawn Right Away')));
  assert.deepEqual(calls, []);
  assert.equal((await api('PUT', '/api/settings', { body: { covers: { autoDownload: true } } })).status, 200);
  assert.equal(((await api('GET', '/api/settings')).body?.settings as { covers: { autoDownload: boolean } }).covers.autoDownload, true);
});

test('"Find cover online" replaces the cover of a game when one is found, and keeps it when none is', async () => {
  // "Drawn Right Away" has the bytes of Pixel Knight: the search finds it by its hash.
  const found = await api('POST', '/api/covers/find', { body: { rel: 'Drawn Right Away.gba', title: 'Drawn Right Away' } });
  assert.equal(found.status, 200, found.text);
  assert.deepEqual(found.body, { found: true });
  assert.ok((await fs.readFile(cover('GBA', 'Drawn Right Away'))).includes(Buffer.from(DOWNLOADED_KEY)));

  const before = await fs.readFile(cover('GBA', 'Totally Unknown Game'));
  const none = await api('POST', '/api/covers/find', { body: { rel: 'Totally Unknown Game.gba' } });
  assert.deepEqual(none.body, { found: false });
  assert.deepEqual(await fs.readFile(cover('GBA', 'Totally Unknown Game')), before, 'the cover there is stays');

  assert.equal((await api('POST', '/api/covers/find', { body: { rel: '../outside.gba' } })).status, 400);
});

test('the link of the database refused (like GameFAQs) → the picture of libretro-thumbnails, its symbolic links followed', async () => {
  refuseDatabaseLinks = true;
  const libretro = 'https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/master/Named_Boxarts/';
  symlinks.set(`${libretro}Pixel%20Knight%20(USA).png`, 'Pixel Knight (USA, Europe).png');
  calls.length = 0;
  await add('Libretro Knight', ROM.pixelUsa);
  assert.ok(await coverSearchesIdle());
  assert.deepEqual(calls, [COVER.pixelUsa, `${libretro}Pixel%20Knight%20(USA).png`, `${libretro}Pixel%20Knight%20(USA%2C%20Europe).png`]);
  const png = await fs.readFile(cover('GBA', 'Libretro Knight'));
  assert.ok(png.includes(Buffer.from(DOWNLOADED_KEY)));
  assert.ok(png.includes(Buffer.from('Pixel%20Knight%20(USA%2C%20Europe).png')), 'the marker names the picture used');

  // A release without a link in the database: libretro only.
  calls.length = 0;
  await add('Quest Fire and Ice', ROM.noLink);
  assert.ok(await coverSearchesIdle());
  assert.deepEqual(calls, [`${libretro}Quest_%20Fire%20_%20Ice%20(USA).png`]);
  assert.ok((await fs.readFile(cover('GBA', 'Quest Fire and Ice'))).includes(Buffer.from(DOWNLOADED_KEY)));
  refuseDatabaseLinks = false;
  symlinks.clear();
});
