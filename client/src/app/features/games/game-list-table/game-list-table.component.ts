import { ChangeDetectionStrategy, Component, ElementRef, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import type { ColumnKey, LibraryFile } from '@shared/models';
import { VirtualListComponent } from '../../../shared/components/virtual-list/virtual-list.component';
import type { SearchScope, SortKey, SortState } from '../../../shared/models/ui.models';
import type { ActiveEdit, EditField } from '../../library/entry-edit.logic';
import { isListKey, listMove, restoreTopRow } from '../../library/library-grid.logic';
import { GameListHeaderComponent } from '../game-list-header/game-list-header.component';
import { GameRowComponent } from '../game-row/game-row.component';
import type { InlineCommit } from '../inline-input/inline-input.component';
import { DEFAULT_WIDTHS, HEADER_HEIGHT, ROW_HEIGHT, contentWidth, gridTemplate, initialWidths } from './game-columns';
import { EmptyStateComponent } from '../../../shared/ui/empty-state/empty-state.component';

let nextId = 0;

/**
 * The games as a table: resizable, sortable headers and virtualized rows with in-place editing. The list itself
 * (filtered, sorted) and the selection come from outside, shared with the tiles. Up / Down (Home, End, Page Up / Down)
 * move the selection, Enter opens Details, Delete asks to delete the selected game. Presentational.
 */
@Component({
  selector: 'app-game-list-table',
  imports: [EmptyStateComponent, TranslatePipe, VirtualListComponent, GameListHeaderComponent, GameRowComponent],
  templateUrl: './game-list-table.component.html',
  styleUrl: './game-list-table.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    tabindex: '0',
    role: 'grid',
    '[attr.aria-label]': 'label()',
    '[attr.aria-activedescendant]': 'activeId()',
    '(keydown)': 'onKeydown($event)',
  },
})
export class GameListTableComponent {
  /** Already filtered and sorted. */
  readonly games = input.required<LibraryFile[]>();
  readonly query = input.required<string>();
  readonly scope = input.required<SearchScope>();
  readonly sort = input.required<SortState>();
  readonly checked = input.required<ReadonlySet<string>>();
  readonly selectedRel = input<string | null>(null);
  /** The games whose cover is being looked for online. */
  readonly coverPending = input<ReadonlySet<string>>(new Set());
  readonly csvReady = input.required<boolean>();
  readonly version = input.required<number>();
  /** Changes when the list is filtered or sorted anew: the table scrolls back to the top. */
  readonly resetKey = input<unknown>(null);
  /** The game the table opens scrolled to (the top game of the tiles before a switch); read once. */
  readonly anchorRel = input<string | null>(null);
  /** Saved column widths. */
  readonly columnWidths = input<Partial<Record<ColumnKey, number>>>({});
  /** The cell that is being edited (null when none). */
  readonly edit = input<ActiveEdit | null>(null);
  /** Accessible name of the table. */
  readonly label = input('');

  readonly sortBy = output<SortKey>();
  readonly rowSelect = output<string>();
  readonly setCheckedRels = output<{ rels: string[]; value: boolean }>();
  /** Enter: show the selected game in Details. */
  readonly open = output<string>();
  /** Delete: ask to delete the selected game. */
  readonly remove = output<string>();
  /** The user finished changing the column widths. */
  readonly columnWidthsChange = output<Record<ColumnKey, number>>();
  readonly editStart = output<{ rel: string; field: EditField }>();
  readonly editDraft = output<string>();
  readonly editCommit = output<InlineCommit>();
  readonly editCancel = output<void>();

  protected readonly rowHeight = ROW_HEIGHT;
  protected readonly headerHeight = HEADER_HEIGHT;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly list = viewChild(VirtualListComponent);

  protected readonly widths = signal<Record<ColumnKey, number>>({ ...DEFAULT_WIDTHS });
  private lastIndex: number | null = null;
  private widthsLoaded = false;
  /** The table was scrolled to where the other view was: from then on a new selection scrolls it. */
  private readonly restored = signal(false);
  private readonly uid = `game-table-${nextId++}`;

  protected readonly gridTemplate = computed(() => gridTemplate(this.widths()));
  protected readonly contentWidth = computed(() => contentWidth(this.widths()));

  protected readonly nameQuery = computed(() => (this.scope() === 'ext' || this.scope() === 'dir' ? '' : this.query()));
  protected readonly tagsQuery = computed(() => (this.scope() === 'tags' || this.scope() === 'all' ? this.query() : ''));
  protected readonly pathQuery = computed(() => (['path', 'dir', 'all'].includes(this.scope()) ? this.query() : ''));
  protected readonly itemKey = (index: number): string => this.games()[index]?.rel ?? String(index);
  private readonly selectedIndex = computed(() => {
    const rel = this.selectedRel();
    return rel ? this.games().findIndex((game) => game.rel === rel) : -1;
  });
  /** The row of the selected game for screen readers (the focus stays on the table while the arrows move). */
  protected readonly activeId = computed(() => (this.selectedIndex() >= 0 ? this.rowId(this.selectedIndex()) : null));
  protected readonly rowId = (index: number): string => `${this.uid}-row-${index}`;

  constructor() {
    // Saved widths are applied once, when the settings arrive.
    effect(() => {
      const saved = this.columnWidths();
      if (this.widthsLoaded) return;
      if (Object.keys(saved).length === 0) return;
      this.widthsLoaded = true;
      this.widths.set(initialWidths(saved));
    });

    // A selection elsewhere (the tree, the search, the keys) scrolls the table to the game.
    effect(() => {
      const index = this.selectedIndex();
      untracked(() => {
        if (this.restored() && index >= 0) this.list()?.scrollToIndex(index);
      });
    });

    // Opened (also after a switch from the tiles): the game that was at the top is at the top again, and the selected
    // game is on screen.
    afterNextRender(() => {
      const list = this.list();
      if (list) {
        const rels = this.games().map((game) => game.rel);
        const row = restoreTopRow(rels, this.anchorRel(), this.selectedRel(), 1, list.visibleRows());
        list.scrollToIndex(row, 'start');
      }
      this.restored.set(true);
    });
  }

  /**
   * The game in the top row: asked once, when the view is switched, so the tiles open at the same place (a stream of
   * events while scrolling would re-check the whole page on every row).
   */
  topRel(): string | null {
    const list = this.list();
    return list ? (this.games()[list.topIndex()]?.rel ?? null) : null;
  }

  protected onKeydown(event: KeyboardEvent): void {
    // Only the table itself: keys typed into a cell editor or pressed on a checkbox or a button are theirs.
    if (event.target !== this.host.nativeElement || event.altKey || event.ctrlKey || event.metaKey) return;
    const games = this.games();
    const current = this.selectedIndex();
    if (isListKey(event.key)) {
      event.preventDefault();
      const next = listMove(current, event.key, games.length, this.list()?.visibleRows());
      const game = games[next];
      if (game) this.rowSelect.emit(game.rel);
      return;
    }
    const selected = games[current];
    if (!selected) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      this.open.emit(selected.rel);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      this.remove.emit(selected.rel);
    }
  }

  /** Click on a row checkbox; Shift selects the range from the previously checked row. */
  protected onCheck(index: number, event: MouseEvent): void {
    event.stopPropagation();
    const games = this.games();
    const target = games[index];
    if (!target) return;
    const value = !this.checked().has(target.rel);
    if (event.shiftKey && this.lastIndex !== null) {
      const from = Math.min(this.lastIndex, index);
      const to = Math.max(this.lastIndex, index);
      this.setCheckedRels.emit({ rels: games.slice(from, to + 1).map((game) => game.rel), value });
    } else {
      this.setCheckedRels.emit({ rels: [target.rel], value });
    }
    this.lastIndex = index;
  }

  protected setWidths(widths: Record<ColumnKey, number>): void {
    this.widths.set(widths);
  }

  protected commitWidths(widths: Record<ColumnKey, number>): void {
    this.widths.set(widths);
    this.columnWidthsChange.emit(widths);
  }
}
