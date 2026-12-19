// Lagoon EVIDENCE for control-panel: the games the app's tests load (../shared/records.ts).
import type { Scenario } from '@motujs/runtime/mock';
import { eightFives, twoLeft } from '../shared/records';

export const scenarios: Scenario[] = [
  { name: 'two cells left', seed: { record: twoLeft, selectedCell: 0 } },
  { name: 'pencil mode', seed: { record: twoLeft, selectedCell: 0, noteMode: true } },
  // DigitAvailabilityTests: eight fives placed, the ninth still possible.
  { name: 'eight fives placed', seed: { record: eightFives, selectedCell: 40 } },
];
