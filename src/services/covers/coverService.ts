import path from 'node:path';
import { platformInfo } from '../../../shared/devices.ts';
import { t } from '../../i18n/index.ts';
import type { CoverFindResponse, CoverStatusResponse } from '../../models/index.ts';
import { ConflictError } from '../../utils/errors.ts';
import { errorMessage } from '../../utils/guards.ts';
import { runExclusive, waitForIdle } from '../../utils/lock.ts';
import { logger } from '../../utils/logger.ts';
import { safeResolveExisting, statOrNull } from '../../utils/paths.ts';
import { deviceById } from '../devices/registry.ts';
import { renderCover, withDownloadedNote } from '../fs/coverArt.ts';
import { getImagePath, storeCover } from '../imageService.ts';
import { journal } from '../journalService.ts';
import { getSettings } from '../settingsService.ts';
import { ensureDatabase, openDatabase } from './database.ts';
import { coverHttp } from './http.ts';
import { followThumbnailLink } from './libretro.ts';
import { lookupCover } from './lookup.ts';

/**
 * The cover of a game found on the internet, the way OpenEmu does it (OpenVGDB, see lookup.ts), with the cover the
 * application draws as the fallback. It runs in the background: adding a game does not wait for it.
 *
 * - After "Add game" without a picture (when `covers.autoDownload` is on) the game is queued; the client shows
 *   "Looking for cover…" for it while it is in `pending`. Found: the picture is downloaded (10 s), made a PNG of the
 *   console's cover size and saved as the game's cover. Not found, no internet, a broken picture: a cover is drawn,
 *   as before; the reason goes to the log only.
 * - "Find cover online" in Details looks again for a game that already has a cover and replaces it when one is found
 *   (the client asks first when there is a picture); nothing found — the cover there is stays.
 * - At most `MAX_PARALLEL` searches run at once (several games added together).
 * - Files are written inside an exclusive operation, as soon as no other operation runs.
 */

export const MAX_PARALLEL = 3;
const IMAGE_TIMEOUT_MS = 10_000;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const WAIT_FOR_LOCK_MS = 120_000;

interface CoverJob {
  rel: string;
  /** The games folder the game was in when it was queued: a different folder by then is not written to. */
  gamesDir: string;
  /** The platform folder (its OpenVGDB systems and the palette of a drawn cover). */
  platform: string;
  title: string;
  /** "Find cover online": a found cover replaces the one there is; nothing found keeps it. */
  manual: boolean;
}

/** The games waiting for or going through the search, by games folder and relative path. */
const pending = new Map<string, CoverJob>();
const queue: (() => void)[] = [];
let running = 0;

const keyOf = (gamesDir: string, rel: string): string => `${gamesDir}\n${rel}`;

/** Runs `task` when fewer than MAX_PARALLEL tasks run. */
async function limited<T>(task: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((resolve) => queue.push(resolve));
  running++;
  try {
    return await task();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/** An exclusive operation, as soon as no other one runs (the search itself does not hold the lock). */
async function whenIdle<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const deadline = Date.now() + WAIT_FOR_LOCK_MS;
  for (;;) {
    await waitForIdle(Math.max(0, deadline - Date.now()));
    try {
      return await runExclusive(name, fn, { background: true });
    } catch (err) {
      if (!(err instanceof ConflictError) || Date.now() >= deadline) throw err;
    }
  }
}

/** The picture as a PNG of the console's cover size (the whole picture fits in, proportions kept). */
async function toCoverPng(bytes: Buffer, size: { width: number; height: number }): Promise<Buffer> {
  const sharp = (await import('sharp')).default;
  return sharp(bytes, { failOn: 'error', limitInputPixels: 50_000_000 })
    .rotate()
    .resize({ width: size.width, height: size.height, fit: 'inside' })
    .png()
    .toBuffer();
}

type Outcome = { found: true; matchedBy: string } | { found: false; reason: string };

/** A picture; a libretro-thumbnails symbolic link (the name of the shared picture) is followed once. */
async function downloadPicture(url: string): Promise<{ bytes: Buffer; from: string }> {
  const options = { timeoutMs: IMAGE_TIMEOUT_MS, maxBytes: MAX_IMAGE_BYTES, accept: 'image/*' };
  const bytes = await coverHttp().get(url, options);
  const linked = followThumbnailLink(url, bytes);
  return linked ? { bytes: await coverHttp().get(linked, options), from: linked } : { bytes, from: url };
}

/** Looks the game up and downloads its cover; never throws (the reason comes back instead). */
async function search(job: CoverJob): Promise<{ outcome: Outcome; png: Buffer | null }> {
  try {
    const settings = await getSettings();
    const device = deviceById(settings.device);
    const systems = platformInfo(device, job.platform)?.openvgdb ?? [];
    if (!systems.length) return { outcome: { found: false, reason: 'the platform has no OpenVGDB systems' }, png: null };
    const file = path.join(job.gamesDir, job.rel);
    const dbFile = await ensureDatabase();
    if (!dbFile) return { outcome: { found: false, reason: 'no OpenVGDB database' }, png: null };
    const match = await lookupCover(openDatabase(dbFile), {
      file,
      systems,
      extensions: settings.extensions,
      extraNames: job.title ? [job.title] : [],
    });
    if (!match) return { outcome: { found: false, reason: 'not in OpenVGDB' }, png: null };
    // The link of the database first (as OpenEmu), then libretro-thumbnails: the first picture that can be read wins.
    const failures: string[] = [];
    for (const url of match.urls) {
      try {
        const { bytes, from } = await downloadPicture(url);
        const png = withDownloadedNote(await toCoverPng(bytes, device.covers), from);
        logger.info({ rel: job.rel, matchedBy: match.matchedBy, region: match.region, url: from }, 'Covers: found');
        return { outcome: { found: true, matchedBy: match.matchedBy }, png };
      } catch (err) {
        failures.push(`${url}: ${errorMessage(err)}`);
      }
    }
    return { outcome: { found: false, reason: failures.join('; ') }, png: null };
  } catch (err) {
    return { outcome: { found: false, reason: errorMessage(err) }, png: null };
  }
}

/** One game: the search, then the cover written (found, or drawn when the game has none). */
async function runJob(job: CoverJob): Promise<Outcome> {
  const { outcome, png } = await search(job);
  try {
    await whenIdle(t('saving a cover'), async () => {
      const settings = await getSettings();
      // The folder was switched meanwhile, or the game is gone (renamed, deleted): nothing to write.
      if (settings.gamesDir !== job.gamesDir || !(await statOrNull(path.join(job.gamesDir, job.rel)))) return;
      await safeResolveExisting(settings.gamesDir, job.rel);
      const hasCover = Boolean(await getImagePath(job.rel));
      if (png && (job.manual || !hasCover)) {
        await storeCover(job.rel, png);
        journal('success', t('Cover found online for “{title}”', { title: job.title }));
      } else if (!png && !hasCover) {
        await storeCover(job.rel, await renderCover({ title: job.title, platform: job.platform }, deviceById(settings.device)));
        journal('info', t('No cover found online for “{title}” — a cover was drawn', { title: job.title }));
      } else if (!png) {
        journal('info', t('No cover found online for “{title}”', { title: job.title }));
      }
    });
  } catch (err) {
    logger.warn({ err: errorMessage(err), rel: job.rel }, 'Covers: the cover could not be saved');
  }
  if (!outcome.found) logger.info({ rel: job.rel, reason: outcome.reason }, 'Covers: no cover found online');
  return outcome;
}

function start(job: CoverJob): Promise<Outcome> {
  const key = keyOf(job.gamesDir, job.rel);
  pending.set(key, job);
  return limited(() => runJob(job)).finally(() => {
    if (pending.get(key) === job) pending.delete(key);
  });
}

/** After "Add game" without a picture: the search runs in the background, a cover is drawn when it finds nothing. */
export function queueCoverSearch(job: Omit<CoverJob, 'manual'>): void {
  if (pending.has(keyOf(job.gamesDir, job.rel))) return;
  void start({ ...job, manual: false });
}

/** "Find cover online" in Details: waits for the result. */
export async function findCoverOnline(rel: string, title?: string): Promise<CoverFindResponse> {
  const settings = await getSettings();
  await safeResolveExisting(settings.gamesDir, rel);
  title ||= path.basename(rel, path.extname(rel));
  const platform = settings.platform || path.basename(settings.gamesDir);
  const outcome = await start({ rel, gamesDir: settings.gamesDir, platform, title, manual: true });
  return { found: outcome.found };
}

/** The games of the open folder whose cover is being looked for ("Looking for cover…"). */
export async function coverStatus(): Promise<CoverStatusResponse> {
  const { gamesDir } = await getSettings();
  return { pending: [...pending.values()].filter((job) => job.gamesDir === gamesDir).map((job) => job.rel) };
}

/** Tests: resolves when no search is queued or running. */
export async function coverSearchesIdle(timeoutMs = 10_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (pending.size) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

/** Tests: how many searches run at this moment. */
export const runningSearches = (): number => running;
