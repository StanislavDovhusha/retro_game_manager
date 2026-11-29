import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { LibraryFile } from '@shared/models';
import { ApiService } from '../../../core/api/api.service';
import { I18nService } from '../../../core/i18n/i18n.service';
import { FormatService } from '../../../core/services/format.service';
import { GameThumbComponent } from '../../../shared/components/game-thumb/game-thumb.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import type { EmulatorCard } from '../../emulator/emulator.service';
import type { ActiveEdit, EditField } from '../../library/entry-edit.logic';
import { type InlineCommit, InlineInputComponent } from '../inline-input/inline-input.component';
import { ButtonComponent } from '../../../shared/ui/button/button.component';
import { TooltipDirective } from '../../../shared/ui/tooltip/tooltip.directive';
import { EmptyStateComponent } from '../../../shared/ui/empty-state/empty-state.component';
import { PathComponent } from '../../../shared/ui/path/path.component';
import { SpinnerComponent } from '../../../shared/ui/spinner/spinner.component';

/**
 * Details of the selected game with the actions on it (the "Details" panel). With `editable` (the tiles, which have no
 * cells to edit) the title, the short name and the tags are edited here, the same way as in the table. Presentational.
 */
@Component({
  selector: 'app-game-details',
  imports: [SpinnerComponent, PathComponent, EmptyStateComponent, TooltipDirective, ButtonComponent, IconComponent, GameThumbComponent, InlineInputComponent, TranslatePipe],
  templateUrl: './game-details.component.html',
  styleUrl: './game-details.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameDetailsComponent {
  protected readonly api = inject(ApiService);
  protected readonly fmt = inject(FormatService);
  private readonly i18n = inject(I18nService);

  readonly game = input.required<LibraryFile | null>();
  readonly csvReady = input.required<boolean>();
  readonly version = input.required<number>();
  readonly busy = input(false);
  /** The cover of this game is being looked for online: "Looking for cover…" over the picture. */
  readonly coverPending = input(false);
  /** "Find cover online" is running. */
  readonly findingCover = input(false);
  /** "Play in emulator": null hides it (the web version). */
  readonly emulator = input<EmulatorCard | null>(null);
  /** The title, the short name and the tags can be edited here (the tiles view with a readable CSV). */
  readonly editable = input(false);
  /** The field of this game that is being edited (null when none). */
  readonly edit = input<ActiveEdit | null>(null);

  readonly renameGame = output<void>();
  readonly chooseImage = output<void>();
  /** "Find cover online". */
  readonly findCover = output<void>();
  readonly deleteImage = output<void>();
  readonly deleteGame = output<void>();
  readonly play = output<void>();
  readonly editStart = output<EditField>();
  readonly editDraft = output<string>();
  readonly editCommit = output<InlineCommit>();
  readonly editCancel = output<void>();

  protected readonly editingField = computed(() => {
    const edit = this.edit();
    return edit && edit.rel === this.game()?.rel ? edit.field : null;
  });

  protected readonly imageText = computed(() => {
    const game = this.game();
    if (!game) return '';
    if (!game.hasImage) return this.i18n.t('gameCard.image.none');
    const source = game.imageSource === 'manual' ? this.i18n.t('gameCard.image.manual') : this.i18n.t('gameCard.image.auto');
    return `${game.imageName} (${source})`;
  });
}
