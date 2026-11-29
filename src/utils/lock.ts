import { t } from '../i18n/index.ts';
import { ConflictError } from './errors.ts';

let busy: string | null = null;
/** The running operation is a background one (a cover saved by the cover search): it is short and others wait for it. */
let busyInBackground = false;

/** How long an operation waits for a background one to finish before it gives up with "in progress". */
const WAIT_FOR_BACKGROUND_MS = 5_000;

/**
 * Prevents two operations that change the CSV or the files from running at the same time. An operation started
 * while another one runs is refused ("in progress") — unless the other one is a background operation
 * (`background: true`): those only write a file or two, so the new operation waits for it to end.
 */
export async function runExclusive<T>(name: string, fn: () => Promise<T>, options: { background?: boolean } = {}): Promise<T> {
  if (busy && busyInBackground && !options.background) await waitForIdle(WAIT_FOR_BACKGROUND_MS);
  if (busy) throw new ConflictError(t('The operation “{busy}” is in progress. Wait for it to finish.', { busy }));
  busy = name;
  busyInBackground = Boolean(options.background);
  try {
    return await fn();
  } finally {
    busy = null;
    busyInBackground = false;
  }
}

export const currentOperation = (): string | null => busy;

/** Resolves when no exclusive operation is running; gives up (resolves `false`) after `timeoutMs`. */
export async function waitForIdle(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (busy !== null) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return true;
}
