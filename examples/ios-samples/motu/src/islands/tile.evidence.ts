// Lagoon EVIDENCE for tile: values from the app's own "Tiles" preview (TileView.swift): a dark-text tile,
// a white-text one, the 2048 tile and the dark tile beyond it.
import type { Scenario } from '@motujs/runtime/mock';

export const scenarios: Scenario[] = [
  { name: 'two', seed: { value: 2 } },
  { name: 'one twenty eight', seed: { value: 128 } },
  { name: 'twenty forty eight', seed: { value: 2048 } },
  { name: 'beyond 2048', seed: { value: 4096 } },
];
