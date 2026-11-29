import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TooltipDirective } from '../tooltip/tooltip.directive';

/**
 * A file or folder path on one line. A long path is cut at the start ("…/card/GBA/images"), because its end tells
 * the folders apart; the whole path is in the tooltip and stays selectable for copying.
 */
@Component({
  selector: 'app-path',
  imports: [TooltipDirective],
  templateUrl: './path.component.html',
  styleUrl: './path.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PathComponent {
  readonly value = input.required<string>();
}
