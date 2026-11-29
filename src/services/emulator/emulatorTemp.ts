import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { t } from '../../i18n/index.ts';
import { dataPaths } from '../../utils/dataPaths.ts';
import { errorMessage } from '../../utils/guards.ts';
import { logger } from '../../utils/logger.ts';
import { journal } from '../journalService.ts';
import { readManifest } from './discImage.ts';

/**
 * The clean-up of `<data>/temp/emulator/`, the folders of games prepared for the emulator (discImage.ts):
 * - a folder not used for longer than `MAX_AGE_MS` (24 h) is removed;
 * - when all folders together are larger than `MAX_BYTES` (5 GB), the folders used longest ago go until they fit;
 * - a folder whose files the emulator has open (a game that is running) is never removed.
 * It runs when the application starts, every hour while it runs, and from the settings ("Clear"). Every removal
 * is written to the operations log with the time the folder was used last.
 */

export const MAX_AGE_MS = 24 * 60 * 60 * 1000;
export const MAX_BYTES = 5 * 1024 * 1024 * 1024;
export const CLEAN_INTERVAL_MS = 60 * 60 * 1000;

export interface GameFolder {
  name: string;
  dir: string;
  /** The bytes the folder takes (a symbolic link counts as itself, not as the image on the card). */
  bytes: number;
  lastUsedAt: number;
}

export interface CleanupOptions {
  root?: string;
  now?: number;
  maxAgeMs?: number;
  maxBytes?: number;
  /** Removes every folder that is not in use (the "Clear" button of the settings). */
  all?: boolean;
  /** Whether a running emulator has files of the folder open. */
  inUse?: (folder: GameFolder) => Promise<boolean>;
}

export interface CleanupResult {
  removed: GameFolder[];
  /** Folders that had to go but were in use. */
  skipped: GameFolder[];
  freedBytes: number;
  /** What is left. */
  keptBytes: number;
  keptGames: number;
}

/** The bytes of the files of a folder; symbolic links are measured as links (`lstat`). */
async function folderBytes(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await folderBytes(full);
    else total += (await fs.lstat(full).catch(() => null))?.size ?? 0;
  }
  return total;
}

/** The game folders of temp/emulator with their size and last use (the manifest, else the folder's own time). */
export async function listGameFolders(root = dataPaths.emulatorTemp): Promise<GameFolder[]> {
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => []);
  const folders: GameFolder[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const manifest = await readManifest(dir);
    const st = await fs.stat(dir).catch(() => null);
    folders.push({ name: entry.name, dir, bytes: await folderBytes(dir), lastUsedAt: manifest?.lastUsedAt ?? st?.mtimeMs ?? 0 });
  }
  return folders;
}

/** The size of temp/emulator, for the settings. */
export async function emulatorTempUsage(root = dataPaths.emulatorTemp): Promise<{ bytes: number; games: number }> {
  const folders = await listGameFolders(root);
  return { bytes: folders.reduce((sum, folder) => sum + folder.bytes, 0), games: folders.length };
}

/** Which folders go: too old first, then the least recently used while the total is over the limit. */
export function planCleanup(folders: readonly GameFolder[], now: number, maxAgeMs: number, maxBytes: number, all = false): GameFolder[] {
  if (all) return [...folders];
  const doomed = new Set(folders.filter((folder) => now - folder.lastUsedAt > maxAgeMs));
  let total = folders.filter((folder) => !doomed.has(folder)).reduce((sum, folder) => sum + folder.bytes, 0);
  for (const folder of [...folders].filter((f) => !doomed.has(f)).sort((a, b) => a.lastUsedAt - b.lastUsedAt)) {
    if (total <= maxBytes) break;
    doomed.add(folder);
    total -= folder.bytes;
  }
  return [...doomed];
}

// ── Is the game running? ────────────────────────────────────────────────────────────

/** The files of a folder the emulator could hold open: its own files and the image a link points at. */
async function folderFiles(dir: string): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await fs.readdir(dir).catch(() => [] as string[])) {
    const full = path.join(dir, entry);
    files.push(full);
    const real = await fs.realpath(full).catch(() => null);
    if (real && real !== full) files.push(real);
  }
  return files;
}

/** The names of the programs that have any of `files` open (`lsof -F c`); null when lsof cannot tell. */
export type OpenFilesProbe = (files: string[]) => Promise<string[] | null>;

const lsofProbe: OpenFilesProbe = (files) =>
  new Promise((resolve) => {
    if (!files.length || process.platform === 'win32') {
      resolve(files.length ? null : []);
      return;
    }
    execFile('lsof', ['-F', 'c', '--', ...files], { timeout: 5000 }, (err, stdout) => {
      // lsof exits with 1 when none of the files is open: that is an answer too.
      const code = (err as (Error & { code?: unknown }) | null)?.code;
      if (err && code !== 1) {
        resolve(null);
        return;
      }
      resolve(
        stdout
          .split('\n')
          .filter((line) => line.startsWith('c'))
          .map((line) => line.slice(1)),
      );
    });
  });

let probe: OpenFilesProbe = lsofProbe;

/** Tests: a different way to see open files; `null` brings lsof back. */
export function setOpenFilesProbe(next: OpenFilesProbe | null): void {
  probe = next ?? lsofProbe;
}

/** Without lsof a folder used within this time counts as possibly running. */
const RECENT_WITHOUT_LSOF_MS = 6 * 60 * 60 * 1000;

/** The emulator (OpenEmu, or RetroArch for a copy someone started by hand) has files of the folder open. */
export async function folderInUse(folder: GameFolder, now = Date.now()): Promise<boolean> {
  const programs = await probe(await folderFiles(folder.dir));
  if (programs === null) return now - folder.lastUsedAt < RECENT_WITHOUT_LSOF_MS;
  return programs.some((name) => /openemu|retroarch/i.test(name));
}

// ── Clean-up ────────────────────────────────────────────────────────────

const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

/** Removes the folders that have to go (see the top of the file) and logs each one. */
export async function cleanEmulatorTemp(options: CleanupOptions = {}): Promise<CleanupResult> {
  const root = options.root ?? dataPaths.emulatorTemp;
  const now = options.now ?? Date.now();
  const inUse = options.inUse ?? ((folder: GameFolder) => folderInUse(folder, now));
  const folders = await listGameFolders(root);
  const planned = planCleanup(folders, now, options.maxAgeMs ?? MAX_AGE_MS, options.maxBytes ?? MAX_BYTES, options.all);
  const removed: GameFolder[] = [];
  const skipped: GameFolder[] = [];
  for (const folder of planned) {
    if (await inUse(folder)) {
      skipped.push(folder);
      continue;
    }
    try {
      const name = await gameName(folder); // read before the folder (and its game.json) is gone
      await fs.rm(folder.dir, { recursive: true, force: true });
      removed.push(folder);
      journal(
        'info',
        t('Emulator files removed: {name} ({size} MB, last used {date})', {
          name,
          size: mb(folder.bytes),
          date: new Date(folder.lastUsedAt).toLocaleString(),
        }),
      );
    } catch (err) {
      logger.warn({ err, dir: folder.dir }, 'Emulator temp: a folder could not be removed');
    }
  }
  const kept = folders.filter((folder) => !removed.includes(folder));
  return {
    removed,
    skipped,
    freedBytes: removed.reduce((sum, folder) => sum + folder.bytes, 0),
    keptBytes: kept.reduce((sum, folder) => sum + folder.bytes, 0),
    keptGames: kept.length,
  };
}

/** The game a folder was made for (its image name), for the log. */
async function gameName(folder: GameFolder): Promise<string> {
  const manifest = await readManifest(folder.dir).catch(() => null);
  return manifest ? path.basename(manifest.source) : folder.name;
}

/** "Clear" in the settings: every folder that is not in use goes. */
export async function clearEmulatorTemp(): Promise<CleanupResult> {
  const result = await cleanEmulatorTemp({ all: true });
  journal(
    'info',
    t('Prepared emulator files cleared: {count} folders, {size} MB freed', { count: result.removed.length, size: mb(result.freedBytes) }),
  );
  return result;
}

/** The clean-up on start and every hour; returns the function that stops it (when the server closes). */
export function scheduleEmulatorTempCleanup(): () => void {
  const run = (): void => {
    void cleanEmulatorTemp().catch((err: unknown) => logger.warn({ err: errorMessage(err) }, 'Emulator temp: the clean-up failed'));
  };
  run();
  const timer = setInterval(run, CLEAN_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
