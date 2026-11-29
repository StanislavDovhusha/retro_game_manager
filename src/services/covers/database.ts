import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { t } from '../../i18n/index.ts';
import { dataPaths } from '../../utils/dataPaths.ts';
import { errorMessage } from '../../utils/guards.ts';
import { logger } from '../../utils/logger.ts';
import { listZipEntries, openZipEntry } from '../fs/zipRead.ts';
import { journal } from '../journalService.ts';
import { withTempDir } from '../tempService.ts';
import { coverHttp } from './http.ts';
import { normalizeName } from './identify.ts';

/**
 * The OpenVGDB database (https://github.com/OpenVGDB/OpenVGDB): a SQLite file of game ROMs, their hashes, serials,
 * releases and cover URLs, as OpenEmu uses it. It is not shipped with the application and never stored on the card:
 * the latest release is downloaded into `<data>/openvgdb/` the first time a cover is looked for, and the release is
 * checked again at most once a week. After a download the copy gets indexes and a table of normalized names (see
 * `prepareDatabase`), so a lookup is a few indexed queries. It is read with `node:sqlite`, built into Node and Electron.
 */

export const LATEST_RELEASE_URL = 'https://api.github.com/repos/OpenVGDB/OpenVGDB/releases/latest';
export const ASSET_NAME = 'openvgdb.zip';
export const UPDATE_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;
const API_TIMEOUT_MS = 10_000;
const DOWNLOAD_TIMEOUT_MS = 180_000;
const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;

export const databaseFile = (): string => path.join(dataPaths.openvgdb, 'openvgdb.sqlite');
const metaFile = (): string => path.join(dataPaths.openvgdb, 'meta.json');

interface DatabaseMeta {
  /** The release tag of the copy ("v29.0"). */
  tag: string;
  /** When the release was last looked up (ms). */
  checkedAt: number;
}

async function readMeta(): Promise<DatabaseMeta | null> {
  try {
    const meta = JSON.parse(await fs.readFile(metaFile(), 'utf8')) as Partial<DatabaseMeta>;
    return typeof meta.tag === 'string' && typeof meta.checkedAt === 'number' ? { tag: meta.tag, checkedAt: meta.checkedAt } : null;
  } catch {
    return null;
  }
}

const writeMeta = async (meta: DatabaseMeta): Promise<void> => {
  await fs.mkdir(dataPaths.openvgdb, { recursive: true });
  await fs.writeFile(metaFile(), `${JSON.stringify(meta, null, 2)}\n`);
};

/** The tag and the archive URL of the latest release (GitHub API). */
async function latestRelease(): Promise<{ tag: string; url: string }> {
  const body = await coverHttp().get(LATEST_RELEASE_URL, {
    timeoutMs: API_TIMEOUT_MS,
    maxBytes: 2 * 1024 * 1024,
    accept: 'application/vnd.github+json',
  });
  const release = JSON.parse(body.toString('utf8')) as {
    tag_name?: unknown;
    assets?: { name?: unknown; browser_download_url?: unknown }[];
  };
  const asset = release.assets?.find((item) => item.name === ASSET_NAME);
  if (typeof release.tag_name !== 'string' || typeof asset?.browser_download_url !== 'string') {
    throw new Error(`the latest OpenVGDB release has no ${ASSET_NAME}`);
  }
  return { tag: release.tag_name, url: asset.browser_download_url };
}

/**
 * Indexes for the lookups and a table of normalized names: the extensionless file names and the release titles of
 * the database, normalized like the names of the games on the card (`normalizeName`).
 */
export function prepareDatabase(file: string): void {
  const db = new DatabaseSync(file);
  try {
    db.exec(`
      CREATE INDEX IF NOT EXISTS rgm_roms_md5 ON ROMs(romHashMD5);
      CREATE INDEX IF NOT EXISTS rgm_roms_crc ON ROMs(romHashCRC);
      CREATE INDEX IF NOT EXISTS rgm_roms_serial ON ROMs(romSerial);
      CREATE INDEX IF NOT EXISTS rgm_releases_rom ON RELEASES(romID);
      DROP TABLE IF EXISTS RGM_NAMES;
      CREATE TABLE RGM_NAMES (normName TEXT NOT NULL, romID INTEGER NOT NULL);
    `);
    const insert = db.prepare('INSERT INTO RGM_NAMES (normName, romID) VALUES (?, ?)');
    const seen = new Set<string>();
    const add = (name: unknown, romID: unknown): void => {
      if (typeof name !== 'string' || typeof romID !== 'number') return;
      const norm = normalizeName(name);
      const key = `${norm}\n${romID}`;
      if (!norm || seen.has(key)) return;
      seen.add(key);
      insert.run(norm, romID);
    };
    db.exec('BEGIN');
    for (const row of db.prepare('SELECT romID, romExtensionlessFileName FROM ROMs').all()) add(row.romExtensionlessFileName, row.romID);
    for (const row of db.prepare('SELECT romID, releaseTitleName FROM RELEASES').all()) add(row.releaseTitleName, row.romID);
    db.exec('COMMIT');
    db.exec('CREATE INDEX rgm_names_name ON RGM_NAMES(normName)');
  } finally {
    db.close();
  }
}

/** Downloads the release archive, takes the .sqlite out of it, prepares it and puts it in place of the old copy. */
async function download(url: string, tag: string): Promise<void> {
  await withTempDir(async (dir) => {
    const archive = path.join(dir, ASSET_NAME);
    await fs.writeFile(archive, await coverHttp().get(url, { timeoutMs: DOWNLOAD_TIMEOUT_MS, maxBytes: MAX_ARCHIVE_BYTES }));
    const entry = (await listZipEntries(archive)).find(
      (item) => !item.isDirectory && !item.name.startsWith('__MACOSX/') && item.name.endsWith('.sqlite'),
    );
    if (!entry) throw new Error(`${ASSET_NAME} holds no .sqlite file`);
    const extracted = path.join(dir, 'openvgdb.sqlite');
    await pipeline(await openZipEntry(archive, entry), fsSync.createWriteStream(extracted));
    prepareDatabase(extracted);
    closeDatabase();
    await fs.mkdir(dataPaths.openvgdb, { recursive: true });
    await fs.copyFile(extracted, `${databaseFile()}.part`);
    await fs.rename(`${databaseFile()}.part`, databaseFile());
  });
  journal('info', t('The OpenVGDB database was downloaded ({version})', { version: tag }));
}

let job: Promise<string | null> | null = null;

/**
 * The path of a ready database: downloaded on first use, the release checked again after a week. A failed check or
 * download keeps the copy there is (or gives null when there is none): the caller then draws a cover.
 */
export function ensureDatabase(now = Date.now()): Promise<string | null> {
  job ??= (async () => {
    const meta = await readMeta();
    const present = await fs
      .stat(databaseFile())
      .then((st) => st.isFile())
      .catch(() => false);
    if (present && meta && now - meta.checkedAt < UPDATE_INTERVAL_MS) return databaseFile();
    try {
      const latest = await latestRelease();
      if (!present || meta?.tag !== latest.tag) await download(latest.url, latest.tag);
      await writeMeta({ tag: latest.tag, checkedAt: now });
      return databaseFile();
    } catch (err) {
      logger.warn({ err: errorMessage(err) }, 'Covers: the OpenVGDB database could not be downloaded or checked');
      journal('warn', t('The OpenVGDB database could not be downloaded: {message}', { message: errorMessage(err) }));
      return present ? databaseFile() : null;
    }
  })().finally(() => {
    job = null;
  });
  return job;
}

let open: DatabaseSync | null = null;

/** The database for reading (one connection, opened on first use). */
export function openDatabase(file = databaseFile()): DatabaseSync {
  open ??= new DatabaseSync(file, { readOnly: true });
  return open;
}

/** Closes the connection (before the file is replaced, and in tests). */
export function closeDatabase(): void {
  open?.close();
  open = null;
}
