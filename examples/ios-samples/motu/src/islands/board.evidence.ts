// Lagoon EVIDENCE for board: the app's own "Board" preview (BoardView.swift), and an empty board.
import type { Scenario } from '@motujs/runtime/mock';

/** The rows of BoardView.swift's #Preview("Board"). */
const previewRows = [
  [2, 4, 8, 16],
  [32, 64, 128, 256],
  [512, 1024, 2048, null],
  [null, null, null, null],
];

export const scenarios: Scenario[] = [
  { name: 'the preview board', seed: { board: previewRows, insertionEdge: 'bottom' } },
  { name: 'empty', seed: { board: [[null, null, null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]] } },
];
