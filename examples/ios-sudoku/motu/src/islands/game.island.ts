import { nativeElement } from '@motujs/native-islands';
import { solvedIn300 } from '../shared/records';

// The app's game screen opened on a saved record: GameView(record:), as the archive opens one (motu's
// SudokuIslands.Game, ../../Islands/Game.swift, which only calls it). The whole screen: header, board,
// controls, the play clock.
export const element = nativeElement({
  tag: 'x-game',
  platform: 'ios',
  target: 'SudokuIslands.Game',
  contract: {
    // No default in the view: a record the app's tests open.
    input: [{ name: 'record', default: solvedIn300 }],
    output: {},
  },
});
