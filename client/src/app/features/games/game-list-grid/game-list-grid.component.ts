import {
  ChangeDetectionStrategy, Component, ElementRef, afterRenderEffect, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { DEFAULT_COVER, type CoverPalette } from '@shared/devices';
import type { LibraryFile } from '@shared/models';
import { VirtualListComponent } from '../../../shared/components/virtual-list/virtual-list.component';
import {
  DEFAULT_COVER_ASPECT, GRID_GAP, GRID_PADDING, chunkRows, restoreTopRow, rowOf, tileLayout, topGameAfterScroll,
} from '../../library/library-grid.logic';
import { gridMove, isGridKey } from '../../platforms/platforms.logic';
import { GameCardComponent } from '../game-card/game-card.component';
import { EmptyStateComponent } from '../../../shared/ui/empty-state/empty-state.component';

let nextId = 0;

/**
 * The games as tiles. The virtual scroll works with one dimension, so the list (filtered and sorted outside, shared
 * with the table) is split into rows of as many tiles as fit into the width, and the rows are virtualized; a row has a
 * fixed height set by the tile size. A new width (the window, a side panel) or tile size rebuilds the rows and keeps
 * the game that was at the top on screen. The arrows move the selection in all four directions, Enter opens Details,
 * Delete asks to delete the selected game. Presentational.
 */
@Component({
  selector: 'app-game-list-grid',
  imports: [EmptyStateComponent, TranslatePipe, VirtualListComponent, GameCardComponent],
  templateUrl: './game-list-grid.component.html',
  styleUrl: './game-list-grid.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    tabindex: '0',
    role: 'listbox',
    '[attr.aria-label]': 'label()',
    '[attr.aria-activedescendant]': 'activeId()',
    '(keydown)': 'onKeydown($event)',
  },
})
export class GameListGridComponent {
  /** Already filtered and sorted. */
  readonly games = input.required<LibraryFile[]>();
  readonly selectedRel = input<string | null>(null);
  /** The games whose cover is being looked for online. */
  readonly coverPending = input<ReadonlySet<string>>(new Set());
  readonly checked = input.required<ReadonlySet<string>>();
  readonly version = input.required<number>();
  /** The slider position: an index into `TILE_WIDTHS`. */
  readonly tileSize = input.required<number>();
  /** Width / height of the console's covers. */
  readonly coverAspect = input(DEFAULT_COVER_ASPECT);
  /** The colors of the covers drawn for games without one. */
  readonly palette = input<CoverPalette>(DEFAULT_COVER);
  /** Changes when the list is filtered or sorted anew: the grid scrolls back to the top. */
  readonly resetKey = input<unknown>(null);
  /** The game the grid opens scrolled to (the top game of the table before a switch); read once. */
  readonly anchorRel = input<string | null>(null);
  /** Accessible name of the grid. */
  readonly label = input('');

  readonly gameSelect = output<string>();
  /** A click or Enter: show the game in Details. */
  readonly open = output<string>();
  /** Delete: ask to delete the selected game. */
  readonly remove = output<string>();

  protected readonly gap = GRID_GAP;
  protected readonly padding = GRID_PADDING;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly list = viewChild(VirtualListComponent);
  private readonly uid = `game-grid-${nextId++}`;

  /** The measured width of the scrolled area (0 until the first measure). */
  private readonly width = computed(() => this.list()?.width() ?? 0);
  protected readonly layout = computed(() => tileLayout(this.width(), this.tileSize(), this.coverAspect()));
  protected readonly columns = computed(() => this.layout().columns);
  protected readonly rows = computed(() => chunkRows(this.games(), this.columns()));
  protected readonly template = computed(() => `repeat(${this.columns()}, ${this.layout().tileWidth}px)`);
  protected readonly rowKey = (index: number): string => this.rows()[index]?.[0]?.rel ?? String(index);
  protected readonly optionId = (index: number): string => `${this.uid}-${index}`;

  private readonly selectedIndex = computed(() => {
    const rel = this.selectedRel();
    return rel ? this.games().findIndex((game) => game.rel === rel) : -1;
  });
  protected readonly activeId = computed(() => (this.selectedIndex() >= 0 ? this.optionId(this.selectedIndex()) : null));

  /** The grid was scrolled to where the table was: from then on the top game is followed. */
  private readonly restored = signal(false);
  /** The game kept at the top while the rows are rebuilt. */
  private topGame = 0;
  /** The layout the scroll position was last set for: until a new one is applied, the old top row means nothing. */
  private appliedLayout = '';

  constructor() {
    // After every render with a new layout (the first measure, a new width or tile size): the same game at the top.
    // Run after the render, so the virtual list already has the new row height.
    afterRenderEffect(() => {
      const list = this.list();
      const { columns, rowHeight } = this.layout();
      if (!list || this.width() <= 0) return;
      untracked(() => {
        const key = `${columns}x${rowHeight}`;
        if (key === this.appliedLayout) return;
        this.appliedLayout = key;
        const games = this.games();
        if (!this.restored()) {
          const rels = games.map((game) => game.rel);
          const row = restoreTopRow(rels, this.anchorRel(), this.selectedRel(), columns, list.visibleRows());
          const anchor = this.anchorRel() ? rels.indexOf(this.anchorRel()!) : -1;
          this.topGame = topGameAfterScroll(anchor, row, columns, games.length);
          list.scrollToIndex(row, 'start');
          this.restored.set(true);
        } else {
          list.scrollToIndex(rowOf(this.topGame, columns), 'start');
        }
      });
    });

    // Scrolling: the top game follows the top row (kept in a plain field: nothing on the page depends on it).
    effect(() => {
      const list = this.list();
      if (!list || !this.restored()) return;
      const topRow = list.topIndex();
      untracked(() => {
        const { columns, rowHeight } = this.layout();
        if (`${columns}x${rowHeight}` !== this.appliedLayout) return; // the rows are being rebuilt
        const games = this.games();
        this.topGame = topGameAfterScroll(this.topGame, topRow, columns, games.length);
      });
    });

    // A selection elsewhere (the tree, the search, the keys) scrolls the grid to the game.
    effect(() => {
      const index = this.selectedIndex();
      untracked(() => {
        if (this.restored() && index >= 0) this.list()?.scrollToIndex(rowOf(index, this.columns()));
      });
    });
  }

  /** The game kept at the top: asked once, when the view is switched, so the table opens at the same place. */
  topRel(): string | null {
    return this.restored() ? (this.games()[this.topGame]?.rel ?? null) : null;
  }

  protected pick(rel: string): void {
    this.gameSelect.emit(rel);
    this.open.emit(rel);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.target !== this.host.nativeElement || event.altKey || event.ctrlKey || event.metaKey) return;
    const games = this.games();
    const current = this.selectedIndex();
    const columns = this.columns();
    let next = -1;
    if (isGridKey(event.key)) {
      // Nothing selected yet: the first key selects the first game.
      next = current < 0 ? 0 : gridMove(current, event.key, columns, games.length);
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      const step = columns * (this.list()?.visibleRows() ?? 1) * (event.key === 'PageDown' ? 1 : -1);
      next = current < 0 ? 0 : Math.min(games.length - 1, Math.max(0, current + step));
    } else if (current >= 0 && (event.key === 'Enter' || event.key === 'Delete')) {
      event.preventDefault();
      const rel = games[current]!.rel;
      if (event.key === 'Enter') this.open.emit(rel);
      else this.remove.emit(rel);
      return;
    } else {
      return;
    }
    event.preventDefault();
    const game = games[next];
    if (game) this.gameSelect.emit(game.rel);
  }
}
