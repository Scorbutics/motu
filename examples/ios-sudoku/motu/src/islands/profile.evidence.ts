// Lagoon EVIDENCE for profile: as the landing screen opens it (LandingView passes "sudo sudoku whoami"), on a first
// launch (nothing saved yet).
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [{ name: 'from the landing screen', seed: { commandPrefix: 'sudo sudoku whoami' } }];
