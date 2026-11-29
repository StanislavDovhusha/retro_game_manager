import { work } from '../helpers/env.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { MANIFEST, type DiscManifest } from '../../src/services/emulator/discImage.ts';
import {
  MAX_AGE_MS,
  type GameFolder,
  cleanEmulatorTemp,
  clearEmulatorTemp,
  emulatorTempUsage,
  folderInUse,
  listGameFolders,
  planCleanup,
  setOpenFilesProbe,
} from '../../src/services/emulator/emulatorTemp.ts';
import { getJournal } from '../../src/services/journalService.ts';
import { initTemp } from '../../src/services/tempService.ts';
import { dataPaths } from '../../src/utils/dataPaths.ts';

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 29, 12);
let n = 0;

/** A prepared game folder of `bytes` bytes, last used `hoursAgo` hours before NOW. */
async function folder(root: string, title: string, bytes: number, hoursAgo: number): Promise<string> {
  const dir = path.join(root, `game${n++}`);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${title}.bin`), Buffer.alloc(bytes));
  await fs.writeFile(path.join(dir, `${title}.cue`), 'FILE');
  const manifest: DiscManifest = {
    source: `/card/PS/${title}.img`,
    size: bytes,
    mtimeMs: 0,
    cue: `${title}.cue`,
    bin: `${title}.bin`,
    kind: 'copy',
    createdAt: NOW - hoursAgo * HOUR,
    lastUsedAt: NOW - hoursAgo * HOUR,
  };
  await fs.writeFile(path.join(dir, MANIFEST), JSON.stringify(manifest));
  return dir;
}
const freshRoot = async (name: string): Promise<string> => {
  const root = path.join(work, name);
  await fs.rm(root, { recursive: true, force: true });
  await fs.mkdir(root, { recursive: true });
  return root;
};
const names = async (root: string): Promise<string[]> => (await fs.readdir(root)).sort();
const nobodyRuns = async (): Promise<boolean> => false;

test('planCleanup: folders not used for 24 h go; then the least recently used while over the size limit', () => {
  const f = (name: string, bytes: number, hoursAgo: number): GameFolder => ({ name, dir: name, bytes, lastUsedAt: NOW - hoursAgo * HOUR });
  const old = f('old', 10, 25);
  const a = f('a', 40, 5);
  const b = f('b', 40, 3);
  const c = f('c', 40, 1);
  assert.deepEqual(planCleanup([old, a, b, c], NOW, MAX_AGE_MS, 1000), [old], 'under the limit: only the old one');
  assert.deepEqual(
    planCleanup([c, old, b, a], NOW, MAX_AGE_MS, 90).map((x) => x.name),
    ['old', 'a'],
    'over the limit: the least recently used goes until it fits',
  );
  assert.deepEqual(planCleanup([a, b], NOW, MAX_AGE_MS, 1000, true).length, 2, '"Clear" takes everything');
  assert.deepEqual(planCleanup([], NOW, MAX_AGE_MS, 1), []);
});

test('the clean-up removes folders unused for more than 24 hours and keeps the recent ones', async () => {
  const root = await freshRoot('age');
  await folder(root, 'Old Game', 100, 30);
  await folder(root, 'Yesterday - Almost', 100, 23);
  const result = await cleanEmulatorTemp({ root, now: NOW, inUse: nobodyRuns });
  assert.deepEqual(
    result.removed.map((x) => x.name),
    ['game0'],
  );
  assert.deepEqual(await names(root), ['game1']);
  assert.equal(result.freedBytes > 100, true);
  assert.equal(result.keptGames, 1);
  const log = getJournal()
    .map((entry) => entry.message)
    .join('\n');
  assert.match(log, /Emulator files removed: Old Game\.img \(0\.0 MB, last used /, 'the log says what was removed and when it was used');
});

test('over the size limit the folders used longest ago go, until the rest fits', async () => {
  const root = await freshRoot('size');
  await folder(root, 'A', 4000, 10); // game2
  await folder(root, 'B', 4000, 5); // game3
  await folder(root, 'C', 4000, 1); // game4
  const result = await cleanEmulatorTemp({ root, now: NOW, maxBytes: 9000, inUse: nobodyRuns });
  assert.deepEqual(
    result.removed.map((x) => x.name),
    ['game2'],
  );
  assert.deepEqual(await names(root), ['game3', 'game4']);
});

test('the folder of a running game is never removed, however old or large', async () => {
  const root = await freshRoot('running');
  const running = await folder(root, 'Running Game', 5000, 48);
  await folder(root, 'Old Idle', 10, 48);
  const result = await cleanEmulatorTemp({ root, now: NOW, maxBytes: 1, inUse: async (f) => f.dir === running });
  assert.deepEqual(
    result.skipped.map((x) => x.dir),
    [running],
  );
  assert.deepEqual(await names(root), [path.basename(running)]);
});

test('running is told by the open files: OpenEmu holding the .cue, the .bin or the image behind a link', async () => {
  const root = await freshRoot('lsof');
  const dir = await folder(root, 'Probe Game', 10, 1);
  const f: GameFolder = { name: 'x', dir, bytes: 10, lastUsedAt: NOW - HOUR };
  const asked: string[][] = [];
  setOpenFilesProbe(async (files) => {
    asked.push(files);
    return ['OpenEmu'];
  });
  assert.equal(await folderInUse(f, NOW), true);
  assert.ok(asked[0]?.some((file) => file.endsWith('Probe Game.cue')));
  setOpenFilesProbe(async () => ['Finder', 'mdworker']);
  assert.equal(await folderInUse(f, NOW), false, 'other programs do not count');
  setOpenFilesProbe(async () => null); // no lsof: a folder used within the last hours counts as possibly running
  assert.equal(await folderInUse(f, NOW), true);
  assert.equal(await folderInUse({ ...f, lastUsedAt: NOW - 30 * HOUR }, NOW), false);
  setOpenFilesProbe(null);
});

test('"Clear" in the settings removes every folder that is not in use and reports the size', async () => {
  await fs.rm(dataPaths.emulatorTemp, { recursive: true, force: true });
  await folder(dataPaths.emulatorTemp, 'One', 300, 0);
  await folder(dataPaths.emulatorTemp, 'Two', 300, 0);
  const usage = await emulatorTempUsage();
  assert.equal(usage.games, 2);
  assert.ok(usage.bytes >= 600);
  setOpenFilesProbe(async () => []); // nothing runs
  const result = await clearEmulatorTemp();
  setOpenFilesProbe(null);
  assert.equal(result.removed.length, 2);
  assert.deepEqual(await emulatorTempUsage(), { bytes: 0, games: 0 });
  assert.match(
    getJournal()
      .map((e) => e.message)
      .join('\n'),
    /Prepared emulator files cleared: 2 folders/,
  );
});

test('the start of the application empties temp/ but keeps the prepared games', async () => {
  await fs.mkdir(path.join(dataPaths.temp, 'op-leftover'), { recursive: true });
  const kept = await folder(dataPaths.emulatorTemp, 'Kept Game', 10, 1);
  await initTemp();
  assert.deepEqual(await fs.readdir(dataPaths.temp), ['emulator']);
  assert.ok((await listGameFolders()).some((f) => f.dir === kept));
});
