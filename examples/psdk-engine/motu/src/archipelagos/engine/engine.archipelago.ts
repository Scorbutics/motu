// SURVEY of the engine screen (MainActivity, examples/psdk-engine/app/src/main/kotlin/dev/example/psdk/MainActivity.kt):
//
//   region     the whole screen: EngineHost — a title, and the engine below it.                    stated (the app)
//   engine     EngineScreen — PSDK's engine (a Ruby VM and LiteRGSS, arm64) drawing on the app's     stated
//              own SurfaceView: an island.
//   host       EngineHost — only ARRANGES: the region's ROOT.                                        stated
//   scene      HOST-FED: what engine.rb draws.                                                       stated
//   rate       HOST-FED: frames a second.                                                            stated
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native-islands';
import type { ElementTypes } from '../../islands/registry';
import type { EngineRegion, ProducedEngineKeys } from './engine.region';

export const engineArchipelago = archipelago<EngineRegion, ElementTypes, ProducedEngineKeys>()(
  {
    id: 'engine',
    // EngineHost(engine: @Composable () -> Unit), in .../EngineScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.psdk.EngineScreenKt.EngineHost' }),
    slots: { engine: 'engine' },
    islands: [{ slot: 'engine', element: 'x-engine-screen', bind: ['scene', 'rate'] }],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
