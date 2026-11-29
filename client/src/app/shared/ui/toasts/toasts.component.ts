import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { ToastService, type ToastKind } from '../../../core/services/toast.service';
import { IconComponent } from '../../components/icon/icon.component';
import type { IconName } from '../../components/icon/icons';
import { ButtonComponent } from '../button/button.component';

const ICON: Record<ToastKind, IconName> = { success: 'check-circle', error: 'x-circle', info: 'info' };
const TONE: Record<ToastKind, string> = {
  success: 'border-l-success text-success',
  error: 'border-l-danger text-danger',
  info: 'border-l-control-border text-fg-secondary',
};

/**
 * Stack of notifications in the bottom right corner. An error is an alert (read out at once); the others are status
 * messages (read when the screen reader is free). The kind is told by the icon and the colour of the edge.
 */
@Component({
  selector: 'app-toasts',
  imports: [IconComponent, ButtonComponent, TranslatePipe],
  templateUrl: './toasts.component.html',
  styleUrl: './toasts.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ToastsComponent {
  protected readonly service = inject(ToastService);
  protected readonly toasts = this.service.toasts;
  protected readonly icon = ICON;
  protected readonly tone = TONE;
}
