import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { SettingsPatch } from '@shared/api';
import type { PublicSettings } from '@shared/models';

/** The theme actually shown: `system` resolved to the light or dark mode of the operating system. */
export type ShownTheme = 'light' | 'dark';
import { toErrorMessage } from '../../shared/utils/error.utils';
import { ApiService } from '../api/api.service';

/** Application settings received from the server. */
@Injectable({ providedIn: 'root' })
export class SettingsStore {
  private readonly api = inject(ApiService);

  readonly settings = signal<PublicSettings | null>(null);
  readonly encodings = signal<readonly string[]>(['utf8']);
  readonly error = signal<string | null>(null);

  /** The operating system is in dark mode (followed live: the theme changes with it while `theme` is `system`). */
  private readonly systemDark = signal(false);
  readonly shownTheme = computed<ShownTheme>(() => {
    const theme = this.settings()?.theme ?? 'system';
    return theme === 'system' ? (this.systemDark() ? 'dark' : 'light') : theme;
  });

  constructor() {
    const media = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
    if (media) {
      this.systemDark.set(media.matches);
      const follow = (event: MediaQueryListEvent) => this.systemDark.set(event.matches);
      media.addEventListener('change', follow);
      inject(DestroyRef).onDestroy(() => media.removeEventListener('change', follow));
    }
    // The tokens of tokens.css switch with the `dark` class (Tailwind's `dark:` variants too).
    effect(() => {
      if (this.settings()) document.documentElement.classList.toggle('dark', this.shownTheme() === 'dark');
    });
  }

  async load(): Promise<void> {
    try {
      const response = await firstValueFrom(this.api.getSettings());
      this.settings.set(response.settings);
      this.encodings.set(response.encodings);
    } catch (e) {
      this.error.set(toErrorMessage(e));
    }
  }

  async reload(): Promise<void> {
    const response = await firstValueFrom(this.api.getSettings());
    this.settings.set(response.settings);
  }

  async save(patch: SettingsPatch): Promise<PublicSettings> {
    const response = await firstValueFrom(this.api.saveSettings(patch));
    this.settings.set(response.settings);
    return response.settings;
  }

  /** Applies settings that were already received in another server response. */
  replace(settings: PublicSettings): void {
    this.settings.set(settings);
  }
}
