// SURVEY of the game screen (GameView, upstream/SudoSudoku/Views/GameView.swift):
//
//   region     the game screen: GameView puts BoardView over ControlPanelView, both over ONE SudokuGame.   stated (the app)
//   board      BoardView — SHOWS the grid: givens, the player's digits, notes, the selection: an island     stated
//              (motu's SudokuIslands.Board, the app's BoardView over a game loaded from a record).
//   controls   ControlPanelView — ACTS (undo, redo, pencil, delete, the number pad): an island (motu's     stated
//              SudokuIslands.ControlPanel). Its buttons play on the game; what they leave is `play`.
//   host       GameScreen — GameView's arrangement of the two, ARRANGES only: the region's ROOT (motu's,      inferred
//              ../../../../Islands/GameScreen.swift: GameView takes no views, so its arrangement is
//              restated with places; its header, timer and overlays are not part of this region).
//              GameHost composes it as GameView does.
//   record, selectedCell
//              HOST-FED: the record GameView opens and the cell selected on it.                           stated
//   play       OWNED by controls: the app's game is shared by reference in GameView; here the control      inferred
//              panel reports each position as the record the app saves of it, and the board draws it.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { GameRegion, ProducedGameKeys } from './game.region';

export const gameArchipelago = archipelago<GameRegion, ElementTypes, ProducedGameKeys>()(
  {
    id: 'game',
    // GameScreen(board, controls), in Islands/GameScreen.swift.
    root: nativeRoot({ platform: 'ios', target: 'SudokuIslands.GameScreen' }),
    slots: { board: 'board', controls: 'controls' },
    islands: [
      { slot: 'board', element: 'x-board', bind: ['record', 'selectedCell', 'play'] },
      { slot: 'controls', element: 'x-control-panel', bind: ['record', 'selectedCell'], writes: { play: 'play' } },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
