// Lagoon EVIDENCE for step-picker: which of the app's STEPS (1, 2, 5 — StepPicker.kt) is chosen.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'one at a time', seed: { step: 1 } },
  { name: 'five at a time', seed: { step: 5 } },
];
