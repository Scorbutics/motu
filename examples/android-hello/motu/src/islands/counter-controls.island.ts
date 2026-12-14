import { nativeElement } from '@motujs/native';

// The app's own composable, unchanged: CounterControls(count: Int, step: Int = 1, label: String? = null,
// onIncrement: (Int) -> Unit) in examples/android-hello/app/src/main/kotlin/dev/example/hello/CounterControls.kt.
export const element = nativeElement({
  tag: 'x-counter-controls',
  platform: 'android',
  target: 'dev.example.hello.CounterControlsKt.CounterControls',
  contract: {
    // `count` has no Kotlin default; the host starts it at 0 (MainActivity), so that is the default here.
    // `step` is a plain name: its default is the composable's own (`= 1`).
    // `label` is not an input: the host never passes it, so the button is the app's own "Add" / "Add N".
    input: [{ name: 'count', default: 0 }, 'step'],
    output: { onIncrement: 'increment' },
  },
});
