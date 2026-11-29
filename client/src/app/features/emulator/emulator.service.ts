import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { EmulatorCacheResponse, EmulatorStatusResponse } from '@shared/api';
import { ApiService } from '../../core/api/api.service';
import { DesktopService } from '../../core/desktop/desktop.service';
import { I18nService } from '../../core/i18n/i18n.service';
import { FormatService } from '../../core/services/format.service';
import { ToastService } from '../../core/services/toast.service';
import { SettingsStore } from '../../core/state/settings.store';
import { toErrorMessage } from '../../shared/utils/error.utils';
import { LibraryViewService } from '../library/library-view.service';

/** What the Details panel shows for the emulator. */
export interface EmulatorCard {
  /** OpenEmu or RetroArch. */
  name: string;
  installed: boolean;
  downloadUrl: string;
  launchable: boolean;
  /** Why the game cannot be started (shown under the disabled button). */
  reason: string | null;
  /** A secondary remark under the reason (smaller and dimmer), e.g. that support for the format is coming. */
  note: string | null;
  /** The check of the selected game is running. */
  checking: boolean;
  launching: boolean;
  /** The game is prepared before it starts (a PlayStation .img for OpenEmu): the button says "Preparing…". */
  prepares: boolean;
  /** The image is being copied (no link could be made): 0…100; null otherwise. */
  percent: number | null;
}

/** How often the preparation is asked about while it runs. */
const PROGRESS_POLL_MS = 400;

/**
 * "Play in emulator" (desktop application only): whether the emulator of the computer is installed, whether the
 * selected game can be started in it, and starting it. The server finds the emulator and starts it as a separate
 * process; this service asks again whenever the selected game, the open folder or the emulator setting changes.
 */
@Injectable({ providedIn: 'root' })
export class EmulatorService {
  private readonly api = inject(ApiService);
  private readonly view = inject(LibraryViewService);
  private readonly settingsStore = inject(SettingsStore);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly fmt = inject(FormatService);

  /** Starting games is offered only in the desktop application. */
  readonly enabled = inject(DesktopService).isDesktop;
  /** The emulator and the check of the selected game. */
  readonly status = signal<EmulatorStatusResponse | null>(null);
  private readonly checking = signal(false);
  private readonly launching = signal(false);
  private readonly percent = signal<number | null>(null);
  /** The games prepared for the emulator in the data folder (the settings). */
  readonly cache = signal<EmulatorCacheResponse | null>(null);
  readonly clearingCache = signal(false);
  private sequence = 0;

  /** What the check depends on: the game, the folder it is in, the emulator chosen in the settings. */
  private readonly key = computed(() => {
    const settings = this.settingsStore.settings();
    // The language too: the reasons are written by the server in the interface language (X-Lang).
    return JSON.stringify([this.view.selectedRel(), settings?.gamesDir, settings?.platform, settings?.emulatorPath, this.view.version(), this.i18n.lang()]);
  });

  readonly card = computed<EmulatorCard | null>(() => {
    const status = this.status();
    if (!this.enabled || !status?.enabled) return null;
    return {
      name: status.emulator,
      installed: status.path !== null,
      downloadUrl: status.downloadUrl,
      launchable: status.game?.launchable ?? false,
      reason: status.game?.reason ?? null,
      note: status.game?.note ?? null,
      checking: this.checking(),
      launching: this.launching(),
      prepares: status.game?.prepares ?? false,
      percent: this.percent(),
    };
  });

  constructor() {
    effect(() => {
      this.key();
      untracked(() => {
        if (this.enabled) void this.refresh();
      });
    });
  }

  async refresh(): Promise<void> {
    const sequence = ++this.sequence;
    this.checking.set(true);
    try {
      const status = await firstValueFrom(this.api.emulatorStatus(this.view.selectedRel() ?? undefined));
      if (sequence === this.sequence) this.status.set(status);
    } catch {
      // The card simply shows no emulator line; the next selection asks again.
      if (sequence === this.sequence) this.status.set(null);
    } finally {
      if (sequence === this.sequence) this.checking.set(false);
    }
  }

  /** Starts the selected game. Errors (no emulator, no core, the program failed) are shown as a notification. */
  async launch(): Promise<void> {
    const game = this.view.selected();
    if (!game || this.launching()) return;
    this.launching.set(true);
    // A disc that is prepared first may take a while (a copy when no link can be made): its progress is followed.
    const poll = this.status()?.game?.prepares ? setInterval(() => void this.pollProgress(), PROGRESS_POLL_MS) : undefined;
    try {
      const result = await firstValueFrom(this.api.launchGame(game.rel));
      const emulator = result.core ? `${result.emulator} (${result.core})` : result.emulator;
      this.toasts.push('success', this.i18n.t('toasts.emulatorStarted', { title: game.title, emulator }));
    } catch (e) {
      this.toasts.push('error', toErrorMessage(e));
      void this.refresh(); // the emulator or its core may have gone: the button shows the new state
    } finally {
      clearInterval(poll);
      this.percent.set(null);
      this.launching.set(false);
      if (this.status()?.game?.prepares) void this.refreshCache();
    }
  }

  private async pollProgress(): Promise<void> {
    try {
      const progress = await firstValueFrom(this.api.emulatorProgress());
      if (this.launching()) this.percent.set(progress.percent);
    } catch {
      // the button keeps saying "Preparing…" without a number
    }
  }

  /** The size of the prepared games (shown in the settings). */
  async refreshCache(): Promise<void> {
    try {
      this.cache.set(await firstValueFrom(this.api.emulatorCache()));
    } catch {
      this.cache.set(null);
    }
  }

  /** "Clear" in the settings: the prepared games go (a game that is running stays). */
  async clearCache(): Promise<void> {
    if (this.clearingCache()) return;
    this.clearingCache.set(true);
    try {
      const result = await firstValueFrom(this.api.clearEmulatorCache());
      this.toasts.push(
        'success',
        this.i18n.t('toasts.emulatorCacheCleared', { count: result.removed, size: this.fmt.size(result.freedBytes) }) +
          (result.kept ? this.i18n.t('toasts.emulatorCacheKept', { count: result.kept }) : ''),
      );
    } catch (e) {
      this.toasts.push('error', toErrorMessage(e));
    } finally {
      this.clearingCache.set(false);
      await this.refreshCache();
    }
  }
}
