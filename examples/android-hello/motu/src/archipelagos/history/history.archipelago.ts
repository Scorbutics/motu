// SURVEY of the history screen (HistoryActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/HistoryActivity.kt):
//
//   region     the whole screen: HistoryActivity's content — HistoryScreen and its one place.    stated (the app)
//   history    TapHistory — SHOWS every count reached: an island.                                stated
//   host       HistoryScreen — theme, title, scrolling — only ARRANGES: the region's ROOT.         stated
//   totals     HOST-FED: MainActivity hands them over in the Intent (EXTRA_TOTALS).                 stated
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native';
import type { ElementTypes } from '../../islands/registry';
import type { HistoryRegion } from './history.region';

export const historyArchipelago = archipelago<HistoryRegion, ElementTypes, never>()(
  {
    id: 'history',
    // HistoryScreen(history: @Composable () -> Unit), in .../dev/example/hello/HistoryScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.HistoryScreenKt.HistoryScreen' }),
    slots: { history: 'history' },
    islands: [{ slot: 'history', element: 'x-tap-history', bind: ['totals'] }],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
