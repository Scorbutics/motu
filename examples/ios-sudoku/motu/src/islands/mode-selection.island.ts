import { nativeElement } from '@motujs/native-islands';

// The app's ModeSelectionView(commandPrefix: String), unchanged: the difficulty menu: the breach command awaiting its flag, the four difficulties as tab completion.
// ../upstream/SudoSudoku/Views/ModeSelectionView.swift
export const element = nativeElement({
  tag: 'x-mode-selection',
  platform: 'ios',
  target: 'SudoSudoku.ModeSelectionView',
  contract: {
    input: ['commandPrefix'],
    output: {},
  },
});
