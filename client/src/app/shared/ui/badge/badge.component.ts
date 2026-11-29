import { ChangeDetectionStrategy, Component, input } from '@angular/core';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/**
 * A small label: a tag of a game, a counter, a platform code. `mono` sets it in the monospace font (tags, codes);
 * the tones other than `neutral` are for states (in CSV, not in CSV…), always together with the text.
 */
@Component({
  selector: 'app-badge',
  template: '<ng-content />',
  styleUrl: './badge.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': '"is-" + tone()', '[class.is-mono]': 'mono()' },
})
export class BadgeComponent {
  readonly tone = input<BadgeTone>('neutral');
  readonly mono = input(true);
}
