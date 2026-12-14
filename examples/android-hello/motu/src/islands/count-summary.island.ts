import { nativeElement } from '@motujs/native';

// The app's own composable, unchanged: CountSummary(count: Int)
// in examples/android-hello/app/src/main/kotlin/dev/example/hello/CountSummary.kt.
export const element = nativeElement({
  tag: 'x-count-summary',
  platform: 'android',
  target: 'dev.example.hello.CountSummaryKt.CountSummary',
  contract: {
    // No Kotlin default; the host starts the count at 0 (MainActivity).
    input: [{ name: 'count', default: 0 }],
  },
});
