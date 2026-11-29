import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent, type IconSize } from '../../components/icon/icon.component';

/**
 * A busy indicator: a turning ring. With `label` it is announced (role="status"); without it, it is decoration next
 * to a text that already says what is going on. Under reduced motion it does not turn but pulses slowly.
 */
@Component({
  selector: 'app-spinner',
  imports: [IconComponent],
  templateUrl: './spinner.component.html',
  styleUrl: './spinner.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[attr.role]': 'label() ? "status" : null',
    '[attr.aria-label]': 'label() || null',
    '[attr.aria-hidden]': 'label() ? null : "true"',
  },
})
export class SpinnerComponent {
  readonly size = input<IconSize>('md');
  readonly label = input('');
}
