import { nativeElement } from '@motujs/native-islands';
import { twoLeft } from '../shared/records';

// The app's ControlPanelView(game:) over a game loaded from a saved record (motu's
// SudokuIslands.ControlPanel, ../../Islands/Game.swift): undo and redo, pencil mode and delete, the number
// pad with each digit's availability. Its buttons play on its own game; `onPlay` reports each position as
// the record the app would save of it.
export const element = nativeElement({
  tag: 'x-control-panel',
  platform: 'ios',
  target: 'SudokuIslands.ControlPanel',
  contract: {
    input: [{ name: 'record', default: twoLeft }, 'selectedCell', 'noteMode'],
    output: { onPlay: 'play' },
  },
});
