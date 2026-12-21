import { nativeElement } from '@motujs/native-islands';

// The app's StatsView(commandPrefix: String), unchanged: the statistics screen.
// ../upstream/SudoSudoku/Views/StatsView.swift
export const element = nativeElement({
  tag: 'x-stats',
  platform: 'ios',
  target: 'SudoSudoku.StatsView',
  contract: {
    input: ['commandPrefix'],
    output: {},
  },
});
