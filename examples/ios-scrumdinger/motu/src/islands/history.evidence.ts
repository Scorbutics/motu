// Lagoon EVIDENCE for history: the view's own preview, History.mock().
import type { Scenario } from '@motujs/runtime/mock';
import { mockHistory } from '../shared/scrums';

export const scenarios: Scenario[] = [
  { name: 'the preview meeting', seed: { history: mockHistory } },
];
