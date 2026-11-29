import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { t } from '../../i18n/index.ts';
import { ValidationError } from '../../utils/errors.ts';
import { assertFreeSpace } from '../../utils/diskSpace.ts';

/**
 * A PlayStation disc image (.img, the single file "Add game" makes from BIN/CUE, CloneCD or ECM) made openable for
 * OpenEmu, which reads PlayStation discs only through a .cue, .ccd, .m3u, .pbp or .chd file.
 *
 * Nothing is written to the card. A CloneCD set next to the image (`<name>.ccd`, with `.sub`) is opened as it is.
 * Otherwise a folder of the game is made in `<data>/temp/emulator/<id>/` with
 *   <name>.bin  — a symbolic link to the image on the card (a copy, streamed, when no link can be made);
 *   <name>.cue  — one data track whose mode follows from the image size;
 *   game.json   — what the folder was made from and when it was used last (for reuse and clean-up).
 * The id is a hash of the image path, size and modification time: an unchanged image reuses its folder, a changed
 * one gets a new folder (the old one goes with the clean-up, see emulatorTemp.ts).
 */

/** Raw CD sectors (the usual PlayStation dump) and plain 2048-byte data sectors. */
export const RAW_SECTOR = 2352;
export const DATA_SECTOR = 2048;

export type TrackMode = 'MODE2/2352' | 'MODE1/2048';

/** The track mode of an image of `size` bytes, or null when the size fits neither sector size. */
export function trackMode(size: number): TrackMode | null {
  if (size > 0 && size % RAW_SECTOR === 0) return 'MODE2/2352';
  if (size > 0 && size % DATA_SECTOR === 0) return 'MODE1/2048';
  return null;
}

/** The mode of the image, or the error shown to the user ("Unsupported image format"). */
export function requireTrackMode(file: string, size: number): TrackMode {
  const mode = trackMode(size);
  if (!mode) {
    throw new ValidationError(
      t('Unsupported image format: the size of {file} ({size} bytes) is not a multiple of 2352 or 2048 bytes', {
        file: path.basename(file),
        size,
      }),
    );
  }
  return mode;
}

/** The cue sheet of a one-track data disc. The file name is quoted, so spaces and hyphens are kept as they are. */
export function cueSheet(binName: string, mode: TrackMode): string {
  return [`FILE "${binName.replace(/"/g, "'")}" BINARY`, `  TRACK 01 ${mode}`, '    INDEX 01 00:00:00', ''].join('\r\n');
}

/** The folder name of a game: changes whenever the image is moved, resized or rewritten. */
export function discId(abs: string, size: number, mtimeMs: number): string {
  return crypto
    .createHash('sha256')
    .update(`${abs}\n${size}\n${Math.trunc(mtimeMs)}`)
    .digest('hex')
    .slice(0, 16);
}

/** A CloneCD control file next to the image (`<name>.ccd`, any case), or null. */
export async function siblingCcd(abs: string): Promise<string | null> {
  const dir = path.dirname(abs);
  const stem = path.basename(abs, path.extname(abs)).toLowerCase();
  const names = await fs.readdir(dir).catch(() => [] as string[]);
  const ccd = names.find(
    (name) => path.extname(name).toLowerCase() === '.ccd' && path.basename(name, path.extname(name)).toLowerCase() === stem,
  );
  return ccd ? path.join(dir, ccd) : null;
}

/** What `game.json` holds. */
export interface DiscManifest {
  source: string;
  size: number;
  mtimeMs: number;
  /** The files of the folder, as OpenEmu gets them. */
  cue: string;
  bin: string;
  /** `link` — the .bin points at the image on the card; `copy` — it is a copy. */
  kind: 'link' | 'copy';
  createdAt: number;
  lastUsedAt: number;
}

export const MANIFEST = 'game.json';

/** The operating system, replaceable in tests. */
export interface DiscIo {
  symlink(target: string, linkPath: string): Promise<void>;
  /** Streams `src` into `dest`, reporting the bytes written. */
  copy(src: string, dest: string, onProgress: (written: number) => void): Promise<void>;
  assertFreeSpace(dir: string, needed: number): Promise<void>;
  now(): number;
}

export const systemDiscIo: DiscIo = {
  symlink: (target, linkPath) => fs.symlink(target, linkPath, 'file'),
  copy: async (src, dest, onProgress) => {
    let written = 0;
    const count = async function* (chunks: AsyncIterable<Buffer>): AsyncGenerator<Buffer> {
      for await (const chunk of chunks) {
        written += chunk.length;
        onProgress(written);
        yield chunk;
      }
    };
    await pipeline(fsSync.createReadStream(src), count, fsSync.createWriteStream(dest, { flags: 'wx' }));
  },
  assertFreeSpace,
  now: () => Date.now(),
};

export interface PreparedDisc {
  /** The file to give to the emulator: the .cue of the folder, or the .ccd on the card. */
  launchPath: string;
  /** The folder of the game in temp/emulator (null for a CloneCD set opened on the card). */
  dir: string | null;
  /** The folder existed for this very image and was used again. */
  reused: boolean;
  kind: 'ccd' | 'link' | 'copy';
}

export interface PrepareOptions {
  /** `<data>/temp/emulator`. */
  root: string;
  io?: DiscIo;
  /** Copy progress, 0…1 (only when the image has to be copied). */
  onProgress?: (fraction: number) => void;
}

/** Reads `game.json` of a folder; null when it is missing or broken. */
export async function readManifest(dir: string): Promise<DiscManifest | null> {
  try {
    const value = JSON.parse(await fs.readFile(path.join(dir, MANIFEST), 'utf8')) as Partial<DiscManifest>;
    return typeof value.source === 'string' &&
      typeof value.cue === 'string' &&
      typeof value.bin === 'string' &&
      typeof value.lastUsedAt === 'number'
      ? (value as DiscManifest)
      : null;
  } catch {
    return null;
  }
}

const writeManifest = (dir: string, manifest: DiscManifest): Promise<void> =>
  fs.writeFile(path.join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);

/** The folder still holds what it was made for: the manifest, the .cue and a .bin that reaches the image. */
async function stillValid(dir: string, manifest: DiscManifest, abs: string, size: number): Promise<boolean> {
  if (manifest.source !== abs || manifest.size !== size) return false;
  const cue = await fs.stat(path.join(dir, manifest.cue)).catch(() => null);
  const bin = await fs.stat(path.join(dir, manifest.bin)).catch(() => null); // follows the link
  return Boolean(cue?.isFile() && bin?.isFile() && bin.size === size);
}

/** The folder of a prepared game was used: its "last used" time moves on (clean-up keeps recently used folders). */
export async function touchDisc(dir: string, now: number): Promise<void> {
  const manifest = await readManifest(dir);
  if (manifest) await writeManifest(dir, { ...manifest, lastUsedAt: now });
  const time = new Date(now);
  await fs.utimes(dir, time, time).catch(() => undefined);
}

/** Folders being prepared right now: a second launch of the same game waits for the first one. */
const preparing = new Map<string, Promise<PreparedDisc>>();

/**
 * Makes the image openable for OpenEmu (see the top of the file). Throws "Unsupported image format" for an image
 * whose size fits no sector size, and the free-space error when a copy does not fit.
 */
export async function prepareDisc(abs: string, options: PrepareOptions): Promise<PreparedDisc> {
  const ccd = await siblingCcd(abs);
  if (ccd) return { launchPath: ccd, dir: null, reused: true, kind: 'ccd' };

  const st = await fs.stat(abs);
  const mode = requireTrackMode(abs, st.size);
  const dir = path.join(options.root, discId(abs, st.size, st.mtimeMs));
  const running = preparing.get(dir);
  if (running) return running;
  const job = prepareFolder(abs, st.size, st.mtimeMs, mode, dir, options).finally(() => preparing.delete(dir));
  preparing.set(dir, job);
  return job;
}

async function prepareFolder(
  abs: string,
  size: number,
  mtimeMs: number,
  mode: TrackMode,
  dir: string,
  options: PrepareOptions,
): Promise<PreparedDisc> {
  const io = options.io ?? systemDiscIo;
  const now = io.now();
  const existing = await readManifest(dir);
  if (existing && (await stillValid(dir, existing, abs, size))) {
    await touchDisc(dir, now);
    return { launchPath: path.join(dir, existing.cue), dir, reused: true, kind: existing.kind };
  }

  // Made anew: whatever was left of an interrupted preparation goes first.
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  const stem = path.basename(abs, path.extname(abs));
  const binName = `${stem}.bin`;
  const cueName = `${stem}.cue`;
  const binPath = path.join(dir, binName);
  let kind: 'link' | 'copy' = 'link';
  try {
    try {
      await io.symlink(abs, binPath);
    } catch {
      // No links on this disk or no permission (Windows without developer mode, some network drives): a copy.
      kind = 'copy';
      await io.assertFreeSpace(dir, size);
      const partial = `${binPath}.part`;
      await io.copy(abs, partial, (written) => options.onProgress?.(size ? Math.min(1, written / size) : 1));
      const copied = await fs.stat(partial);
      if (copied.size !== size) throw new Error(`the copy has ${copied.size} bytes instead of ${size}`);
      await fs.rename(partial, binPath);
    }
    await fs.writeFile(path.join(dir, cueName), cueSheet(binName, mode));
    await writeManifest(dir, { source: abs, size, mtimeMs, cue: cueName, bin: binName, kind, createdAt: now, lastUsedAt: now });
  } catch (err) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  }
  return { launchPath: path.join(dir, cueName), dir, reused: false, kind };
}
