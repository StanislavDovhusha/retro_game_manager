import { ChangeDetectionStrategy, Component, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { ButtonComponent } from '../../../shared/ui/button/button.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state/empty-state.component';

/** Shown while no games folder is chosen: the start of the work. Presentational. */
@Component({
  selector: 'app-library-empty',
  imports: [ButtonComponent, EmptyStateComponent, IconComponent, TranslatePipe],
  templateUrl: './library-empty.component.html',
  styleUrl: './library-empty.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryEmptyComponent {
  readonly selectGamesFolder = output<void>();
  readonly selectSdCard = output<void>();
}
