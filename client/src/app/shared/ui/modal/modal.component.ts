import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { TranslatePipe } from '@ngx-translate/core';
import { IconComponent } from '../../components/icon/icon.component';
import { ButtonComponent } from '../button/button.component';
import { FOCUSABLE, trapTab } from './modal.logic';

/**
 * Modal window. The content is the main slot; buttons go through `<div footer>…</div>`.
 * Closes on Esc and on a click on the backdrop. Keyboard: when it opens the focus moves into it (an element marked
 * `autofocus`, otherwise the window itself, so its title is read), Tab and Shift+Tab stay inside it, and when it
 * closes the focus goes back to the element that had it before (the button that opened it).
 */
@Component({
  selector: 'app-modal',
  imports: [ButtonComponent, IconComponent, TranslatePipe],
  templateUrl: './modal.component.html',
  styleUrl: './modal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'closed.emit()' },
})
export class ModalComponent {
  readonly title = input.required<string>();
  readonly wide = input(false);
  readonly full = input(false);
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');

  constructor() {
    const document = inject(DOCUMENT);
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    afterNextRender(() => {
      const dialog = this.dialog().nativeElement;
      if (dialog.contains(document.activeElement)) return;
      const first = dialog.querySelector<HTMLElement>('[autofocus]');
      (first ?? dialog).focus({ preventScroll: true });
    });
    inject(DestroyRef).onDestroy(() => {
      // Back to the opener, unless the focus has already gone somewhere on purpose (another dialog, a field).
      const active = document.activeElement;
      if (returnTo?.isConnected && (!active || active === document.body || this.dialog().nativeElement.contains(active))) {
        returnTo.focus({ preventScroll: true });
      }
    });
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === event.currentTarget) this.closed.emit();
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const items = [...this.dialog().nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    const next = trapTab(items.indexOf(document.activeElement as HTMLElement), items.length, event.shiftKey);
    if (next < 0) return;
    event.preventDefault();
    items[next]!.focus();
  }
}
