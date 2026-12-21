import { nativeElement } from '@motujs/native-islands';

// The app's MatrixVictoryOverlay(ratingGained:newRating:unlockedAchievements:onDismiss:), unchanged: the
// "ACCESS GRANTED" screen a solved game ends on, the rating counting up, the achievements just unlocked.
// ../upstream/SudoSudoku/Views/Components/MatrixVictoryOverlay.swift. Achievements by raw value
// (motu/ios/Lagoon/Seeds.swift).
export const element = nativeElement({
  tag: 'x-victory-overlay',
  platform: 'ios',
  target: 'SudoSudoku.MatrixVictoryOverlay',
  contract: {
    input: [
      // No defaults in the view: a first victory at the tests' default rating (AchievementManagerTests).
      { name: 'ratingGained', default: 16 },
      { name: 'newRating', default: 1210 },
      { name: 'unlockedAchievements', default: [] },
    ],
    output: { onDismiss: 'dismiss' },
  },
});
