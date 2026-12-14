// SURVEY of the settings screen (SettingsActivity, examples/android-hello/app/src/main/kotlin/dev/example/hello/SettingsActivity.kt):
//
//   region     the whole screen: SettingsActivity's content — SettingsScreen and its one place.  stated (the app)
//   picker     StepPicker — SHOWS the step and ACTS (choose, Save): an island.                   stated
//   host       SettingsScreen — theme, title — only ARRANGES: the region's ROOT.                  stated
//   step       OWNED by picker: SettingsActivity's `onStep = { step = it }` is the only writer.     stated
//              Starts at the step MainActivity sent (`getIntExtra(EXTRA_STEP, 1)`).
//   save       an output with no key: SettingsActivity answers MainActivity (`setResult` + `finish`).  stated
//              That answer is the APP's — the app mode runs it; nothing here re-declares it.
import { archipelago } from '@motujs/core';
import { nativeRoot } from '@motujs/native';
import type { ElementTypes } from '../../islands/registry';
import type { ProducedSettingsKeys, SettingsRegion } from './settings.region';

export const settingsArchipelago = archipelago<SettingsRegion, ElementTypes, ProducedSettingsKeys>()(
  {
    id: 'settings',
    // SettingsScreen(picker: @Composable () -> Unit), in .../dev/example/hello/SettingsScreen.kt.
    root: nativeRoot({ platform: 'android', target: 'dev.example.hello.SettingsScreenKt.SettingsScreen' }),
    slots: { picker: 'picker' },
    islands: [{ slot: 'picker', element: 'x-step-picker', bind: ['step'], writes: { step: 'step' } }],
  } as const,
  { ownership: true, wiring: true, produced: true },
);
