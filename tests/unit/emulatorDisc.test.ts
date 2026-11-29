import { work } from '../helpers/env.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import {
  DATA_SECTOR,
  RAW_SECTOR,
  type DiscIo,
  cueSheet,
  discId,
  prepareDisc,
  readManifest,
  requireTrackMode,
  systemDiscIo,
  trackMode,
} from '../../src/services/emulator/discImage.ts';

const card = path.join(work, 'card', 'PS');
const root = path.join(work, 'data', 'temp', 'emulator');

/** An image of `size` bytes on the fake card. */
async function image(name: string, size: number): Promise<string> {
  const file = path.join(card, name);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, Buffer.alloc(size, 7));
  return file;
}

test('the track mode follows the image size: 2352-byte sectors, 2048-byte sectors, or unsupported', () => {
  assert.equal(trackMode(RAW_SECTOR * 300), 'MODE2/2352', 'the usual PlayStation dump');
  assert.equal(trackMode(DATA_SECTOR * 300), 'MODE1/2048');
  // A size that both sector sizes divide is a raw dump first (2352 is checked first).
  assert.equal(trackMode(RAW_SECTOR * DATA_SECTOR), 'MODE2/2352');
  assert.equal(trackMode(RAW_SECTOR * 300 + 1), null);
  assert.equal(trackMode(1000), null);
  assert.equal(trackMode(0), null, 'an empty file is no disc');
  assert.throws(() => requireTrackMode('/card/PS/Odd Game.img', 1000), /Unsupported image format.*Odd Game\.img.*1000 bytes/);
});

test('the cue sheet: one data track; names with spaces and hyphens are quoted as they are', () => {
  assert.equal(
    cueSheet('Crash Team - Racing (USA).bin', 'MODE2/2352'),
    'FILE "Crash Team - Racing (USA).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n',
  );
  assert.match(cueSheet('Data Disc.bin', 'MODE1/2048'), /TRACK 01 MODE1\/2048/);
});

test('the id of a game changes with the path, the size and the modification time', () => {
  const id = discId('/card/PS/A.img', 100, 5000);
  assert.match(id, /^[0-9a-f]{16}$/);
  assert.equal(discId('/card/PS/A.img', 100, 5000.7), id, 'sub-millisecond noise of the time does not matter');
  assert.notEqual(discId('/card/PS/B.img', 100, 5000), id);
  assert.notEqual(discId('/card/PS/A.img', 101, 5000), id);
  assert.notEqual(discId('/card/PS/A.img', 100, 5001), id);
});

test('a folder is made in temp/emulator: a link to the image and the .cue, names with spaces and hyphens kept', async () => {
  const abs = await image('Space - Agent (Disc 1).img', RAW_SECTOR * 4);
  const disc = await prepareDisc(abs, { root });
  assert.equal(disc.kind, 'link');
  assert.equal(disc.reused, false);
  assert.ok(disc.dir?.startsWith(root));
  assert.equal(path.basename(disc.launchPath), 'Space - Agent (Disc 1).cue');
  const bin = path.join(disc.dir!, 'Space - Agent (Disc 1).bin');
  assert.equal(await fs.readlink(bin), abs, 'a link, not a copy of the image');
  assert.equal(
    await fs.readFile(disc.launchPath, 'utf8'),
    'FILE "Space - Agent (Disc 1).bin" BINARY\r\n  TRACK 01 MODE2/2352\r\n    INDEX 01 00:00:00\r\n',
  );
  const manifest = await readManifest(disc.dir!);
  assert.equal(manifest?.source, abs);
  assert.equal(manifest?.size, RAW_SECTOR * 4);
  // Nothing is written next to the image on the card.
  assert.deepEqual((await fs.readdir(card)).sort(), ['Space - Agent (Disc 1).img']);
});

test('an unchanged image reuses its folder; a changed one gets a new folder', async () => {
  const abs = await image('Reused.img', DATA_SECTOR * 8);
  const clock = { now: 1_000_000 };
  const io: DiscIo = { ...systemDiscIo, now: () => clock.now };
  const first = await prepareDisc(abs, { root, io });
  const cueBefore = await fs.stat(first.launchPath);
  assert.match(await fs.readFile(first.launchPath, 'utf8'), /MODE1\/2048/);

  clock.now += 60_000;
  const again = await prepareDisc(abs, { root, io });
  assert.equal(again.reused, true);
  assert.equal(again.dir, first.dir, 'the same folder');
  assert.equal((await fs.stat(again.launchPath)).mtimeMs, cueBefore.mtimeMs, 'the .cue was not written again');
  assert.equal((await readManifest(again.dir!))?.lastUsedAt, clock.now, 'the last use moved on');

  // The image is rewritten with another size (and another time): it is another disc now.
  await fs.writeFile(abs, Buffer.alloc(RAW_SECTOR * 8, 1));
  await fs.utimes(abs, new Date(), new Date(Date.now() + 5000));
  const changed = await prepareDisc(abs, { root, io });
  assert.equal(changed.reused, false);
  assert.notEqual(changed.dir, first.dir);
  assert.match(await fs.readFile(changed.launchPath, 'utf8'), /MODE2\/2352/);
});

test('a broken folder of the same image (the link gone) is made again', async () => {
  const abs = await image('Broken.img', RAW_SECTOR * 2);
  const first = await prepareDisc(abs, { root });
  await fs.rm(path.join(first.dir!, 'Broken.bin'));
  const again = await prepareDisc(abs, { root });
  assert.equal(again.reused, false);
  assert.equal(await fs.readlink(path.join(again.dir!, 'Broken.bin')), abs);
});

test('no links on the disk: the image is copied as a stream with progress, after the free-space check', async () => {
  const size = RAW_SECTOR * 64;
  const abs = await image('Copied Game.img', size);
  const seen: number[] = [];
  let checked = 0;
  const io: DiscIo = {
    ...systemDiscIo,
    symlink: async () => {
      throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    },
    assertFreeSpace: async (_dir, needed) => {
      checked = needed;
    },
  };
  const disc = await prepareDisc(abs, { root, io, onProgress: (fraction) => seen.push(fraction) });
  assert.equal(disc.kind, 'copy');
  assert.equal(checked, size, 'the free space for the whole image is checked first');
  const bin = path.join(disc.dir!, 'Copied Game.bin');
  assert.equal((await fs.lstat(bin)).isSymbolicLink(), false);
  assert.equal((await fs.stat(bin)).size, size);
  assert.ok(seen.length > 0 && seen.at(-1) === 1, 'the progress reaches 100 %');
  assert.equal(
    (await fs.readdir(disc.dir!)).some((name) => name.endsWith('.part')),
    false,
  );
});

test('not enough free space for a copy: nothing is left behind', async () => {
  const abs = await image('Too Big.img', RAW_SECTOR * 4);
  const io: DiscIo = {
    ...systemDiscIo,
    symlink: async () => {
      throw new Error('no links');
    },
    assertFreeSpace: async () => {
      throw new Error('Not enough free space');
    },
  };
  await assert.rejects(prepareDisc(abs, { root, io }), /Not enough free space/);
  const st = await fs.stat(abs);
  await assert.rejects(fs.stat(path.join(root, discId(abs, st.size, st.mtimeMs))), /ENOENT/, 'the half-made folder is removed');
});

test('an image of an unsupported size is refused before anything is made', async () => {
  const abs = await image('Odd.img', 12345);
  await assert.rejects(prepareDisc(abs, { root }), /Unsupported image format/);
});

test('a CloneCD set next to the image is opened as it is, without a temp folder', async () => {
  const abs = await image('Clone Game.img', 999); // its size does not matter: the .ccd describes the disc
  await fs.writeFile(path.join(card, 'Clone Game.CCD'), '[CloneCD]');
  await fs.writeFile(path.join(card, 'Clone Game.sub'), 'sub');
  const disc = await prepareDisc(abs, { root });
  assert.equal(disc.kind, 'ccd');
  assert.equal(disc.dir, null);
  assert.equal(disc.launchPath, path.join(card, 'Clone Game.CCD'));
});

test('two launches of the same game at once share one preparation', async () => {
  const abs = await image('Twice.img', RAW_SECTOR * 2);
  const [a, b] = await Promise.all([prepareDisc(abs, { root }), prepareDisc(abs, { root })]);
  assert.equal(a.dir, b.dir);
  assert.equal(a.launchPath, b.launchPath);
});
