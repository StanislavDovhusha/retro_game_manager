import { DEFAULT_TILE_SIZE, TILE_SIZE_COUNT } from '@shared/constants';
import type { SortKey, SortState } from '../../shared/models/ui.models';

/**
 * Pure logic of the two views of the game list (the table and the tiles): the tile layout, the rows the virtual
 * scroll works with, and where to scroll when the layout or the view changes. No Angular here: tested from `tests/`.
 */

/** The width of a tile for each size of the slider (`ui.tileSize` is the index). */
export const TILE_WIDTHS: readonly number[] = [128, 168, 216, 272];
/** Space between the tiles and around the grid. */
export const GRID_GAP = 12;
export const GRID_PADDING = 12;
/** The title line and the tags line under the cover (with their padding). */
export const TILE_TEXT_HEIGHT = 50;
/** The shape of a cover when the console's profile gives none (the profiles draw 640 × 480). */
export const DEFAULT_COVER_ASPECT = 4 / 3;

/** The size names of the slider, smallest first (one per `TILE_WIDTHS` entry). */
export const TILE_SIZE_LABELS: readonly string[] = [
  'gameList.tileSizes.small',
  'gameList.tileSizes.medium',
  'gameList.tileSizes.large',
  'gameList.tileSizes.huge',
];

/** The fields of the sort list of the tiles: the same keys as the sortable columns of the table. */
export const SORT_FIELDS: readonly { key: SortKey; labelKey: string }[] = [
  { key: 'name', labelKey: 'gameList.sortFields.name' },
  { key: 'size', labelKey: 'gameList.sortFields.size' },
  { key: 'csv', labelKey: 'gameList.sortFields.csv' },
];

const SORT_KEYS: readonly string[] = SORT_FIELDS.map((field) => field.key);
export const isSortKey = (value: string): value is SortKey => SORT_KEYS.includes(value);

/** The sort with another field (its direction kept), or with the direction turned around. */
export const withSortKey = (sort: SortState, key: SortKey): SortState => ({ key, dir: sort.dir });
export const flipSortDir = (sort: SortState): SortState => ({ key: sort.key, dir: sort.dir === 'asc' ? 'desc' : 'asc' });

/** A saved size outside the slider becomes the nearest size. */
export const clampTileSize = (size: number): number =>
  Number.isFinite(size) ? Math.min(TILE_SIZE_COUNT - 1, Math.max(0, Math.round(size))) : DEFAULT_TILE_SIZE;

export interface TileLayout {
  /** Tiles in one row. */
  readonly columns: number;
  readonly tileWidth: number;
  /** The height of the cover box: the cover keeps its proportions inside it. */
  readonly coverHeight: number;
  /** The fixed height of a row of the virtual scroll: the tile and the gap under it. */
  readonly rowHeight: number;
}

/** How many tiles of `tileWidth` fit into `width` pixels (at least one, so a very narrow window still shows games). */
export function gridColumns(width: number, tileWidth: number): number {
  const inner = width - 2 * GRID_PADDING;
  if (!(inner > 0) || !(tileWidth > 0)) return 1;
  return Math.max(1, Math.floor((inner + GRID_GAP) / (tileWidth + GRID_GAP)));
}

/**
 * The layout of the tiles for the width of the area and the slider size. The tile width is fixed by the size, so
 * the height of a row depends only on the size (and the cover shape of the console), never on the window.
 */
export function tileLayout(width: number, size: number, coverAspect = DEFAULT_COVER_ASPECT): TileLayout {
  const tileWidth = TILE_WIDTHS[clampTileSize(size)] ?? TILE_WIDTHS[DEFAULT_TILE_SIZE]!;
  const aspect = coverAspect > 0 && Number.isFinite(coverAspect) ? coverAspect : DEFAULT_COVER_ASPECT;
  const coverHeight = Math.round(tileWidth / aspect);
  return { columns: gridColumns(width, tileWidth), tileWidth, coverHeight, rowHeight: coverHeight + TILE_TEXT_HEIGHT + GRID_GAP };
}

/** The number of rows `count` games take in rows of `columns`. */
export const rowCount = (count: number, columns: number): number => (count > 0 ? Math.ceil(count / Math.max(1, columns)) : 0);

/** The row that holds the game at `index`. */
export const rowOf = (index: number, columns: number): number => (index > 0 ? Math.floor(index / Math.max(1, columns)) : 0);

/** The filtered and sorted games split into rows of `columns` games (the last row may be shorter). */
export function chunkRows<T>(games: readonly T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(columns));
  const rows: T[][] = [];
  for (let start = 0; start < games.length; start += size) rows.push(games.slice(start, start + size));
  return rows;
}

/**
 * The game that stays at the top when the rows are rebuilt (a new width or tile size): the one that was at the top
 * before, as long as it is still in the top row. Scrolling to another row makes the first game of that row the anchor.
 */
export function topGameAfterScroll(previous: number, topRow: number, columns: number, count: number): number {
  if (count <= 0) return 0;
  if (previous >= 0 && previous < count && rowOf(previous, columns) === topRow) return previous;
  return Math.min(count - 1, Math.max(0, topRow * Math.max(1, columns)));
}

/**
 * The row to put at the top of the screen when a view is opened (a switch between the table and the tiles): the
 * row of the game that was at the top of the other view, moved only as far as needed to keep the selected game on
 * screen. `columns` is 1 for the table. A game that is not in the list any more counts as absent.
 */
export function restoreTopRow(
  rels: readonly string[],
  anchorRel: string | null,
  selectedRel: string | null,
  columns: number,
  visibleRows: number,
): number {
  const anchor = anchorRel ? rels.indexOf(anchorRel) : -1;
  const selected = selectedRel ? rels.indexOf(selectedRel) : -1;
  let top = anchor >= 0 ? rowOf(anchor, columns) : 0;
  if (selected >= 0) {
    const row = rowOf(selected, columns);
    const shown = Math.max(1, Math.floor(visibleRows));
    if (row < top) top = row;
    else if (row > top + shown - 1) top = row - shown + 1;
  }
  return Math.max(0, Math.min(top, Math.max(0, rowCount(rels.length, columns) - 1)));
}

/** The keys that move the selection in the table (one column). */
export type ListKey = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';
const LIST_KEYS: readonly string[] = ['ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'];
export const isListKey = (key: string): key is ListKey => LIST_KEYS.includes(key);

/** The game the selection moves to in the table; nothing selected yet starts at the first (or, going up, the last) game. */
export function listMove(index: number, key: ListKey, count: number, pageRows = 10): number {
  if (count <= 0) return -1;
  const last = count - 1;
  const page = Math.max(1, Math.floor(pageRows));
  if (index < 0) return key === 'ArrowUp' || key === 'End' || key === 'PageUp' ? last : 0;
  switch (key) {
    case 'ArrowUp':
      return Math.max(0, index - 1);
    case 'ArrowDown':
      return Math.min(last, index + 1);
    case 'PageUp':
      return Math.max(0, index - page);
    case 'PageDown':
      return Math.min(last, index + page);
    case 'Home':
      return 0;
    case 'End':
      return last;
  }
}
