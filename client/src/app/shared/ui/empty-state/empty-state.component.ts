import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { IconComponent } from '../../components/icon/icon.component';
import type { IconName } from '../../components/icon/icons';

/**
 * What a list or a panel shows when it has nothing to show: an icon, a title, an optional description and actions
 * (`<div actions>…</div>`). `compact` is for small areas (a side panel, a dropdown).
 */
@Component({
  selector: 'app-empty-state',
  imports: [IconComponent],
  templateUrl: './empty-state.component.html',
  styleUrl: './empty-state.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.is-compact]': 'compact()' },
})
export class EmptyStateComponent {
  readonly icon = input<IconName | null>(null);
  readonly heading = input('');
  readonly description = input('');
  readonly compact = input(false);
}
