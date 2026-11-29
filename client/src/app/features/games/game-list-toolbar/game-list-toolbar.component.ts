import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, input, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { TILE_SIZE_COUNT } from '@shared/constants';
import type { LibraryView } from '@shared/models';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import type { SortState } from '../../../shared/models/ui.models';
import { inputValue } from '../../../shared/utils/dom.utils';
import { SORT_FIELDS, TILE_SIZE_LABELS, flipSortDir, isSortKey, withSortKey } from '../../library/library-grid.logic';
import { ButtonComponent } from '../../../shared/ui/button/button.component';
import { TooltipDirective } from '../../../shared/ui/tooltip/tooltip.directive';
import { BadgeComponent } from '../../../shared/ui/badge/badge.component';

/**
 * The toolbar above the games, shared by the table and the tiles: select all, counters, folder filter, bulk delete and
 * the view switch. The tiles have no column headers, so here they also get the sort (field and direction, the same
 * state as the headers of the table) and the tile size slider. Presentational.
 */
@Component({
  selector: 'app-game-list-toolbar',
  imports: [BadgeComponent, TooltipDirective, ButtonComponent, IconComponent, TranslatePipe],
  templateUrl: './game-list-toolbar.component.html',
  styleUrl: './game-list-toolbar.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameListToolbarComponent {
  readonly hasGames = input.required<boolean>();
  readonly allChecked = input.required<boolean>();
  /** Some (but not all) of the shown games are checked. */
  readonly partiallyChecked = input.required<boolean>();
  readonly checkedCount = input.required<number>();
  /** Checked games hidden by the current filter. */
  readonly hiddenCount = input.required<number>();
  readonly selectedDir = input<string | null>(null);
  readonly mode = input<LibraryView>('list');
  readonly sort = input.required<SortState>();
  readonly tileSize = input(1);

  readonly toggleAll = output<void>();
  readonly clearDir = output<void>();
  readonly clearChecked = output<void>();
  readonly deleteChecked = output<void>();
  readonly modeChange = output<LibraryView>();
  readonly sortChange = output<SortState>();
  readonly tileSizeChange = output<number>();

  protected readonly sortFields = SORT_FIELDS;
  protected readonly maxTileSize = TILE_SIZE_COUNT - 1;
  /** The name of the slider position for screen readers ("Medium" rather than "1"). */
  protected readonly tileSizeLabel = computed(() => TILE_SIZE_LABELS[this.tileSize()] ?? TILE_SIZE_LABELS[0]!);

  private readonly master = viewChild<ElementRef<HTMLInputElement>>('master');

  constructor() {
    // The "select all" checkbox is indeterminate when only part of the games is checked.
    effect(() => {
      const partial = this.partiallyChecked();
      const el = this.master()?.nativeElement;
      if (el) el.indeterminate = partial;
    });
  }

  protected chooseSortKey(event: Event): void {
    const key = inputValue(event);
    if (isSortKey(key)) this.sortChange.emit(withSortKey(this.sort(), key));
  }

  protected flipDirection(): void {
    this.sortChange.emit(flipSortDir(this.sort()));
  }

  protected chooseTileSize(event: Event): void {
    this.tileSizeChange.emit(Number(inputValue(event)));
  }
}
