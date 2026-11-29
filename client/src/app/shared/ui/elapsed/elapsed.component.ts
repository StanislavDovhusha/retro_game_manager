import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';

/** Shown only after this long: short operations do not flash a timer. */
const SHOW_AFTER_MS = 2000;

/**
 * The time since a long operation started ("0:12"), next to its spinner: the user sees that the app is working and
 * not frozen, even where there is no percentage. Counts from its own creation, so it is put inside the `@if` of the
 * operation. Hidden from screen readers (it would be read every second); the text next to it says what is going on.
 */
@Component({
  selector: 'app-elapsed',
  template: '{{ text() }}',
  styleUrl: './elapsed.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
})
export class ElapsedComponent {
  private readonly started = Date.now();
  private readonly now = signal(this.started);

  protected readonly text = computed(() => {
    const ms = this.now() - this.started;
    if (ms < SHOW_AFTER_MS) return '';
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }
}
