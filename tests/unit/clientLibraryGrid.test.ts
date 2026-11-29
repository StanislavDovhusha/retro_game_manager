import '../helpers/env.ts';
import '../helpers/clientAlias.ts';
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { LibraryFile } from '../../shared/models.ts';

type SortKey = 'name' | 'size' | 'csv';
interface SortState {
  key: SortKey;
  dir: 'asc' | 'desc';
}
type ListKey = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End' | 'PageUp' | 'PageDown';
interface GridLogic {
  TILE_WIDTHS: readonly number[];
  GRID_GAP: number;
  GRID_PADDING: number;
  TILE_TEXT_HEIGHT: number;
  gridColumns(width: number, tileWidth: number): number;
  tileLayout(
    width: number,
    size: number,
    coverAspect?: number,
  ): { columns: number; tileWidth: number; coverHeight: number; rowHeight: number };
  chunkRows<T>(games: readonly T[], columns: number): T[][];
  rowCount(count: number, columns: number): number;
  rowOf(index: number, columns: number): number;
  topGameAfterScroll(previous: number, topRow: number, columns: number, count: number): number;
  restoreTopRow(
    rels: readonly string[],
    anchorRel: string | null,
    selectedRel: string | null,
    columns: number,
    visibleRows: number,
  ): number;
  listMove(index: number, key: ListKey, count: number, pageRows?: number): number;
  clampTileSize(size: number): number;
  withSortKey(sort: SortState, key: SortKey): SortState;
  flipSortDir(sort: SortState): SortState;
  isSortKey(value: string): boolean;
}
interface SortUtils {
  sortGames(games: LibraryFile[], sort: SortState, locale: string): LibraryFile[];
}
interface FilterUtils {
  matchGame(game: LibraryFile, query: string, scope: 'all' | 'name' | 'path' | 'ext' | 'dir' | 'tags'): boolean;
  isInDir(game: LibraryFile, dir: string | null): boolean;
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = async <T>(file: string): Promise<T> => (await import(pathToFileURL(path.join(root, 'client/src/app', file)).href)) as T;
const grid = await load<GridLogic>('features/library/library-grid.logic.ts');
const { sortGames } = await load<SortUtils>('shared/utils/sort.utils.ts');
const { matchGame, isInDir } = await load<FilterUtils>('shared/utils/filter.utils.ts');

const game = (rel: string, title: string, size: number, tags: string[] = []): LibraryFile =>
  ({
    rel,
    title,
    size,
    tags,
    fileName: rel.split('/').pop() ?? rel,
    dir: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '',
    ext: 'gba',
    abs: `/card/GBA/${rel}`,
    mtime: 0,
    inCsv: true,
    csvName: title,
    csvShort: title.replace(/\s+/g, ''),
    hasImage: false,
    imageName: null,
    imageSource: null,
  }) as unknown as LibraryFile;

/** A library of `count` games: titles out of order, a few tagged "rpg", a few in the "hacks" folder. */
const library = (count: number): LibraryFile[] =>
  Array.from({ length: count }, (_, i) => {
    const n = (i * 7919) % count; // a shuffled order
    const dir = n % 10 === 0 ? 'hacks/' : '';
    return game(`${dir}Game ${String(n).padStart(4, '0')}.gba`, `Game ${n}`, (n * 37) % 1000, n % 3 === 0 ? ['rpg'] : []);
  });

// The tile layout and the rows

test('the number of tiles in a row follows the width of the area', () => {
  const { TILE_WIDTHS, GRID_GAP, GRID_PADDING, gridColumns } = grid;
  const tile = TILE_WIDTHS[1]!;
  const exact = (columns: number) => 2 * GRID_PADDING + columns * tile + (columns - 1) * GRID_GAP;
  assert.equal(gridColumns(exact(4), tile), 4, 'four tiles fit exactly');
  assert.equal(gridColumns(exact(4) - 1, tile), 3, 'one pixel less: three');
  assert.equal(gridColumns(exact(5) - 1, tile), 4);
  assert.equal(gridColumns(1920, tile), Math.floor((1920 - 2 * GRID_PADDING + GRID_GAP) / (tile + GRID_GAP)));
  assert.equal(gridColumns(50, tile), 1, 'a very narrow area still shows one tile per row');
  assert.equal(gridColumns(0, tile), 1, 'not measured yet');
});

test('bigger tiles mean fewer columns; the row height depends only on the tile size and the cover shape', () => {
  const sizes = grid.TILE_WIDTHS.map((_, size) => grid.tileLayout(1200, size));
  for (let i = 1; i < sizes.length; i += 1) {
    assert.ok(sizes[i]!.columns <= sizes[i - 1]!.columns, `size ${i}: not more columns than size ${i - 1}`);
    assert.ok(sizes[i]!.rowHeight > sizes[i - 1]!.rowHeight, `size ${i}: taller rows`);
  }
  for (const width of [400, 800, 1600]) {
    assert.equal(grid.tileLayout(width, 2).rowHeight, sizes[2]!.rowHeight, 'the window width does not change the row height');
  }
  const landscape = grid.tileLayout(1000, 1, 4 / 3);
  assert.equal(landscape.coverHeight, Math.round(landscape.tileWidth / (4 / 3)), 'the cover box keeps the cover proportions');
  assert.equal(landscape.rowHeight, landscape.coverHeight + grid.TILE_TEXT_HEIGHT + grid.GRID_GAP);
  assert.ok(grid.tileLayout(1000, 1, 3 / 4).coverHeight > landscape.coverHeight, 'portrait covers make taller tiles');
  assert.deepEqual(grid.tileLayout(1000, 99), grid.tileLayout(1000, grid.TILE_WIDTHS.length - 1), 'a size out of range is clamped');
  assert.deepEqual(grid.tileLayout(1000, 1, Number.NaN), grid.tileLayout(1000, 1), 'a broken cover shape falls back to the default');
});

test('the games are split into rows of the column count at any width, keeping their order', () => {
  const games = library(2003);
  for (const width of [200, 640, 1024, 1366, 1920, 3840]) {
    for (let size = 0; size < grid.TILE_WIDTHS.length; size += 1) {
      const { columns } = grid.tileLayout(width, size);
      const rows = grid.chunkRows(games, columns);
      assert.equal(rows.length, grid.rowCount(games.length, columns), `${width}px, size ${size}: row count`);
      assert.ok(
        rows.slice(0, -1).every((row) => row.length === columns),
        'every row but the last is full',
      );
      assert.ok(rows.at(-1)!.length >= 1 && rows.at(-1)!.length <= columns, 'the last row may be shorter');
      assert.deepEqual(rows.flat(), games, 'the rows hold the same games in the same order');
    }
  }
  assert.deepEqual(grid.chunkRows([], 4), []);
  assert.equal(grid.rowCount(0, 4), 0);
  assert.deepEqual(grid.chunkRows(['a', 'b', 'c'], 0), [['a'], ['b'], ['c']], 'zero columns count as one');
});

// The width changes: the game at the top stays on screen

test('a new width rebuilds the rows around the game that was at the top', () => {
  const count = 100;
  // Rows of 4: the user scrolled to row 5, whose first game is 20; then the window gets narrower and wider.
  let top = grid.topGameAfterScroll(-1, 5, 4, count);
  assert.equal(top, 20);
  for (const columns of [3, 6, 2, 5, 4]) {
    const row = grid.rowOf(top, columns);
    assert.ok(row * columns <= top && top < (row + 1) * columns, `${columns} columns: game ${top} is in the top row ${row}`);
    // Scrolling to that row does not move the anchor: it is still in the top row.
    top = grid.topGameAfterScroll(top, row, columns, count);
    assert.equal(top, 20, `${columns} columns: the anchor did not drift`);
  }
  assert.equal(grid.topGameAfterScroll(20, 9, 4, count), 36, 'scrolling elsewhere makes the first game of the new top row the anchor');
  assert.equal(grid.topGameAfterScroll(20, 0, 4, count), 0, 'a new filter or sort scrolls back to the top');
  assert.equal(grid.topGameAfterScroll(150, 40, 4, count), 99, 'a list that got shorter keeps the anchor inside it');
  assert.equal(grid.topGameAfterScroll(5, 0, 4, 0), 0);
});

// Switching between the table and the tiles

test('switching the view keeps the sort, the filter and the order of the games', () => {
  const files = library(500);
  const sort: SortState = { key: 'size', dir: 'desc' };
  // What the shared list shows: filtered by "rpg" in the tags, in the "hacks" folder, sorted by size (LibraryViewService).
  const listed = sortGames(
    files.filter((g) => matchGame(g, 'rpg', 'tags') && isInDir(g, 'hacks')),
    sort,
    'en',
  );
  assert.ok(listed.length > 0 && listed.length < files.length, 'the filter keeps part of the games');
  // The table shows `listed` row by row; the tiles show the same list cut into rows. Any width gives back the same list.
  for (const columns of [1, 3, 7]) assert.deepEqual(grid.chunkRows(listed, columns).flat(), listed);
  // The sort list of the tiles and the headers of the table edit the same state.
  assert.deepEqual(grid.withSortKey(sort, 'name'), { key: 'name', dir: 'desc' }, 'another field keeps the direction');
  assert.deepEqual(grid.flipSortDir(sort), { key: 'size', dir: 'asc' });
  assert.deepEqual(grid.flipSortDir(grid.flipSortDir(sort)), sort);
  assert.ok(grid.isSortKey('csv') && !grid.isSortKey('path'), 'only the sortable columns are offered');
});

test('switching the view keeps the scroll position and the selected game on screen', () => {
  const rels = library(1000).map((g) => g.rel);
  const at = (i: number) => rels[i]!;
  // The table (one column) showed game 300 at the top, 20 rows visible, game 310 selected. The tiles: 5 per row, 4 rows.
  const gridRow = grid.restoreTopRow(rels, at(300), at(310), 5, 4);
  assert.equal(gridRow, 60, 'the game that was at the top is in the top row of the tiles');
  assert.ok(grid.rowOf(310, 5) >= gridRow && grid.rowOf(310, 5) < gridRow + 4, 'and the selected game is visible');
  // Back to the table: the top game of the tiles (300, the first of row 60) is at the top again.
  assert.equal(grid.restoreTopRow(rels, at(300), at(310), 1, 20), 300);

  // The selected game would be below the screen: the view scrolls only as far as needed to show it at the bottom.
  assert.equal(grid.restoreTopRow(rels, at(300), at(500), 5, 4), grid.rowOf(500, 5) - 3);
  assert.equal(grid.restoreTopRow(rels, at(300), at(500), 1, 20), 500 - 19);
  // Above the screen: it becomes the top row.
  assert.equal(grid.restoreTopRow(rels, at(300), at(12), 5, 4), grid.rowOf(12, 5));
  // Nothing known (a first start, a game that is gone): the top of the list; a selected game is still shown.
  assert.equal(grid.restoreTopRow(rels, null, null, 5, 4), 0);
  assert.equal(grid.restoreTopRow(rels, 'gone.gba', null, 5, 4), 0);
  assert.equal(grid.restoreTopRow(rels, null, at(999), 1, 20), 999 - 19);
  assert.equal(grid.restoreTopRow([], at(1), at(2), 5, 4), 0, 'an empty list');
});

test('the table: the arrows, Home / End and Page Up / Down move the selection', () => {
  assert.equal(grid.listMove(5, 'ArrowDown', 10), 6);
  assert.equal(grid.listMove(9, 'ArrowDown', 10), 9, 'the last game stays');
  assert.equal(grid.listMove(0, 'ArrowUp', 10), 0, 'the first game stays');
  assert.equal(grid.listMove(-1, 'ArrowDown', 10), 0, 'nothing selected: down starts at the first game');
  assert.equal(grid.listMove(-1, 'ArrowUp', 10), 9, 'nothing selected: up starts at the last game');
  assert.equal(grid.listMove(4, 'Home', 10), 0);
  assert.equal(grid.listMove(4, 'End', 10), 9);
  assert.equal(grid.listMove(2, 'PageDown', 100, 20), 22);
  assert.equal(grid.listMove(90, 'PageDown', 100, 20), 99);
  assert.equal(grid.listMove(10, 'PageUp', 100, 20), 0);
  assert.equal(grid.listMove(0, 'ArrowDown', 0), -1, 'an empty list');
});

test('a saved tile size outside the slider becomes the nearest size', () => {
  assert.equal(grid.clampTileSize(-3), 0);
  assert.equal(grid.clampTileSize(2.4), 2);
  assert.equal(grid.clampTileSize(42), grid.TILE_WIDTHS.length - 1);
  assert.equal(grid.clampTileSize(Number.NaN), 1);
});
