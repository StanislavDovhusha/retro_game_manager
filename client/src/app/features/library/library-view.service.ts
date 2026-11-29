import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { DEFAULT_TILE_SIZE } from '@shared/constants';
import type { LibraryFile, LibraryView } from '@shared/models';
import { I18nService } from '../../core/i18n/i18n.service';
import { LibraryStore } from '../../core/state/library.store';
import { GameSearchService } from '../search/game-search.service';
import type { SearchScope, SortKey, SortState } from '../../shared/models/ui.models';
import { buildTree, isInDir, matchGame } from '../../shared/utils/filter.utils';
import { sortGames } from '../../shared/utils/sort.utils';
import { clampTileSize } from './library-grid.logic';

/**
 * View state of the library: filter, selection, sorting and everything derived from them. Both views of the games
 * (the table and the tiles) show `sorted()` and share this state, so a switch between them keeps the sort, the
 * filter, the search text, the selection and the checked games.
 */
@Injectable({ providedIn: 'root' })
export class LibraryViewService {
  private readonly libraryStore = inject(LibraryStore);
  private readonly i18n = inject(I18nService);

  private readonly search = inject(GameSearchService);

  readonly library = this.libraryStore.library;
  /** Text of the search field in the header (as typed). The field searches every platform folder (see GameSearchService) and filters this one. */
  readonly query = this.search.query;
  /** The query the filter applies: the same 300 ms pause after the last key press as the global search. */
  readonly term = this.search.term;
  readonly scope = signal<SearchScope>('all');
  readonly selectedRel = signal<string | null>(null);
  readonly selectedDir = signal<string | null>(null);
  readonly sort = signal<SortState>({ key: 'name', dir: 'asc' });
  readonly checked = signal<ReadonlySet<string>>(new Set());
  /** The table (`list`) or the tiles (`grid`); saved in `ui.libraryView` (see UiPreferencesService). */
  readonly mode = signal<LibraryView>('list');
  /** The size of the tiles, an index into `TILE_WIDTHS`; saved in `ui.tileSize`. */
  readonly tileSize = signal(DEFAULT_TILE_SIZE);

  private readonly files = computed<LibraryFile[]>(() => this.library()?.files ?? []);
  /** Changes on every scan: covers are reloaded. */
  readonly version = computed(() => this.library()?.scannedAt ?? 0);
  readonly csvReady = computed(() => Boolean(this.library()?.csv.ok));
  readonly tree = computed(() => buildTree(this.files(), this.library()?.dirs ?? []));
  private readonly filtering = computed(() => this.term().length > 0);
  readonly matching = computed(() => this.files().filter((game) => matchGame(game, this.term(), this.scope())));
  /** Relative paths of the games that match the filter; null when no filter is set. */
  readonly visible = computed<ReadonlySet<string> | null>(() => (this.filtering() ? new Set(this.matching().map((game) => game.rel)) : null));
  readonly listed = computed(() => this.matching().filter((game) => isInDir(game, this.selectedDir())));
  readonly sorted = computed(() => sortGames(this.listed(), this.sort(), this.i18n.locale()));
  readonly selected = computed(() => this.files().find((game) => game.rel === this.selectedRel()) ?? null);
  readonly checkedGames = computed(() => this.files().filter((game) => this.checked().has(game.rel)));
  /** Checked games among the listed ones, and the state of the "Select all" checkbox built from it. */
  private readonly checkedListed = computed(() => this.sorted().reduce((count, game) => count + (this.checked().has(game.rel) ? 1 : 0), 0));
  readonly allChecked = computed(() => this.sorted().length > 0 && this.checkedListed() === this.sorted().length);
  readonly partiallyChecked = computed(() => this.checkedListed() > 0 && !this.allChecked());
  /** Checked games the filter or the folder hides. */
  readonly hiddenChecked = computed(() => this.checked().size - this.checkedListed());
  /** Changes whenever the list is filtered or sorted anew: both views then scroll back to the top. */
  readonly resetKey = computed(() => `${this.term()}|${this.scope()}|${this.selectedDir()}|${this.sort().key}|${this.sort().dir}`);
  readonly folderProblem = computed(() => {
    const library = this.library();
    return library && !library.gamesDir.exists ? library.gamesDir.error : null;
  });

  constructor() {
    // If the selected game/folder disappeared after a refresh, the selection is reset.
    effect(() => {
      const library = this.library();
      if (!library) return;
      untracked(() => {
        const previous = this.checked();
        if (previous.size > 0) {
          const existing = new Set(library.files.map((game) => game.rel));
          const next = new Set([...previous].filter((rel) => existing.has(rel)));
          if (next.size !== previous.size) this.checked.set(next);
        }
        const rel = this.selectedRel();
        if (rel && !library.files.some((game) => game.rel === rel)) this.selectedRel.set(null);
        const dir = this.selectedDir();
        if (dir && !library.dirs.includes(dir)) this.selectedDir.set(null);
      });
    });
  }

  changeSort(key: SortKey): void {
    this.sort.update((state) => (state.key === key ? { key, dir: state.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' }));
  }

  /** "Select all": checks every listed game, or unchecks them when all are checked already. */
  toggleAllListed(): void {
    this.setChecked(this.sorted().map((game) => game.rel), !this.allChecked());
  }

  setTileSize(size: number): void {
    this.tileSize.set(clampTileSize(size));
  }

  setChecked(rels: string[], value: boolean): void {
    const next = new Set(this.checked());
    rels.forEach((rel) => (value ? next.add(rel) : next.delete(rel)));
    this.checked.set(next);
  }

  clearChecked(): void {
    this.checked.set(new Set());
  }

  /** Resets the selection, the checked games and (optionally) the filter. */
  resetSelection(options: { query?: boolean } = {}): void {
    this.clearChecked();
    this.selectedRel.set(null);
    this.selectedDir.set(null);
    if (options.query) this.query.set('');
  }
}
