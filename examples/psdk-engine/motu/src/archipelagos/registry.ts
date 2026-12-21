import './coverage.generated';

import type { ArchipelagoConfig } from '@motujs/core';

// No region: the example is one island.
export const ARCHIPELAGOS: Record<string, ArchipelagoConfig> = {};

export function getArchipelago(id: string): ArchipelagoConfig | undefined {
  return ARCHIPELAGOS[id];
}
