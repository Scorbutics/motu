import './coverage.generated';

import type { ArchipelagoConfig } from '@motujs/core';
import { engineArchipelago } from './engine/engine.archipelago';

export const ARCHIPELAGOS: Record<string, ArchipelagoConfig> = {
  [engineArchipelago.id]: engineArchipelago,
};

export function getArchipelago(id: string): ArchipelagoConfig | undefined {
  return ARCHIPELAGOS[id];
}
