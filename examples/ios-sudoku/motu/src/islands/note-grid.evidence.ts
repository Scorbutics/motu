// Lagoon EVIDENCE for note-grid: the notes the app's AutoClearNotesTests put in cells, at a board cell's size.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'a five and a three', seed: { notes: [5, 3], size: 42 } },
  { name: 'a five', seed: { notes: [5], size: 42 } },
  { name: 'no notes', seed: { notes: [], size: 42 } },
];
