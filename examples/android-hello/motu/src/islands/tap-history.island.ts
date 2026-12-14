import { nativeElement } from '@motujs/native';

// The app's own composable, unchanged: TapHistory(totals: List<Int>) in
// examples/android-hello/app/src/main/kotlin/dev/example/hello/TapHistory.kt.
export const element = nativeElement({
  tag: 'x-tap-history',
  platform: 'android',
  target: 'dev.example.hello.TapHistoryKt.TapHistory',
  contract: {
    // `totals` has no Kotlin default; HistoryActivity starts it at `getIntegerArrayListExtra(...).orEmpty()`.
    input: [{ name: 'totals', default: [] }],
    output: {},
  },
});
