import { nativeElement } from '@motujs/native-islands';
import { twoLeft } from '../shared/records';

// The app's BoardView(game:) over a game the app's SudokuGame loads from a saved record, a cell selected,
// on the app's terminal background (motu's SudokuIslands.Board, ../../Islands/Game.swift): the 9 by 9
// grid of CellViews, its box lines, notes, the selection frame and the related-cells shading. `play` is the
// record as the control panel left it (its onPlay), drawn instead of `record` once there is one.
export const element = nativeElement({
  tag: 'x-board',
  platform: 'ios',
  target: 'SudokuIslands.Board',
  contract: {
    input: [{ name: 'record', default: twoLeft }, 'selectedCell', 'play'],
    output: {},
  },
});
