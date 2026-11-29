import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../core/api/api.service';
import { LibraryStore } from '../../core/state/library.store';

/** How often the server is asked while covers are being looked for. */
const POLL_MS = 1500;

/**
 * The covers being looked for online in the background (after "Add game" without a picture, or "Find cover online"):
 * the games of the open folder that show "Looking for cover…". The server is asked while the list is not empty; when
 * a search ends the library is read again, so the new cover (found or drawn) appears.
 */
@Injectable({ providedIn: 'root' })
export class CoverStatusService {
  private readonly api = inject(ApiService);
  private readonly library = inject(LibraryStore);

  readonly pending = signal<ReadonlySet<string>>(new Set());
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** Starts following the searches (after an addition that looks for a cover, and on start). */
  watch(): void {
    clearTimeout(this.timer);
    void this.poll();
  }

  private async poll(): Promise<void> {
    let next: ReadonlySet<string>;
    try {
      next = new Set((await firstValueFrom(this.api.coverStatus())).pending);
    } catch {
      next = new Set();
    }
    const before = this.pending();
    this.pending.set(next);
    // A search ended: its cover is on the card now.
    if ([...before].some((rel) => !next.has(rel))) void this.library.refresh();
    if (next.size) this.timer = setTimeout(() => void this.poll(), POLL_MS);
  }
}
