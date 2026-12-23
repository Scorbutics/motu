// The engine region's FLOWS: both of engine.rb's scenes, the host's choice.
import type { RegionScenario } from '@motujs/runtime/mock';

export const scenarios: RegionScenario[] = [
  { name: 'the quadrants and their bar', steps: [{ expectRender: { engine: 'drawing "quadrants"' } }] },
  { name: 'bouncing squares', steps: [{ provide: { scene: 'bounce' }, expectRender: { engine: 'drawing "bounce"' } }] },
];
