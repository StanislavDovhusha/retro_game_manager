import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { IconComponent } from '../../components/icon/icon.component';
import type { IconName } from '../../components/icon/icons';
import { ButtonComponent } from '../button/button.component';
import { ModalComponent } from '../modal/modal.component';

/**
 * A question before an action that cannot be undone: a title, the text, Cancel and the confirming button. `danger`
 * (the default) gives the confirming button the danger-solid style. Esc, the backdrop and Cancel all cancel.
 */
@Component({
  selector: 'app-confirm-dialog',
  imports: [ButtonComponent, IconComponent, ModalComponent, TranslatePipe],
  templateUrl: './confirm-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialogComponent {
  readonly heading = input.required<string>();
  readonly message = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly confirmIcon = input<IconName | null>(null);
  readonly danger = input(true);

  readonly confirmed = output<void>();
  readonly cancelled = output<void>();
}
