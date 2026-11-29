import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { coverPalette } from '@shared/devices';
import type { LibraryView, PublicSettings } from '@shared/models';
import { DialogStateService } from '../../dialogs/dialog-state.service';
import { PanelLayoutService } from '../../layout/panel-layout.service';
import { UiPreferencesService } from '../../layout/ui-preferences.service';
import { DEFAULT_COVER_ASPECT } from '../../library/library-grid.logic';
import { CoverStatusService } from '../../library/cover-status.service';
import { EntryEditService } from '../../library/entry-edit.service';
import { GameActionsService } from '../../library/game-actions.service';
import { LibraryViewService } from '../../library/library-view.service';
import type { EditField } from '../../library/entry-edit.logic';
import { LibraryStore } from '../../../core/state/library.store';
import { LibraryEmptyComponent } from '../library-empty/library-empty.component';
import { GameListGridComponent } from '../game-list-grid/game-list-grid.component';
import { GameListTableComponent } from '../game-list-table/game-list-table.component';
import { GameListToolbarComponent } from '../game-list-toolbar/game-list-toolbar.component';
import { LibraryBannersComponent } from '../library-banners/library-banners.component';
import { StartTipsComponent } from '../../start-tips/start-tips.component';
import { DeviceStore } from '../../../core/state/device.store';
import { DonateService } from '../../donate/donate.service';
import { PlatformBreadcrumbsComponent } from '../../platforms/platform-breadcrumbs/platform-breadcrumbs.component';
import { PlatformListComponent } from '../../platforms/platform-list/platform-list.component';
import { isBackKey, isTypingTarget } from '../../platforms/platforms.logic';
import { PlatformsService } from '../../platforms/platforms.service';
import { TourService } from '../../tour/tour.service';

/**
 * Central area: the platform list while a card is chosen without a platform; the games (as a table or as tiles, with
 * the toolbar, the breadcrumbs and warnings); or the empty state when no games folder is chosen (with the useful tips below it while no SD card is
 * chosen either). Backspace or Esc outside a text field goes from a platform back to the platform list. Smart.
 */
@Component({
  selector: 'app-games-workspace',
  imports: [
    LibraryEmptyComponent, LibraryBannersComponent, GameListToolbarComponent, GameListTableComponent, GameListGridComponent, StartTipsComponent,
    PlatformListComponent, PlatformBreadcrumbsComponent, TranslatePipe,
  ],
  templateUrl: './games-workspace.component.html',
  styleUrl: './games-workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'onKeydown($event)' },
})
export class GamesWorkspaceComponent {
  protected readonly view = inject(LibraryViewService);
  protected readonly dialogs = inject(DialogStateService);
  protected readonly actions = inject(GameActionsService);
  protected readonly edits = inject(EntryEditService);
  protected readonly libraryStore = inject(LibraryStore);
  protected readonly preferences = inject(UiPreferencesService);
  protected readonly devices = inject(DeviceStore);
  protected readonly covers = inject(CoverStatusService);

  protected readonly platforms = inject(PlatformsService);
  private readonly tour = inject(TourService);
  private readonly donate = inject(DonateService);
  private readonly panels = inject(PanelLayoutService);

  readonly settings = input.required<PublicSettings>();
  /** The platform that was open last: its card gets the focus when the platform list comes back. */
  protected readonly previousPlatform = signal('');
  /** The shape of the console's covers (the tiles keep it) and the colors of the covers drawn for games without one. */
  protected readonly coverAspect = computed(() => {
    const covers = this.devices.active()?.covers;
    return covers && covers.width > 0 && covers.height > 0 ? covers.width / covers.height : DEFAULT_COVER_ASPECT;
  });
  protected readonly palette = computed(() => coverPalette(this.devices.active(), this.settings().platform));

  constructor() {
    effect(() => {
      const platform = this.settings().platform;
      if (platform) untracked(() => this.previousPlatform.set(platform));
    });
  }

  protected async choosePlatform(name: string): Promise<void> {
    if (this.actions.working()) return;
    await this.actions.selectPlatform(name);
  }

  /** Allowed while the library is being read (that only reads); not while a delete or a sync changes the files. */
  protected async backToPlatforms(): Promise<void> {
    if (this.actions.busy() || this.actions.syncing()) return;
    await this.actions.clearPlatform();
  }

  /** Backspace or Esc: back to the platform list, unless a field, a dialog, an edit or the tour has the key. */
  protected onKeydown(event: KeyboardEvent): void {
    const settings = this.settings();
    if (event.defaultPrevented || !isBackKey(event) || !settings.sdRoot || !settings.platform) return;
    if (isTypingTarget(event.target as HTMLElement | null) || isTypingTarget(document.activeElement as HTMLElement | null)) return;
    if (this.dialogs.anyOpen() || this.tour.visible() || this.donate.open() || this.edits.active()) return;
    event.preventDefault();
    void this.backToPlatforms();
  }

  private readonly table = viewChild(GameListTableComponent);
  private readonly grid = viewChild(GameListGridComponent);
  /** The game at the top of the view that was shown before a switch: the new view opens there. */
  protected readonly openAt = signal<string | null>(null);

  /** The table or the tiles. A cell being edited in the table has no place in the tiles: the edit is dropped. */
  protected switchMode(mode: LibraryView): void {
    if (mode === this.view.mode()) return;
    this.openAt.set(this.table()?.topRel() ?? this.grid()?.topRel() ?? null);
    this.edits.cancel();
    this.preferences.setLibraryView(mode);
  }

  /** A click on a tile or Enter: the game is selected and shown in Details (the panel opens when it is hidden). */
  protected openDetails(rel: string): void {
    this.view.selectedRel.set(rel);
    this.panels.showRight();
  }

  /** Delete: the same confirmation as "Delete game file" in Details (and blocked the same way: while a delete runs). */
  protected requestDelete(rel: string): void {
    if (this.actions.busy()) return;
    const game = this.view.library()?.files.find((file) => file.rel === rel);
    if (game) this.dialogs.requestDelete({ kind: 'game', game });
  }

  protected startEdit(target: { rel: string; field: EditField }): void {
    const game = this.view.library()?.files.find((file) => file.rel === target.rel);
    if (game) this.edits.start(game, target.field);
  }
}
