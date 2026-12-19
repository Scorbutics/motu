// Lagoon EVIDENCE for board: the boards the app's tests load (../shared/records.ts).
import type { Scenario } from '@motujs/runtime/mock';
import { conflict, eightFives, notes, twoLeft } from '../shared/records';

export const scenarios: Scenario[] = [
  { name: 'two cells left', seed: { record: twoLeft } },
  { name: 'two cells left, the first selected', seed: { record: twoLeft, selectedCell: 0 } },
  { name: 'a conflicting five', seed: { record: conflict, selectedCell: 0 } },
  { name: 'pencil notes', seed: { record: notes, selectedCell: 0 } },
  { name: 'eight fives placed, one highlighted', seed: { record: eightFives, selectedCell: 0 } },
];
