// The game region's FLOWS. The coupling is `play`: the control panel's buttons play on its game, the board
// draws what they leave. The game is ConflictFeedbackTests' (../../shared/records.ts): a 5 given and a 5 of the
// player's, nothing else, so a 9 or a 3 on the board can only be one the buttons put there. Index 40 is
// empty; the grid's solution there is 9.
import type { RegionScenario } from '@motujs/runtime/mock';
import { conflict } from '../../shared/records';

const opened = { record: conflict, selectedCell: 40, play: null };

export const scenarios: RegionScenario[] = [
  {
    name: 'each slot renders its own island',
    seed: opened,
    steps: [{ expectRender: { board: '5', controls: 'UNDO' } }],
  },
  {
    name: 'what the control panel plays lands on the board',
    seed: opened,
    steps: [
      { click: '9', expectRender: { board: '9' } },
      { click: 'UNDO', expectRender: { board: { notText: '9' } } },
      { click: 'REDO', expectRender: { board: '9' } },
      { click: 'DEL', expectRender: { board: { notText: '9' } } },
      { click: 'NORMAL', expectRender: { controls: 'PENCIL', board: { notText: '3' } } },
      { click: '3', expectRender: { board: '3' } },
      { click: '3', expectRender: { board: { notText: '3' } } },
    ],
  },
];
