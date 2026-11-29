import { ChangeDetectionStrategy, Component, booleanAttribute, input } from '@angular/core';
import { SpinnerComponent } from '../spinner/spinner.component';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-solid';
export type ButtonSize = 'sm' | 'md' | 'lg';

/**
 * The button of the design system, on a native `<button>` or `<a>` (so `type`, `(click)`, the focus and the keyboard
 * stay native): `<button appButton variant="primary">`. Variants:
 * - `primary` — the one main action of a screen or dialog;
 * - `secondary` (default) — every other action;
 * - `ghost` — quiet actions in toolbars and lists (no border until hovered);
 * - `danger` — opens a destructive action (it asks for confirmation);
 * - `danger-solid` — confirms a destructive action.
 * Sizes: `sm` (28 px, the click area is still 32 px), `md` (32 px), `lg` (40 px); `iconOnly` makes it square and
 * needs an `aria-label`. `loading` shows a spinner in place of the leading icon (the text stays), sets `aria-busy`
 * and blocks clicks; `disabled` looks the same for every variant (no accent colour).
 */
@Component({
  selector: 'button[appButton], a[appButton]',
  imports: [SpinnerComponent],
  templateUrl: './button.component.html',
  styleUrl: './button.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'ui-button',
    '[class]': '"is-" + variant() + " is-" + size()',
    '[class.is-icon-only]': 'iconOnly()',
    '[class.is-loading]': 'loading()',
    '[attr.disabled]': 'disabled() || loading() ? "" : null',
    '[attr.aria-disabled]': 'disabled() || loading() ? "true" : null',
    '[attr.aria-busy]': 'loading() ? "true" : null',
  },
})
export class ButtonComponent {
  readonly variant = input<ButtonVariant>('secondary');
  readonly size = input<ButtonSize>('md');
  readonly iconOnly = input(false, { transform: booleanAttribute });
  readonly loading = input(false, { transform: booleanAttribute });
  readonly disabled = input(false, { transform: booleanAttribute });
}
