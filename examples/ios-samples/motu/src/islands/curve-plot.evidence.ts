// Lagoon EVIDENCE for curve-plot. The marker sits at (time, position); the positions here are ones
// that hold for the curve whatever its math: Linear's position is its time, and every preset starts at
// 0 and ends at 1.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'linear halfway', seed: { preset: 'Linear', time: 0.5, position: 0.5 } },
  { name: 'ease out at the end', seed: { preset: 'Ease Out', time: 1, position: 1 } },
  { name: 'ease in-out at the start', seed: { preset: 'Ease In-Out', time: 0, position: 0 } },
];
