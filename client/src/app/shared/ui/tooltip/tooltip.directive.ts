import { DestroyRef, Directive, ElementRef, inject, input } from '@angular/core';
import { TooltipService } from './tooltip.service';

/** Delay before the bubble appears under the mouse (the keyboard focus shows it at once). */
const HOVER_DELAY_MS = 450;

/**
 * A tooltip: `<button appTooltip="Rescan the folder">`. Unlike the native `title` it appears for the keyboard focus
 * too, is announced (`aria-describedby`, unless it only repeats the element's `aria-label`), closes with Esc and
 * follows the design tokens. An empty text shows nothing.
 */
@Directive({
  selector: '[appTooltip]',
  host: {
    '(mouseenter)': 'schedule()',
    '(mouseleave)': 'close()',
    '(focusin)': 'onFocus()',
    '(focusout)': 'close()',
    '(mousedown)': 'close()',
    '(keydown.escape)': 'close()',
    '(document:scroll)': 'close()',
    '[attr.aria-describedby]': 'describedBy()',
  },
})
export class TooltipDirective {
  readonly appTooltip = input<string | null | undefined>('');

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly tooltips = inject(TooltipService);
  private timer: ReturnType<typeof setTimeout> | undefined;
  private shown = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.close());
  }

  protected describedBy(): string | null {
    const text = this.appTooltip();
    if (!text || !this.shown) return null;
    return this.host.nativeElement.getAttribute('aria-label') === text ? null : this.tooltips.id;
  }

  protected schedule(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.open(), HOVER_DELAY_MS);
  }

  /** Keyboard focus only: a focus that follows a click (or comes back after a dialog closed) shows nothing. */
  protected onFocus(): void {
    if (this.host.nativeElement.matches(':focus-visible, :has(:focus-visible)')) this.open();
  }

  protected open(): void {
    clearTimeout(this.timer);
    const text = this.appTooltip();
    if (!text) return;
    this.shown = true;
    this.tooltips.show(this.host.nativeElement, text);
  }

  protected close(): void {
    clearTimeout(this.timer);
    if (!this.shown) return;
    this.shown = false;
    this.tooltips.hide(this.host.nativeElement);
  }
}
