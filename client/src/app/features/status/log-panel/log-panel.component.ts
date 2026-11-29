import { ChangeDetectionStrategy, Component, effect, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { LogLevel } from '@shared/models';
import { FormatService } from '../../../core/services/format.service';
import { LogStore } from '../../../core/state/log.store';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import type { IconName } from '../../../shared/components/icon/icons';
import { ButtonComponent } from '../../../shared/ui/button/button.component';

const LEVEL_ICON: Record<LogLevel, IconName> = { info: 'info', success: 'check-circle', warn: 'alert', error: 'x-circle' };
const TONE: Record<LogLevel, string> = {
  info: 'text-fg',
  success: 'text-success',
  warn: 'text-warning',
  error: 'text-danger',
};

/** Operation log drawer at the bottom of the window. */
@Component({
  selector: 'app-log-panel',
  imports: [ButtonComponent, IconComponent, TranslatePipe],
  templateUrl: './log-panel.component.html',
  styleUrl: './log-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LogPanelComponent {
  protected readonly log = inject(LogStore);
  protected readonly fmt = inject(FormatService);
  protected readonly tone = TONE;
  protected readonly levelIcon = LEVEL_ICON;

  constructor() {
    effect(() => {
      this.log.refreshKey();
      void this.log.load();
    });
  }
}
