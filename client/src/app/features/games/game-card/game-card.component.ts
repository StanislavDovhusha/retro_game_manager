import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { DEFAULT_COVER, type CoverPalette } from '@shared/devices';
import { hasUnsupportedChars } from '@shared/gameName';
import type { LibraryFile } from '@shared/models';
import { ApiService } from '../../../core/api/api.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { TooltipDirective } from '../../../shared/ui/tooltip/tooltip.directive';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { SpinnerComponent } from '../../../shared/ui/spinner/spinner.component';

/**
 * One game as a tile: the cover, the title under it (cut with an ellipsis, the whole title in the tooltip), the tags
 * and a warning for a title the console cannot show. A game without a cover gets one drawn in the platform's colors.
 * The box of the cover has a fixed height, so the grid does not move while the picture loads. Presentational.
 */
@Component({
  selector: 'app-game-card',
  imports: [SpinnerComponent, SkeletonComponent, TooltipDirective, IconComponent, TranslatePipe],
  templateUrl: './game-card.component.html',
  styleUrl: './game-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GameCardComponent {
  private readonly api = inject(ApiService);

  readonly game = input.required<LibraryFile>();
  /** The id of the tile (the grid points at the selected tile with `aria-activedescendant`). */
  readonly optionId = input.required<string>();
  readonly selected = input(false);
  /** The cover is being looked for online: "Looking for cover…" over it. */
  readonly coverPending = input(false);
  /** Ticked for a bulk action in the toolbar. */
  readonly checked = input(false);
  /** Changes on every scan: the cover is loaded again. */
  readonly version = input.required<number>();
  readonly coverHeight = input.required<number>();
  /** The colors of the cover drawn for a game without one. */
  readonly palette = input<CoverPalette>(DEFAULT_COVER);

  readonly pick = output<string>();

  /** The picture arrived (until then the placeholder of the same size is shown) or could not be read. */
  protected readonly loaded = signal(false);
  protected readonly failed = signal(false);
  protected readonly url = computed(() => this.api.imageUrl(this.game().rel, this.version()));
  protected readonly showImage = computed(() => this.game().hasImage && !this.failed());
  protected readonly unsupportedTitle = computed(() => hasUnsupportedChars(this.game().title));
  protected readonly tagsText = computed(() => this.game().tags.join(' '));

  constructor() {
    effect(() => {
      this.url();
      void this.game().hasImage;
      this.loaded.set(false);
      this.failed.set(false);
    });
  }
}
