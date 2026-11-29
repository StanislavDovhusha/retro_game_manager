import fs from 'node:fs/promises';
import path from 'node:path';
import { REPOSITORY_URL } from '../../shared/app-info.ts';
import { config } from '../config/index.ts';
import { errorMessage } from './guards.ts';
import { logger } from './logger.ts';
import { findProjectRoot } from './projectRoot.ts';

let packageVersion: string | null = null;

/** The version of this application: the desktop shell's app.getVersion(), or package.json. */
export async function currentVersion(): Promise<string> {
  if (config.appVersion) return config.appVersion;
  if (packageVersion === null) {
    try {
      const root = await findProjectRoot(import.meta.url);
      const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as { version?: unknown };
      packageVersion = typeof pkg.version === 'string' ? pkg.version : '0.0.0';
    } catch (err) {
      logger.warn({ err: errorMessage(err) }, 'The application version could not be read');
      packageVersion = '0.0.0';
    }
  }
  return packageVersion;
}

/**
 * The User-Agent of every request the application makes (update check, cover database, cover pictures): the name, the
 * version and where the project is, so a site can tell what asks it and whom to contact. No user or machine details.
 */
export async function userAgent(): Promise<string> {
  return `RetroGameManager/${await currentVersion()} (+${REPOSITORY_URL})`;
}
