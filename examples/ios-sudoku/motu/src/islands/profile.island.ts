import { nativeElement } from '@motujs/native-islands';

// The app's UserProfileView(commandPrefix: String), unchanged: the player's profile: rank, rating and achievements.
// ../upstream/SudoSudoku/Views/UserProfileView.swift
export const element = nativeElement({
  tag: 'x-profile',
  platform: 'ios',
  target: 'SudoSudoku.UserProfileView',
  contract: {
    input: ['commandPrefix'],
    output: {},
  },
});
