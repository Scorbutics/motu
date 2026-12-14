// SURVEY of the counter screen (MainActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/MainActivity.kt):
//
//   region     the whole screen: MainActivity's content — CounterScreen and its three places.   stated (the app)
//   controls   CounterControls — SHOWS the count and ACTS (Add): an island.                     stated
//   summary    CountSummary — SHOWS the count: an island.                                       stated
//   actions    CounterActions — ACTS (Settings, History, Share): an island with outputs only.   stated
//              Where each output leads is the APP's: MainActivity starts SettingsActivity for a result,
//              HistoryActivity with the totals, and the share sheet. motu declares none of it again —
//              the app mode runs those Activities (see motu/android, `app` requests).
//   host       CounterScreen — MaterialTheme, Surface and the Column — only ARRANGES: it stays host,  stated
//              and it is the region's ROOT (the app's own composable; MainActivity fills its places).
//   count      OWNED by controls: MainActivity's `onIncrement = { total -> count = total … }` is the  stated
//              only writer; summary reads it. Starts at the stored count (0 on a first launch).
//   step       HOST-FED: MainActivity sets it from Settings' result (`pickStep`); controls reads it.    stated
//              Starts at the stored step (1 on a first launch).
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native';
import type { ElementTypes } from '../../islands/registry';
import type { CounterRegion, ProducedCounterKeys } from './counter.region';

export const counterArchipelago = archipelago<CounterRegion, ElementTypes, ProducedCounterKeys>()(
  {
    id: 'counter',
    // CounterScreen(controls, summary, actions: @Composable () -> Unit), in
    // examples/android-hello/app/src/main/kotlin/dev/example/hello/CounterScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.CounterScreenKt.CounterScreen' }),
    slots: { controls: 'controls', summary: 'summary', actions: 'actions' },
    islands: [
      { slot: 'controls', element: 'x-counter-controls', bind: ['count', 'step'], writes: { increment: 'count' } },
      { slot: 'summary', element: 'x-count-summary', bind: ['count'] },
      { slot: 'actions', element: 'x-counter-actions' },
    ],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
