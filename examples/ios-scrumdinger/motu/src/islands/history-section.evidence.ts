// Lagoon EVIDENCE for history-section: a scrum before its first meeting, and after History.mock()'s.
import type { Scenario } from '@motujs/runtime/mock';
import { mockHistory } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'no meetings yet', seed: { history: [] } },
  { name: 'one meeting', seed: { history: [mockHistory] } },
];
