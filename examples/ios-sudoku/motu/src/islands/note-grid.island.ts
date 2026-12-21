import { nativeElement } from '@motujs/native-islands';

// The app's NoteGridView(notes: Set<Int>, size: CGFloat), unchanged: a cell's pencil notes, 1 to 9 in a
// 3 by 3 grid. ../upstream/SudoSudoku/Views/Components/NoteGridView.swift
export const element = nativeElement({
  tag: 'x-note-grid',
  platform: 'ios',
  target: 'SudoSudoku.NoteGridView',
  contract: {
    input: [
      { name: 'notes', default: [] },
      // A cell's side on an iPhone 16 Pro's board: (402 - 2 * 10) / 9, about 42, as BoardView sizes cells.
      { name: 'size', default: 42 },
    ],
    output: {},
  },
});
