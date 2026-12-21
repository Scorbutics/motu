import { nativeElement } from '@motujs/native-islands';

// sudo sudoku as it starts: ContentView, what its App's window shows (SudoSudokuApp's WindowGroup), the
// landing screen in a NavigationStack, dark. The whole app, on the whole screen.
// ../upstream/SudoSudoku/Views/ContentView.swift
export const element = nativeElement({
  tag: 'x-sudoku-app',
  platform: 'ios',
  target: 'SudoSudoku.ContentView',
  contract: { input: [], output: {} },
});
