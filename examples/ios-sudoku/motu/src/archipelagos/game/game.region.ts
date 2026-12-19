import type { GameRecord } from '../../shared/records';

/** The game screen's region state (GameView, upstream/SudoSudoku/Views/GameView.swift: one SudokuGame under the
 *  board and the control panel). */
export interface GameRegion {
  /** HOST-FED: the saved game opened (the archive and the landing screen open a GameRecord). */
  record: GameRecord;
  /** HOST-FED: the selected cell. The app selects by tapping a cell, and a cell is no control (it has no
   *  accessible name), so a flow selects through the seed. */
  selectedCell: number | null;
  /** The record as the control panel's buttons left it; null before any is played. PRODUCED by `controls`
   *  (its `play`). */
  play: GameRecord | null;
}

/** Keys an island writes; the page may not assign them. */
export type ProducedGameKeys = 'play';
