// Lagoon EVIDENCE for victory-overlay: the victories the app's AchievementManagerTests evaluate, at the
// rating its fixtures use (1210) and an equal-strength gain (RatingManagerTests: about 16).
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  // testFirstOrdinaryVictoryEarnsOnlyHelloWorld
  { name: 'a first victory', seed: { ratingGained: 16, newRating: 1210, unlockedAchievements: ['hello_world'] } },
  // testPerformanceAchievements: a master solved in 150 s, the twelfth solve.
  { name: 'a fast master solve', seed: { ratingGained: 16, newRating: 1210, unlockedAchievements: ['root_privileges', 'overclocked', 'uptime_10'] } },
  // testRatingThresholdsUnlockEveryTierPassed: rating 1650.
  { name: 'two ranks passed', seed: { ratingGained: 16, newRating: 1650, unlockedAchievements: ['rank_sudoer', 'rank_sysadmin'] } },
  // testUnlockPersistsAndNeverRepeats: a second solve earns nothing new.
  { name: 'nothing unlocked', seed: { ratingGained: 16, newRating: 1210, unlockedAchievements: [] } },
];
