import { nativeElement } from '@motujs/native';

// The app's own composable, unchanged: StepPicker(step: Int, onStep: (Int) -> Unit, onSave: () -> Unit) in
// examples/android-hello/app/src/main/kotlin/dev/example/hello/StepPicker.kt.
export const element = nativeElement({
  tag: 'x-step-picker',
  platform: 'android',
  target: 'dev.example.hello.StepPickerKt.StepPicker',
  contract: {
    // `step` has no Kotlin default; SettingsActivity starts it at `getIntExtra(EXTRA_STEP, 1)`.
    input: [{ name: 'step', default: 1 }],
    output: { onStep: 'step', onSave: 'save' },
  },
});
