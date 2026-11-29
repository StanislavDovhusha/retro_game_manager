import { config } from '../../config/index.ts';
import { userAgent } from '../../utils/appVersion.ts';

/**
 * The HTTP requests of the cover search (the OpenVGDB release, the database archive, the cover pictures), in one
 * replaceable place: tests stub it and never reach the network. The server runs inside the Electron main process in
 * the desktop app, so the downloads happen there; the browser version runs them in its Node server.
 */

export interface CoverHttp {
  /** The body of a GET request; throws on a network error, a timeout, a non-2xx status or a body over `maxBytes`. */
  get(url: string, options: { timeoutMs: number; maxBytes: number; accept?: string }): Promise<Buffer>;
}

/** The least time between two requests to the same site, on top of the 3 parallel searches (a batch of hundreds of games). */
export const HOST_SPACING_MS = 250;

const nextSlot = new Map<string, number>();

/** How long a request to `host` waits for its turn at `now`; reserves the slot. Exported for the tests. */
export function hostDelay(host: string, now: number, slots: Map<string, number> = nextSlot): number {
  const at = Math.max(now, slots.get(host) ?? 0);
  slots.set(host, at + HOST_SPACING_MS);
  // Old entries go: the map stays as small as the number of sites asked recently.
  for (const [key, time] of slots) if (time < now - HOST_SPACING_MS) slots.delete(key);
  return at - now;
}

export const fetchHttp: CoverHttp = {
  async get(url, { timeoutMs, maxBytes, accept }) {
    const wait = hostDelay(new URL(url).hostname.toLowerCase(), Date.now());
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'follow',
      // The application's name, version and project address (no user or machine details).
      headers: { 'User-Agent': await userAgent(), ...(accept ? { Accept: accept } : {}) },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > maxBytes) throw new Error(`the response is too large (${declared} bytes)`);
    const reader = response.body?.getReader();
    if (!reader) return Buffer.alloc(0);
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`the response is too large (over ${maxBytes} bytes)`);
      }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  },
};

/** Tests never reach the network: without a fake (`setCoverHttp`) every request fails, as with no internet. */
export const offlineHttp: CoverHttp = {
  get: async (url) => {
    throw new Error(`no network in tests: ${url}`);
  },
};

const defaultHttp = (): CoverHttp => (config.nodeEnv === 'test' ? offlineHttp : fetchHttp);

let http: CoverHttp = defaultHttp();

export const coverHttp = (): CoverHttp => http;

/** Tests: a fake network; `null` brings the real one back. */
export function setCoverHttp(next: CoverHttp | null): void {
  http = next ?? defaultHttp();
}
