import { nativeElement } from '@motujs/native-islands';

// The app's ArchiveView(commandPrefix: String), unchanged: the archive of saved games.
// ../upstream/SudoSudoku/Views/ArchiveView.swift
export const element = nativeElement({
  tag: 'x-archive',
  platform: 'ios',
  target: 'SudoSudoku.ArchiveView',
  contract: {
    input: ['commandPrefix'],
    output: {},
  },
});
