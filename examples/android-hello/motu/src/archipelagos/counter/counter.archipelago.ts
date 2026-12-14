// SURVEY of the counter screen (MainActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/MainActivity.kt):
//
//   region     the whole screen: MainActivity's content — one Column, two composables.      stated (the app)
//   controls   CounterControls — SHOWS the count and ACTS (Add): an island.                  stated
//   summary    CountSummary — SHOWS the count: an island.                                    stated
//   host       the Column, MaterialTheme and Surface only ARRANGE / provide: they stay host.  stated
//   count      OWNED by controls: MainActivity's `onIncrement = { count = it }` is the only   stated
//              writer; summary only reads it. Starts at 0 (`mutableIntStateOf(0)`).
//
// There is no web page: the arrangement is MainActivity's Column, which the lagoon does not draw. The
// region is previewed in its mountpoints view, one frame per slot.
import { archipelago } from '@motujs/core';
import type { ElementTypes } from '../../islands/registry';
import type { CounterRegion, ProducedCounterKeys } from './counter.region';

export const counterArchipelago = archipelago<CounterRegion, ElementTypes, ProducedCounterKeys>()(
  {
    id: 'counter',
    islands: [
      { slot: 'controls', element: 'x-counter-controls', bind: ['count'], writes: { increment: 'count' } },
      { slot: 'summary', element: 'x-count-summary', bind: ['count'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
