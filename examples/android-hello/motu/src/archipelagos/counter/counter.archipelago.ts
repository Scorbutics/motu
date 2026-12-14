// SURVEY of the counter screen (MainActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/MainActivity.kt):
//
//   region     the whole screen: MainActivity's content — one Column, two composables.      stated (the app)
//   controls   CounterControls — SHOWS the count and ACTS (Add): an island.                  stated
//   summary    CountSummary — SHOWS the count: an island.                                    stated
//   host       CounterScreen — MaterialTheme, Surface and the Column — only ARRANGES: it stays host,  stated
//              and it is the region's ROOT (the app's own composable; MainActivity fills its places).
//   count      OWNED by controls: MainActivity's `onIncrement = { count = it }` is the only   stated
//              writer; summary only reads it. Starts at 0 (`mutableIntStateOf(0)`).
//
// The arrangement is the app's own: the lagoon shows CounterScreen as the renderer composes it, at the
// device's size, with each island in the place the slots below name.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native';
import type { ElementTypes } from '../../islands/registry';
import type { CounterRegion, ProducedCounterKeys } from './counter.region';

export const counterArchipelago = archipelago<CounterRegion, ElementTypes, ProducedCounterKeys>()(
  {
    id: 'counter',
    // CounterScreen(controls: @Composable () -> Unit, summary: @Composable () -> Unit), in
    // examples/android-hello/app/src/main/kotlin/dev/example/hello/CounterScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.CounterScreenKt.CounterScreen' }),
    slots: { controls: 'controls', summary: 'summary' },
    islands: [
      { slot: 'controls', element: 'x-counter-controls', bind: ['count'], writes: { increment: 'count' } },
      { slot: 'summary', element: 'x-count-summary', bind: ['count'] },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
