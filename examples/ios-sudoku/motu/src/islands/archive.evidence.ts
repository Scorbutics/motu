// Lagoon EVIDENCE for archive: as the landing screen opens it (LandingView passes "sudo sudoku archives"), on a first
// launch (nothing saved yet).
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [{ name: 'from the landing screen', seed: { commandPrefix: 'sudo sudoku archives' } }];
