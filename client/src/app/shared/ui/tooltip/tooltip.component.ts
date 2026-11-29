import { ChangeDetectionStrategy, Component, signal } from '@angular/core';

/** The bubble of `appTooltip`: one instance for the whole app, placed by TooltipService. */
@Component({
  selector: 'app-tooltip',
  template: '{{ text() }}',
  styleUrl: './tooltip.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'tooltip',
    '[id]': 'id',
    '[class.is-visible]': 'visible()',
    '[class.is-below]': 'below()',
    '[style.left.px]': 'left()',
    '[style.top.px]': 'top()',
  },
})
export class TooltipComponent {
  readonly id = 'app-tooltip';
  readonly text = signal('');
  readonly visible = signal(false);
  readonly below = signal(false);
  readonly left = signal(0);
  readonly top = signal(0);
}
