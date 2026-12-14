// Lagoon EVIDENCE for counter-controls. The states its own text distinguishes: the plural, the
// singular, and a step other than one (the steps are the app's own STEPS, StepPicker.kt).
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'nothing counted', seed: { count: 0 } },
  { name: 'one tap', seed: { count: 1 } },
  { name: 'adding five', seed: { count: 5, step: 5 } },
];
