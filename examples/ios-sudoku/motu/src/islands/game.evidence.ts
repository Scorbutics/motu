// Lagoon EVIDENCE for game: saved records the app's tests open (../shared/records.ts). Only solved ones: an
// unsolved record starts the play clock, and a frame would then depend on when it was drawn.
import type { Scenario } from '@motujs/runtime/mock';
import { fromSolution, solvedIn300 } from '../shared/records';

export const scenarios: Scenario[] = [
  { name: 'a solved record', seed: { record: solvedIn300 } },
  // SolvedRecordImmutabilityTests' original: solved in 120 s.
  { name: 'solved in two minutes, favourite', seed: { record: { ...fromSolution('6B1C9E2A-0D4F-4E8B-9A57-2F3C1D0E5A06', [0], true, 120), isFavorite: true } } },
];
